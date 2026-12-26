#![forbid(unsafe_code)]

use boundless_core::ai_boundary::{merge_page_three_way, summarize_page_diff};
use serde_json::{json, Value};

fn page_of(ids: &str) -> Value {
    json!({
        "id": "p",
        "title": "t",
        "blocks": ids.chars().map(|ch| {
            json!({ "id": ch.to_string(), "html": ch.to_string(), "type": "text" })
        }).collect::<Vec<_>>()
    })
}

fn merge_ids(base: &str, user: &str, ai: &str) -> Result<String, Vec<String>> {
    match merge_page_three_way("p", &page_of(base), &page_of(user), &page_of(ai)) {
        Ok((out, _)) => Ok(out["blocks"]
            .as_array()
            .unwrap()
            .iter()
            .map(|b| b["id"].as_str().unwrap())
            .collect()),
        Err(c) => {
            let mut tags = c.blocks;
            tags.extend(c.fields);
            Err(tags)
        }
    }
}

#[test]
fn lossless_merge_preserves_deletions_reorders_and_anchor_positions() {
    // Reviewer's 3 core scenarios MUST succeed losslessly with exact order:
    assert_eq!(merge_ids("ABC", "AC", "CAB").unwrap(), "CA");
    assert_eq!(merge_ids("ABC", "AXBC", "CAB").unwrap(), "CAXB");
    assert_eq!(merge_ids("ABC", "AC", "ABXC").unwrap(), "AXC");

    // Reverse reorder direction (user reorders, AI deletes or inserts):
    assert_eq!(merge_ids("ABC", "CAB", "AC").unwrap(), "CA");
    assert_eq!(merge_ids("ABC", "CAB", "AXBC").unwrap(), "CAXB");

    // Consecutive multi-block insertions keep contiguous relative order:
    assert_eq!(merge_ids("ABC", "AXYBC", "CAB").unwrap(), "CAXYB");
    assert_eq!(merge_ids("ABC", "CAB", "AXYBC").unwrap(), "CAXYB");
    assert_eq!(merge_ids("ABC", "AC", "ABXYC").unwrap(), "AXYC");

    // Shared newly-inserted block IDs preserve compatible intra-slot order constraints:
    assert_eq!(merge_ids("AB", "AXB", "AYXB").unwrap(), "AYXB");
    assert_eq!(merge_ids("AB", "AYXB", "AXB").unwrap(), "AYXB");
    assert_eq!(merge_ids("AB", "AXZB", "AYXB").unwrap(), "AYXZB");
    assert_eq!(merge_ids("AB", "AXYB", "AXZYB").unwrap(), "AXZYB");
}

#[test]
fn ambiguous_reorder_and_conflicting_reorder_reject_with_block_order() {
    assert_eq!(merge_ids("ABC", "CBA", "CAB").unwrap_err(), vec!["block_order"]);
    // Moving C away from B splits the (B, C) anchor pair around X -> must reject cleanly
    assert_eq!(merge_ids("ABC", "ABXC", "CAB").unwrap_err(), vec!["block_order"]);
    // Moving C before A splits the (start, A) anchor pair around X -> must reject cleanly
    assert_eq!(merge_ids("ABC", "XABC", "CAB").unwrap_err(), vec!["block_order"]);
    // Opposite order of shared newly-inserted blocks inside same slot -> 409 block_order
    assert_eq!(merge_ids("AB", "AXYB", "AYXB").unwrap_err(), vec!["block_order"]);
    // Shared newly-inserted block placed into different base slots -> 409 block_order
    assert_eq!(merge_ids("ABC", "AXBC", "ABXC").unwrap_err(), vec!["block_order"]);
}

#[test]
fn pure_reorder_is_reported_in_diff_summary() {
    let d = summarize_page_diff(&page_of("ABC"), &page_of("CAB"));
    assert_eq!(d["order_changed"], true);
    assert_eq!(d["modified_blocks"], json!([]));
    assert_eq!(d["added_blocks"], json!([]));
    assert_eq!(d["removed_blocks"], json!([]));
}
