//! Builder for the isup.today IP database. See docs/ipdb-format.md and docs/ip-intelligence-plan.zh-CN.md.

pub mod addr;
pub mod format;
pub mod overlay;
pub mod sources;

use addr::Family;
use anyhow::Result;
use format::{DictBuilder, Inputs, Reader, SEC_DATTR, SEC_DGEO, SEC_DREG};
use overlay::{Claim, ATTR, NONE_ROUTE, REG, ROUTE};
use serde_json::{json, Value};
use sources::RawClaim;

/// Claims grouped by the layer they feed.
#[derive(Default)]
pub struct Claims {
    pub registry: Vec<RawClaim>,
    pub attributes: Vec<RawClaim>,
}

pub struct Assembled {
    pub inputs: Inputs,
    pub reg_entries: usize,
    pub attr_entries: usize,
}

pub fn assemble(claims: Claims, open_data: bool, created_unix: u32, block: usize) -> Result<Assembled> {
    let mut reg = DictBuilder::new(block);
    let geo = DictBuilder::new(block);
    let mut attr = DictBuilder::new(block);
    let mut v4 = Vec::new();
    let mut v6 = Vec::new();
    for (layer, list, dict) in [(REG, claims.registry, &mut reg), (ATTR, claims.attributes, &mut attr)] {
        for raw in list {
            let value = dict.intern(&raw.value.to_string())?;
            let claim = Claim { start: raw.keys.start, end: raw.keys.end, layer, priority: raw.priority, value };
            match raw.keys.family {
                Family::V4 => v4.push(claim),
                Family::V6 => v6.push(claim),
            }
        }
    }
    let (reg_entries, attr_entries) = (reg.len(), attr.len());
    Ok(Assembled {
        inputs: Inputs {
            v4: overlay::flatten(&v4),
            v6: overlay::flatten(&v6),
            reg,
            geo,
            attr,
            open_data,
            created_unix,
            block,
        },
        reg_entries,
        attr_entries,
    })
}

/// The lookup result shape shared with the Worker (`worker/ipdb-format.mjs`) and the fixture expectations.
pub fn lookup_json(reader: &Reader, ip: &str) -> Result<Value> {
    let Some((family, key)) = addr::ip_key(ip) else { anyhow::bail!("not an IP address: {ip}") };
    let Some(hit) = reader.lookup(family, key)? else {
        return Ok(json!({"ip": ip, "registry": null, "geo": null, "network": null, "route": null}));
    };
    Ok(json!({
        "ip": ip,
        "registry": reader.dict(SEC_DREG, hit.ids[REG])?,
        "geo": reader.dict(SEC_DGEO, hit.ids[overlay::GEO])?,
        "network": reader.dict(SEC_DATTR, hit.ids[ATTR])?,
        "route": if hit.ids[ROUTE] == NONE_ROUTE { Value::Null } else { json!(hit.ids[ROUTE]) },
    }))
}

/// Reads a dotted path such as "network.cloud.provider" from a lookup result.
pub fn path<'a>(value: &'a Value, dotted: &str) -> &'a Value {
    dotted.split('.').fold(value, |v, key| &v[key])
}
