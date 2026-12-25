#![forbid(unsafe_code)]

//! SQLite WAL + Raw-Byte Sharded Workspace Cache + Content-Addressed Media Store.
//!
//! 100% bi-directionally interoperable on disk with Python `server.py` and `media_store.py`:
//! - Same `notebook.sqlite3` schema (`versions`, `receipts`, `assets`, `completed`)
//! - Same `images/`, `videos/`, `files/`, `uploads/`, `backups/` content-addressed layout
//! - Raw `Box<RawValue>` sharded head cache avoids multi-ten-MB JSON DOM cloning on delta writes.

use bytes::Bytes;
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, RwLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const PART_BYTES: usize = 4 * 1024 * 1024;
pub const CHUNK_BYTES: usize = 512 * 1024;

#[derive(Debug, Clone)]
pub struct Limits {
    pub max_document: usize,
    pub max_file: u64, // 0 = unlimited
}

impl Limits {
    pub fn from_env() -> Self {
        let max_document = std::env::var("INK_MAX_WORKSPACE_BYTES")
            .ok()
            .and_then(|s| s.parse::<usize>().ok())
            .unwrap_or(64 * 1024 * 1024);
        let max_file = std::env::var("INK_MAX_FILE_BYTES")
            .ok()
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(0);
        Self {
            max_document,
            max_file,
        }
    }
}

#[derive(Debug, Clone)]
pub enum StoreError {
    BadRequest(String),
    Conflict(Value),
    Unprocessable(String),
    Locked(String),
    TooLarge(String),
    NotFound(String),
    Internal(String),
}

impl StoreError {
    pub fn status_and_json(&self) -> (u16, Value) {
        match self {
            StoreError::BadRequest(m) => (400, serde_json::json!({ "error": m })),
            StoreError::Conflict(v) => (409, v.clone()),
            StoreError::Unprocessable(m) => (422, serde_json::json!({ "error": m })),
            StoreError::Locked(m) => (423, serde_json::json!({ "error": m })),
            StoreError::TooLarge(m) => (413, serde_json::json!({ "error": m })),
            StoreError::NotFound(m) => (404, serde_json::json!({ "error": m })),
            StoreError::Internal(m) => (503, serde_json::json!({ "error": m })),
        }
    }
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn is_hex64(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub fn safe_media_type(mime: &str) -> &'static str {
    let base = mime.split(';').next().unwrap_or("").trim();
    match base {
        "image/png" => "image/png",
        "image/jpeg" => "image/jpeg",
        "image/webp" => "image/webp",
        "image/gif" => "image/gif",
        "image/avif" => "image/avif",
        "audio/mpeg" => "audio/mpeg",
        "audio/wav" => "audio/wav",
        "audio/ogg" => "audio/ogg",
        "audio/mp4" => "audio/mp4",
        "audio/aac" => "audio/aac",
        "audio/flac" => "audio/flac",
        "video/mp4" => "video/mp4",
        "video/webm" => "video/webm",
        "video/ogg" => "video/ogg",
        "video/quicktime" => "video/quicktime",
        _ => "application/octet-stream",
    }
}

fn extension_for_mime(mime: &str) -> &'static str {
    let base = mime.split(';').next().unwrap_or("").trim();
    match base {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/webp" => "webp",
        "image/gif" => "gif",
        "image/avif" => "avif",
        "image/heic" => "heic",
        "image/svg+xml" => "svg",
        "image/bmp" => "bmp",
        "video/mp4" => "mp4",
        "video/webm" => "webm",
        "video/ogg" => "ogv",
        "video/quicktime" => "mov",
        "video/x-matroska" => "mkv",
        "video/x-msvideo" => "avi",
        "video/mpeg" => "mpeg",
        "audio/mpeg" => "mp3",
        "audio/wav" => "wav",
        "audio/ogg" => "ogg",
        "audio/mp4" => "m4a",
        "audio/aac" => "aac",
        "audio/flac" => "flac",
        "audio/webm" => "webm",
        "application/pdf" => "pdf",
        "application/zip" => "zip",
        "text/plain" => "txt",
        "text/csv" => "csv",
        "text/markdown" => "md",
        "application/json" => "json",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document" => "docx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" => "xlsx",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation" => "pptx",
        _ => "bin",
    }
}

fn relative_asset_path(key: &str, mime: &str) -> String {
    let base = mime.split(';').next().unwrap_or("").trim();
    let cat = if base.starts_with("image/") {
        "images"
    } else if base.starts_with("video/") {
        "videos"
    } else {
        "files"
    };
    format!("{cat}/{key}.{}", extension_for_mime(base))
}

fn validate_asset_location(root: &Path, key: &str, rel: &str) -> Result<PathBuf, StoreError> {
    if !is_hex64(key) {
        return Err(StoreError::BadRequest("Invalid asset key".into()));
    }
    let valid_prefix =
        rel.starts_with("images/") || rel.starts_with("videos/") || rel.starts_with("files/");
    if !valid_prefix || rel.contains("..") {
        return Err(StoreError::BadRequest("Invalid asset path".into()));
    }
    let file = root.join(rel);
    if let Some(parent) = file.parent() {
        if let Ok(m) = fs::symlink_metadata(parent) {
            if m.file_type().is_symlink() {
                return Err(StoreError::BadRequest("Unexpected linked directory".into()));
            }
        }
    }
    if let Ok(m) = fs::symlink_metadata(&file) {
        if m.file_type().is_symlink() {
            return Err(StoreError::BadRequest("Unexpected linked attachment".into()));
        }
    }
    Ok(file)
}

#[cfg(unix)]
fn sync_dir(dir: &Path) {
    if let Ok(f) = File::open(dir) {
        let _ = f.sync_all();
    }
}

#[cfg(not(unix))]
fn sync_dir(_dir: &Path) {}

#[derive(Deserialize)]
struct MinimalBlockCheck {
    #[serde(rename = "id")]
    _id: String,
    #[serde(rename = "type")]
    _kind: String,
}

#[derive(Deserialize)]
struct MinimalPageCheck {
    id: String,
    #[serde(rename = "title")]
    _title: String,
    #[serde(rename = "blocks")]
    _blocks: Vec<MinimalBlockCheck>,
}

#[derive(Deserialize)]
struct MinimalDbCheck {
    id: String,
    #[serde(rename = "columns")]
    _columns: Vec<Box<RawValue>>,
    #[serde(rename = "order")]
    _order: Vec<Box<RawValue>>,
}

fn validate_page_raw(key: &str, raw: &str) -> bool {
    matches!(serde_json::from_str::<MinimalPageCheck>(raw), Ok(p) if p.id == key)
}

fn validate_db_raw(key: &str, raw: &str) -> bool {
    matches!(serde_json::from_str::<MinimalDbCheck>(raw), Ok(d) if d.id == key)
}

#[derive(Deserialize)]
struct RawWorkspaceInput {
    schema: i64,
    #[serde(default)]
    name: Option<Box<RawValue>>,
    #[serde(default)]
    home: Option<Box<RawValue>>,
    #[serde(default)]
    favorites: Option<Box<RawValue>>,
    pages: VecMapRaw,
    dbs: VecMapRaw,
    #[serde(flatten)]
    extra: HashMap<String, Box<RawValue>>,
}

struct VecMapRaw {
    order: Vec<String>,
    map: HashMap<String, Box<RawValue>>,
}

impl<'de> Deserialize<'de> for VecMapRaw {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Visitor;
        impl<'de> serde::de::Visitor<'de> for Visitor {
            type Value = VecMapRaw;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("a JSON object map")
            }
            fn visit_map<A: serde::de::MapAccess<'de>>(
                self,
                mut access: A,
            ) -> Result<Self::Value, A::Error> {
                let cap = access.size_hint().unwrap_or(0);
                let mut order = Vec::with_capacity(cap);
                let mut map = HashMap::with_capacity(cap);
                while let Some((k, v)) = access.next_entry::<String, Box<RawValue>>()? {
                    if !map.contains_key(&k) {
                        order.push(k.clone());
                    }
                    map.insert(k, v);
                }
                Ok(VecMapRaw { order, map })
            }
        }
        deserializer.deserialize_map(Visitor)
    }
}

#[derive(Deserialize)]
struct RawStatePutRequest {
    base: i64,
    #[serde(default)]
    label: Option<String>,
    #[serde(default)]
    doc: Option<Box<RawValue>>,
    #[serde(default)]
    delta: Option<Box<RawValue>>,
}

#[derive(Deserialize)]
struct RawDeltaInput {
    #[serde(default)]
    home: Option<Box<RawValue>>,
    #[serde(default)]
    name: Option<Box<RawValue>>,
    #[serde(default)]
    favorites: Option<Box<RawValue>>,
    #[serde(default)]
    pages: Option<VecMapRaw>,
    #[serde(default)]
    dbs: Option<VecMapRaw>,
    #[serde(default)]
    page_order: Option<Vec<String>>,
    #[serde(flatten)]
    unknown: HashMap<String, Box<RawValue>>,
}

struct ValidatedOverlay {
    name: Option<Box<RawValue>>,
    home: Option<Box<RawValue>>,
    favorites: Option<Box<RawValue>>,
    page_upserts: HashMap<String, Box<RawValue>>,
    page_deletes: HashSet<String>,
    next_page_order: Vec<String>,
    db_upserts: HashMap<String, Box<RawValue>>,
    db_deletes: HashSet<String>,
    next_db_order: Vec<String>,
}

struct ShardedHead {
    rev: i64,
    schema: i64,
    name: Box<RawValue>,
    home: Box<RawValue>,
    favorites: Box<RawValue>,
    extra: HashMap<String, Box<RawValue>>,
    page_order: Vec<String>,
    pages: HashMap<String, Box<RawValue>>,
    db_order: Vec<String>,
    dbs: HashMap<String, Box<RawValue>>,
    wire_json: Bytes,
}

impl ShardedHead {
    fn from_raw_doc(rev: i64, edited: i64, raw_doc_bytes: &[u8]) -> Result<Self, StoreError> {
        let parsed: RawWorkspaceInput = serde_json::from_slice(raw_doc_bytes)
            .map_err(|_| StoreError::Unprocessable("Invalid workspace".into()))?;
        if parsed.schema != 1 {
            return Err(StoreError::Unprocessable("Invalid workspace".into()));
        }
        for k in &parsed.pages.order {
            if let Some(rv) = parsed.pages.map.get(k) {
                if !validate_page_raw(k, rv.get()) {
                    return Err(StoreError::Unprocessable("Invalid workspace".into()));
                }
            }
        }
        for k in &parsed.dbs.order {
            if let Some(rv) = parsed.dbs.map.get(k) {
                if !validate_db_raw(k, rv.get()) {
                    return Err(StoreError::Unprocessable("Invalid workspace".into()));
                }
            }
        }
        let null_raw = || RawValue::from_string("null".into()).unwrap();
        let empty_arr = || RawValue::from_string("[]".into()).unwrap();
        let empty_str = || RawValue::from_string("\"\"".into()).unwrap();
        let mut head = Self {
            rev,
            schema: parsed.schema,
            name: parsed.name.unwrap_or_else(empty_str),
            home: parsed.home.unwrap_or_else(null_raw),
            favorites: parsed.favorites.unwrap_or_else(empty_arr),
            extra: parsed.extra,
            page_order: parsed.pages.order,
            pages: parsed.pages.map,
            db_order: parsed.dbs.order,
            dbs: parsed.dbs.map,
            wire_json: Bytes::new(),
        };
        let doc_bytes = head.assemble_doc_bytes();
        head.wire_json = build_state_wire(rev, edited, &doc_bytes);
        Ok(head)
    }

    fn assemble_doc_bytes(&self) -> Vec<u8> {
        let mut est = 128 + self.pages.len() * 320 + self.dbs.len() * 512;
        if !self.wire_json.is_empty() {
            est = self.wire_json.len() + 256;
        }
        let mut out = Vec::with_capacity(est);
        out.extend_from_slice(b"{\"schema\":");
        out.extend_from_slice(self.schema.to_string().as_bytes());
        out.extend_from_slice(b",\"name\":");
        out.extend_from_slice(self.name.get().as_bytes());
        out.extend_from_slice(b",\"home\":");
        out.extend_from_slice(self.home.get().as_bytes());
        out.extend_from_slice(b",\"favorites\":");
        out.extend_from_slice(self.favorites.get().as_bytes());
        for (k, v) in &self.extra {
            out.push(b',');
            let _ = serde_json::to_writer(&mut out, k);
            out.push(b':');
            out.extend_from_slice(v.get().as_bytes());
        }
        out.extend_from_slice(b",\"pages\":{");
        let mut first = true;
        for id in &self.page_order {
            if let Some(rv) = self.pages.get(id) {
                if !first {
                    out.push(b',');
                }
                first = false;
                let _ = serde_json::to_writer(&mut out, id);
                out.push(b':');
                out.extend_from_slice(rv.get().as_bytes());
            }
        }
        out.extend_from_slice(b"},\"dbs\":{");
        first = true;
        for id in &self.db_order {
            if let Some(rv) = self.dbs.get(id) {
                if !first {
                    out.push(b',');
                }
                first = false;
                let _ = serde_json::to_writer(&mut out, id);
                out.push(b':');
                out.extend_from_slice(rv.get().as_bytes());
            }
        }
        out.extend_from_slice(b"}}");
        out
    }

    /// Validate and stage a delta WITHOUT mutating `self` (commit-then-publish).
    fn stage_delta(&self, delta: RawDeltaInput) -> Result<ValidatedOverlay, StoreError> {
        if !delta.unknown.is_empty() {
            return Err(StoreError::BadRequest("Invalid workspace delta".into()));
        }

        let mut page_upserts = HashMap::new();
        let mut page_deletes = HashSet::new();
        let mut added_pages = Vec::new();
        if let Some(pmap) = delta.pages {
            for k in pmap.order {
                if let Some(rv) = pmap.map.get(&k) {
                    let s = rv.get().trim();
                    if s == "null" {
                        page_deletes.insert(k);
                    } else {
                        if !validate_page_raw(&k, s) {
                            return Err(StoreError::Unprocessable("Invalid workspace".into()));
                        }
                        if !self.pages.contains_key(&k) {
                            added_pages.push(k.clone());
                        }
                        page_upserts.insert(k, rv.clone());
                    }
                }
            }
        }

        let mut db_upserts = HashMap::new();
        let mut db_deletes = HashSet::new();
        let mut added_dbs = Vec::new();
        if let Some(dmap) = delta.dbs {
            for k in dmap.order {
                if let Some(rv) = dmap.map.get(&k) {
                    let s = rv.get().trim();
                    if s == "null" {
                        db_deletes.insert(k);
                    } else {
                        if !validate_db_raw(&k, s) {
                            return Err(StoreError::Unprocessable("Invalid workspace".into()));
                        }
                        if !self.dbs.contains_key(&k) {
                            added_dbs.push(k.clone());
                        }
                        db_upserts.insert(k, rv.clone());
                    }
                }
            }
        }

        let next_page_order = if let Some(ord) = delta.page_order {
            let mut next_keys: HashSet<&str> = self.pages.keys().map(String::as_str).collect();
            for k in &page_deletes {
                next_keys.remove(k.as_str());
            }
            for k in page_upserts.keys() {
                next_keys.insert(k.as_str());
            }
            if ord.len() != next_keys.len() {
                return Err(StoreError::BadRequest("Incomplete page order".into()));
            }
            let mut seen = HashSet::with_capacity(ord.len());
            for id in &ord {
                if !seen.insert(id.as_str()) || !next_keys.contains(id.as_str()) {
                    return Err(StoreError::BadRequest("Incomplete page order".into()));
                }
            }
            ord
        } else {
            let mut ord: Vec<String> = self
                .page_order
                .iter()
                .filter(|id| !page_deletes.contains(*id))
                .cloned()
                .collect();
            ord.extend(added_pages);
            ord
        };

        let mut next_db_order: Vec<String> = self
            .db_order
            .iter()
            .filter(|id| !db_deletes.contains(*id))
            .cloned()
            .collect();
        next_db_order.extend(added_dbs);

        Ok(ValidatedOverlay {
            name: delta.name,
            home: delta.home,
            favorites: delta.favorites,
            page_upserts,
            page_deletes,
            next_page_order,
            db_upserts,
            db_deletes,
            next_db_order,
        })
    }

    /// Assemble full document bytes from immutable `self` + staged overlay (zero full clone).
    fn assemble_doc_bytes_with_overlay(&self, ov: &ValidatedOverlay) -> Vec<u8> {
        let mut est = 128 + ov.next_page_order.len() * 320 + ov.next_db_order.len() * 512;
        if !self.wire_json.is_empty() {
            est = self.wire_json.len() + 256;
        }
        let mut out = Vec::with_capacity(est);
        out.extend_from_slice(b"{\"schema\":");
        out.extend_from_slice(self.schema.to_string().as_bytes());
        out.extend_from_slice(b",\"name\":");
        out.extend_from_slice(ov.name.as_deref().unwrap_or(&self.name).get().as_bytes());
        out.extend_from_slice(b",\"home\":");
        out.extend_from_slice(ov.home.as_deref().unwrap_or(&self.home).get().as_bytes());
        out.extend_from_slice(b",\"favorites\":");
        out.extend_from_slice(
            ov.favorites
                .as_deref()
                .unwrap_or(&self.favorites)
                .get()
                .as_bytes(),
        );
        for (k, v) in &self.extra {
            out.push(b',');
            let _ = serde_json::to_writer(&mut out, k);
            out.push(b':');
            out.extend_from_slice(v.get().as_bytes());
        }
        out.extend_from_slice(b",\"pages\":{");
        let mut first = true;
        for id in &ov.next_page_order {
            let rv_opt = ov.page_upserts.get(id).or_else(|| {
                if ov.page_deletes.contains(id) {
                    None
                } else {
                    self.pages.get(id)
                }
            });
            if let Some(rv) = rv_opt {
                if !first {
                    out.push(b',');
                }
                first = false;
                let _ = serde_json::to_writer(&mut out, id);
                out.push(b':');
                out.extend_from_slice(rv.get().as_bytes());
            }
        }
        out.extend_from_slice(b"},\"dbs\":{");
        first = true;
        for id in &ov.next_db_order {
            let rv_opt = ov.db_upserts.get(id).or_else(|| {
                if ov.db_deletes.contains(id) {
                    None
                } else {
                    self.dbs.get(id)
                }
            });
            if let Some(rv) = rv_opt {
                if !first {
                    out.push(b',');
                }
                first = false;
                let _ = serde_json::to_writer(&mut out, id);
                out.push(b':');
                out.extend_from_slice(rv.get().as_bytes());
            }
        }
        out.extend_from_slice(b"}}");
        out
    }

    /// Publish an already-committed overlay into memory. Infallible.
    fn apply_staged_overlay(
        &mut self,
        ov: ValidatedOverlay,
        rev: i64,
        edited: i64,
        doc_bytes: &[u8],
    ) {
        if let Some(n) = ov.name {
            self.name = n;
        }
        if let Some(h) = ov.home {
            self.home = h;
        }
        if let Some(f) = ov.favorites {
            self.favorites = f;
        }
        for k in ov.page_deletes {
            self.pages.remove(&k);
        }
        for (k, v) in ov.page_upserts {
            self.pages.insert(k, v);
        }
        self.page_order = ov.next_page_order;
        for k in ov.db_deletes {
            self.dbs.remove(&k);
        }
        for (k, v) in ov.db_upserts {
            self.dbs.insert(k, v);
        }
        self.db_order = ov.next_db_order;
        self.rev = rev;
        self.wire_json = build_state_wire(rev, edited, doc_bytes);
    }
}

enum HeadCache {
    Empty,
    Loaded(Box<ShardedHead>),
    Invalid(String),
}

pub type ScopedPagesSnapshot = (i64, String, Map<String, Value>);

#[derive(Serialize, Deserialize, Clone)]
pub struct HistoryEntry {
    pub rev: i64,
    pub edited: i64,
    pub label: String,
}

pub struct ReceiptMemo<'a> {
    pub request_id: &'a str,
    pub fingerprint: &'a str,
    pub result_json: Value,
}

pub struct Store {
    pub folder: PathBuf,
    pub db_path: PathBuf,
    pub parts_dir: PathBuf,
    pub limits: Limits,
    head_cache: RwLock<HeadCache>,
    write_lock: Mutex<()>,
    part_lock: Mutex<()>,
}

impl Store {
    pub fn open(folder: PathBuf, limits: Limits) -> Result<Self, StoreError> {
        fs::create_dir_all(&folder).map_err(|e| StoreError::Internal(e.to_string()))?;
        for name in ["images", "videos", "files", "uploads", "backups"] {
            let sub = folder.join(name);
            if let Ok(m) = fs::symlink_metadata(&sub) {
                if m.file_type().is_symlink() {
                    return Err(StoreError::BadRequest(
                        "Unexpected linked storage directory".into(),
                    ));
                }
            }
            fs::create_dir_all(&sub).map_err(|e| StoreError::Internal(e.to_string()))?;
        }
        let db_path = folder.join("notebook.sqlite3");
        let parts_dir = folder.join("uploads");

        let con = Connection::open(&db_path).map_err(|e| StoreError::Internal(e.to_string()))?;
        con.busy_timeout(Duration::from_secs(8))
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        let has_legacy: Option<i64> = con
            .query_row(
                "SELECT 1 FROM sqlite_master WHERE name='chunks'",
                [],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        if has_legacy.is_some() {
            return Err(StoreError::BadRequest(
                "Legacy database. Run ops/backup.py restore DATA_DIR NEW_DIR before upgrading."
                    .into(),
            ));
        }
        con.execute_batch(
            "PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS versions (
                rev INTEGER PRIMARY KEY AUTOINCREMENT, edited INTEGER NOT NULL,
                label TEXT NOT NULL, content BLOB NOT NULL);
            CREATE TABLE IF NOT EXISTS receipts (
                request_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, fingerprint TEXT NOT NULL,
                result BLOB NOT NULL);
            CREATE TABLE IF NOT EXISTS assets (
                id TEXT PRIMARY KEY, media TEXT NOT NULL, created INTEGER NOT NULL, size INTEGER NOT NULL,
                path TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS completed (
                fingerprint TEXT PRIMARY KEY, asset_id TEXT NOT NULL REFERENCES assets(id));",
        )
        .map_err(|e| StoreError::Internal(e.to_string()))?;

        let store = Self {
            folder,
            db_path,
            parts_dir,
            limits,
            head_cache: RwLock::new(HeadCache::Empty),
            write_lock: Mutex::new(()),
            part_lock: Mutex::new(()),
        };
        store.warm_head_cache()?;
        Ok(store)
    }

    fn connect(&self) -> Result<Connection, StoreError> {
        let con = Connection::open(&self.db_path).map_err(|e| StoreError::Internal(e.to_string()))?;
        con.busy_timeout(Duration::from_secs(8))
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        Ok(con)
    }

    /// Stable workspace identifier tied to this store's canonical SQLite path
    /// (does not change when the user renames the workspace title).
    pub fn workspace_id(&self) -> String {
        let canonical = fs::canonicalize(&self.db_path).unwrap_or_else(|_| self.db_path.clone());
        let hash = Sha256::digest(canonical.to_string_lossy().as_bytes());
        format!("ws_{}", &hex::encode(hash)[..16])
    }

    fn warm_head_cache(&self) -> Result<(), StoreError> {
        // Fail closed: invalidate cache BEFORE attempting disk reload so no caller
        // can observe stale memory if reload fails partway through.
        *self.head_cache.write().unwrap() =
            HeadCache::Invalid("Workspace head cache reload in progress".into());
        let loaded = (|| -> Result<HeadCache, StoreError> {
            let con = self.connect()?;
            let row: Option<(i64, i64, Vec<u8>)> = con
                .query_row(
                    "SELECT rev, edited, content FROM versions ORDER BY rev DESC LIMIT 1",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()
                .map_err(|e| StoreError::Internal(e.to_string()))?;
            if let Some((rev, edited, gz)) = row {
                let mut dec = GzDecoder::new(&gz[..]);
                let mut doc_bytes = Vec::new();
                dec.read_to_end(&mut doc_bytes)
                    .map_err(|e| StoreError::Internal(e.to_string()))?;
                let head = ShardedHead::from_raw_doc(rev, edited, &doc_bytes)?;
                Ok(HeadCache::Loaded(Box::new(head)))
            } else {
                Ok(HeadCache::Empty)
            }
        })();
        match loaded {
            Ok(state) => {
                *self.head_cache.write().unwrap() = state;
                Ok(())
            }
            Err(err) => {
                let reason = format!("Workspace cache invalid: {err:?}");
                *self.head_cache.write().unwrap() = HeadCache::Invalid(reason.clone());
                Err(StoreError::Internal(reason))
            }
        }
    }

    fn ensure_cache_ready(&self) -> Result<(), StoreError> {
        let needs_reload = matches!(*self.head_cache.read().unwrap(), HeadCache::Invalid(_));
        if needs_reload {
            self.warm_head_cache()?;
        }
        Ok(())
    }

    pub fn current_rev(&self) -> Result<i64, StoreError> {
        self.ensure_cache_ready()?;
        match *self.head_cache.read().unwrap() {
            HeadCache::Loaded(ref cached) => Ok(cached.rev),
            HeadCache::Empty => Ok(0),
            HeadCache::Invalid(ref msg) => Err(StoreError::Internal(msg.clone())),
        }
    }

    pub fn read_head_bytes(&self) -> Result<Bytes, StoreError> {
        self.ensure_cache_ready()?;
        match *self.head_cache.read().unwrap() {
            HeadCache::Loaded(ref cached) => Ok(cached.wire_json.clone()),
            HeadCache::Empty => Ok(Bytes::from_static(b"{\"rev\":0,\"doc\":null}")),
            HeadCache::Invalid(ref msg) => Err(StoreError::Internal(msg.clone())),
        }
    }

    pub fn read_head_parsed(&self) -> Result<(i64, Option<Value>), StoreError> {
        self.ensure_cache_ready()?;
        let guard = self.head_cache.read().unwrap();
        match *guard {
            HeadCache::Loaded(ref head) => {
                let bytes = head.assemble_doc_bytes();
                let val: Value = serde_json::from_slice(&bytes)
                    .map_err(|e| StoreError::Internal(e.to_string()))?;
                Ok((head.rev, Some(val)))
            }
            HeadCache::Empty => Ok((0, None)),
            HeadCache::Invalid(ref msg) => Err(StoreError::Internal(msg.clone())),
        }
    }

    pub fn read_scoped_pages(
        &self,
        page_ids: &[String],
    ) -> Result<Option<ScopedPagesSnapshot>, StoreError> {
        self.ensure_cache_ready()?;
        let guard = self.head_cache.read().unwrap();
        match *guard {
            HeadCache::Loaded(ref head) => {
                let mut out = Map::new();
                for pid in page_ids {
                    if let Some(rv) = head.pages.get(pid) {
                        if let Ok(v) = serde_json::from_str::<Value>(rv.get()) {
                            out.insert(pid.clone(), v);
                        }
                    }
                }
                let ws_name: String = serde_json::from_str(head.name.get()).unwrap_or_default();
                Ok(Some((head.rev, ws_name, out)))
            }
            HeadCache::Empty => Ok(None),
            HeadCache::Invalid(ref msg) => Err(StoreError::Internal(msg.clone())),
        }
    }

    pub fn read_version_bytes(&self, rev: i64) -> Result<Option<Bytes>, StoreError> {
        self.ensure_cache_ready()?;
        if let HeadCache::Loaded(ref cached) = *self.head_cache.read().unwrap() {
            if cached.rev == rev {
                return Ok(Some(cached.wire_json.clone()));
            }
        }
        let con = self.connect()?;
        let row: Option<(i64, i64, Vec<u8>)> = con
            .query_row(
                "SELECT rev, edited, content FROM versions WHERE rev=?",
                params![rev],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        let Some((r, edited, gz)) = row else {
            return Ok(None);
        };
        let mut dec = GzDecoder::new(&gz[..]);
        let mut doc_bytes = Vec::new();
        dec.read_to_end(&mut doc_bytes)
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        Ok(Some(build_state_wire(r, edited, &doc_bytes)))
    }

    pub fn history(&self) -> Result<Vec<HistoryEntry>, StoreError> {
        let con = self.connect()?;
        let mut stmt = con
            .prepare("SELECT rev, edited, label FROM versions ORDER BY rev DESC")
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        let rows = stmt
            .query_map([], |r| {
                Ok(HistoryEntry {
                    rev: r.get(0)?,
                    edited: r.get(1)?,
                    label: r.get(2)?,
                })
            })
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item.map_err(|e| StoreError::Internal(e.to_string()))?);
        }
        Ok(out)
    }

    pub fn receipt(&self, request_id: &str) -> Result<Option<(String, Value)>, StoreError> {
        let con = self.connect()?;
        let row: Option<(String, Vec<u8>)> = con
            .query_row(
                "SELECT fingerprint, result FROM receipts WHERE request_id=?1",
                params![request_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        match row {
            Some((fp, bytes)) => {
                let v: Value =
                    serde_json::from_slice(&bytes).map_err(|e| StoreError::Internal(e.to_string()))?;
                Ok(Some((fp, v)))
            }
            None => Ok(None),
        }
    }

    pub fn commit_raw_request(&self, body: &[u8]) -> Result<i64, StoreError> {
        let req: RawStatePutRequest = serde_json::from_slice(body)
            .map_err(|_| StoreError::Unprocessable("Invalid base".into()))?;
        let label = req.label.as_deref().unwrap_or("");
        self.commit_parts(req.base, req.doc.as_deref(), req.delta.as_deref(), label, None)
    }

    pub fn commit_delta_json(
        &self,
        base: i64,
        delta_json: &str,
        label: &str,
        memo: Option<ReceiptMemo<'_>>,
    ) -> Result<i64, StoreError> {
        let raw = RawValue::from_string(delta_json.to_string())
            .map_err(|_| StoreError::BadRequest("Invalid delta JSON".into()))?;
        self.commit_parts(base, None, Some(&raw), label, memo)
    }

    pub fn commit_full_doc(
        &self,
        base: i64,
        doc: &Value,
        label: &str,
        memo: Option<ReceiptMemo<'_>>,
    ) -> Result<i64, StoreError> {
        let s = serde_json::to_string(doc).map_err(|e| StoreError::Internal(e.to_string()))?;
        let raw = RawValue::from_string(s)
            .map_err(|_| StoreError::Unprocessable("Invalid workspace".into()))?;
        self.commit_parts(base, Some(&raw), None, label, memo)
    }

    fn commit_parts(
        &self,
        base: i64,
        doc_raw: Option<&RawValue>,
        delta_raw: Option<&RawValue>,
        label: &str,
        memo: Option<ReceiptMemo<'_>>,
    ) -> Result<i64, StoreError> {
        let _guard = self.write_lock.lock().unwrap();
        self.ensure_cache_ready()?;
        let edited = now_ms();
        let short_label: String = label.chars().take(160).collect();

        if let Some(d_raw) = delta_raw {
            if doc_raw.is_some() {
                return Err(StoreError::Unprocessable(
                    "Full document required for initialization".into(),
                ));
            }
            let delta: RawDeltaInput = serde_json::from_str(d_raw.get())
                .map_err(|_| StoreError::BadRequest("Invalid workspace delta".into()))?;

            // Phase 1 (Immutable Staging): validate & assemble bytes WITHOUT mutating head_cache.
            // Readers remain unblocked during gzip + SQLite commit.
            let (overlay, doc_bytes) = {
                let head_guard = self.head_cache.read().unwrap();
                let head = match *head_guard {
                    HeadCache::Loaded(ref h) => h,
                    HeadCache::Empty => {
                        return Err(StoreError::Unprocessable(
                            "Full document required for initialization".into(),
                        ));
                    }
                    HeadCache::Invalid(ref msg) => {
                        return Err(StoreError::Internal(msg.clone()));
                    }
                };
                if head.rev != base {
                    return Err(StoreError::Conflict(serde_json::json!({ "rev": head.rev })));
                }
                let overlay = head.stage_delta(delta)?;
                let doc_bytes = head.assemble_doc_bytes_with_overlay(&overlay);
                if self.limits.max_document > 0 && doc_bytes.len() > self.limits.max_document {
                    return Err(StoreError::TooLarge("Workspace metadata too large".into()));
                }
                (overlay, doc_bytes)
            };

            // Phase 2 (Durable Commit): write to SQLite BEFORE touching in-memory head_cache.
            let rev = match self.persist_version(base, edited, &short_label, &doc_bytes, memo) {
                Ok(r) => r,
                Err(StoreError::Conflict(v)) => {
                    // Disk advanced externally ahead of our cache; reload or fail closed.
                    self.warm_head_cache()?;
                    return Err(StoreError::Conflict(v));
                }
                Err(e) => {
                    // Head cache was never mutated; untouched committed snapshot remains valid.
                    return Err(e);
                }
            };

            // Phase 3 (Atomic Publish): SQLite commit succeeded; infallibly publish overlay.
            let mut head_guard = self.head_cache.write().unwrap();
            match *head_guard {
                HeadCache::Loaded(ref mut head) => {
                    head.apply_staged_overlay(overlay, rev, edited, &doc_bytes);
                }
                _ => {
                    drop(head_guard);
                    self.warm_head_cache()?;
                }
            }
            return Ok(rev);
        }

        let Some(full_raw) = doc_raw else {
            return Err(StoreError::Unprocessable("Invalid workspace".into()));
        };
        let mut next_head = ShardedHead::from_raw_doc(base, edited, full_raw.get().as_bytes())?;
        let doc_bytes = next_head.assemble_doc_bytes();
        if self.limits.max_document > 0 && doc_bytes.len() > self.limits.max_document {
            return Err(StoreError::TooLarge("Workspace metadata too large".into()));
        }
        let rev = match self.persist_version(base, edited, &short_label, &doc_bytes, memo) {
            Ok(r) => r,
            Err(StoreError::Conflict(v)) => {
                self.warm_head_cache()?;
                return Err(StoreError::Conflict(v));
            }
            Err(e) => return Err(e),
        };
        next_head.rev = rev;
        next_head.wire_json = build_state_wire(rev, edited, &doc_bytes);
        *self.head_cache.write().unwrap() = HeadCache::Loaded(Box::new(next_head));
        Ok(rev)
    }

    fn persist_version(
        &self,
        base: i64,
        edited: i64,
        short_label: &str,
        doc_bytes: &[u8],
        memo: Option<ReceiptMemo<'_>>,
    ) -> Result<i64, StoreError> {
        let mut enc = GzEncoder::new(Vec::with_capacity(doc_bytes.len() / 3), Compression::new(4));
        enc.write_all(doc_bytes)
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        let gz_bytes = enc.finish().map_err(|e| StoreError::Internal(e.to_string()))?;

        let mut con = self.connect()?;
        let tx = con
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        let current: i64 = tx
            .query_row("SELECT COALESCE(MAX(rev),0) FROM versions", [], |r| r.get(0))
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        if current != base {
            return Err(StoreError::Conflict(serde_json::json!({ "rev": current })));
        }
        if let Some(ref m) = memo {
            let exists: Option<i64> = tx
                .query_row(
                    "SELECT 1 FROM receipts WHERE request_id=?1",
                    params![m.request_id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| StoreError::Internal(e.to_string()))?;
            if exists.is_some() {
                return Err(StoreError::Conflict(serde_json::json!({ "rev": current })));
            }
        }
        tx.execute(
            "INSERT INTO versions(edited, label, content) VALUES (?1, ?2, ?3)",
            params![edited, short_label, gz_bytes],
        )
        .map_err(|e| StoreError::Internal(e.to_string()))?;
        let rev = tx.last_insert_rowid();
        if let Some(mut m) = memo {
            if let Some(obj) = m.result_json.as_object_mut() {
                obj.insert("revision".into(), serde_json::json!(rev));
            }
            let encoded = serde_json::to_vec(&m.result_json)
                .map_err(|e| StoreError::Internal(e.to_string()))?;
            tx.execute(
                "INSERT INTO receipts VALUES (?1, ?2, ?3, ?4)",
                params![m.request_id, rev, m.fingerprint, encoded],
            )
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        }
        tx.execute("DELETE FROM receipts WHERE rev <= ?1", params![rev - 512])
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        if rev > 80 && rev % 8 == 0 {
            tx.execute(
                "DELETE FROM versions WHERE rev <= ?1
                 AND rev NOT IN (SELECT MAX(rev) FROM versions WHERE edited > ?2 GROUP BY edited/3600000)
                 AND rev NOT IN (SELECT MAX(rev) FROM versions WHERE edited > ?3 GROUP BY edited/86400000)",
                params![rev - 64, edited - 7 * 86_400_000, edited - 31 * 86_400_000],
            )
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        }
        tx.commit().map_err(|e| StoreError::Internal(e.to_string()))?;
        Ok(rev)
    }

    pub fn partial_info(&self, fingerprint: &str) -> Result<Value, StoreError> {
        if !is_hex64(fingerprint) {
            return Err(StoreError::BadRequest("Invalid fingerprint".into()));
        }
        let con = self.connect()?;
        let hit: Option<(String, i64)> = con
            .query_row(
                "SELECT assets.id, assets.size FROM completed JOIN assets ON assets.id=completed.asset_id WHERE fingerprint=?1",
                params![fingerprint],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        if let Some((id, size)) = hit {
            let _ = self.asset_entry(&id)?;
            return Ok(serde_json::json!({ "id": id, "offset": size }));
        }
        let part_path = self.parts_dir.join(format!("{fingerprint}.part"));
        let offset = fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);
        Ok(serde_json::json!({ "offset": offset }))
    }

    pub fn put_partial(
        &self,
        fingerprint: &str,
        start: u64,
        total: u64,
        data: &[u8],
        media: &str,
    ) -> Result<(bool, Value), StoreError> {
        if !is_hex64(fingerprint) {
            return Err(StoreError::BadRequest("Invalid fingerprint".into()));
        }
        if self.limits.max_file > 0 && total > self.limits.max_file {
            return Err(StoreError::TooLarge("Size limit exceeded".into()));
        }
        let expected_len = (total.saturating_sub(start)).min(PART_BYTES as u64) as usize;
        if !start.is_multiple_of(PART_BYTES as u64) || start >= total || data.len() != expected_len {
            return Err(StoreError::BadRequest("Invalid part boundary".into()));
        }

        let _guard = self.part_lock.lock().unwrap();
        let state = self.partial_info(fingerprint)?;
        if state.get("id").is_some() {
            return Ok((false, state));
        }
        let cur_offset = state.get("offset").and_then(Value::as_u64).unwrap_or(0);
        let part_path = self.parts_dir.join(format!("{fingerprint}.part"));

        // Clean up abandoned partial uploads older than 7 days
        if start == 0 {
            if let Ok(entries) = fs::read_dir(&self.parts_dir) {
                let cutoff = SystemTime::now().checked_sub(Duration::from_secs(7 * 86400));
                for ent in entries.flatten() {
                    let p = ent.path();
                    if p != part_path && p.extension().and_then(|s| s.to_str()) == Some("part") {
                        if let (Some(cut), Ok(meta)) = (cutoff, p.metadata()) {
                            if let Ok(mt) = meta.modified() {
                                if mt < cut {
                                    let _ = fs::remove_file(&p);
                                }
                            }
                        }
                    }
                }
            }
        }

        let cur_offset = if cur_offset > start && cur_offset < (start + PART_BYTES as u64).min(total) {
            let f = OpenOptions::new()
                .write(true)
                .open(&part_path)
                .map_err(|e| StoreError::Internal(e.to_string()))?;
            f.set_len(start)
                .map_err(|e| StoreError::Internal(e.to_string()))?;
            start
        } else {
            cur_offset
        };

        if cur_offset != start && cur_offset != total {
            return Err(StoreError::Conflict(serde_json::json!({
                "error": "Offset mismatch",
                "code": "offset_mismatch",
                "offset": cur_offset
            })));
        }

        if cur_offset != total {
            let mut f = OpenOptions::new()
                .create(true)
                .append(true)
                .open(&part_path)
                .map_err(|e| StoreError::Internal(e.to_string()))?;
            f.write_all(data)
                .map_err(|e| StoreError::Internal(e.to_string()))?;
            f.sync_data()
                .map_err(|e| StoreError::Internal(e.to_string()))?;
        }

        let offset = fs::metadata(&part_path)
            .map_err(|e| StoreError::Internal(e.to_string()))?
            .len();
        if offset < total {
            return Ok((false, serde_json::json!({ "offset": offset })));
        }

        // Stream-verify SHA-256 tree hash AND whole-file SHA-256 in 4 MiB slices
        let mut f = File::open(&part_path).map_err(|e| StoreError::Internal(e.to_string()))?;
        let mut whole = Sha256::new();
        let mut tree = Sha256::new();
        let mut buf = vec![0u8; PART_BYTES];
        loop {
            let mut filled = 0;
            while filled < PART_BYTES {
                let n = f
                    .read(&mut buf[filled..])
                    .map_err(|e| StoreError::Internal(e.to_string()))?;
                if n == 0 {
                    break;
                }
                filled += n;
            }
            if filled == 0 {
                break;
            }
            let block = &buf[..filled];
            let block_hash = Sha256::digest(block);
            tree.update(block_hash);
            whole.update(block);
        }
        let tree_hex = hex::encode(tree.finalize());
        if tree_hex != fingerprint {
            let _ = fs::remove_file(&part_path);
            return Err(StoreError::Unprocessable(
                "Checksum mismatch. Please select the file again.".into(),
            ));
        }
        let key = hex::encode(whole.finalize());
        self.publish_file(&part_path, &key, total, media, Some(fingerprint))?;
        let _ = fs::remove_file(&part_path);
        Ok((true, serde_json::json!({ "id": key, "offset": total })))
    }

    pub fn publish_file(
        &self,
        source: &Path,
        key: &str,
        size: u64,
        media: &str,
        fingerprint: Option<&str>,
    ) -> Result<String, StoreError> {
        let mut con = self.connect()?;
        let tx = con
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        let existing: Option<(String, i64)> = tx
            .query_row(
                "SELECT path, size FROM assets WHERE id=?1",
                params![key],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| StoreError::Internal(e.to_string()))?;

        let rel_path = match &existing {
            Some((p, sz)) => {
                if *sz as u64 != size {
                    return Err(StoreError::BadRequest("Attachment index size mismatch".into()));
                }
                p.clone()
            }
            None => relative_asset_path(key, media),
        };
        let dest = validate_asset_location(&self.folder, key, &rel_path)?;
        if !dest.exists() {
            if fs::hard_link(source, &dest).is_err() {
                fs::copy(source, &dest).map_err(|e| StoreError::Internal(e.to_string()))?;
            }
            if let Some(parent) = dest.parent() {
                sync_dir(parent);
            }
        }
        if existing.is_none() {
            tx.execute(
                "INSERT INTO assets(id, media, created, size, path) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![key, safe_media_type(media), now_ms(), size as i64, rel_path],
            )
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        }
        if let Some(fp) = fingerprint {
            tx.execute(
                "INSERT OR IGNORE INTO completed VALUES (?1, ?2)",
                params![fp, key],
            )
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        }
        tx.commit().map_err(|e| StoreError::Internal(e.to_string()))?;
        Ok(key.to_string())
    }

    pub fn asset_entry(&self, digest: &str) -> Result<Option<(String, u64, PathBuf)>, StoreError> {
        if !is_hex64(digest) {
            return Ok(None);
        }
        let con = self.connect()?;
        let row: Option<(String, i64, String)> = con
            .query_row(
                "SELECT media, size, path FROM assets WHERE id=?1",
                params![digest],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        let Some((media, size, rel)) = row else {
            return Ok(None);
        };
        let file = validate_asset_location(&self.folder, digest, &rel)?;
        let meta =
            fs::metadata(&file).map_err(|_| StoreError::Internal("Attachment missing".into()))?;
        if !meta.is_file() || meta.len() != size as u64 {
            return Err(StoreError::Internal("Attachment missing or truncated".into()));
        }
        Ok(Some((safe_media_type(&media).to_string(), size as u64, file)))
    }

    pub fn backup_snapshot(&self, dest_dir: &Path) -> Result<Value, StoreError> {
        fs::create_dir_all(dest_dir).map_err(|e| StoreError::Internal(e.to_string()))?;
        for sub in ["images", "videos", "files", "uploads", "backups"] {
            fs::create_dir_all(dest_dir.join(sub))
                .map_err(|e| StoreError::Internal(e.to_string()))?;
        }
        let src_con = self.connect()?;
        let dest_db = dest_dir.join("notebook.sqlite3");
        let mut dst_con =
            Connection::open(&dest_db).map_err(|e| StoreError::Internal(e.to_string()))?;
        {
            let backup = rusqlite::backup::Backup::new(&src_con, &mut dst_con)
                .map_err(|e| StoreError::Internal(e.to_string()))?;
            backup
                .run_to_completion(128, Duration::from_millis(5), None)
                .map_err(|e| StoreError::Internal(e.to_string()))?;
        }
        let check: String = dst_con
            .query_row("PRAGMA integrity_check", [], |r| r.get(0))
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        if check != "ok" {
            return Err(StoreError::Internal("Backup integrity check failed".into()));
        }
        let versions: i64 = dst_con
            .query_row("SELECT COUNT(*) FROM versions", [], |r| r.get(0))
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        let mut stmt = dst_con
            .prepare("SELECT id, size, path FROM assets")
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        let mut files_count = 0usize;
        let mut total_bytes = 0u64;
        let rows = stmt
            .query_map([], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, String>(2)?))
            })
            .map_err(|e| StoreError::Internal(e.to_string()))?;
        for item in rows {
            let (id, size, rel) = item.map_err(|e| StoreError::Internal(e.to_string()))?;
            let src_file = validate_asset_location(&self.folder, &id, &rel)?;
            let dst_file = validate_asset_location(dest_dir, &id, &rel)?;
            let mut in_f =
                File::open(&src_file).map_err(|e| StoreError::Internal(e.to_string()))?;
            let mut out_f =
                File::create(&dst_file).map_err(|e| StoreError::Internal(e.to_string()))?;
            let mut hasher = Sha256::new();
            let mut buf = vec![0u8; CHUNK_BYTES];
            let mut copied = 0u64;
            loop {
                let n = in_f
                    .read(&mut buf)
                    .map_err(|e| StoreError::Internal(e.to_string()))?;
                if n == 0 {
                    break;
                }
                hasher.update(&buf[..n]);
                out_f
                    .write_all(&buf[..n])
                    .map_err(|e| StoreError::Internal(e.to_string()))?;
                copied += n as u64;
            }
            out_f
                .sync_all()
                .map_err(|e| StoreError::Internal(e.to_string()))?;
            if copied != size as u64 || hex::encode(hasher.finalize()) != id {
                return Err(StoreError::Internal(
                    "Backup attachment checksum mismatch".into(),
                ));
            }
            files_count += 1;
            total_bytes += copied;
        }
        let web_access_src = self.folder.join("web-access.sqlite3");
        let mut web_access_backed_up = false;
        if web_access_src.is_file() {
            let src_acc = Connection::open(&web_access_src)
                .map_err(|e| StoreError::Internal(e.to_string()))?;
            src_acc
                .busy_timeout(Duration::from_secs(8))
                .map_err(|e| StoreError::Internal(e.to_string()))?;
            let dest_acc_path = dest_dir.join("web-access.sqlite3");
            let mut dst_acc = Connection::open(&dest_acc_path)
                .map_err(|e| StoreError::Internal(e.to_string()))?;
            {
                let acc_backup = rusqlite::backup::Backup::new(&src_acc, &mut dst_acc)
                    .map_err(|e| StoreError::Internal(e.to_string()))?;
                acc_backup
                    .run_to_completion(128, Duration::from_millis(5), None)
                    .map_err(|e| StoreError::Internal(e.to_string()))?;
            }
            let acc_check: String = dst_acc
                .query_row("PRAGMA integrity_check", [], |r| r.get(0))
                .map_err(|e| StoreError::Internal(e.to_string()))?;
            if acc_check != "ok" {
                return Err(StoreError::Internal(
                    "Backup web-access integrity check failed".into(),
                ));
            }
            drop(dst_acc);
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(&dest_acc_path, fs::Permissions::from_mode(0o600));
            }
            web_access_backed_up = true;
        }

        for sub in ["images", "videos", "files"] {
            sync_dir(&dest_dir.join(sub));
        }
        sync_dir(dest_dir);
        Ok(serde_json::json!({
            "versions": versions,
            "files": files_count,
            "bytes": total_bytes,
            "web_access_backed_up": web_access_backed_up,
            "engine": "rust-core"
        }))
    }
}

fn build_state_wire(rev: i64, edited: i64, doc_bytes: &[u8]) -> Bytes {
    let prefix = format!("{{\"rev\":{rev},\"edited\":{edited},\"doc\":");
    let mut out = Vec::with_capacity(prefix.len() + doc_bytes.len() + 1);
    out.extend_from_slice(prefix.as_bytes());
    out.extend_from_slice(doc_bytes);
    out.push(b'}');
    Bytes::from(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;
    use std::thread;

    fn fresh_temp_dir(tag: &str) -> PathBuf {
        let mut r = [0u8; 8];
        rand::RngCore::fill_bytes(&mut rand::rngs::OsRng, &mut r);
        let dir = std::env::temp_dir().join(format!("boundless-store-{tag}-{}", hex::encode(r)));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn base_init_request(title: &str) -> Vec<u8> {
        serde_json::json!({
            "base": 0,
            "doc": {
                "schema": 1,
                "name": "test",
                "home": "p",
                "favorites": [],
                "pages": {
                    "p": { "id": "p", "title": title, "blocks": [] }
                },
                "dbs": {}
            }
        })
        .to_string()
        .into_bytes()
    }

    #[test]
    fn rollback_discards_uncommitted_changes() {
        let dir = fresh_temp_dir("rollback");
        let limits = Limits {
            max_document: 64 << 20,
            max_file: 0,
        };
        let s = Store::open(dir.clone(), limits.clone()).unwrap();
        assert_eq!(s.commit_raw_request(&base_init_request("original")).unwrap(), 1);

        let conn = Connection::open(dir.join("notebook.sqlite3")).unwrap();
        conn.execute_batch(
            "CREATE TRIGGER inject_failure BEFORE INSERT ON versions \
             BEGIN SELECT RAISE(ABORT,'injected failure'); END;",
        )
        .unwrap();

        let delta = serde_json::json!({
            "pages": { "p": { "id": "p", "title": "uncommitted", "blocks": [] } }
        });
        let failed = s
            .commit_delta_json(1, &delta.to_string(), "test", None)
            .unwrap_err();
        assert!(format!("{failed:?}").contains("injected failure"));

        // Memory cache must STILL show "original" even BEFORE reopening!
        let head_mid: Value = serde_json::from_slice(&s.read_head_bytes().unwrap()).unwrap();
        assert_eq!(head_mid["doc"]["pages"]["p"]["title"], "original");

        conn.execute_batch("DROP TRIGGER inject_failure").unwrap();
        let unrelated = serde_json::json!({ "name": "unrelated" });
        assert_eq!(
            s.commit_delta_json(1, &unrelated.to_string(), "unrelated", None)
                .unwrap(),
            2
        );
        drop(s);
        drop(conn);

        let reopened = Store::open(dir.clone(), limits).unwrap();
        let head: Value = serde_json::from_slice(&reopened.read_head_bytes().unwrap()).unwrap();
        assert_eq!(head["rev"], 2);
        assert_eq!(head["doc"]["name"], "unrelated");
        assert_eq!(head["doc"]["pages"]["p"]["title"], "original");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn cache_reload_error_fails_closed() {
        let dir = fresh_temp_dir("failclosed");
        let limits = Limits {
            max_document: 64 << 20,
            max_file: 0,
        };
        let s = Store::open(dir.clone(), limits).unwrap();
        assert_eq!(s.commit_raw_request(&base_init_request("v1")).unwrap(), 1);

        // Simulate an external write advancing disk to rev 2 with corrupt gzip payload.
        let conn = Connection::open(dir.join("notebook.sqlite3")).unwrap();
        conn.execute(
            "INSERT INTO versions(edited, label, content) VALUES (1, 'corrupt', ?1)",
            params![b"not-valid-gzip".as_slice()],
        )
        .unwrap();

        // Commit against stale base 1 detects SQLite conflict -> attempts cache reload -> fails closed!
        let err = s
            .commit_delta_json(1, r#"{"name":"stale-write"}"#, "stale", None)
            .unwrap_err();
        assert!(matches!(err, StoreError::Internal(_)));

        // Subsequent reads AND writes MUST fail closed rather than serving/mutating stale rev 1.
        assert!(matches!(s.read_head_bytes(), Err(StoreError::Internal(_))));
        assert!(matches!(s.current_rev(), Err(StoreError::Internal(_))));
        assert!(matches!(
            s.commit_delta_json(1, r#"{"name":"must-not-commit"}"#, "stale2", None),
            Err(StoreError::Internal(_))
        ));

        // Once the corrupt row is repaired/removed, the store recovers cleanly on next access.
        conn.execute("DELETE FROM versions WHERE rev = 2", []).unwrap();
        let head: Value = serde_json::from_slice(&s.read_head_bytes().unwrap()).unwrap();
        assert_eq!(head["rev"], 1);
        assert_eq!(head["doc"]["pages"]["p"]["title"], "v1");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn concurrent_writers_enforce_cas_without_corruption() {
        let dir = fresh_temp_dir("concurrent");
        let limits = Limits {
            max_document: 64 << 20,
            max_file: 0,
        };
        let s = Arc::new(Store::open(dir.clone(), limits.clone()).unwrap());
        assert_eq!(s.commit_raw_request(&base_init_request("init")).unwrap(), 1);

        // 8 threads race on the exact same base revision 1 -> exactly 1 wins, 7 get 409 Conflict.
        let mut handles = Vec::new();
        for i in 0..8 {
            let st = Arc::clone(&s);
            handles.push(thread::spawn(move || {
                let delta = serde_json::json!({
                    "pages": { "p": { "id": "p", "title": format!("winner-{i}"), "blocks": [] } }
                });
                st.commit_delta_json(1, &delta.to_string(), &format!("t{i}"), None)
            }));
        }
        let mut winners = 0usize;
        let mut conflicts = 0usize;
        for h in handles {
            match h.join().unwrap() {
                Ok(2) => winners += 1,
                Err(StoreError::Conflict(_)) => conflicts += 1,
                other => panic!("unexpected result: {other:?}"),
            }
        }
        assert_eq!(winners, 1);
        assert_eq!(conflicts, 7);

        // Next, 4 threads perform 10 CAS-retry increments each (40 total commits) concurrently with readers.
        let stop = Arc::new(AtomicBool::new(false));
        let reader_st = Arc::clone(&s);
        let reader_stop = Arc::clone(&stop);
        let reader = thread::spawn(move || {
            let mut reads = 0usize;
            while !reader_stop.load(Ordering::Relaxed) {
                let bytes = reader_st.read_head_bytes().unwrap();
                let v: Value = serde_json::from_slice(&bytes).unwrap();
                assert!(v["rev"].as_i64().unwrap() >= 2);
                reads += 1;
            }
            reads
        });

        let mut writers = Vec::new();
        for w in 0..4 {
            let st = Arc::clone(&s);
            writers.push(thread::spawn(move || {
                for step in 0..10 {
                    loop {
                        let base = st.current_rev().unwrap();
                        let delta = serde_json::json!({
                            "pages": { "p": { "id": "p", "title": format!("w{w}-s{step}"), "blocks": [] } }
                        });
                        match st.commit_delta_json(base, &delta.to_string(), "cas", None) {
                            Ok(_) => break,
                            Err(StoreError::Conflict(_)) => continue,
                            Err(e) => panic!("unexpected error: {e:?}"),
                        }
                    }
                }
            }));
        }
        for h in writers {
            h.join().unwrap();
        }
        stop.store(true, Ordering::Relaxed);
        assert!(reader.join().unwrap() > 0);
        assert_eq!(s.current_rev().unwrap(), 42);

        drop(s);
        let reopened = Store::open(dir.clone(), limits).unwrap();
        assert_eq!(reopened.current_rev().unwrap(), 42);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn live_hot_backup_under_active_writes_includes_web_access() {
        let dir = fresh_temp_dir("hotbk");
        let bk = fresh_temp_dir("hotbk-out");
        let limits = Limits {
            max_document: 64 << 20,
            max_file: 0,
        };
        let s = Arc::new(Store::open(dir.clone(), limits.clone()).unwrap());
        assert_eq!(s.commit_raw_request(&base_init_request("v1")).unwrap(), 1);

        // Create a real web-access.sqlite3 alongside notebook.sqlite3.
        let acc = Connection::open(dir.join("web-access.sqlite3")).unwrap();
        acc.execute_batch(
            "PRAGMA journal_mode=WAL;
             CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
             INSERT INTO meta VALUES ('owner', 'configured');",
        )
        .unwrap();
        drop(acc);

        let stop = Arc::new(AtomicBool::new(false));
        let st_w = Arc::clone(&s);
        let stop_w = Arc::clone(&stop);
        let writer = thread::spawn(move || {
            let mut n = 0usize;
            while !stop_w.load(Ordering::Relaxed) && n < 80 {
                let base = st_w.current_rev().unwrap();
                let delta = serde_json::json!({
                    "pages": { "p": { "id": "p", "title": format!("live-{n}"), "blocks": [] } }
                });
                if st_w.commit_delta_json(base, &delta.to_string(), "live", None).is_ok() {
                    n += 1;
                }
            }
            n
        });

        // Give writer a few commits, then execute online hot backup while writes continue.
        thread::sleep(Duration::from_millis(10));
        let report = s.backup_snapshot(&bk).unwrap();
        stop.store(true, Ordering::Relaxed);
        let wrote = writer.join().unwrap();
        assert!(wrote > 0);
        assert_eq!(report["web_access_backed_up"], true);
        assert!(report["versions"].as_i64().unwrap() >= 1);

        // Delete original dir completely and verify isolated restore from backup alone!
        drop(s);
        fs::remove_dir_all(&dir).unwrap();

        let restored = Store::open(bk.clone(), limits).unwrap();
        let rev = restored.current_rev().unwrap();
        assert!(rev >= 1);
        let acc_restored = Connection::open(bk.join("web-access.sqlite3")).unwrap();
        let owner: String = acc_restored
            .query_row("SELECT v FROM meta WHERE k='owner'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(owner, "configured");
        let _ = fs::remove_dir_all(&bk);
    }
}
