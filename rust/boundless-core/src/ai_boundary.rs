#![forbid(unsafe_code)]

//! Two-Phase Immutable AI Proposal Boundary (`boundless-ai-narrow-v2`).
//!
//! Security & consistency invariants:
//! 1. When AI is disabled (`ai_url == None`), zero Python process is started or required.
//! 2. Phase 1 (`POST /api/ai/propose`): Core projects ONLY the caller-authorized `scope_page_ids`,
//!    calls the AI sidecar ONCE, validates all returned page patches stay strictly inside scope,
//!    snapshots the exact base pages + immutable patches + actor + workspace + base_rev under a
//!    random `proposal_id`, and returns a preview without writing to SQLite.
//! 3. Phase 2 (`POST /api/ai/proposals/{id}/apply`): Core NEVER re-invokes the AI model. It loads
//!    the exact immutable proposal, enforces single-use idempotency, re-verifies actor & live scope
//!    (403 if revoked), runs 3-way block-level conflict detection (409 on same-block conflict;
//!    clean merge on concurrent edits to different blocks), and commits atomically via CAS.

use crate::store::{now_ms, Store, StoreError};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

pub const PROPOSAL_TTL_MS: i64 = 15 * 60 * 1000;
const MAX_STORED_PROPOSALS: usize = 256;

#[derive(Deserialize)]
pub struct AiProposeRequest {
    pub prompt: String,
    pub scope_page_ids: Vec<String>,
    #[serde(default)]
    pub actor: Option<String>,
    #[serde(default)]
    pub apply: Option<bool>,
    #[serde(default)]
    pub label: Option<String>,
}

#[derive(Deserialize, Default)]
pub struct AiApplyRequest {
    #[serde(default)]
    pub actor: Option<String>,
    #[serde(default)]
    pub current_scope_page_ids: Option<Vec<String>>,
    #[serde(default)]
    pub label: Option<String>,
}

#[derive(Serialize)]
struct NarrowSidecarPayload {
    protocol: &'static str,
    base_rev: i64,
    prompt: String,
    scoped_pages: Map<String, Value>,
}

#[derive(Deserialize, Serialize)]
pub struct SidecarProposal {
    pub reply: String,
    #[serde(default)]
    pub page_patches: Map<String, Value>,
}

#[derive(Clone, Debug)]
pub struct StoredProposal {
    pub id: String,
    pub actor: String,
    pub workspace_name: String,
    pub base_rev: i64,
    pub created_ms: i64,
    pub expires_ms: i64,
    pub label: String,
    pub scope_page_ids: Vec<String>,
    pub reply: String,
    pub base_pages: Map<String, Value>,
    pub proposed_pages: Map<String, Value>,
    pub applied_rev: Option<i64>,
}

pub struct ProposalStore {
    entries: Mutex<HashMap<String, StoredProposal>>,
    apply_lock: Mutex<()>,
}

impl Default for ProposalStore {
    fn default() -> Self {
        Self::new()
    }
}

impl ProposalStore {
    pub fn new() -> Self {
        Self {
            entries: Mutex::new(HashMap::new()),
            apply_lock: Mutex::new(()),
        }
    }

    pub fn insert(&self, proposal: StoredProposal) {
        let now = now_ms();
        let mut map = self.entries.lock().unwrap();
        map.retain(|_, p| p.expires_ms > now || p.applied_rev.is_some());
        if map.len() >= MAX_STORED_PROPOSALS {
            if let Some(oldest_id) = map
                .values()
                .min_by_key(|p| p.created_ms)
                .map(|p| p.id.clone())
            {
                map.remove(&oldest_id);
            }
        }
        map.insert(proposal.id.clone(), proposal);
    }

    pub fn get(&self, id: &str) -> Option<StoredProposal> {
        self.entries.lock().unwrap().get(id).cloned()
    }

    fn set_applied_rev(&self, id: &str, rev: i64) {
        if let Some(entry) = self.entries.lock().unwrap().get_mut(id) {
            entry.applied_rev = Some(rev);
        }
    }
}

fn validate_page_patch(pid: &str, page: &Value) -> Result<(), StoreError> {
    let Some(obj) = page.as_object() else {
        return Err(StoreError::Unprocessable(format!(
            "AI proposal patch for '{pid}' must be a page object"
        )));
    };
    if obj.get("id").and_then(Value::as_str) != Some(pid) {
        return Err(StoreError::Unprocessable(format!(
            "AI proposal patch page id mismatch for '{pid}'"
        )));
    }
    if !obj.get("title").is_some_and(Value::is_string) {
        return Err(StoreError::Unprocessable(format!(
            "AI proposal patch for '{pid}' missing string title"
        )));
    }
    let Some(blocks) = obj.get("blocks").and_then(Value::as_array) else {
        return Err(StoreError::Unprocessable(format!(
            "AI proposal patch for '{pid}' missing blocks array"
        )));
    };
    let mut seen_ids = HashSet::with_capacity(blocks.len());
    for blk in blocks {
        let Some(bo) = blk.as_object() else {
            return Err(StoreError::Unprocessable(format!(
                "AI proposal block in '{pid}' must be an object"
            )));
        };
        let Some(bid) = bo.get("id").and_then(Value::as_str) else {
            return Err(StoreError::Unprocessable(format!(
                "AI proposal block in '{pid}' missing string id"
            )));
        };
        if !bo.get("type").is_some_and(Value::is_string) {
            return Err(StoreError::Unprocessable(format!(
                "AI proposal block '{bid}' in '{pid}' missing string type"
            )));
        }
        if !seen_ids.insert(bid) {
            return Err(StoreError::Unprocessable(format!(
                "AI proposal duplicate block id '{bid}' in '{pid}'"
            )));
        }
    }
    Ok(())
}

fn blocks_by_id(page: &Value) -> (Vec<String>, HashMap<String, Value>) {
    let mut order = Vec::new();
    let mut map = HashMap::new();
    if let Some(arr) = page.get("blocks").and_then(Value::as_array) {
        for b in arr {
            if let Some(id) = b.get("id").and_then(Value::as_str) {
                order.push(id.to_string());
                map.insert(id.to_string(), b.clone());
            }
        }
    }
    (order, map)
}

fn summarize_page_diff(base: &Value, proposed: &Value) -> Value {
    let title_changed = base.get("title") != proposed.get("title");
    let (_, base_map) = blocks_by_id(base);
    let (prop_ord, prop_map) = blocks_by_id(proposed);
    let mut modified = Vec::new();
    let mut added = Vec::new();
    let mut removed = Vec::new();
    for id in &prop_ord {
        match base_map.get(id) {
            None => added.push(id.clone()),
            Some(bv) if prop_map.get(id) != Some(bv) => modified.push(id.clone()),
            _ => {}
        }
    }
    for id in base_map.keys() {
        if !prop_map.contains_key(id) {
            removed.push(id.clone());
        }
    }
    serde_json::json!({
        "title_changed": title_changed,
        "modified_blocks": modified,
        "added_blocks": added,
        "removed_blocks": removed
    })
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PageConflict {
    pub page_id: String,
    pub blocks: Vec<String>,
    pub fields: Vec<String>,
}

/// 3-way merge of a page: `(base, current, proposed) -> Ok((merged_page, was_merged)) | Err(PageConflict)`.
///
/// - If `current == base`, applies `proposed` directly (`was_merged = false`).
/// - If concurrent edits touched DIFFERENT blocks or fields, cleanly merges both (`was_merged = true`).
/// - If concurrent edits touched the SAME block or title/field differently, returns `Err(PageConflict)`.
pub fn merge_page_three_way(
    pid: &str,
    base: &Value,
    current: &Value,
    proposed: &Value,
) -> Result<(Value, bool), PageConflict> {
    if current == base {
        return Ok((proposed.clone(), false));
    }

    let mut conflict_blocks: Vec<String> = Vec::new();
    let mut conflict_fields: Vec<String> = Vec::new();

    let Some(base_obj) = base.as_object() else {
        return Err(PageConflict {
            page_id: pid.to_string(),
            blocks: vec![],
            fields: vec!["page".into()],
        });
    };
    let Some(cur_obj) = current.as_object() else {
        return Err(PageConflict {
            page_id: pid.to_string(),
            blocks: vec![],
            fields: vec!["page".into()],
        });
    };
    let Some(prop_obj) = proposed.as_object() else {
        return Err(PageConflict {
            page_id: pid.to_string(),
            blocks: vec![],
            fields: vec!["page".into()],
        });
    };

    let mut merged = cur_obj.clone();

    // 1. Merge top-level page fields (including title, excluding id/blocks/updated)
    let mut all_keys: HashSet<&str> = HashSet::new();
    for k in base_obj.keys().chain(cur_obj.keys()).chain(prop_obj.keys()) {
        if k != "id" && k != "blocks" && k != "updated" {
            all_keys.insert(k.as_str());
        }
    }
    let mut sorted_keys: Vec<&str> = all_keys.into_iter().collect();
    sorted_keys.sort_unstable();
    for k in sorted_keys {
        let bv = base_obj.get(k);
        let cv = cur_obj.get(k);
        let pv = prop_obj.get(k);
        let ai_changed = pv != bv;
        let cur_changed = cv != bv;
        if ai_changed && cur_changed && pv != cv {
            conflict_fields.push(k.to_string());
        } else if ai_changed {
            match pv {
                Some(v) => {
                    merged.insert(k.to_string(), v.clone());
                }
                None => {
                    merged.remove(k);
                }
            }
        }
    }

    // 2. 3-way block-level merge keyed by block id
    let (base_ord, base_map) = blocks_by_id(base);
    let (cur_ord, cur_map) = blocks_by_id(current);
    let (prop_ord, prop_map) = blocks_by_id(proposed);

    let mut ai_deleted: HashSet<String> = HashSet::new();
    let mut ai_modified: HashMap<String, Value> = HashMap::new();
    let mut ai_added: Vec<String> = Vec::new();

    for bid in &base_ord {
        let bv = &base_map[bid];
        let cv = cur_map.get(bid);
        let pv = prop_map.get(bid);
        let ai_changed = pv != Some(bv);
        let cur_changed = cv != Some(bv);
        if ai_changed && cur_changed && pv != cv {
            conflict_blocks.push(bid.clone());
        } else if ai_changed {
            match pv {
                Some(v) => {
                    ai_modified.insert(bid.clone(), v.clone());
                }
                None => {
                    ai_deleted.insert(bid.clone());
                }
            }
        }
    }

    for bid in &prop_ord {
        if !base_map.contains_key(bid) {
            if let Some(cv) = cur_map.get(bid) {
                if Some(cv) != prop_map.get(bid) {
                    conflict_blocks.push(bid.clone());
                }
            } else {
                ai_added.push(bid.clone());
            }
        }
    }

    // Check conflicting reorder of surviving common base blocks
    let common_base: HashSet<&str> = base_ord
        .iter()
        .filter(|id| cur_map.contains_key(*id) && prop_map.contains_key(*id))
        .map(String::as_str)
        .collect();
    let base_seq: Vec<&str> = base_ord
        .iter()
        .map(String::as_str)
        .filter(|id| common_base.contains(id))
        .collect();
    let cur_seq: Vec<&str> = cur_ord
        .iter()
        .map(String::as_str)
        .filter(|id| common_base.contains(id))
        .collect();
    let prop_seq: Vec<&str> = prop_ord
        .iter()
        .map(String::as_str)
        .filter(|id| common_base.contains(id))
        .collect();
    let ai_reordered = prop_seq != base_seq;
    let cur_reordered = cur_seq != base_seq;
    if ai_reordered && cur_reordered && prop_seq != cur_seq {
        conflict_fields.push("block_order".into());
    }

    if !conflict_blocks.is_empty() || !conflict_fields.is_empty() {
        return Err(PageConflict {
            page_id: pid.to_string(),
            blocks: conflict_blocks,
            fields: conflict_fields,
        });
    }

    // Build merged block order starting from current (preserving user's new/edited blocks)
    // or from proposed order if only AI reordered existing blocks.
    let mut merged_ids: Vec<String> = Vec::with_capacity(cur_ord.len() + ai_added.len());
    let mut merged_blocks: HashMap<String, Value> = HashMap::new();

    if ai_reordered && !cur_reordered {
        // Keep AI's order for base blocks, then insert user-added blocks at their anchor.
        for bid in &prop_ord {
            if let Some(v) = ai_modified.get(bid) {
                merged_ids.push(bid.clone());
                merged_blocks.insert(bid.clone(), v.clone());
            } else if let Some(v) = cur_map.get(bid) {
                merged_ids.push(bid.clone());
                merged_blocks.insert(bid.clone(), v.clone());
            } else if let Some(v) = prop_map.get(bid) {
                merged_ids.push(bid.clone());
                merged_blocks.insert(bid.clone(), v.clone());
            }
        }
        for bid in &cur_ord {
            if !merged_blocks.contains_key(bid) && !ai_deleted.contains(bid) {
                if let Some(v) = cur_map.get(bid) {
                    merged_ids.push(bid.clone());
                    merged_blocks.insert(bid.clone(), v.clone());
                }
            }
        }
    } else {
        for bid in &cur_ord {
            if ai_deleted.contains(bid) {
                continue;
            }
            let val = ai_modified
                .get(bid)
                .or_else(|| cur_map.get(bid))
                .cloned()
                .unwrap();
            merged_ids.push(bid.clone());
            merged_blocks.insert(bid.clone(), val);
        }
        // Splice newly added AI blocks near their preceding neighbor in `prop_ord`
        for bid in &ai_added {
            let Some(val) = prop_map.get(bid) else {
                continue;
            };
            let prop_idx = prop_ord.iter().position(|x| x == bid).unwrap_or(0);
            let mut insert_at = merged_ids.len();
            for prev in prop_ord[..prop_idx].iter().rev() {
                if let Some(pos) = merged_ids.iter().position(|x| x == prev) {
                    insert_at = pos + 1;
                    break;
                }
            }
            if prop_idx == 0 {
                insert_at = 0;
            }
            merged_ids.insert(insert_at, bid.clone());
            merged_blocks.insert(bid.clone(), val.clone());
        }
    }

    let final_blocks: Vec<Value> = merged_ids
        .into_iter()
        .filter_map(|id| merged_blocks.remove(&id))
        .collect();
    merged.insert("blocks".into(), Value::Array(final_blocks));
    merged.insert("updated".into(), serde_json::json!(now_ms()));
    Ok((Value::Object(merged), true))
}

/// Phase 1: Invoke the narrow AI sidecar ONCE and persist an immutable proposal for preview.
pub async fn handle_ai_propose(
    store: &Store,
    proposals: &ProposalStore,
    ai_url: Option<&str>,
    req: AiProposeRequest,
) -> Result<(u16, Value), StoreError> {
    let Some(endpoint) = ai_url else {
        return Ok((
            503,
            serde_json::json!({
                "error": "AI 服务未启用（当前运行于纯 Rust 独立核心模式）",
                "code": "ai_disabled"
            }),
        ));
    };

    if req.apply == Some(true) {
        return Err(StoreError::BadRequest(
            "Two-phase approval required: preview via POST /api/ai/propose, then confirm via POST /api/ai/proposals/{id}/apply".into(),
        ));
    }

    if req.scope_page_ids.is_empty() || req.scope_page_ids.len() > 20 {
        return Err(StoreError::BadRequest(
            "scope_page_ids must contain 1..=20 page IDs".into(),
        ));
    }

    let Some((base_rev, workspace_name, scoped_pages)) =
        store.read_scoped_pages(&req.scope_page_ids)?
    else {
        return Err(StoreError::NotFound("Workspace not initialized".into()));
    };
    if scoped_pages.is_empty() {
        return Err(StoreError::NotFound("No scoped pages found".into()));
    }
    let allowed: HashSet<String> = scoped_pages.keys().cloned().collect();

    let payload = NarrowSidecarPayload {
        protocol: "boundless-ai-narrow-v2",
        base_rev,
        prompt: req.prompt,
        scoped_pages: scoped_pages.clone(),
    };

    let proposal = post_to_sidecar(endpoint, &payload).await?;

    // Strict write-scope & schema enforcement: reject ANY patch referencing an out-of-scope page.
    let mut diff_map = Map::new();
    for (target_pid, patch_val) in &proposal.page_patches {
        if !allowed.contains(target_pid) {
            return Err(StoreError::Unprocessable(format!(
                "AI proposal rejected: out-of-scope page '{target_pid}'"
            )));
        }
        validate_page_patch(target_pid, patch_val)?;
        if let Some(base_page) = scoped_pages.get(target_pid) {
            diff_map.insert(target_pid.clone(), summarize_page_diff(base_page, patch_val));
        }
    }

    let mut id_bytes = [0u8; 16];
    rand::rngs::OsRng.fill_bytes(&mut id_bytes);
    let proposal_id = format!("prop_{}", hex::encode(id_bytes));
    let created_ms = now_ms();
    let expires_ms = created_ms + PROPOSAL_TTL_MS;
    let actor = req.actor.unwrap_or_else(|| "owner".into());
    let label = req.label.unwrap_or_else(|| "AI proposal".into());

    let stored = StoredProposal {
        id: proposal_id.clone(),
        actor: actor.clone(),
        workspace_name: workspace_name.clone(),
        base_rev,
        created_ms,
        expires_ms,
        label,
        scope_page_ids: req.scope_page_ids.clone(),
        reply: proposal.reply.clone(),
        base_pages: scoped_pages,
        proposed_pages: proposal.page_patches.clone(),
        applied_rev: None,
    };
    proposals.insert(stored);

    Ok((
        200,
        serde_json::json!({
            "proposal_id": proposal_id,
            "applied": false,
            "actor": actor,
            "workspace": workspace_name,
            "base_rev": base_rev,
            "expires_at": expires_ms,
            "reply": proposal.reply,
            "scope_page_ids": req.scope_page_ids,
            "page_patches": proposal.page_patches,
            "diff": diff_map
        }),
    ))
}

/// Phase 2: Execute an immutable stored proposal WITHOUT re-invoking the AI sidecar.
pub fn handle_ai_apply(
    store: &Store,
    proposals: &ProposalStore,
    proposal_id: &str,
    req: AiApplyRequest,
) -> Result<(u16, Value), StoreError> {
    let _apply_guard = proposals.apply_lock.lock().unwrap();

    let Some(prop) = proposals.get(proposal_id) else {
        return Ok((
            404,
            serde_json::json!({
                "error": "AI proposal not found or expired",
                "code": "proposal_not_found"
            }),
        ));
    };

    let caller_actor = req.actor.as_deref().unwrap_or("owner");
    if caller_actor != prop.actor {
        return Ok((
            403,
            serde_json::json!({
                "error": "Proposal actor mismatch",
                "code": "actor_mismatch"
            }),
        ));
    }

    // Idempotent repeat confirmation: never apply twice, never self-conflict.
    if let Some(applied_rev) = prop.applied_rev {
        return Ok((
            200,
            serde_json::json!({
                "applied": true,
                "already_applied": true,
                "proposal_id": prop.id,
                "rev": applied_rev,
                "reply": prop.reply,
                "patched_pages": prop.proposed_pages.keys().collect::<Vec<_>>()
            }),
        ));
    }

    if now_ms() > prop.expires_ms {
        return Ok((
            410,
            serde_json::json!({
                "error": "AI proposal expired; request a fresh proposal",
                "code": "proposal_expired"
            }),
        ));
    }

    // Re-check live caller write scope before committing (supports revocation between propose & apply).
    if let Some(ref live_scope) = req.current_scope_page_ids {
        let live_set: HashSet<&str> = live_scope.iter().map(String::as_str).collect();
        let revoked: Vec<&String> = prop
            .proposed_pages
            .keys()
            .filter(|pid| !live_set.contains(pid.as_str()))
            .collect();
        if !revoked.is_empty() {
            return Ok((
                403,
                serde_json::json!({
                    "error": "Write permission revoked for one or more target pages",
                    "code": "scope_revoked",
                    "revoked_pages": revoked
                }),
            ));
        }
    }

    if prop.proposed_pages.is_empty() {
        let cur_rev = store.current_rev()?;
        proposals.set_applied_rev(proposal_id, cur_rev);
        return Ok((
            200,
            serde_json::json!({
                "applied": true,
                "already_applied": false,
                "proposal_id": prop.id,
                "rev": cur_rev,
                "merged": false,
                "reply": prop.reply,
                "patched_pages": []
            }),
        ));
    }

    let target_ids: Vec<String> = prop.proposed_pages.keys().cloned().collect();
    let Some((cur_rev, cur_workspace, cur_pages)) = store.read_scoped_pages(&target_ids)? else {
        return Err(StoreError::NotFound("Workspace not initialized".into()));
    };

    if cur_workspace != prop.workspace_name {
        return Ok((
            409,
            serde_json::json!({
                "error": "Workspace identity changed since proposal was created",
                "code": "workspace_mismatch",
                "proposal_id": prop.id
            }),
        ));
    }

    let mut final_patches = Map::new();
    let mut conflicts: Vec<PageConflict> = Vec::new();
    let mut any_merged = false;

    for (pid, proposed_page) in &prop.proposed_pages {
        let Some(base_page) = prop.base_pages.get(pid) else {
            return Err(StoreError::Internal(format!(
                "Missing base snapshot for '{pid}'"
            )));
        };
        let Some(current_page) = cur_pages.get(pid) else {
            conflicts.push(PageConflict {
                page_id: pid.clone(),
                blocks: vec![],
                fields: vec!["page_deleted".into()],
            });
            continue;
        };
        match merge_page_three_way(pid, base_page, current_page, proposed_page) {
            Ok((merged_page, was_merged)) => {
                if was_merged {
                    any_merged = true;
                }
                final_patches.insert(pid.clone(), merged_page);
            }
            Err(conflict) => conflicts.push(conflict),
        }
    }

    if !conflicts.is_empty() {
        return Ok((
            409,
            serde_json::json!({
                "error": "Concurrent edit conflict on target page",
                "code": "block_conflict",
                "proposal_id": prop.id,
                "base_rev": prop.base_rev,
                "current_rev": cur_rev,
                "conflicts": conflicts
            }),
        ));
    }

    let delta_str = serde_json::to_string(&serde_json::json!({ "pages": final_patches }))
        .map_err(|e| StoreError::Internal(e.to_string()))?;
    let label = req.label.as_deref().unwrap_or(&prop.label);
    let new_rev = store.commit_delta_json(cur_rev, &delta_str, label, None)?;
    proposals.set_applied_rev(proposal_id, new_rev);

    Ok((
        200,
        serde_json::json!({
            "applied": true,
            "already_applied": false,
            "proposal_id": prop.id,
            "rev": new_rev,
            "merged": any_merged,
            "reply": prop.reply,
            "patched_pages": final_patches.keys().collect::<Vec<_>>()
        }),
    ))
}

async fn post_to_sidecar(
    endpoint: &str,
    payload: &NarrowSidecarPayload,
) -> Result<SidecarProposal, StoreError> {
    let stripped = endpoint
        .strip_prefix("http://")
        .ok_or_else(|| StoreError::BadRequest("AI sidecar must be localhost http://".into()))?;
    let (host_port, path) = match stripped.find('/') {
        Some(idx) => (&stripped[..idx], &stripped[idx..]),
        None => (stripped, "/propose"),
    };
    if !host_port.starts_with("127.0.0.1:") && !host_port.starts_with("localhost:") {
        return Err(StoreError::BadRequest(
            "AI sidecar must bind to loopback (127.0.0.1/localhost)".into(),
        ));
    }
    let body = serde_json::to_vec(payload).map_err(|e| StoreError::Internal(e.to_string()))?;
    let mut stream = TcpStream::connect(host_port)
        .await
        .map_err(|e| StoreError::Internal(format!("AI sidecar unreachable: {e}")))?;
    let req_head = format!(
        "POST {path} HTTP/1.1\r\nHost: {host_port}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream
        .write_all(req_head.as_bytes())
        .await
        .map_err(|e| StoreError::Internal(e.to_string()))?;
    stream
        .write_all(&body)
        .await
        .map_err(|e| StoreError::Internal(e.to_string()))?;

    let mut raw = Vec::new();
    stream
        .read_to_end(&mut raw)
        .await
        .map_err(|e| StoreError::Internal(e.to_string()))?;
    let sep = raw
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or_else(|| StoreError::Internal("Malformed AI sidecar HTTP response".into()))?;
    let header_str = std::str::from_utf8(&raw[..sep]).unwrap_or("");
    if !header_str.starts_with("HTTP/1.1 200") && !header_str.starts_with("HTTP/1.0 200") {
        return Err(StoreError::Internal(format!(
            "AI sidecar returned non-200 status: {}",
            header_str.lines().next().unwrap_or("")
        )));
    }
    serde_json::from_slice(&raw[sep + 4..])
        .map_err(|e| StoreError::Internal(format!("Invalid AI sidecar proposal JSON: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_page(title: &str, blocks: Vec<(&str, &str)>) -> Value {
        serde_json::json!({
            "id": "p1",
            "title": title,
            "blocks": blocks.into_iter().map(|(id, html)| {
                serde_json::json!({ "id": id, "type": "text", "html": html })
            }).collect::<Vec<_>>()
        })
    }

    #[test]
    fn three_way_merge_preserves_parallel_edits_on_different_blocks() {
        let base = sample_page("Doc", vec![("b1", "orig 1"), ("b2", "orig 2")]);
        let current = sample_page("Doc", vec![("b1", "orig 1"), ("b2", "user edited 2"), ("b3", "user added 3")]);
        let proposed = sample_page("Doc", vec![("b1", "ai edited 1"), ("b2", "orig 2"), ("b4", "ai appended 4")]);

        let (merged, was_merged) = merge_page_three_way("p1", &base, &current, &proposed).unwrap();
        assert!(was_merged);
        let blocks = merged["blocks"].as_array().unwrap();
        assert_eq!(blocks.len(), 4);
        assert_eq!(blocks[0]["id"], "b1");
        assert_eq!(blocks[0]["html"], "ai edited 1");
        assert_eq!(blocks[1]["id"], "b2");
        assert_eq!(blocks[1]["html"], "user edited 2");
        assert_eq!(blocks[2]["id"], "b4");
        assert_eq!(blocks[2]["html"], "ai appended 4");
        assert_eq!(blocks[3]["id"], "b3");
        assert_eq!(blocks[3]["html"], "user added 3");
    }

    #[test]
    fn three_way_merge_rejects_same_block_and_title_conflicts() {
        let base = sample_page("Doc", vec![("b1", "orig 1"), ("b2", "orig 2")]);
        let current = sample_page("User Title", vec![("b1", "user edit 1"), ("b2", "orig 2")]);
        let proposed = sample_page("AI Title", vec![("b1", "ai edit 1"), ("b2", "orig 2")]);

        let err = merge_page_three_way("p1", &base, &current, &proposed).unwrap_err();
        assert_eq!(err.page_id, "p1");
        assert_eq!(err.blocks, vec!["b1"]);
        assert_eq!(err.fields, vec!["title"]);
    }
}
