#![forbid(unsafe_code)]

//! Two-Phase Immutable AI Proposal Boundary (`boundless-ai-narrow-v2`).
//!
//! Security, consistency & memory invariants:
//! 1. When AI is disabled (`ai_url == None`), zero Python process is started or required.
//! 2. Caller identity (`VerifiedContext`) is derived ONLY on the server from the verified
//!    connection or session gate — never from client JSON fields.
//! 3. Write authorization is delegated to a server-side `ScopeAuthorizer` trait:
//!    - Personal single-owner mode uses `SingleOwnerAuthorizer` (no multi-user RBAC;
//!      `scope_page_ids` represents the owner's selected target scope).
//!    - Future team-mode integration MUST supply a DB-backed `ScopeAuthorizer` enforcing
//!      real account permissions and revocation at both propose and apply phases.
//! 4. Phase 1 (`POST /api/ai/propose`): calls the AI sidecar ONCE, validates patches stay
//!    within authorized & requested scope, snapshots `base_pages` + `proposed_pages` bound
//!    to `principal`, stable `workspace_id`, and `base_rev`, subject to strict count/byte
//!    budgets and TTL expiration.
//! 5. Phase 2 (`POST /api/ai/proposals/{id}/apply`): NEVER re-invokes the AI sidecar.
//!    Verifies `principal`, stable `workspace_id`, live `ScopeAuthorizer`, runs exact
//!    3-way block-level merge (preserving deletions, anchor-faithful insertions, and
//!    rejecting ambiguous reorders/conflicts with atomic 409 across all pages), commits
//!    via CAS, and immediately frees heavy page payloads leaving only a tiny TTL receipt.

use crate::store::{now_ms, Store, StoreError};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

pub const PROPOSAL_TTL_MS: i64 = 15 * 60 * 1000;
pub const DEFAULT_MAX_PENDING_COUNT: usize = 64;
pub const DEFAULT_MAX_PENDING_BYTES: usize = 16 * 1024 * 1024;
pub const DEFAULT_MAX_RECEIPTS: usize = 256;
pub const DEFAULT_MAX_RECEIPT_BYTES: usize = 512 * 1024;
pub const MAX_RECEIPT_REPLY_BYTES: usize = 512;

/// Server-derived caller identity (never accepted from untrusted request JSON).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct VerifiedContext {
    pub principal: String,
    pub auth_channel: String,
}

impl VerifiedContext {
    pub fn local_owner() -> Self {
        Self {
            principal: "local-owner".into(),
            auth_channel: "loopback".into(),
        }
    }

    pub fn web_session(cookie_digest: &[u8]) -> Self {
        let prefix = hex::encode(&cookie_digest[..cookie_digest.len().min(8)]);
        Self {
            principal: format!("web-owner:{prefix}"),
            auth_channel: "web-session".into(),
        }
    }
}

/// Server-side authorization hook invoked at BOTH propose and apply phases.
pub trait ScopeAuthorizer: Send + Sync {
    fn authorize_write_scope(
        &self,
        ctx: &VerifiedContext,
        requested_page_ids: &[String],
    ) -> Result<HashSet<String>, StoreError>;
}

/// Personal single-owner authorizer: allows any authenticated owner session to write
/// its selected pages. Does NOT implement multi-user RBAC.
pub struct SingleOwnerAuthorizer;

impl ScopeAuthorizer for SingleOwnerAuthorizer {
    fn authorize_write_scope(
        &self,
        _ctx: &VerifiedContext,
        requested_page_ids: &[String],
    ) -> Result<HashSet<String>, StoreError> {
        Ok(requested_page_ids.iter().cloned().collect())
    }
}

#[derive(Deserialize)]
pub struct AiProposeRequest {
    pub prompt: String,
    pub scope_page_ids: Vec<String>,
    #[serde(default)]
    pub apply: Option<bool>,
    #[serde(default)]
    pub label: Option<String>,
}

#[derive(Deserialize, Default)]
pub struct AiApplyRequest {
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
pub struct ProposalLimits {
    pub max_pending_count: usize,
    pub max_pending_bytes: usize,
    pub max_receipts: usize,
    pub max_receipt_bytes: usize,
    pub ttl_ms: i64,
}

impl Default for ProposalLimits {
    fn default() -> Self {
        Self {
            max_pending_count: DEFAULT_MAX_PENDING_COUNT,
            max_pending_bytes: DEFAULT_MAX_PENDING_BYTES,
            max_receipts: DEFAULT_MAX_RECEIPTS,
            max_receipt_bytes: DEFAULT_MAX_RECEIPT_BYTES,
            ttl_ms: PROPOSAL_TTL_MS,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProposalStoreStats {
    pub pending_count: usize,
    pub pending_bytes: usize,
    pub receipt_count: usize,
    pub receipt_bytes: usize,
}

#[derive(Clone, Debug)]
pub struct PendingProposal {
    pub id: String,
    pub principal: String,
    pub auth_channel: String,
    pub workspace_id: String,
    pub base_rev: i64,
    pub created_ms: i64,
    pub expires_ms: i64,
    pub label: String,
    pub scope_page_ids: Vec<String>,
    pub reply: String,
    pub base_pages: Map<String, Value>,
    pub proposed_pages: Map<String, Value>,
    pub approx_bytes: usize,
}

#[derive(Clone, Debug)]
pub struct AppliedReceipt {
    pub id: String,
    pub principal: String,
    pub applied_rev: i64,
    pub reply_excerpt: String,
    pub patched_pages: Vec<String>,
    pub created_ms: i64,
    pub expires_ms: i64,
    pub approx_bytes: usize,
}

fn truncate_utf8_bytes(s: &str, max_bytes: usize) -> String {
    if s.len() <= max_bytes {
        return s.to_string();
    }
    let mut end = max_bytes;
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    let mut out = s[..end].to_string();
    out.push_str("...");
    out
}

fn build_lightweight_receipt(
    id: String,
    principal: String,
    applied_rev: i64,
    reply: &str,
    patched_pages: Vec<String>,
    now: i64,
    ttl_ms: i64,
) -> AppliedReceipt {
    let reply_excerpt = truncate_utf8_bytes(reply, MAX_RECEIPT_REPLY_BYTES);
    let pages_bytes: usize = patched_pages.iter().map(String::len).sum();
    let approx_bytes = id.len() + principal.len() + reply_excerpt.len() + pages_bytes + 64;
    AppliedReceipt {
        id,
        principal,
        applied_rev,
        reply_excerpt,
        patched_pages,
        created_ms: now,
        expires_ms: now + ttl_ms,
        approx_bytes,
    }
}

struct ProposalState {
    pending: HashMap<String, PendingProposal>,
    pending_bytes: usize,
    receipts: HashMap<String, AppliedReceipt>,
    receipt_bytes: usize,
}

pub struct ProposalStore {
    limits: ProposalLimits,
    state: Mutex<ProposalState>,
    apply_lock: Mutex<()>,
}

impl Default for ProposalStore {
    fn default() -> Self {
        Self::new()
    }
}

impl ProposalStore {
    pub fn new() -> Self {
        Self::with_limits(ProposalLimits::default())
    }

    pub fn with_limits(limits: ProposalLimits) -> Self {
        Self {
            limits,
            state: Mutex::new(ProposalState {
                pending: HashMap::new(),
                pending_bytes: 0,
                receipts: HashMap::new(),
                receipt_bytes: 0,
            }),
            apply_lock: Mutex::new(()),
        }
    }

    pub fn ttl_ms(&self) -> i64 {
        self.limits.ttl_ms
    }

    pub fn stats(&self) -> ProposalStoreStats {
        let st = self.state.lock().unwrap();
        ProposalStoreStats {
            pending_count: st.pending.len(),
            pending_bytes: st.pending_bytes,
            receipt_count: st.receipts.len(),
            receipt_bytes: st.receipt_bytes,
        }
    }

    /// Reclaim all expired pending proposals AND expired receipts.
    pub fn sweep_expired(&self, now: i64) {
        let mut st = self.state.lock().unwrap();
        Self::sweep_locked(&mut st, now);
    }

    fn sweep_locked(st: &mut ProposalState, now: i64) {
        let mut freed_pending = 0usize;
        st.pending.retain(|_, p| {
            if p.expires_ms <= now {
                freed_pending += p.approx_bytes;
                false
            } else {
                true
            }
        });
        st.pending_bytes = st.pending_bytes.saturating_sub(freed_pending);

        let mut freed_receipts = 0usize;
        st.receipts.retain(|_, r| {
            if r.expires_ms <= now {
                freed_receipts += r.approx_bytes;
                false
            } else {
                true
            }
        });
        st.receipt_bytes = st.receipt_bytes.saturating_sub(freed_receipts);
    }

    pub fn insert(&self, proposal: PendingProposal) -> Result<(), StoreError> {
        if proposal.approx_bytes > self.limits.max_pending_bytes {
            return Err(StoreError::TooLarge(
                "AI proposal exceeds pending memory budget".into(),
            ));
        }
        let now = now_ms();
        let mut st = self.state.lock().unwrap();
        Self::sweep_locked(&mut st, now);

        while st.pending.len() >= self.limits.max_pending_count
            || st.pending_bytes + proposal.approx_bytes > self.limits.max_pending_bytes
        {
            let Some(oldest_id) = st
                .pending
                .values()
                .min_by_key(|p| p.created_ms)
                .map(|p| p.id.clone())
            else {
                break;
            };
            if let Some(evicted) = st.pending.remove(&oldest_id) {
                st.pending_bytes = st.pending_bytes.saturating_sub(evicted.approx_bytes);
            }
        }

        st.pending_bytes += proposal.approx_bytes;
        st.pending.insert(proposal.id.clone(), proposal);
        Ok(())
    }

    fn lookup(&self, id: &str, now: i64) -> (Option<PendingProposal>, Option<AppliedReceipt>) {
        let mut st = self.state.lock().unwrap();
        Self::sweep_locked(&mut st, now);
        (st.pending.get(id).cloned(), st.receipts.get(id).cloned())
    }

    /// Promote a committed proposal to a lightweight, byte-bounded receipt and immediately
    /// free its `base_pages` and `proposed_pages` payloads.
    fn mark_applied(&self, id: &str, receipt: AppliedReceipt, now: i64) {
        let mut st = self.state.lock().unwrap();
        if let Some(removed) = st.pending.remove(id) {
            st.pending_bytes = st.pending_bytes.saturating_sub(removed.approx_bytes);
        }
        Self::sweep_locked(&mut st, now);
        if receipt.approx_bytes > self.limits.max_receipt_bytes {
            return;
        }
        while st.receipts.len() >= self.limits.max_receipts
            || st.receipt_bytes + receipt.approx_bytes > self.limits.max_receipt_bytes
        {
            let Some(oldest_id) = st
                .receipts
                .values()
                .min_by_key(|r| r.created_ms)
                .map(|r| r.id.clone())
            else {
                break;
            };
            if let Some(evicted) = st.receipts.remove(&oldest_id) {
                st.receipt_bytes = st.receipt_bytes.saturating_sub(evicted.approx_bytes);
            }
        }
        st.receipt_bytes += receipt.approx_bytes;
        st.receipts.insert(id.to_string(), receipt);
    }
}

fn estimate_proposal_bytes(
    reply: &str,
    base_pages: &Map<String, Value>,
    proposed_pages: &Map<String, Value>,
) -> usize {
    let base_len = serde_json::to_vec(base_pages).map(|v| v.len()).unwrap_or(0);
    let prop_len = serde_json::to_vec(proposed_pages)
        .map(|v| v.len())
        .unwrap_or(0);
    reply.len() + base_len + prop_len + 256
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

pub fn summarize_page_diff(base: &Value, proposed: &Value) -> Value {
    let title_changed = base.get("title") != proposed.get("title");
    let (base_ord, base_map) = blocks_by_id(base);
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
    for id in &base_ord {
        if !prop_map.contains_key(id) {
            removed.push(id.clone());
        }
    }
    let common_base: Vec<&String> = base_ord
        .iter()
        .filter(|id| prop_map.contains_key(*id))
        .collect();
    let common_prop: Vec<&String> = prop_ord
        .iter()
        .filter(|id| base_map.contains_key(*id))
        .collect();
    let order_changed = common_base != common_prop;
    serde_json::json!({
        "title_changed": title_changed,
        "order_changed": order_changed,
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

/// Extract maximal contiguous runs of blocks in `include_ids` from `ord`,
/// anchored to the nearest surviving base blocks on the left and right.
fn extract_anchored_runs<'a>(
    ord: &'a [String],
    surviving_base: &HashSet<&str>,
    include_ids: &HashSet<&str>,
) -> Vec<(Option<&'a str>, Option<&'a str>, Vec<String>)> {
    let mut runs = Vec::new();
    let mut last_surviving: Option<&'a str> = None;
    let mut current_run: Vec<String> = Vec::new();
    let mut run_left: Option<&'a str> = None;

    for id in ord {
        if surviving_base.contains(id.as_str()) {
            if !current_run.is_empty() {
                runs.push((run_left, Some(id.as_str()), std::mem::take(&mut current_run)));
            }
            last_surviving = Some(id.as_str());
        } else if include_ids.contains(id.as_str()) {
            if current_run.is_empty() {
                run_left = last_surviving;
            }
            current_run.push(id.clone());
        }
        // Deleted base blocks are skipped so surviving anchors bind cleanly across deletions.
    }
    if !current_run.is_empty() {
        runs.push((run_left, None, current_run));
    }
    runs
}

/// Merge user-inserted and AI-inserted block ID sequences within the SAME base slot.
///
/// - Shared newly-inserted block IDs (`user ∩ ai`) MUST appear in the exact same relative order
///   on both sides; otherwise returns `None` (`409 block_order` conflict).
/// - When shared IDs are order-compatible, they act as intra-slot anchors partitioning both
///   sequences into sub-intervals so every constraint from both sides is preserved cleanly
///   (e.g. `user=[X], ai=[Y,X] => [Y,X]`, `user=[Y,X], ai=[X] => [Y,X]`, `user=[X,Z], ai=[Y,X] => [Y,X,Z]`).
fn merge_slot_sequences(user_seq: &[String], ai_seq: &[String]) -> Option<Vec<String>> {
    if ai_seq.is_empty() {
        return Some(user_seq.to_vec());
    }
    if user_seq.is_empty() {
        return Some(ai_seq.to_vec());
    }
    let ai_set: HashSet<&str> = ai_seq.iter().map(String::as_str).collect();
    let user_set: HashSet<&str> = user_seq.iter().map(String::as_str).collect();
    let u_common: Vec<&str> = user_seq
        .iter()
        .map(String::as_str)
        .filter(|id| ai_set.contains(id))
        .collect();
    let p_common: Vec<&str> = ai_seq
        .iter()
        .map(String::as_str)
        .filter(|id| user_set.contains(id))
        .collect();
    if u_common != p_common {
        return None;
    }

    let mut out = Vec::with_capacity(user_seq.len() + ai_seq.len() - u_common.len());
    let mut ui = 0usize;
    let mut pi = 0usize;
    for anchor in u_common {
        while ui < user_seq.len() && user_seq[ui] != anchor {
            out.push(user_seq[ui].clone());
            ui += 1;
        }
        while pi < ai_seq.len() && ai_seq[pi] != anchor {
            out.push(ai_seq[pi].clone());
            pi += 1;
        }
        out.push(anchor.to_string());
        ui += 1;
        pi += 1;
    }
    while ui < user_seq.len() {
        out.push(user_seq[ui].clone());
        ui += 1;
    }
    while pi < ai_seq.len() {
        out.push(ai_seq[pi].clone());
        pi += 1;
    }
    Some(out)
}

/// Resolve an anchor pair `(left_surviving, right_surviving)` to an unambiguous insertion slot
/// `0..=skeleton.len()`. Returns `None` if a concurrent reorder separated the left and right anchors.
fn resolve_unambiguous_slot(
    left: Option<&str>,
    right: Option<&str>,
    skel_pos: &HashMap<&str, usize>,
    skel_len: usize,
) -> Option<usize> {
    let left_slot = match left {
        Some(l) => skel_pos.get(l)? + 1,
        None => 0,
    };
    let right_slot = match right {
        Some(r) => *skel_pos.get(r)?,
        None => skel_len,
    };
    if left_slot == right_slot {
        Some(left_slot)
    } else {
        None
    }
}

/// 3-way merge of a page: `(base, current, proposed) -> Ok((merged_page, was_merged)) | Err(PageConflict)`.
///
/// Guarantees:
/// 1. Surviving block set is computed FIRST by block ID — a block deleted by either side
///    is NEVER resurrected by the other side's reorder.
/// 2. Edit-vs-delete or divergent edit-vs-edit on the same block returns `Err(PageConflict)`.
/// 3. Surviving base blocks merge order cleanly when at most one side reordered (or both
///    reordered identically); conflicting reorders return `Err(PageConflict { fields: ["block_order"] })`.
/// 4. Newly inserted blocks from either side are placed using two-sided surviving anchors;
///    if anchors remain adjacent in the merged skeleton, insertions preserve exact relative
///    position and contiguous order; if a concurrent reorder split the anchors apart,
///    returns `Err(PageConflict)` instead of silently moving blocks to the end.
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

    // 2. Step A: Determine surviving block set & content conflicts by block ID
    let (base_ord, base_map) = blocks_by_id(base);
    let (cur_ord, cur_map) = blocks_by_id(current);
    let (prop_ord, prop_map) = blocks_by_id(proposed);

    let mut surviving_content: HashMap<String, Value> = HashMap::new();
    let mut surviving_base: HashSet<&str> = HashSet::new();

    for bid in &base_ord {
        let bv = &base_map[bid];
        let cv = cur_map.get(bid);
        let pv = prop_map.get(bid);
        let user_deleted = cv.is_none();
        let ai_deleted = pv.is_none();
        let user_modified = cv.is_some_and(|v| v != bv);
        let ai_modified = pv.is_some_and(|v| v != bv);

        if (user_deleted && ai_modified)
            || (ai_deleted && user_modified)
            || (user_modified && ai_modified && cv != pv)
        {
            conflict_blocks.push(bid.clone());
            continue;
        }

        if !user_deleted && !ai_deleted {
            let chosen = if ai_modified {
                pv.unwrap().clone()
            } else {
                cv.unwrap().clone()
            };
            surviving_base.insert(bid.as_str());
            surviving_content.insert(bid.clone(), chosen);
        }
    }

    let mut user_only_added: HashSet<&str> = HashSet::new();
    let mut ai_only_added: HashSet<&str> = HashSet::new();
    let mut both_added: HashSet<&str> = HashSet::new();

    for bid in &cur_ord {
        if !base_map.contains_key(bid) {
            if let Some(pv) = prop_map.get(bid) {
                if cur_map.get(bid) != Some(pv) {
                    conflict_blocks.push(bid.clone());
                } else {
                    both_added.insert(bid.as_str());
                    surviving_content.insert(bid.clone(), pv.clone());
                }
            } else {
                user_only_added.insert(bid.as_str());
                surviving_content.insert(bid.clone(), cur_map[bid].clone());
            }
        }
    }
    for bid in &prop_ord {
        if !base_map.contains_key(bid) && !cur_map.contains_key(bid) {
            ai_only_added.insert(bid.as_str());
            surviving_content.insert(bid.clone(), prop_map[bid].clone());
        }
    }

    // 3. Step B: Merge order of surviving base blocks
    let base_seq: Vec<&str> = base_ord
        .iter()
        .map(String::as_str)
        .filter(|id| surviving_base.contains(id))
        .collect();
    let cur_seq: Vec<&str> = cur_ord
        .iter()
        .map(String::as_str)
        .filter(|id| surviving_base.contains(id))
        .collect();
    let prop_seq: Vec<&str> = prop_ord
        .iter()
        .map(String::as_str)
        .filter(|id| surviving_base.contains(id))
        .collect();

    let user_reordered = cur_seq != base_seq;
    let ai_reordered = prop_seq != base_seq;
    if user_reordered && ai_reordered && cur_seq != prop_seq {
        conflict_fields.push("block_order".into());
    }

    if !conflict_blocks.is_empty() || !conflict_fields.is_empty() {
        return Err(PageConflict {
            page_id: pid.to_string(),
            blocks: conflict_blocks,
            fields: conflict_fields,
        });
    }

    let skeleton: Vec<&str> = if ai_reordered { prop_seq } else { cur_seq };
    let skel_pos: HashMap<&str, usize> = skeleton
        .iter()
        .enumerate()
        .map(|(idx, id)| (*id, idx))
        .collect();

    // 4. Step C: Anchor & merge newly inserted runs from BOTH user and AI (including shared IDs)
    let mut user_all_added = user_only_added.clone();
    user_all_added.extend(both_added.iter().copied());
    let mut ai_all_added = ai_only_added.clone();
    ai_all_added.extend(both_added.iter().copied());

    let user_runs = extract_anchored_runs(&cur_ord, &surviving_base, &user_all_added);
    let ai_runs = extract_anchored_runs(&prop_ord, &surviving_base, &ai_all_added);

    let mut user_slot_seqs: Vec<Vec<String>> = vec![Vec::new(); skeleton.len() + 1];
    let mut ai_slot_seqs: Vec<Vec<String>> = vec![Vec::new(); skeleton.len() + 1];
    let mut user_shared_slot: HashMap<String, usize> = HashMap::new();
    let mut order_conflict = false;

    for (left, right, run) in user_runs {
        match resolve_unambiguous_slot(left, right, &skel_pos, skeleton.len()) {
            Some(slot) => {
                for id in &run {
                    if both_added.contains(id.as_str()) {
                        user_shared_slot.insert(id.clone(), slot);
                    }
                }
                user_slot_seqs[slot].extend(run);
            }
            None => {
                order_conflict = true;
            }
        }
    }
    for (left, right, run) in ai_runs {
        match resolve_unambiguous_slot(left, right, &skel_pos, skeleton.len()) {
            Some(slot) => {
                for id in &run {
                    if both_added.contains(id.as_str()) && user_shared_slot.get(id) != Some(&slot) {
                        order_conflict = true;
                    }
                }
                ai_slot_seqs[slot].extend(run);
            }
            None => {
                order_conflict = true;
            }
        }
    }

    let mut slot_runs: Vec<Vec<String>> = Vec::with_capacity(skeleton.len() + 1);
    if !order_conflict {
        for slot in 0..=skeleton.len() {
            match merge_slot_sequences(&user_slot_seqs[slot], &ai_slot_seqs[slot]) {
                Some(merged_slot) => slot_runs.push(merged_slot),
                None => {
                    order_conflict = true;
                    break;
                }
            }
        }
    }

    if order_conflict {
        return Err(PageConflict {
            page_id: pid.to_string(),
            blocks: vec![],
            fields: vec!["block_order".into()],
        });
    }

    // 5. Materialize final ordered blocks
    let mut final_blocks: Vec<Value> = Vec::with_capacity(surviving_content.len());
    for (idx, base_id) in skeleton.iter().enumerate() {
        for added_id in &slot_runs[idx] {
            if let Some(v) = surviving_content.remove(added_id) {
                final_blocks.push(v);
            }
        }
        if let Some(v) = surviving_content.remove(*base_id) {
            final_blocks.push(v);
        }
    }
    for added_id in &slot_runs[skeleton.len()] {
        if let Some(v) = surviving_content.remove(added_id) {
            final_blocks.push(v);
        }
    }

    merged.insert("blocks".into(), Value::Array(final_blocks));
    merged.insert("updated".into(), serde_json::json!(now_ms()));
    Ok((Value::Object(merged), true))
}

/// Phase 1: Invoke the narrow AI sidecar ONCE and persist an immutable pending proposal.
pub async fn handle_ai_propose(
    store: &Store,
    proposals: &ProposalStore,
    authorizer: &dyn ScopeAuthorizer,
    ctx: &VerifiedContext,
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

    // Server-side write authorization check before exposing pages to AI sidecar
    let authorized_ids = authorizer.authorize_write_scope(ctx, &req.scope_page_ids)?;
    let unauthorized: Vec<&String> = req
        .scope_page_ids
        .iter()
        .filter(|pid| !authorized_ids.contains(*pid))
        .collect();
    if !unauthorized.is_empty() {
        return Ok((
            403,
            serde_json::json!({
                "error": "Write permission denied for requested scope",
                "code": "scope_forbidden",
                "denied_pages": unauthorized
            }),
        ));
    }

    let Some((base_rev, _ws_name, scoped_pages)) = store.read_scoped_pages(&req.scope_page_ids)?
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

    // Strict write-scope & schema enforcement: reject ANY patch outside granted scope.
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
    let expires_ms = created_ms + proposals.ttl_ms();
    let workspace_id = store.workspace_id();
    let label = req.label.unwrap_or_else(|| "AI proposal".into());
    let approx_bytes = estimate_proposal_bytes(&proposal.reply, &scoped_pages, &proposal.page_patches);

    let stored = PendingProposal {
        id: proposal_id.clone(),
        principal: ctx.principal.clone(),
        auth_channel: ctx.auth_channel.clone(),
        workspace_id: workspace_id.clone(),
        base_rev,
        created_ms,
        expires_ms,
        label,
        scope_page_ids: req.scope_page_ids.clone(),
        reply: proposal.reply.clone(),
        base_pages: scoped_pages,
        proposed_pages: proposal.page_patches.clone(),
        approx_bytes,
    };
    proposals.insert(stored)?;

    Ok((
        200,
        serde_json::json!({
            "proposal_id": proposal_id,
            "applied": false,
            "principal": ctx.principal,
            "auth_channel": ctx.auth_channel,
            "workspace_id": workspace_id,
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
    authorizer: &dyn ScopeAuthorizer,
    ctx: &VerifiedContext,
    proposal_id: &str,
    req: AiApplyRequest,
) -> Result<(u16, Value), StoreError> {
    let _apply_guard = proposals.apply_lock.lock().unwrap();
    let now = now_ms();

    let (pending_opt, receipt_opt) = proposals.lookup(proposal_id, now);

    // Idempotent repeat confirmation via lightweight receipt (no page payloads retained!)
    if let Some(receipt) = receipt_opt {
        if ctx.principal != receipt.principal {
            return Ok((
                403,
                serde_json::json!({
                    "error": "Proposal principal mismatch",
                    "code": "principal_mismatch"
                }),
            ));
        }
        return Ok((
            200,
            serde_json::json!({
                "applied": true,
                "already_applied": true,
                "proposal_id": receipt.id,
                "rev": receipt.applied_rev,
                "reply": receipt.reply_excerpt,
                "patched_pages": receipt.patched_pages
            }),
        ));
    }

    let Some(prop) = pending_opt else {
        return Ok((
            404,
            serde_json::json!({
                "error": "AI proposal not found or expired",
                "code": "proposal_not_found"
            }),
        ));
    };

    if ctx.principal != prop.principal {
        return Ok((
            403,
            serde_json::json!({
                "error": "Proposal principal mismatch",
                "code": "principal_mismatch"
            }),
        ));
    }

    if now > prop.expires_ms {
        proposals.sweep_expired(now);
        return Ok((
            410,
            serde_json::json!({
                "error": "AI proposal expired; request a fresh proposal",
                "code": "proposal_expired"
            }),
        ));
    }

    let cur_workspace_id = store.workspace_id();
    if cur_workspace_id != prop.workspace_id {
        return Ok((
            409,
            serde_json::json!({
                "error": "Workspace identity changed since proposal was created",
                "code": "workspace_mismatch",
                "proposal_id": prop.id
            }),
        ));
    }

    // Re-check server-side authorization live at commit time (catches revocation between propose & apply)
    let target_ids: Vec<String> = prop.proposed_pages.keys().cloned().collect();
    if !target_ids.is_empty() {
        let live_authorized = authorizer.authorize_write_scope(ctx, &target_ids)?;
        let revoked: Vec<&String> = target_ids
            .iter()
            .filter(|pid| !live_authorized.contains(*pid))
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
        let receipt = build_lightweight_receipt(
            prop.id.clone(),
            prop.principal.clone(),
            cur_rev,
            &prop.reply,
            vec![],
            now,
            proposals.ttl_ms(),
        );
        proposals.mark_applied(proposal_id, receipt, now);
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

    let Some((cur_rev, _ws_name, cur_pages)) = store.read_scoped_pages(&target_ids)? else {
        return Err(StoreError::NotFound("Workspace not initialized".into()));
    };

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

    // Atomic across all target pages: if ANY page conflicts, ZERO pages are committed!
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
    let patched_pages: Vec<String> = final_patches.keys().cloned().collect();

    let receipt = build_lightweight_receipt(
        prop.id.clone(),
        prop.principal.clone(),
        new_rev,
        &prop.reply,
        patched_pages.clone(),
        now,
        proposals.ttl_ms(),
    );
    proposals.mark_applied(proposal_id, receipt, now);

    Ok((
        200,
        serde_json::json!({
            "applied": true,
            "already_applied": false,
            "proposal_id": prop.id,
            "rev": new_rev,
            "merged": any_merged,
            "reply": prop.reply,
            "patched_pages": patched_pages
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
    use crate::store::Limits;
    use std::fs;
    use std::path::PathBuf;

    fn sample_page(pid: &str, title: &str, blocks: Vec<(&str, &str)>) -> Value {
        serde_json::json!({
            "id": pid,
            "title": title,
            "blocks": blocks.into_iter().map(|(id, html)| {
                serde_json::json!({ "id": id, "type": "text", "html": html })
            }).collect::<Vec<_>>()
        })
    }

    fn page_seq(ids: &str) -> Value {
        sample_page(
            "p",
            "t",
            ids.chars().map(|ch| {
                let s = Box::leak(ch.to_string().into_boxed_str());
                (s as &str, s as &str)
            }).collect(),
        )
    }

    fn merged_ids(base: &str, user: &str, ai: &str) -> Result<String, PageConflict> {
        let (out, _) = merge_page_three_way("p", &page_seq(base), &page_seq(user), &page_seq(ai))?;
        Ok(out["blocks"]
            .as_array()
            .unwrap()
            .iter()
            .map(|b| b["id"].as_str().unwrap())
            .collect())
    }

    fn fresh_dir(tag: &str) -> PathBuf {
        let mut r = [0u8; 8];
        rand::rngs::OsRng.fill_bytes(&mut r);
        let d = std::env::temp_dir().join(format!("boundless-ai-{tag}-{}", hex::encode(r)));
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn three_way_merge_preserves_deletions_reorders_and_anchor_insertions() {
        // Core cases from peer review: lossless merge + exact order!
        assert_eq!(merged_ids("ABC", "AC", "CAB").unwrap(), "CA");
        assert_eq!(merged_ids("ABC", "AXBC", "CAB").unwrap(), "CAXB");
        assert_eq!(merged_ids("ABC", "AC", "ABXC").unwrap(), "AXC");

        // Reverse direction (user reorders, AI inserts or deletes)
        assert_eq!(merged_ids("ABC", "CAB", "AXBC").unwrap(), "CAXB");
        assert_eq!(merged_ids("ABC", "CAB", "AC").unwrap(), "CA");

        // Contiguous multi-block insertions preserve exact internal order
        assert_eq!(merged_ids("ABC", "AXYBC", "CAB").unwrap(), "CAXYB");
        assert_eq!(merged_ids("ABC", "CAB", "AXYBC").unwrap(), "CAXYB");

        // Pure reorder shows up in diff summary
        let diff = summarize_page_diff(&page_seq("ABC"), &page_seq("CAB"));
        assert_eq!(diff["order_changed"], true);
        let diff_same = summarize_page_diff(&page_seq("ABC"), &page_seq("ABC"));
        assert_eq!(diff_same["order_changed"], false);
    }

    #[test]
    fn three_way_merge_rejects_ambiguous_reorder_and_delete_vs_edit() {
        // Conflicting reorders -> 409 block_order
        let err = merged_ids("ABC", "CBA", "CAB").unwrap_err();
        assert_eq!(err.fields, vec!["block_order"]);

        // Reorder splits insertion anchors (B and C no longer adjacent) -> 409 block_order
        let err_split = merged_ids("ABC", "ABXC", "CAB").unwrap_err();
        assert_eq!(err_split.fields, vec!["block_order"]);

        // Delete vs edit on same block -> 409 block conflict
        let base = sample_page("p", "t", vec![("A", "a"), ("B", "b"), ("C", "c")]);
        let user_deleted_b = sample_page("p", "t", vec![("A", "a"), ("C", "c")]);
        let ai_edited_b = sample_page("p", "t", vec![("A", "a"), ("B", "b-ai"), ("C", "c")]);
        let err_del_edit =
            merge_page_three_way("p", &base, &user_deleted_b, &ai_edited_b).unwrap_err();
        assert_eq!(err_del_edit.blocks, vec!["B"]);

        // Reverse: user edited B, AI deleted B -> 409 block conflict
        let user_edited_b = sample_page("p", "t", vec![("A", "a"), ("B", "b-user"), ("C", "c")]);
        let ai_deleted_b = sample_page("p", "t", vec![("A", "a"), ("C", "c")]);
        let err_edit_del =
            merge_page_three_way("p", &base, &user_edited_b, &ai_deleted_b).unwrap_err();
        assert_eq!(err_edit_del.blocks, vec!["B"]);
    }

    #[test]
    fn three_way_merge_preserves_parallel_edits_on_different_blocks() {
        let base = sample_page("p1", "Doc", vec![("b1", "orig 1"), ("b2", "orig 2")]);
        let current = sample_page(
            "p1",
            "Doc",
            vec![("b1", "orig 1"), ("b2", "user edited 2"), ("b3", "user added 3")],
        );
        let proposed = sample_page(
            "p1",
            "Doc",
            vec![("b1", "ai edited 1"), ("b2", "orig 2"), ("b4", "ai appended 4")],
        );

        let (merged, was_merged) = merge_page_three_way("p1", &base, &current, &proposed).unwrap();
        assert!(was_merged);
        let blocks = merged["blocks"].as_array().unwrap();
        assert_eq!(blocks.len(), 4);
        assert_eq!(blocks[0]["id"], "b1");
        assert_eq!(blocks[0]["html"], "ai edited 1");
        assert_eq!(blocks[1]["id"], "b2");
        assert_eq!(blocks[1]["html"], "user edited 2");
        assert_eq!(blocks[2]["id"], "b3");
        assert_eq!(blocks[2]["html"], "user added 3");
        assert_eq!(blocks[3]["id"], "b4");
        assert_eq!(blocks[3]["html"], "ai appended 4");
    }

    #[test]
    fn cross_page_proposal_is_atomic_and_survives_reopen() {
        let dir = fresh_dir("atomic");
        let limits = Limits {
            max_document: 64 << 20,
            max_file: 0,
        };
        let store = Store::open(dir.clone(), limits.clone()).unwrap();
        let init = serde_json::json!({
            "base": 0,
            "doc": {
                "schema": 1, "name": "WS", "home": "p1", "favorites": [],
                "pages": {
                    "p1": sample_page("p1", "Page 1", vec![("a1", "orig-p1")]),
                    "p2": sample_page("p2", "Page 2", vec![("b1", "orig-p2")]),
                },
                "dbs": {}
            }
        });
        assert_eq!(store.commit_raw_request(init.to_string().as_bytes()).unwrap(), 1);

        let proposals = ProposalStore::new();
        let ctx = VerifiedContext::local_owner();
        let mut base_pages = Map::new();
        base_pages.insert("p1".into(), sample_page("p1", "Page 1", vec![("a1", "orig-p1")]));
        base_pages.insert("p2".into(), sample_page("p2", "Page 2", vec![("b1", "orig-p2")]));
        let mut proposed_pages = Map::new();
        proposed_pages.insert("p1".into(), sample_page("p1", "Page 1", vec![("a1", "ai-p1")]));
        proposed_pages.insert("p2".into(), sample_page("p2", "Page 2", vec![("b1", "ai-p2")]));

        let now = now_ms();
        proposals
            .insert(PendingProposal {
                id: "prop_xpage".into(),
                principal: ctx.principal.clone(),
                auth_channel: ctx.auth_channel.clone(),
                workspace_id: store.workspace_id(),
                base_rev: 1,
                created_ms: now,
                expires_ms: now + 60_000,
                label: "xpage".into(),
                scope_page_ids: vec!["p1".into(), "p2".into()],
                reply: "update both".into(),
                base_pages,
                proposed_pages,
                approx_bytes: 512,
            })
            .unwrap();

        // User concurrently modifies p2's b1 -> p1 is clean, p2 conflicts!
        let user_delta = serde_json::json!({
            "pages": { "p2": sample_page("p2", "Page 2", vec![("b1", "user-p2")]) }
        });
        assert_eq!(
            store
                .commit_delta_json(1, &user_delta.to_string(), "user", None)
                .unwrap(),
            2
        );

        let (code, body) = handle_ai_apply(
            &store,
            &proposals,
            &SingleOwnerAuthorizer,
            &ctx,
            "prop_xpage",
            AiApplyRequest::default(),
        )
        .unwrap();
        assert_eq!(code, 409);
        assert_eq!(body["code"], "block_conflict");

        // Close and reopen store: NEITHER p1 nor p2 was mutated by the rejected proposal!
        drop(store);
        let reopened = Store::open(dir.clone(), limits).unwrap();
        assert_eq!(reopened.current_rev().unwrap(), 2);
        let head: Value = serde_json::from_slice(&reopened.read_head_bytes().unwrap()).unwrap();
        assert_eq!(head["doc"]["pages"]["p1"]["blocks"][0]["html"], "orig-p1");
        assert_eq!(head["doc"]["pages"]["p2"]["blocks"][0]["html"], "user-p2");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn proposal_store_enforces_byte_budget_frees_payload_on_apply_and_reclaims_expired() {
        let dir = fresh_dir("memcap");
        let limits = Limits {
            max_document: 64 << 20,
            max_file: 0,
        };
        let store = Store::open(dir.clone(), limits).unwrap();
        let big_text = "x".repeat(4000);
        let p_base = sample_page("p1", "Big", vec![("b1", &big_text)]);
        let p_ai = sample_page("p1", "Big", vec![("b1", "shrunk")]);
        let init = serde_json::json!({
            "base": 0,
            "doc": { "schema": 1, "name": "WS", "home": "p1", "favorites": [], "pages": { "p1": p_base }, "dbs": {} }
        });
        store.commit_raw_request(init.to_string().as_bytes()).unwrap();

        // Tight byte budget: allows ~1 large proposal (5 KiB), rejects oversized (>10 KiB)
        let proposals = ProposalStore::with_limits(ProposalLimits {
            max_pending_count: 8,
            max_pending_bytes: 10_000,
            max_receipts: 8,
            max_receipt_bytes: 2_048,
            ttl_ms: 5_000,
        });
        let ctx = VerifiedContext::local_owner();
        let now = now_ms();

        // Oversized proposal (>10_000 bytes) rejected with 413 TooLarge
        let mut huge_map = Map::new();
        huge_map.insert("p1".into(), sample_page("p1", "Huge", vec![("b1", &"z".repeat(12_000))]));
        let too_big = PendingProposal {
            id: "prop_huge".into(),
            principal: ctx.principal.clone(),
            auth_channel: ctx.auth_channel.clone(),
            workspace_id: store.workspace_id(),
            base_rev: 1,
            created_ms: now,
            expires_ms: now + 5_000,
            label: "huge".into(),
            scope_page_ids: vec!["p1".into()],
            reply: "huge".into(),
            base_pages: huge_map.clone(),
            proposed_pages: huge_map,
            approx_bytes: 24_000,
        };
        assert!(matches!(proposals.insert(too_big), Err(StoreError::TooLarge(_))));

        // Insert two 6 KiB proposals: second evicts first so pending_bytes <= 10_000
        let make_prop = |id: &str, created: i64| {
            let mut bm = Map::new();
            bm.insert("p1".into(), p_base.clone());
            let mut pm = Map::new();
            pm.insert("p1".into(), p_ai.clone());
            PendingProposal {
                id: id.into(),
                principal: ctx.principal.clone(),
                auth_channel: ctx.auth_channel.clone(),
                workspace_id: store.workspace_id(),
                base_rev: 1,
                created_ms: created,
                expires_ms: created + 5_000,
                label: id.into(),
                scope_page_ids: vec!["p1".into()],
                reply: "ok".into(),
                base_pages: bm,
                proposed_pages: pm,
                approx_bytes: 6_000,
            }
        };
        proposals.insert(make_prop("prop_1", now)).unwrap();
        assert_eq!(proposals.stats().pending_count, 1);
        proposals.insert(make_prop("prop_2", now + 1)).unwrap();
        assert_eq!(proposals.stats().pending_count, 1);
        assert!(proposals.stats().pending_bytes <= 10_000);

        // Apply prop_2: heavy payload immediately freed (pending_bytes == 0!), tiny receipt stored
        let (c1, b1) = handle_ai_apply(
            &store,
            &proposals,
            &SingleOwnerAuthorizer,
            &ctx,
            "prop_2",
            AiApplyRequest::default(),
        )
        .unwrap();
        assert_eq!(c1, 200);
        assert_eq!(b1["applied"], true);
        assert_eq!(b1["already_applied"], false);
        let stats_after_apply = proposals.stats();
        assert_eq!(stats_after_apply.pending_count, 0);
        assert_eq!(stats_after_apply.pending_bytes, 0);
        assert_eq!(stats_after_apply.receipt_count, 1);
        assert!(stats_after_apply.receipt_bytes > 0 && stats_after_apply.receipt_bytes <= 2_048);

        // Multiple repeat confirmations succeed idempotently from lightweight receipt
        for _ in 0..3 {
            let (c2, b2) = handle_ai_apply(
                &store,
                &proposals,
                &SingleOwnerAuthorizer,
                &ctx,
                "prop_2",
                AiApplyRequest::default(),
            )
            .unwrap();
            assert_eq!(c2, 200);
            assert_eq!(b2["already_applied"], true);
            assert_eq!(b2["rev"], b1["rev"]);
        }

        // After TTL passes, sweep_expired reclaims lightweight receipt as well (0 retained!)
        proposals.sweep_expired(now + 20_000);
        assert_eq!(
            proposals.stats(),
            ProposalStoreStats {
                pending_count: 0,
                pending_bytes: 0,
                receipt_count: 0,
                receipt_bytes: 0,
            }
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn receipt_store_caps_long_reply_and_enforces_receipt_byte_budget() {
        let dir = fresh_dir("rcptcap");
        let store = Store::open(
            dir.clone(),
            Limits {
                max_document: 64 << 20,
                max_file: 0,
            },
        )
        .unwrap();
        let p_base = sample_page("p1", "Title", vec![("b1", "orig")]);
        let init = serde_json::json!({
            "base": 0,
            "doc": { "schema": 1, "name": "WS", "home": "p1", "favorites": [], "pages": { "p1": p_base }, "dbs": {} }
        });
        store.commit_raw_request(init.to_string().as_bytes()).unwrap();

        let proposals = ProposalStore::with_limits(ProposalLimits {
            max_pending_count: 8,
            max_pending_bytes: 1_000_000,
            max_receipts: 16,
            max_receipt_bytes: 1_200, // fits at most 1~2 truncated receipts (~600B each)
            ttl_ms: 60_000,
        });
        let ctx = VerifiedContext::local_owner();
        let huge_reply = "长回复内容".repeat(20_000); // ~300 KB UTF-8 reply
        assert!(huge_reply.len() > 200_000);

        for idx in 0..4 {
            let now = now_ms() + idx;
            let pid = format!("prop_long_{idx}");
            let mut bm = Map::new();
            bm.insert("p1".into(), sample_page("p1", "Title", vec![("b1", &format!("v{idx}"))]));
            let mut pm = Map::new();
            pm.insert("p1".into(), sample_page("p1", "Title", vec![("b1", &format!("v{}", idx + 1))]));
            // Sync store base before each apply
            if idx == 0 {
                let d = serde_json::json!({ "pages": { "p1": bm["p1"].clone() } });
                store.commit_delta_json(1, &d.to_string(), "prep", None).unwrap();
            }
            proposals
                .insert(PendingProposal {
                    id: pid.clone(),
                    principal: ctx.principal.clone(),
                    auth_channel: ctx.auth_channel.clone(),
                    workspace_id: store.workspace_id(),
                    base_rev: store.current_rev().unwrap(),
                    created_ms: now,
                    expires_ms: now + 60_000,
                    label: pid.clone(),
                    scope_page_ids: vec!["p1".into()],
                    reply: huge_reply.clone(),
                    base_pages: bm,
                    proposed_pages: pm,
                    approx_bytes: huge_reply.len() + 512,
                })
                .unwrap();
            let (code, body) = handle_ai_apply(
                &store,
                &proposals,
                &SingleOwnerAuthorizer,
                &ctx,
                &pid,
                AiApplyRequest::default(),
            )
            .unwrap();
            assert_eq!(code, 200);
            assert_eq!(body["applied"], true);
            // Receipt bytes MUST stay bounded well below huge_reply and within max_receipt_bytes!
            let st = proposals.stats();
            assert_eq!(st.pending_bytes, 0);
            assert!(st.receipt_bytes <= 1_200, "receipt_bytes exceeded budget: {}", st.receipt_bytes);
            assert!(st.receipt_count <= 2);
        }

        // Latest receipt still supports idempotent repeat confirm with truncated excerpt
        let (c_rep, b_rep) = handle_ai_apply(
            &store,
            &proposals,
            &SingleOwnerAuthorizer,
            &ctx,
            "prop_long_3",
            AiApplyRequest::default(),
        )
        .unwrap();
        assert_eq!(c_rep, 200);
        assert_eq!(b_rep["already_applied"], true);
        assert!(b_rep["reply"].as_str().unwrap().len() <= MAX_RECEIPT_REPLY_BYTES + 3);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn server_side_authorizer_revocation_and_principal_isolation() {
        struct StatefulAuthorizer {
            allowed: Mutex<HashMap<String, HashSet<String>>>,
        }
        impl ScopeAuthorizer for StatefulAuthorizer {
            fn authorize_write_scope(
                &self,
                ctx: &VerifiedContext,
                requested_page_ids: &[String],
            ) -> Result<HashSet<String>, StoreError> {
                let guard = self.allowed.lock().unwrap();
                let user_set = guard.get(&ctx.principal);
                Ok(requested_page_ids
                    .iter()
                    .filter(|p| user_set.is_some_and(|s| s.contains(*p)))
                    .cloned()
                    .collect())
            }
        }

        let dir = fresh_dir("authz");
        let store = Store::open(
            dir.clone(),
            Limits {
                max_document: 64 << 20,
                max_file: 0,
            },
        )
        .unwrap();
        let p_base = sample_page("p1", "Title", vec![("b1", "orig")]);
        let p_ai = sample_page("p1", "Title", vec![("b1", "ai")]);
        let init = serde_json::json!({
            "base": 0,
            "doc": { "schema": 1, "name": "WS", "home": "p1", "favorites": [], "pages": { "p1": p_base }, "dbs": {} }
        });
        store.commit_raw_request(init.to_string().as_bytes()).unwrap();

        let mut map = HashMap::new();
        map.insert("user:alice".into(), HashSet::from(["p1".to_string()]));
        let authz = StatefulAuthorizer {
            allowed: Mutex::new(map),
        };
        let alice = VerifiedContext {
            principal: "user:alice".into(),
            auth_channel: "team-session".into(),
        };
        let bob = VerifiedContext {
            principal: "user:bob".into(),
            auth_channel: "team-session".into(),
        };

        let proposals = ProposalStore::new();
        let mut bm = Map::new();
        bm.insert("p1".into(), p_base);
        let mut pm = Map::new();
        pm.insert("p1".into(), p_ai);
        let now = now_ms();
        proposals
            .insert(PendingProposal {
                id: "prop_auth".into(),
                principal: alice.principal.clone(),
                auth_channel: alice.auth_channel.clone(),
                workspace_id: store.workspace_id(),
                base_rev: 1,
                created_ms: now,
                expires_ms: now + 60_000,
                label: "auth".into(),
                scope_page_ids: vec!["p1".into()],
                reply: "ok".into(),
                base_pages: bm,
                proposed_pages: pm,
                approx_bytes: 512,
            })
            .unwrap();

        // Cross-account approval (bob attempting to confirm alice's proposal) -> 403
        let (c_bob, b_bob) = handle_ai_apply(
            &store,
            &proposals,
            &authz,
            &bob,
            "prop_auth",
            AiApplyRequest::default(),
        )
        .unwrap();
        assert_eq!(c_bob, 403);
        assert_eq!(b_bob["code"], "principal_mismatch");

        // Server-side revocation between propose and apply -> 403 scope_revoked
        authz.allowed.lock().unwrap().get_mut("user:alice").unwrap().clear();
        let (c_rev, b_rev) = handle_ai_apply(
            &store,
            &proposals,
            &authz,
            &alice,
            "prop_auth",
            AiApplyRequest::default(),
        )
        .unwrap();
        assert_eq!(c_rev, 403);
        assert_eq!(b_rev["code"], "scope_revoked");
        assert_eq!(store.current_rev().unwrap(), 1);
        let _ = fs::remove_dir_all(&dir);
    }
}
