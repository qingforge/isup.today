//! IPDB v2 file writer and reader. The byte layout is specified in docs/ipdb-format.md; keep both in sync with
//! worker/ipdb-format.mjs, which reads the same files in the Worker.

use crate::addr::Family;
use crate::overlay::{Interval, ATTR, GEO, LAYERS, REG, ROUTE};
use anyhow::{bail, ensure, Context, Result};
use flate2::{read::DeflateDecoder, write::DeflateEncoder, Compression};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{Read, Write};

pub const MAGIC: &[u8; 8] = b"ISUPIPDB";
pub const FORMAT: u16 = 2;
pub const DEFAULT_BLOCK: usize = 32 * 1024;
pub const HEADER_LEN: usize = 64;
pub const DIR_ENTRY_LEN: usize = 48;
pub const FLAG_OPEN_DATA: u16 = 1;

pub const SEC_IV4: u16 = 1;
pub const SEC_IV6: u16 = 2;
pub const SEC_R4: u16 = 3;
pub const SEC_R6: u16 = 4;
pub const SEC_DORIG: u16 = 5;
pub const SEC_DUPS: u16 = 6;
pub const SEC_DREG: u16 = 7;
pub const SEC_DGEO: u16 = 8;
pub const SEC_DATTR: u16 = 9;
pub const SEC_ASN: u16 = 10;
pub const SEC_DASN: u16 = 11;

const CODEC_DEFLATE_RAW: u8 = 1;
pub const KEY_NONE: u8 = 0;
pub const KEY_U32: u8 = 1;
pub const KEY_U64: u8 = 2;

pub fn iv_record_len(family: Family) -> usize {
    match family {
        Family::V4 => 20,
        Family::V6 => 24,
    }
}

/// Interns JSON strings into a block-aligned dictionary. Ids are `(block_no + 1) << 16 | offset`, so 0 means none.
pub struct DictBuilder {
    block: usize,
    blocks: Vec<Vec<u8>>,
    ids: HashMap<String, u32>,
}

impl DictBuilder {
    pub fn new(block: usize) -> Self {
        assert!(block <= 65536, "dictionary offsets are 16-bit");
        DictBuilder { block, blocks: Vec::new(), ids: HashMap::new() }
    }

    pub fn intern(&mut self, json: &str) -> Result<u32> {
        if let Some(&id) = self.ids.get(json) {
            return Ok(id);
        }
        let bytes = json.as_bytes();
        ensure!(bytes.len() + 2 <= self.block, "dictionary entry of {} bytes exceeds the block size", bytes.len());
        if self.blocks.last().map_or(true, |b| b.len() + 2 + bytes.len() > self.block) {
            ensure!(self.blocks.len() < 65535, "dictionary has too many blocks");
            self.blocks.push(Vec::with_capacity(self.block));
        }
        let block_no = self.blocks.len() - 1;
        let current = self.blocks.last_mut().unwrap();
        let offset = current.len();
        current.extend_from_slice(&(bytes.len() as u16).to_le_bytes());
        current.extend_from_slice(bytes);
        let id = ((block_no as u32 + 1) << 16) | offset as u32;
        self.ids.insert(json.to_owned(), id);
        Ok(id)
    }

    pub fn len(&self) -> usize {
        self.ids.len()
    }

    pub fn is_empty(&self) -> bool {
        self.ids.is_empty()
    }
}

pub struct Section {
    id: u16,
    key_kind: u8,
    record_size: u32,
    record_count: u64,
    records_per_block: u32,
    /// (first key, uncompressed bytes, record count) per block. First key is unused for dictionaries.
    blocks: Vec<(u64, Vec<u8>, u32)>,
}

/// Interval records: start key (u32 or u64) followed by the four layer ids.
pub fn interval_rows(family: Family, intervals: &[Interval]) -> Vec<(u64, Vec<u8>)> {
    let limit: u128 = if family == Family::V4 { 1 << 32 } else { 1 << 64 };
    intervals
        .iter()
        .filter(|i| i.start < limit)
        .map(|row| {
            let mut bytes = Vec::with_capacity(iv_record_len(family));
            match family {
                Family::V4 => bytes.extend_from_slice(&(row.start as u32).to_le_bytes()),
                Family::V6 => bytes.extend_from_slice(&(row.start as u64).to_le_bytes()),
            }
            for layer in [REG, GEO, ATTR, ROUTE] {
                bytes.extend_from_slice(&row.ids[layer].to_le_bytes());
            }
            (row.start as u64, bytes)
        })
        .collect()
}

/// A section of fixed-size records sorted by key; each row is (key, record bytes).
pub fn fixed_section(id: u16, key_kind: u8, record_size: usize, rows: Vec<(u64, Vec<u8>)>, block: usize) -> Section {
    let per_block = (block / record_size).max(1);
    let mut blocks = Vec::new();
    for chunk in rows.chunks(per_block) {
        let mut bytes = Vec::with_capacity(chunk.len() * record_size);
        for (_, row) in chunk {
            debug_assert_eq!(row.len(), record_size);
            bytes.extend_from_slice(row);
        }
        blocks.push((chunk[0].0, bytes, chunk.len() as u32));
    }
    Section {
        id,
        key_kind,
        record_size: record_size as u32,
        record_count: rows.len() as u64,
        records_per_block: per_block as u32,
        blocks,
    }
}

pub fn dict_section(id: u16, dict: DictBuilder) -> Section {
    let count = dict.len() as u64;
    Section {
        id,
        key_kind: KEY_NONE,
        record_size: 0,
        record_count: count,
        records_per_block: 0,
        blocks: dict.blocks.into_iter().map(|b| (0, b, 0)).collect(),
    }
}

fn index_entry_len(key_kind: u8) -> usize {
    match key_kind {
        KEY_U32 => 20,
        KEY_U64 => 24,
        _ => 16,
    }
}

pub struct Built {
    pub bytes: Vec<u8>,
    pub index_region_len: u64,
    pub build_id: String,
}

pub struct Inputs {
    pub sections: Vec<Section>,
    pub open_data: bool,
    pub created_unix: u32,
}

pub fn write(inputs: Inputs) -> Result<Built> {
    let sections: Vec<Section> = inputs.sections.into_iter().filter(|s| !s.blocks.is_empty()).collect();

    // Compress every block first so that offsets are known.
    let mut compressed: Vec<Vec<Vec<u8>>> = Vec::new();
    for section in &sections {
        let mut list = Vec::new();
        for (_, raw, _) in &section.blocks {
            let mut encoder = DeflateEncoder::new(Vec::new(), Compression::new(9));
            encoder.write_all(raw)?;
            list.push(encoder.finish()?);
        }
        compressed.push(list);
    }

    let index_len: usize = HEADER_LEN
        + sections.len() * DIR_ENTRY_LEN
        + sections.iter().map(|s| s.blocks.len() * index_entry_len(s.key_kind)).sum::<usize>();
    let data_len: usize = compressed.iter().flatten().map(|b| b.len()).sum();
    let file_len = index_len + data_len;

    let mut hasher = Sha256::new();
    for blockdata in compressed.iter().flatten() {
        hasher.update(blockdata);
    }
    let digest = hasher.finalize();

    let mut out = Vec::with_capacity(file_len);
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(&FORMAT.to_le_bytes());
    out.extend_from_slice(&(if inputs.open_data { FLAG_OPEN_DATA } else { 0 }).to_le_bytes());
    out.extend_from_slice(&(sections.len() as u32).to_le_bytes());
    out.extend_from_slice(&(index_len as u64).to_le_bytes());
    out.extend_from_slice(&(file_len as u64).to_le_bytes());
    out.extend_from_slice(&digest[..16]);
    out.extend_from_slice(&inputs.created_unix.to_le_bytes());
    out.extend_from_slice(&[0u8; 12]);
    debug_assert_eq!(out.len(), HEADER_LEN);

    // Directory, then block indexes in section order, then data in the same order.
    let mut block_index_offset = HEADER_LEN + sections.len() * DIR_ENTRY_LEN;
    let mut data_offset = index_len;
    for (section, blocks) in sections.iter().zip(&compressed) {
        let section_data: usize = blocks.iter().map(|b| b.len()).sum();
        out.extend_from_slice(&section.id.to_le_bytes());
        out.push(CODEC_DEFLATE_RAW);
        out.push(section.key_kind);
        out.extend_from_slice(&section.record_size.to_le_bytes());
        out.extend_from_slice(&(data_offset as u64).to_le_bytes());
        out.extend_from_slice(&(section_data as u64).to_le_bytes());
        out.extend_from_slice(&section.record_count.to_le_bytes());
        out.extend_from_slice(&(section.blocks.len() as u32).to_le_bytes());
        out.extend_from_slice(&section.records_per_block.to_le_bytes());
        out.extend_from_slice(&(block_index_offset as u64).to_le_bytes());
        block_index_offset += section.blocks.len() * index_entry_len(section.key_kind);
        data_offset += section_data;
    }
    let mut data_offset = index_len;
    for (section, blocks) in sections.iter().zip(&compressed) {
        for ((first_key, raw, count), comp) in section.blocks.iter().zip(blocks) {
            match section.key_kind {
                KEY_U32 => out.extend_from_slice(&(*first_key as u32).to_le_bytes()),
                KEY_U64 => out.extend_from_slice(&first_key.to_le_bytes()),
                _ => {}
            }
            out.extend_from_slice(&(data_offset as u64).to_le_bytes());
            out.extend_from_slice(&(comp.len() as u32).to_le_bytes());
            if section.key_kind == KEY_NONE {
                out.extend_from_slice(&(raw.len() as u32).to_le_bytes());
            } else {
                out.extend_from_slice(&count.to_le_bytes());
            }
            data_offset += comp.len();
        }
    }
    ensure!(out.len() == index_len, "index region size mismatch");
    for blockdata in compressed.iter().flatten() {
        out.extend_from_slice(blockdata);
    }
    ensure!(out.len() == file_len, "file size mismatch");
    Ok(Built { bytes: out, index_region_len: index_len as u64, build_id: hex(&digest[..16]) })
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

// ---------------------------------------------------------------------------------------------------------------
// Reader (used by `lookup`, `verify` and the tests).

fn u16_at(b: &[u8], o: usize) -> u16 {
    u16::from_le_bytes(b[o..o + 2].try_into().unwrap())
}
fn u32_at(b: &[u8], o: usize) -> u32 {
    u32::from_le_bytes(b[o..o + 4].try_into().unwrap())
}
fn u64_at(b: &[u8], o: usize) -> u64 {
    u64::from_le_bytes(b[o..o + 8].try_into().unwrap())
}

#[derive(Clone, Debug)]
pub struct DirEntry {
    pub id: u16,
    pub records_per_block: u32,
    pub key_kind: u8,
    pub record_size: u32,
    pub record_count: u64,
    pub block_count: u32,
    pub block_index_offset: u64,
}

pub struct Reader<'a> {
    pub bytes: &'a [u8],
    pub flags: u16,
    pub sections: Vec<DirEntry>,
}

pub struct Hit {
    pub ids: [u32; LAYERS],
}

impl<'a> Reader<'a> {
    pub fn open(bytes: &'a [u8]) -> Result<Self> {
        ensure!(bytes.len() >= HEADER_LEN && &bytes[..8] == MAGIC, "not an IPDB file");
        ensure!(u16_at(bytes, 8) == FORMAT, "unsupported IPDB format");
        let count = u32_at(bytes, 12) as usize;
        ensure!(u64_at(bytes, 24) as usize == bytes.len(), "truncated IPDB file");
        let mut sections = Vec::new();
        for i in 0..count {
            let o = HEADER_LEN + i * DIR_ENTRY_LEN;
            sections.push(DirEntry {
                id: u16_at(bytes, o),
                records_per_block: u32_at(bytes, o + 36),
                key_kind: bytes[o + 3],
                record_size: u32_at(bytes, o + 4),
                record_count: u64_at(bytes, o + 24),
                block_count: u32_at(bytes, o + 32),
                block_index_offset: u64_at(bytes, o + 40),
            });
        }
        Ok(Reader { bytes, flags: u16_at(bytes, 10), sections })
    }

    pub fn section(&self, id: u16) -> Option<&DirEntry> {
        self.sections.iter().find(|s| s.id == id)
    }

    pub fn block(&self, section: &DirEntry, n: usize) -> Result<Vec<u8>> {
        let entry = index_entry_len(section.key_kind);
        let o = section.block_index_offset as usize + n * entry;
        let key_len = entry - 16;
        let offset = u64_at(self.bytes, o + key_len) as usize;
        let len = u32_at(self.bytes, o + key_len + 8) as usize;
        let mut raw = Vec::new();
        DeflateDecoder::new(&self.bytes[offset..offset + len]).read_to_end(&mut raw)?;
        Ok(raw)
    }

    pub fn first_key(&self, section: &DirEntry, n: usize) -> u64 {
        let o = section.block_index_offset as usize + n * index_entry_len(section.key_kind);
        if section.key_kind == KEY_U32 { u32_at(self.bytes, o) as u64 } else { u64_at(self.bytes, o) }
    }

    pub fn lookup(&self, family: Family, key: u128) -> Result<Option<Hit>> {
        let id = if family == Family::V4 { SEC_IV4 } else { SEC_IV6 };
        let Some(section) = self.section(id) else { return Ok(None) };
        let key = key as u64;
        // Last block whose first key <= key.
        let (mut lo, mut hi) = (0usize, section.block_count as usize);
        while hi - lo > 1 {
            let mid = (lo + hi) / 2;
            if self.first_key(section, mid) <= key { lo = mid } else { hi = mid }
        }
        let raw = self.block(section, lo)?;
        let size = section.record_size as usize;
        let n = raw.len() / size;
        let key_at = |i: usize| if family == Family::V4 { u32_at(&raw, i * size) as u64 } else { u64_at(&raw, i * size) };
        if n == 0 || key_at(0) > key {
            return Ok(None);
        }
        let (mut lo, mut hi) = (0usize, n);
        while hi - lo > 1 {
            let mid = (lo + hi) / 2;
            if key_at(mid) <= key { lo = mid } else { hi = mid }
        }
        let base = lo * size + if family == Family::V4 { 4 } else { 8 };
        // Records store the four published layers (registry, geo, attributes, route) in that order.
        let mut ids = [0u32; LAYERS];
        for (i, layer) in [REG, GEO, ATTR, ROUTE].into_iter().enumerate() {
            ids[layer] = u32_at(&raw, base + i * 4);
        }
        Ok(Some(Hit { ids }))
    }

    /// Record `index` of a fixed-size section (records are packed records_per_block to a block).
    pub fn record(&self, section_id: u16, index: u32) -> Result<Option<Vec<u8>>> {
        let Some(section) = self.section(section_id) else { return Ok(None) };
        if index as u64 >= section.record_count {
            return Ok(None);
        }
        let per = section.records_per_block as usize;
        let raw = self.block(section, index as usize / per)?;
        let size = section.record_size as usize;
        let o = (index as usize % per) * size;
        Ok(Some(raw[o..o + size].to_vec()))
    }

    pub fn dict(&self, section_id: u16, id: u32) -> Result<Option<serde_json::Value>> {
        if id == 0 {
            return Ok(None);
        }
        let Some(section) = self.section(section_id) else { bail!("missing dictionary section {section_id}") };
        let block_no = (id >> 16) as usize;
        ensure!(block_no >= 1 && block_no <= section.block_count as usize, "dictionary id out of range");
        let raw = self.block(section, block_no - 1)?;
        let offset = (id & 0xffff) as usize;
        let len = u16_at(&raw, offset) as usize;
        let text = std::str::from_utf8(&raw[offset + 2..offset + 2 + len]).context("dictionary entry is not UTF-8")?;
        Ok(Some(serde_json::from_str(text)?))
    }
}
