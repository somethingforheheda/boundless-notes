#![forbid(unsafe_code)]

//! Narrow Core <-> Optional Python AI Sidecar Boundary (`boundless-ai-narrow-v1`).
//!
//! Security & decoupling invariants:
//! 1. When AI is disabled (`ai_url == None`), zero Python process is started or required.
//! 2. When AI is enabled (`--ai-url http://127.0.0.1:<port>/propose`), the AI sidecar NEVER
//!    receives direct SQLite/filesystem access or the whole workspace. Core projects ONLY the
//!    caller-scoped `scope_page_ids`, forwards a narrow JSON request, rejects any returned patch
//!    touching out-of-scope pages (`422`), and performs the final optimistic CAS commit itself.

use crate::store::{Store, StoreError};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashSet;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

#[derive(Deserialize)]
pub struct AiProposeRequest {
    pub prompt: String,
    pub scope_page_ids: Vec<String>,
    #[serde(default)]
    pub apply: bool,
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

pub async fn handle_ai_propose(
    store: &Store,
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

    if req.scope_page_ids.is_empty() || req.scope_page_ids.len() > 20 {
        return Err(StoreError::BadRequest(
            "scope_page_ids must contain 1..=20 page IDs".into(),
        ));
    }

    let Some((base_rev, scoped_pages)) = store.read_scoped_pages(&req.scope_page_ids) else {
        return Err(StoreError::NotFound("Workspace not initialized".into()));
    };
    if scoped_pages.is_empty() {
        return Err(StoreError::NotFound("No scoped pages found".into()));
    }
    let allowed: HashSet<String> = scoped_pages.keys().cloned().collect();

    let payload = NarrowSidecarPayload {
        protocol: "boundless-ai-narrow-v1",
        base_rev,
        prompt: req.prompt,
        scoped_pages,
    };

    let proposal = post_to_sidecar(endpoint, &payload).await?;

    // Strict write-scope enforcement: reject ANY patch referencing a page outside granted scope.
    for target_pid in proposal.page_patches.keys() {
        if !allowed.contains(target_pid) {
            return Err(StoreError::Unprocessable(format!(
                "AI proposal rejected: out-of-scope page '{target_pid}'"
            )));
        }
    }

    if !req.apply || proposal.page_patches.is_empty() {
        return Ok((
            200,
            serde_json::json!({
                "applied": false,
                "base_rev": base_rev,
                "reply": proposal.reply,
                "page_patches": proposal.page_patches
            }),
        ));
    }

    let delta_str = serde_json::to_string(&serde_json::json!({ "pages": proposal.page_patches }))
        .map_err(|e| StoreError::Internal(e.to_string()))?;
    let label = req.label.as_deref().unwrap_or("AI proposal");
    let new_rev = store.commit_delta_json(base_rev, &delta_str, label, None)?;
    Ok((
        200,
        serde_json::json!({
            "applied": true,
            "rev": new_rev,
            "reply": proposal.reply,
            "patched_pages": proposal.page_patches.keys().collect::<Vec<_>>()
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
