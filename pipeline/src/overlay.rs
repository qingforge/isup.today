//! Flattens overlapping claims into non-overlapping, gap-free intervals.
//!
//! Each layer picks, at every point, the claim with the highest priority and, among equal priorities, the
//! narrowest range (the most specific object). The result covers the whole key space from 0, with layer value 0
//! (or `NONE_ROUTE` for the route layer) where nothing applies, and adjacent identical intervals merged.

use std::cmp::Reverse;
use std::collections::BTreeSet;

pub const LAYERS: usize = 4;
pub const REG: usize = 0;
pub const GEO: usize = 1;
pub const ATTR: usize = 2;
pub const ROUTE: usize = 3;
pub const NONE_ROUTE: u32 = u32::MAX;

#[derive(Clone, Copy, Debug)]
pub struct Claim {
    pub start: u128,
    pub end: u128,
    pub layer: usize,
    pub priority: u8,
    pub value: u32,
}

/// One output interval: it starts at `start` and runs until the next interval's start.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Interval {
    pub start: u128,
    pub ids: [u32; LAYERS],
}

fn empty_ids() -> [u32; LAYERS] {
    let mut ids = [0; LAYERS];
    ids[ROUTE] = NONE_ROUTE;
    ids
}

pub fn flatten(claims: &[Claim]) -> Vec<Interval> {
    // Events: (position, is_open, claim index). Closes sort before opens at the same position.
    let mut events: Vec<(u128, bool, usize)> = Vec::with_capacity(claims.len() * 2);
    for (index, claim) in claims.iter().enumerate() {
        assert!(claim.start <= claim.end, "claim with start after end");
        events.push((claim.start, true, index));
        events.push((claim.end + 1, false, index));
    }
    events.sort_unstable();

    let mut active: Vec<BTreeSet<(Reverse<u8>, u128, usize)>> = (0..LAYERS).map(|_| BTreeSet::new()).collect();
    let current = |active: &Vec<BTreeSet<(Reverse<u8>, u128, usize)>>| {
        let mut ids = empty_ids();
        for (layer, set) in active.iter().enumerate() {
            if let Some(&(_, _, index)) = set.iter().next() {
                ids[layer] = claims[index].value;
            }
        }
        ids
    };

    let mut out = vec![Interval { start: 0, ids: empty_ids() }];
    let mut i = 0;
    while i < events.len() {
        let position = events[i].0;
        while i < events.len() && events[i].0 == position {
            let (_, open, index) = events[i];
            let claim = &claims[index];
            let key = (Reverse(claim.priority), claim.end - claim.start, index);
            if open {
                active[claim.layer].insert(key);
            } else {
                active[claim.layer].remove(&key);
            }
            i += 1;
        }
        let ids = current(&active);
        let last = out.last_mut().unwrap();
        if last.start == position {
            last.ids = ids;
        } else if last.ids != ids {
            out.push(Interval { start: position, ids });
        }
    }
    // A change at position 0 can leave two equal leading intervals after the in-place update above.
    out.dedup_by(|b, a| a.ids == b.ids);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn claim(start: u128, end: u128, layer: usize, priority: u8, value: u32) -> Claim {
        Claim { start, end, layer, priority, value }
    }

    #[test]
    fn most_specific_then_priority() {
        let claims = [
            claim(0, 99, REG, 1, 1),
            claim(10, 19, REG, 1, 2),
            claim(15, 30, REG, 2, 3),
            claim(50, 59, ATTR, 1, 7),
        ];
        let out = flatten(&claims);
        let starts: Vec<(u128, u32, u32)> = out.iter().map(|i| (i.start, i.ids[REG], i.ids[ATTR])).collect();
        assert_eq!(starts, vec![(0, 1, 0), (10, 2, 0), (15, 3, 0), (31, 1, 0), (50, 1, 7), (60, 1, 0), (100, 0, 0)]);
        assert!(out.iter().all(|i| i.ids[ROUTE] == NONE_ROUTE));
    }

    #[test]
    fn merges_equal_neighbours() {
        let out = flatten(&[claim(0, 9, REG, 1, 5), claim(10, 19, REG, 1, 5)]);
        assert_eq!(out.len(), 2);
        assert_eq!(out[1].start, 20);
    }
}
