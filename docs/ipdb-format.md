# IPDB v2 file format

The IP database is a single file per version, stored in the private R2 bucket `isup-ipdb` at `ipdb/v/{version}/ipdb.bin` and announced by `ipdb/manifest.json`.

- Writer: `pipeline/src/format.rs`.
- Readers: `worker/ipdb-format.mjs` in the Worker, and `Reader` in `format.rs` for the CLI and tests.
- Both readers are checked against the same fixture, `test/fixtures/ipdb-mini.{bin,expect.json}`.

All integers are little-endian.

## Layout

```
[ index region: header · section directory · block indexes ]   ← read once, by one range request
[ data region: deflate-raw blocks, section by section ]          ← read one block at a time
```

Every data block decompresses to at most 32 KiB (the build's `--block` setting; the reader takes sizes from the block index, so the format does not fix the value). Workers decompress blocks with `DecompressionStream('deflate-raw')`.

### Header (64 bytes)

| Offset | Type | Field |
|---|---|---|
| 0 | u8[8] | magic `ISUPIPDB` |
| 8 | u16 | format = 2 |
| 10 | u16 | flags; bit 0 = open-data build (contains CC BY-SA sources) |
| 12 | u32 | section count |
| 16 | u64 | index region length (from byte 0) |
| 24 | u64 | file length |
| 32 | u8[16] | build id: first 16 bytes of SHA-256 over the data region |
| 48 | u32 | created, Unix seconds |
| 52 | u8[12] | reserved, zero |

### Section directory (48 bytes per section, right after the header)

| Offset | Type | Field |
|---|---|---|
| 0 | u16 | section id |
| 2 | u8 | codec: 1 = deflate-raw |
| 3 | u8 | key kind: 0 none (dictionary), 1 u32, 2 u64 |
| 4 | u32 | record size in bytes (0 for dictionaries) |
| 8 | u64 | data offset |
| 16 | u64 | data length |
| 24 | u64 | record count (entries, for dictionaries) |
| 32 | u32 | block count |
| 36 | u32 | records per block (0 for dictionaries) |
| 40 | u64 | offset of this section's block index |

### Block index entries

| Key kind | Entry |
|---|---|
| u32 | `first_key u32 · offset u64 · compressed_len u32 · record_count u32` (20 bytes) |
| u64 | `first_key u64 · offset u64 · compressed_len u32 · record_count u32` (24 bytes) |
| none | `offset u64 · compressed_len u32 · raw_len u32` (16 bytes) |

## Sections

| Id | Name | Contents |
|---|---|---|
| 1 | IV4 | IPv4 intervals, 20-byte records: `start u32 · reg u32 · geo u32 · attr u32 · route u32` |
| 2 | IV6 | IPv6 intervals, 24-byte records: `start_hi u64 · reg u32 · geo u32 · attr u32 · route u32` |
| 7 | DREG | registry dictionary |
| 8 | DGEO | geolocation dictionary (omitted while empty) |
| 9 | DATTR | network-attribute dictionary |

Reserved for later phases (docs/ip-intelligence-plan.zh-CN.md):

| Id | Name | Contents |
|---|---|---|
| 3, 4 | R4, R6 | nested route prefixes |
| 5 | ORIG | origin sets |
| 6 | UPS | upstream sets |
| 10 | ASN | ASN table |

A reader must ignore sections it does not know.

### Interval sections

- Records are sorted by `start` and cover the key space without gaps. A record's range ends where the next record starts. Places with no data carry id 0, and route `0xFFFFFFFF`.
- **IPv4** keys are the address.
- **IPv6** keys are the upper 64 bits of the address, so IPv6 data has /64 granularity. A claim narrower than /64 is widened to its /64.
- **Lookup**: find the last block whose first key ≤ key, then the last record in that block whose start ≤ key.
- When building, each layer takes, at each point, the claim with the highest priority; among equal priorities, the narrowest claim (the most specific registry object) wins.

### Dictionaries

- Each entry is `len u16 · UTF-8 JSON`. Entries never span blocks.
- Id = `(block_no + 1) << 16 | byte offset in block`, so id 0 means "none". A lookup decodes only the entries it hits.

### Values (P0)

| Dictionary | Shape |
|---|---|
| DREG, RIR delegation | `{"rir","cc","status","date","range","opaqueId"}` from the delegated-extended files |
| DREG, IANA special-purpose ranges | `{"special","rfc","globallyReachable"}`. These take priority over RIR data |
| DATTR | `{"cloud":{"provider","region","services"}}` from the providers' published ranges |

## Manifest

`ipdb/manifest.json` is written after the version's file, so readers only ever see complete versions.

```json
{"format":2,"current":"20261127T0217Z","versions":{"20261127T0217Z":{
  "key":"ipdb/v/20261127T0217Z/ipdb.bin","bytes":13437326,"indexRegionLen":57808,"buildId":"…","createdUnix":1795775988,
  "openData":true,"counts":{"v4Intervals":280461,"v6Intervals":392664,"registryEntries":658795,"attributeEntries":1027},
  "sources":[{"name":"delegated-arin","license":"ARIN statistics, public","sha256":"…"}]}}}
```

Retention (`pipeline/manifest.mjs`): the 14 newest versions plus the newest version of each of the last 6 months, within a 7 GB budget. The newest version is always kept.
