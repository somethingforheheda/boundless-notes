#![forbid(unsafe_code)]

//! Reusable Axum HTTP router and embeddable server launcher shared by both
//! the standalone CLI (`boundless-core`) and future desktop shells (e.g. Tauri 2.0).

use crate::access::{extract_cookie_digest, AccessGate, AuthReply};
use crate::ai_boundary::{
    handle_ai_apply, handle_ai_propose, AiApplyRequest, AiProposeRequest, ProposalStore,
    ScopeAuthorizer, SingleOwnerAuthorizer, VerifiedContext,
};
use crate::store::{now_ms, Limits, Store, StoreError, PART_BYTES};
use crate::tools;
use axum::body::Body;
use axum::extract::{DefaultBodyLimit, Path as AxPath, Request, State};
use axum::http::{header, HeaderMap, HeaderName, HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::Response;
use axum::routing::{get, post};
use axum::Router;
use boundless_formula::builtins::RuntimeContext;
use boundless_formula::eval::{eval_source, MapResolver};
use boundless_formula::value::Value as FValue;
use bytes::Bytes;
use flate2::write::GzEncoder;
use flate2::Compression;
use futures_util::StreamExt;
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::Write;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
use tokio::sync::oneshot;
use tokio_util::io::ReaderStream;

const CSP: &str = "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; \
script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; \
media-src 'self' blob: https:; frame-src blob: https://www.youtube-nocookie.com \
https://player.vimeo.com https://player.bilibili.com; connect-src 'self'; font-src 'self'; worker-src 'self' blob:";

#[derive(Debug, Clone)]
pub struct ServerConfig {
    pub mode: String,
    pub port: u16,
    pub data_dir: PathBuf,
    pub web_dir: PathBuf,
    pub web_host: Option<String>,
    pub web_port: u16,
    pub public_bind: bool,
    pub ai_url: Option<String>,
    pub limits: Limits,
}

pub struct EmbeddedHandle {
    pub local_addr: SocketAddr,
    pub shutdown: oneshot::Sender<()>,
}

struct AppState {
    mode: String,
    store: Option<Arc<Store>>,
    web_dir: PathBuf,
    settings_json: Bytes,
    ai_url: Option<String>,
    proposals: Arc<ProposalStore>,
    authorizer: Arc<dyn ScopeAuthorizer>,
    gate: Option<Arc<AccessGate>>,
    setup: Option<Arc<AccessGate>>,
}

fn verified_context_from_request(st: &AppState, headers: &HeaderMap) -> Result<VerifiedContext, StoreError> {
    if st.gate.is_some() {
        let digest = extract_cookie_digest(headers.get(header::COOKIE).and_then(|v| v.to_str().ok()))
            .ok_or_else(|| StoreError::BadRequest("Authenticated session required".into()))?;
        Ok(VerifiedContext::web_session(&digest))
    } else {
        Ok(VerifiedContext::local_owner())
    }
}

fn is_private_host(host: &str) -> bool {
    let (h, port_opt) = match host.rsplit_once(':') {
        Some((name, port)) => (name, Some(port)),
        None => (host, None),
    };
    let name_ok = h.eq_ignore_ascii_case("127.0.0.1") || h.eq_ignore_ascii_case("localhost");
    if !name_ok {
        return false;
    }
    match port_opt {
        None => true,
        Some(p) => !p.is_empty() && p.len() <= 5 && !p.starts_with('0') && p.parse::<u16>().is_ok(),
    }
}

fn with_security_headers(mut resp: Response, is_api: bool, private_cache: bool) -> Response {
    let h = resp.headers_mut();
    let cache_val = if private_cache {
        "private, no-store"
    } else if is_api {
        "no-store"
    } else {
        "no-cache"
    };
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache_val));
    h.insert(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    h.insert(
        HeaderName::from_static("cross-origin-resource-policy"),
        HeaderValue::from_static("same-origin"),
    );
    h.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    h.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static(CSP));
    resp
}

fn json_resp(
    status: StatusCode,
    body: Bytes,
    req_headers: &HeaderMap,
    is_api: bool,
    private_cache: bool,
) -> Response {
    let wants_gzip = body.len() > 1200
        && req_headers
            .get(header::ACCEPT_ENCODING)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.contains("gzip"))
            .unwrap_or(false);

    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/json; charset=utf-8");
    let final_body = if wants_gzip {
        let mut enc = GzEncoder::new(Vec::with_capacity(body.len() / 3), Compression::new(4));
        if enc.write_all(&body).is_ok() {
            if let Ok(gz) = enc.finish() {
                builder = builder
                    .header(header::CONTENT_ENCODING, "gzip")
                    .header(header::VARY, "Accept-Encoding");
                Bytes::from(gz)
            } else {
                body
            }
        } else {
            body
        }
    } else {
        body
    };
    let resp = builder
        .header(header::CONTENT_LENGTH, final_body.len())
        .body(Body::from(final_body))
        .unwrap();
    with_security_headers(resp, is_api, private_cache)
}

fn json_val(status: StatusCode, val: &Value, req_headers: &HeaderMap, private_cache: bool) -> Response {
    let bytes = Bytes::from(serde_json::to_vec(val).unwrap_or_else(|_| b"{}".to_vec()));
    json_resp(status, bytes, req_headers, true, private_cache)
}

fn err_resp(err: StoreError, req_headers: &HeaderMap, private_cache: bool) -> Response {
    let (code, val) = err.status_and_json();
    json_val(
        StatusCode::from_u16(code).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR),
        &val,
        req_headers,
        private_cache,
    )
}

fn auth_reply_to_response(reply: AuthReply) -> Response {
    let mut b = Response::builder()
        .status(StatusCode::from_u16(reply.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR))
        .header(header::CONTENT_TYPE, reply.content_type)
        .header(header::CONTENT_LENGTH, reply.body.len());
    for (k, v) in reply.extra_headers {
        b = b.header(k, v);
    }
    with_security_headers(b.body(Body::from(reply.body)).unwrap(), true, true)
}

fn has_app_header(headers: &HeaderMap) -> bool {
    headers
        .get("x-boundless")
        .or_else(|| headers.get("x-inkstone"))
        .and_then(|v| v.to_str().ok())
        == Some("1")
}

fn is_json_ct(headers: &HeaderMap) -> bool {
    headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.split(';').next().unwrap_or("").trim().eq_ignore_ascii_case("application/json"))
        .unwrap_or(false)
}

async fn security_middleware(
    State(st): State<Arc<AppState>>,
    req: Request,
    next: Next,
) -> Response {
    if st.store.is_none() {
        return next.run(req).await;
    }

    let route = req.uri().path().to_string();
    let method = req.method().clone();
    let reading = method == Method::GET || method == Method::HEAD;
    let headers = req.headers().clone();
    let host = headers
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
    let private_cache = st.gate.is_some();

    if let Some(ref gate) = st.gate {
        let proto = headers
            .get("x-forwarded-proto")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        let expected_origin = format!("https://{host}");
        if host != gate.host || proto != "https" {
            return json_val(StatusCode::FORBIDDEN, &serde_json::json!({ "error": "Access denied" }), &headers, true);
        }
        if origin.is_some_and(|o| o != expected_origin) || (!reading && origin != Some(expected_origin.as_str())) {
            return json_val(StatusCode::FORBIDDEN, &serde_json::json!({ "error": "Access denied" }), &headers, true);
        }
        if route == "/access.js" && reading {
            return auth_reply_to_response(gate.read_access_js());
        }
        if route == "/setup" {
            return json_val(StatusCode::NOT_FOUND, &serde_json::json!({ "error": "Access denied" }), &headers, true);
        }
        let cookie_digest = extract_cookie_digest(headers.get(header::COOKIE).and_then(|v| v.to_str().ok()));
        if !reading && (route == "/login" || route == "/logout") {
            if method != Method::POST || !has_app_header(&headers) || !is_json_ct(&headers) {
                return json_val(StatusCode::FORBIDDEN, &serde_json::json!({ "error": "Access denied" }), &headers, true);
            }
            let body = match axum::body::to_bytes(req.into_body(), 2048).await {
                Ok(b) if !b.is_empty() => b,
                _ => return json_val(StatusCode::BAD_REQUEST, &serde_json::json!({ "error": "Access denied" }), &headers, true),
            };
            let Ok(payload) = serde_json::from_slice::<Value>(&body) else {
                return json_val(StatusCode::BAD_REQUEST, &serde_json::json!({ "error": "Access denied" }), &headers, true);
            };
            if !payload.is_object() {
                return json_val(StatusCode::BAD_REQUEST, &serde_json::json!({ "error": "Access denied" }), &headers, true);
            }
            let gate_c = Arc::clone(gate);
            let reply = if route == "/logout" {
                tokio::task::spawn_blocking(move || gate_c.logout(cookie_digest.as_deref()))
                    .await
                    .unwrap()
            } else {
                tokio::task::spawn_blocking(move || gate_c.authenticate(false, &payload))
                    .await
                    .unwrap()
            };
            return auth_reply_to_response(reply);
        }
        if !gate.is_valid_token(cookie_digest.as_deref()) {
            if reading && route == "/" {
                return auth_reply_to_response(gate.render_panel(false));
            }
            return json_val(StatusCode::UNAUTHORIZED, &serde_json::json!({ "error": "Access denied" }), &headers, true);
        }
    } else {
        let expected_origin = format!("http://{host}");
        if !is_private_host(host) || origin.is_some_and(|o| o != expected_origin) {
            return json_val(
                StatusCode::FORBIDDEN,
                &serde_json::json!({ "error": "Only the local SSH endpoint is allowed" }),
                &headers,
                false,
            );
        }
        if let Some(ref setup) = st.setup {
            if route == "/access.js" && reading {
                return auth_reply_to_response(setup.read_access_js());
            }
            if route == "/setup" {
                if !reading && origin != Some(expected_origin.as_str()) {
                    return json_val(StatusCode::FORBIDDEN, &serde_json::json!({ "error": "Access denied" }), &headers, true);
                }
                if reading {
                    return auth_reply_to_response(setup.render_panel(true));
                }
                if method != Method::POST || !has_app_header(&headers) || !is_json_ct(&headers) {
                    return json_val(StatusCode::FORBIDDEN, &serde_json::json!({ "error": "Access denied" }), &headers, true);
                }
                let body = match axum::body::to_bytes(req.into_body(), 2048).await {
                    Ok(b) if !b.is_empty() => b,
                    _ => return json_val(StatusCode::BAD_REQUEST, &serde_json::json!({ "error": "Access denied" }), &headers, true),
                };
                let Ok(payload) = serde_json::from_slice::<Value>(&body) else {
                    return json_val(StatusCode::BAD_REQUEST, &serde_json::json!({ "error": "Access denied" }), &headers, true);
                };
                if !payload.is_object() {
                    return json_val(StatusCode::BAD_REQUEST, &serde_json::json!({ "error": "Access denied" }), &headers, true);
                }
                let setup_c = Arc::clone(setup);
                let reply = tokio::task::spawn_blocking(move || setup_c.authenticate(true, &payload))
                    .await
                    .unwrap();
                return auth_reply_to_response(reply);
            }
        }
    }

    if route.starts_with("/api/") {
        if let Some(site) = headers.get("sec-fetch-site").and_then(|v| v.to_str().ok()) {
            if site == "cross-site" || site == "same-site" {
                return json_val(
                    StatusCode::FORBIDDEN,
                    &serde_json::json!({ "error": "Only same-origin requests are allowed" }),
                    &headers,
                    private_cache,
                );
            }
        }
    }

    next.run(req).await
}

fn require_app_header(headers: &HeaderMap, private_cache: bool) -> Result<(), Response> {
    if !has_app_header(headers) {
        return Err(json_val(
            StatusCode::FORBIDDEN,
            &serde_json::json!({ "error": "App request required" }),
            headers,
            private_cache,
        ));
    }
    Ok(())
}

async fn get_mode(State(st): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    json_resp(
        StatusCode::OK,
        st.settings_json.clone(),
        &headers,
        false,
        st.gate.is_some(),
    )
}

async fn get_health(State(st): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    let rev = st
        .store
        .as_ref()
        .and_then(|s| s.current_rev().ok())
        .unwrap_or(0);
    json_val(
        StatusCode::OK,
        &serde_json::json!({
            "status": "ok",
            "engine": "rust-axum",
            "mode": st.mode,
            "rev": rev,
            "ai_enabled": st.ai_url.is_some(),
            "python_required": false
        }),
        &headers,
        st.gate.is_some(),
    )
}

async fn get_revision(State(st): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    let pc = st.gate.is_some();
    if let Err(r) = require_app_header(&headers, pc) {
        return r;
    }
    let Some(ref store) = st.store else {
        return json_val(StatusCode::NOT_FOUND, &serde_json::json!({"error": "Not found"}), &headers, pc);
    };
    match store.current_rev() {
        Ok(rev) => json_val(StatusCode::OK, &serde_json::json!({ "rev": rev }), &headers, pc),
        Err(e) => err_resp(e, &headers, pc),
    }
}

async fn get_state(State(st): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    let pc = st.gate.is_some();
    if let Err(r) = require_app_header(&headers, pc) {
        return r;
    }
    let Some(ref store) = st.store else {
        return json_val(StatusCode::NOT_FOUND, &serde_json::json!({"error": "Not found"}), &headers, pc);
    };
    match store.read_head_bytes() {
        Ok(bytes) => json_resp(StatusCode::OK, bytes, &headers, true, pc),
        Err(e) => err_resp(e, &headers, pc),
    }
}

async fn put_state(State(st): State<Arc<AppState>>, headers: HeaderMap, body: Bytes) -> Response {
    let pc = st.gate.is_some();
    if let Err(r) = require_app_header(&headers, pc) {
        return r;
    }
    let Some(ref store) = st.store else {
        return json_val(StatusCode::NOT_FOUND, &serde_json::json!({"error": "Not found"}), &headers, pc);
    };
    if !is_json_ct(&headers) {
        return json_val(StatusCode::UNSUPPORTED_MEDIA_TYPE, &serde_json::json!({"error": "JSON required"}), &headers, pc);
    }
    if store.limits.max_document > 0 && body.len() > store.limits.max_document {
        return err_resp(StoreError::TooLarge("Size limit exceeded".into()), &headers, pc);
    }
    let store_clone = Arc::clone(store);
    let res = tokio::task::spawn_blocking(move || store_clone.commit_raw_request(&body))
        .await
        .unwrap_or_else(|e| Err(StoreError::Internal(e.to_string())));
    match res {
        Ok(rev) => json_val(StatusCode::OK, &serde_json::json!({ "rev": rev }), &headers, pc),
        Err(e) => err_resp(e, &headers, pc),
    }
}

async fn get_history(State(st): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    let pc = st.gate.is_some();
    if let Err(r) = require_app_header(&headers, pc) {
        return r;
    }
    let Some(ref store) = st.store else {
        return json_val(StatusCode::NOT_FOUND, &serde_json::json!({"error": "Not found"}), &headers, pc);
    };
    match store.history() {
        Ok(list) => json_val(StatusCode::OK, &serde_json::to_value(list).unwrap(), &headers, pc),
        Err(e) => err_resp(e, &headers, pc),
    }
}

async fn get_history_rev(
    State(st): State<Arc<AppState>>,
    AxPath(rev): AxPath<i64>,
    headers: HeaderMap,
) -> Response {
    let pc = st.gate.is_some();
    if let Err(r) = require_app_header(&headers, pc) {
        return r;
    }
    let Some(ref store) = st.store else {
        return json_val(StatusCode::NOT_FOUND, &serde_json::json!({"error": "Not found"}), &headers, pc);
    };
    match store.read_version_bytes(rev) {
        Ok(Some(bytes)) => json_resp(StatusCode::OK, bytes, &headers, true, pc),
        Ok(None) => err_resp(StoreError::NotFound("Version not found".into()), &headers, pc),
        Err(e) => err_resp(e, &headers, pc),
    }
}

async fn get_upload_info(
    State(st): State<Arc<AppState>>,
    AxPath(fp): AxPath<String>,
    headers: HeaderMap,
) -> Response {
    let pc = st.gate.is_some();
    if let Err(r) = require_app_header(&headers, pc) {
        return r;
    }
    let Some(ref store) = st.store else {
        return json_val(StatusCode::NOT_FOUND, &serde_json::json!({"error": "Not found"}), &headers, pc);
    };
    match store.partial_info(&fp) {
        Ok(val) => json_val(StatusCode::OK, &val, &headers, pc),
        Err(e) => err_resp(e, &headers, pc),
    }
}

fn parse_content_range(raw: &str) -> Option<(u64, u64, u64)> {
    let rest = raw.strip_prefix("bytes ")?;
    let (range, total_s) = rest.split_once('/')?;
    let (start_s, end_s) = range.split_once('-')?;
    Some((start_s.parse().ok()?, end_s.parse().ok()?, total_s.parse().ok()?))
}

async fn put_upload_part(
    State(st): State<Arc<AppState>>,
    AxPath(fp): AxPath<String>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let pc = st.gate.is_some();
    if let Err(r) = require_app_header(&headers, pc) {
        return r;
    }
    let Some(ref store) = st.store else {
        return json_val(StatusCode::NOT_FOUND, &serde_json::json!({"error": "Not found"}), &headers, pc);
    };
    let Some(cr) = headers.get(header::CONTENT_RANGE).and_then(|v| v.to_str().ok()) else {
        return err_resp(StoreError::BadRequest("Invalid segment".into()), &headers, pc);
    };
    let Some((start, end, total)) = parse_content_range(cr) else {
        return err_resp(StoreError::BadRequest("Invalid segment".into()), &headers, pc);
    };
    if body.is_empty() || body.len() > PART_BYTES || end != start + body.len() as u64 - 1 {
        return err_resp(StoreError::BadRequest("Invalid range".into()), &headers, pc);
    }
    let media = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_string();
    let store_clone = Arc::clone(store);
    let res = tokio::task::spawn_blocking(move || store_clone.put_partial(&fp, start, total, &body, &media))
        .await
        .unwrap_or_else(|e| Err(StoreError::Internal(e.to_string())));
    match res {
        Ok((created, val)) => json_val(
            if created { StatusCode::CREATED } else { StatusCode::OK },
            &val,
            &headers,
            pc,
        ),
        Err(e) => err_resp(e, &headers, pc),
    }
}

async fn post_asset_streaming(
    State(st): State<Arc<AppState>>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    let pc = st.gate.is_some();
    if let Err(r) = require_app_header(&headers, pc) {
        return r;
    }
    let Some(ref store) = st.store else {
        return json_val(StatusCode::NOT_FOUND, &serde_json::json!({"error": "Not found"}), &headers, pc);
    };
    let media = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_string();
    let max_file = store.limits.max_file;

    let mut rand_suffix = [0u8; 8];
    rand::RngCore::fill_bytes(&mut rand::rngs::OsRng, &mut rand_suffix);
    let tmp_path = store
        .parts_dir
        .join(format!("stream-{}.upload", hex::encode(rand_suffix)));
    let Ok(mut file) = tokio::fs::File::create(&tmp_path).await else {
        return err_resp(StoreError::Internal("Failed to create temp upload".into()), &headers, pc);
    };

    let mut stream = body.into_data_stream();
    let mut hasher = Sha256::new();
    let mut total: u64 = 0;

    while let Some(chunk_res) = stream.next().await {
        let Ok(chunk) = chunk_res else {
            let _ = tokio::fs::remove_file(&tmp_path).await;
            return err_resp(StoreError::BadRequest("Incomplete upload stream".into()), &headers, pc);
        };
        total += chunk.len() as u64;
        if max_file > 0 && total > max_file {
            drop(file);
            let _ = tokio::fs::remove_file(&tmp_path).await;
            return err_resp(StoreError::TooLarge("Size limit exceeded".into()), &headers, pc);
        }
        hasher.update(&chunk);
        if file.write_all(&chunk).await.is_err() {
            drop(file);
            let _ = tokio::fs::remove_file(&tmp_path).await;
            return err_resp(StoreError::Internal("Upload write failed".into()), &headers, pc);
        }
    }

    if total == 0 {
        drop(file);
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return err_resp(StoreError::BadRequest("Empty file".into()), &headers, pc);
    }
    if file.sync_data().await.is_err() {
        drop(file);
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return err_resp(StoreError::Internal("Upload sync failed".into()), &headers, pc);
    }
    drop(file);

    let key = hex::encode(hasher.finalize());
    let store_clone = Arc::clone(store);
    let tmp_clone = tmp_path.clone();
    let res = tokio::task::spawn_blocking(move || {
        let r = store_clone.publish_file(&tmp_clone, &key, total, &media, None);
        let _ = std::fs::remove_file(&tmp_clone);
        r
    })
    .await
    .unwrap_or_else(|e| Err(StoreError::Internal(e.to_string())));

    match res {
        Ok(id) => json_val(StatusCode::CREATED, &serde_json::json!({ "id": id }), &headers, pc),
        Err(e) => err_resp(e, &headers, pc),
    }
}

fn parse_byte_range(raw: &str, total: u64) -> Option<Result<(u64, u64), ()>> {
    let rest = raw.strip_prefix("bytes=")?;
    let (a, b) = rest.split_once('-')?;
    if a.is_empty() && b.is_empty() {
        return None;
    }
    let (start, end) = if !a.is_empty() {
        let s: u64 = a.parse().ok()?;
        let e: u64 = if b.is_empty() {
            total.saturating_sub(1)
        } else {
            b.parse::<u64>().ok()?.min(total.saturating_sub(1))
        };
        (s, e)
    } else {
        let suffix: u64 = b.parse().ok()?;
        let s = total.saturating_sub(suffix);
        (s, total.saturating_sub(1))
    };
    if start > end || total == 0 {
        Some(Err(()))
    } else {
        Some(Ok((start, end)))
    }
}

async fn get_asset_streaming(
    State(st): State<Arc<AppState>>,
    AxPath(digest): AxPath<String>,
    headers: HeaderMap,
) -> Response {
    let pc = st.gate.is_some();
    let Some(ref store) = st.store else {
        return json_val(StatusCode::NOT_FOUND, &serde_json::json!({"error": "Not found"}), &headers, pc);
    };
    let entry = match store.asset_entry(&digest) {
        Ok(Some(e)) => e,
        Ok(None) => return err_resp(StoreError::NotFound("File not found".into()), &headers, pc),
        Err(e) => return err_resp(e, &headers, pc),
    };
    let (media, total, file_path) = entry;
    let mut start = 0u64;
    let mut end = total.saturating_sub(1);
    let mut status = StatusCode::OK;
    let mut content_range: Option<String> = None;

    if let Some(rng_hdr) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
        if let Some(parsed) = parse_byte_range(rng_hdr, total) {
            match parsed {
                Ok((s, e)) => {
                    start = s;
                    end = e;
                    status = StatusCode::PARTIAL_CONTENT;
                    content_range = Some(format!("bytes {start}-{end}/{total}"));
                }
                Err(()) => {
                    let resp = Response::builder()
                        .status(StatusCode::RANGE_NOT_SATISFIABLE)
                        .header(header::CONTENT_RANGE, format!("bytes */{total}"))
                        .body(Body::empty())
                        .unwrap();
                    return with_security_headers(resp, true, pc);
                }
            }
        }
    }

    let len = end - start + 1;
    let Ok(mut f) = tokio::fs::File::open(&file_path).await else {
        return err_resp(StoreError::Internal("Attachment open failed".into()), &headers, pc);
    };
    if start > 0 && f.seek(std::io::SeekFrom::Start(start)).await.is_err() {
        return err_resp(StoreError::Internal("Attachment seek failed".into()), &headers, pc);
    }
    let stream = ReaderStream::with_capacity(f.take(len), 65536);

    let mut b = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, media.as_str())
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, len);
    if media == "application/octet-stream" {
        b = b.header(header::CONTENT_DISPOSITION, "attachment");
    }
    if let Some(cr) = content_range {
        b = b.header(header::CONTENT_RANGE, cr);
    }
    with_security_headers(b.body(Body::from_stream(stream)).unwrap(), true, pc)
}

async fn get_v1_info(State(st): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    let pc = st.gate.is_some();
    if let Err(r) = require_app_header(&headers, pc) {
        return r;
    }
    let Some(ref store) = st.store else {
        return json_val(StatusCode::NOT_FOUND, &serde_json::json!({"error": "Not found"}), &headers, pc);
    };
    match tools::execute_tool(store, "workspace_info", &serde_json::json!({})) {
        Ok(v) => json_val(StatusCode::OK, &v, &headers, pc),
        Err(e) => err_resp(e, &headers, pc),
    }
}

async fn get_v1_tools(State(st): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    let pc = st.gate.is_some();
    if let Err(r) = require_app_header(&headers, pc) {
        return r;
    }
    json_val(StatusCode::OK, &tools::tools_catalog(), &headers, pc)
}

async fn post_v1_tool(
    State(st): State<Arc<AppState>>,
    AxPath(tool): AxPath<String>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let pc = st.gate.is_some();
    if let Err(r) = require_app_header(&headers, pc) {
        return r;
    }
    let Some(ref store) = st.store else {
        return json_val(StatusCode::NOT_FOUND, &serde_json::json!({"error": "Not found"}), &headers, pc);
    };
    if !is_json_ct(&headers) {
        return json_val(StatusCode::UNSUPPORTED_MEDIA_TYPE, &serde_json::json!({"error": "JSON required"}), &headers, pc);
    }
    let args: Value = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(_) => return err_resp(StoreError::BadRequest("Invalid input".into()), &headers, pc),
    };
    let store_clone = Arc::clone(store);
    let res = tokio::task::spawn_blocking(move || tools::execute_tool(&store_clone, &tool, &args))
        .await
        .unwrap_or_else(|e| Err(StoreError::Internal(e.to_string())));
    match res {
        Ok(v) => json_val(StatusCode::OK, &v, &headers, pc),
        Err(e) => err_resp(e, &headers, pc),
    }
}

#[derive(Deserialize)]
struct FormulaEvalBody {
    source: String,
    #[serde(default)]
    props: HashMap<String, Value>,
}

async fn post_formula_eval(State(st): State<Arc<AppState>>, headers: HeaderMap, body: Bytes) -> Response {
    let pc = st.gate.is_some();
    if let Err(r) = require_app_header(&headers, pc) {
        return r;
    }
    let req: FormulaEvalBody = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(_) => return err_resp(StoreError::BadRequest("Invalid formula JSON".into()), &headers, pc),
    };
    let props: HashMap<String, FValue> = req
        .props
        .iter()
        .map(|(k, v)| (k.clone(), FValue::from_json(v)))
        .collect();
    let resolver = MapResolver {
        record_id: None,
        props: &props,
        related: None,
    };
    match eval_source(&req.source, &resolver, RuntimeContext::default()) {
        Ok(v) => json_val(StatusCode::OK, &serde_json::json!({ "ok": true, "value": v.to_json() }), &headers, pc),
        Err(e) => json_val(StatusCode::OK, &serde_json::json!({ "ok": false, "error": e.message }), &headers, pc),
    }
}

async fn post_ai_propose(State(st): State<Arc<AppState>>, headers: HeaderMap, body: Bytes) -> Response {
    let pc = st.gate.is_some();
    if let Err(r) = require_app_header(&headers, pc) {
        return r;
    }
    let Some(ref store) = st.store else {
        return json_val(StatusCode::NOT_FOUND, &serde_json::json!({"error": "Not found"}), &headers, pc);
    };
    let ctx = match verified_context_from_request(&st, &headers) {
        Ok(c) => c,
        Err(e) => return err_resp(e, &headers, pc),
    };
    let req: AiProposeRequest = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(_) => return err_resp(StoreError::BadRequest("Invalid AI request".into()), &headers, pc),
    };
    match handle_ai_propose(
        store,
        &st.proposals,
        st.authorizer.as_ref(),
        &ctx,
        st.ai_url.as_deref(),
        req,
    )
    .await
    {
        Ok((code, val)) => json_val(
            StatusCode::from_u16(code).unwrap_or(StatusCode::OK),
            &val,
            &headers,
            pc,
        ),
        Err(e) => err_resp(e, &headers, pc),
    }
}

async fn post_ai_proposal_apply(
    State(st): State<Arc<AppState>>,
    AxPath(proposal_id): AxPath<String>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let pc = st.gate.is_some();
    if let Err(r) = require_app_header(&headers, pc) {
        return r;
    }
    let Some(ref store) = st.store else {
        return json_val(StatusCode::NOT_FOUND, &serde_json::json!({"error": "Not found"}), &headers, pc);
    };
    let ctx = match verified_context_from_request(&st, &headers) {
        Ok(c) => c,
        Err(e) => return err_resp(e, &headers, pc),
    };
    let req: AiApplyRequest = if body.is_empty() {
        AiApplyRequest::default()
    } else {
        match serde_json::from_slice(&body) {
            Ok(v) => v,
            Err(_) => {
                return err_resp(
                    StoreError::BadRequest("Invalid AI apply request".into()),
                    &headers,
                    pc,
                )
            }
        }
    };
    let store_clone = Arc::clone(store);
    let prop_clone = Arc::clone(&st.proposals);
    let authz_clone = Arc::clone(&st.authorizer);
    let res = tokio::task::spawn_blocking(move || {
        handle_ai_apply(
            &store_clone,
            &prop_clone,
            authz_clone.as_ref(),
            &ctx,
            &proposal_id,
            req,
        )
    })
    .await
    .unwrap_or_else(|e| Err(StoreError::Internal(e.to_string())));
    match res {
        Ok((code, val)) => json_val(
            StatusCode::from_u16(code).unwrap_or(StatusCode::OK),
            &val,
            &headers,
            pc,
        ),
        Err(e) => err_resp(e, &headers, pc),
    }
}

fn mime_for_path(p: &Path) -> Option<&'static str> {
    match p.extension().and_then(|s| s.to_str())? {
        "html" => Some("text/html; charset=utf-8"),
        "js" => Some("text/javascript; charset=utf-8"),
        "css" => Some("text/css; charset=utf-8"),
        "svg" => Some("image/svg+xml"),
        "woff2" => Some("font/woff2"),
        "ico" => Some("image/x-icon"),
        "png" => Some("image/png"),
        _ => None,
    }
}

async fn serve_static(State(st): State<Arc<AppState>>, uri: axum::http::Uri, headers: HeaderMap) -> Response {
    let pc = st.gate.is_some();
    let rel = if uri.path() == "/" {
        "index.html"
    } else {
        uri.path().trim_start_matches('/')
    };
    if rel.contains("..") || rel.contains('/') {
        return json_val(StatusCode::NOT_FOUND, &serde_json::json!({"error": "Not found"}), &headers, pc);
    }
    let path = st.web_dir.join(rel);
    let Some(mime) = mime_for_path(&path) else {
        return json_val(StatusCode::NOT_FOUND, &serde_json::json!({"error": "Not found"}), &headers, pc);
    };
    match tokio::fs::read(&path).await {
        Ok(bytes) => {
            let resp = Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, mime)
                .header(header::CONTENT_LENGTH, bytes.len())
                .body(Body::from(bytes))
                .unwrap();
            with_security_headers(resp, false, pc)
        }
        Err(_) => json_val(StatusCode::NOT_FOUND, &serde_json::json!({"error": "Not found"}), &headers, pc),
    }
}

fn build_router(state: Arc<AppState>, max_doc: usize) -> Router {
    let body_cap = if max_doc > 0 { max_doc + 1024 * 1024 } else { 65 * 1024 * 1024 };
    let asset_upload = Router::new()
        .route("/api/assets", post(post_asset_streaming))
        .layer(DefaultBodyLimit::disable());

    Router::new()
        .route("/mode.json", get(get_mode))
        .route("/api/health", get(get_health))
        .route("/api/revision", get(get_revision))
        .route("/api/state", get(get_state).put(put_state))
        .route("/api/history", get(get_history))
        .route("/api/history/{rev}", get(get_history_rev))
        .route("/api/uploads/{fp}", get(get_upload_info).put(put_upload_part))
        .route("/api/assets/{digest}", get(get_asset_streaming))
        .route("/api/v1/info", get(get_v1_info))
        .route("/api/v1/tools", get(get_v1_tools))
        .route("/api/v1/tools/{tool}", post(post_v1_tool))
        .route("/api/v1/formula/eval", post(post_formula_eval))
        .route("/api/ai/propose", post(post_ai_propose))
        .route("/api/ai/proposals/{id}/apply", post(post_ai_proposal_apply))
        .merge(asset_upload)
        .fallback(get(serve_static))
        .layer(DefaultBodyLimit::max(body_cap))
        .layer(middleware::from_fn_with_state(Arc::clone(&state), security_middleware))
        .with_state(state)
}

fn build_settings(cfg: &ServerConfig, authenticated: bool) -> Bytes {
    let is_private = cfg.mode == "private";
    let mut obj = serde_json::json!({
        "app": "boundless-notes",
        "mode": cfg.mode,
        "version": "1.4.0",
        "engine": "rust-core",
        "maxFile": if is_private { cfg.limits.max_file } else { 0 },
        "maxDocument": if is_private { cfg.limits.max_document } else { 0 },
        "partBytes": if is_private { PART_BYTES } else { 0 },
        "delta": is_private,
        "aiEnabled": cfg.ai_url.is_some()
    });
    if authenticated {
        obj.as_object_mut()
            .unwrap()
            .insert("authenticated".into(), Value::Bool(true));
    }
    Bytes::from(serde_json::to_vec(&obj).unwrap())
}

fn spawn_proposal_sweeper(proposals: Arc<ProposalStore>) {
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(std::time::Duration::from_secs(60));
        loop {
            tick.tick().await;
            proposals.sweep_expired(now_ms());
        }
    });
}

/// Start Boundless Core embedded inside a desktop host (e.g. Tauri 2.0 on Windows/macOS).
/// Pass `port: 0` to bind an OS-assigned loopback port (`127.0.0.1:<ephemeral>`).
pub async fn start_embedded(cfg: ServerConfig) -> Result<EmbeddedHandle, String> {
    let is_private = cfg.mode == "private";
    let store = if is_private {
        Some(Arc::new(
            Store::open(cfg.data_dir.clone(), cfg.limits.clone())
                .map_err(|e| format!("{e:?}"))?,
        ))
    } else {
        None
    };
    let proposals = Arc::new(ProposalStore::new());
    spawn_proposal_sweeper(Arc::clone(&proposals));
    let state = Arc::new(AppState {
        mode: cfg.mode.clone(),
        store,
        web_dir: cfg.web_dir.clone(),
        settings_json: build_settings(&cfg, false),
        ai_url: cfg.ai_url.clone(),
        proposals,
        authorizer: Arc::new(SingleOwnerAuthorizer),
        gate: None,
        setup: None,
    });
    let app = build_router(state, cfg.limits.max_document);
    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], cfg.port)))
        .await
        .map_err(|e| e.to_string())?;
    let local_addr = listener.local_addr().map_err(|e| e.to_string())?;
    let (tx, rx) = oneshot::channel::<()>();
    tokio::spawn(async move {
        let _ = axum::serve(listener, app)
            .with_graceful_shutdown(async {
                let _ = rx.await;
            })
            .await;
    });
    Ok(EmbeddedHandle {
        local_addr,
        shutdown: tx,
    })
}

/// Run the full standalone server (including optional `--web-host` / `--web-port` reverse proxy gate).
pub async fn serve_standalone(cfg: ServerConfig) -> Result<(), String> {
    let is_private = cfg.mode == "private";
    if cfg.web_host.is_some() && !is_private {
        return Err("--web-host requires private mode".into());
    }
    let store = if is_private {
        Some(Arc::new(
            Store::open(cfg.data_dir.clone(), cfg.limits.clone())
                .map_err(|e| format!("{e:?}"))?,
        ))
    } else {
        None
    };
    let repo_root = cfg
        .web_dir
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."));
    let access_gate = match cfg.web_host {
        Some(ref host) => Some(Arc::new(AccessGate::open(&cfg.data_dir, host.clone(), repo_root)?)),
        None => None,
    };

    let proposals = Arc::new(ProposalStore::new());
    spawn_proposal_sweeper(Arc::clone(&proposals));
    let authorizer: Arc<dyn ScopeAuthorizer> = Arc::new(SingleOwnerAuthorizer);
    let primary_state = Arc::new(AppState {
        mode: cfg.mode.clone(),
        store: store.clone(),
        web_dir: cfg.web_dir.clone(),
        settings_json: build_settings(&cfg, false),
        ai_url: cfg.ai_url.clone(),
        proposals: Arc::clone(&proposals),
        authorizer: Arc::clone(&authorizer),
        gate: None,
        setup: access_gate.clone(),
    });
    let primary_app = build_router(primary_state, cfg.limits.max_document);
    let bind_ip = if !is_private && cfg.public_bind {
        [0, 0, 0, 0]
    } else {
        [127, 0, 0, 1]
    };
    let addr = SocketAddr::from((bind_ip, cfg.port));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .map_err(|e| e.to_string())?;

    if let Some(gate) = access_gate {
        let web_state = Arc::new(AppState {
            mode: cfg.mode.clone(),
            store,
            web_dir: cfg.web_dir.clone(),
            settings_json: build_settings(&cfg, true),
            ai_url: cfg.ai_url.clone(),
            proposals: Arc::clone(&proposals),
            authorizer: Arc::clone(&authorizer),
            gate: Some(gate),
            setup: None,
        });
        let web_app = build_router(web_state, cfg.limits.max_document);
        let web_addr = SocketAddr::from(([127, 0, 0, 1], cfg.web_port));
        let web_listener = tokio::net::TcpListener::bind(web_addr)
            .await
            .map_err(|e| e.to_string())?;
        println!("Boundless Rust-Core web-access on {web_addr}");
        tokio::spawn(async move {
            let _ = axum::serve(web_listener, web_app).await;
        });
    }

    println!("Boundless Rust-Core ({}) on {addr}", cfg.mode);
    axum::serve(listener, primary_app)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
        .map_err(|e| e.to_string())
}
