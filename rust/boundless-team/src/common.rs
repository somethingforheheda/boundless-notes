//! Values shared by the HTTP and SQLite boundaries. Never put a SQLite error,
//! secret or untrusted request value in a server log or public response.
pub use axum::{
    body::Body,
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
pub use base64::{
    engine::general_purpose::{STANDARD as B64, URL_SAFE_NO_PAD as URL64},
    Engine as _,
};
use rand::{rngs::OsRng, RngCore};
pub use regex::Regex;
pub use rusqlite::{params, Connection as Db, OptionalExtension};
use rusqlite::{types::ValueRef, Params};
pub use serde_json::{json, Map, Value as J};
pub use sha2::{Digest, Sha256};
pub use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
    sync::{Arc, LazyLock, Mutex},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
pub type Result<T> = std::result::Result<T, Problem>;
pub const VIEW: i64 = 1;
pub const COMMENT: i64 = 2;
pub const CONTENT: i64 = 3;
pub const EDIT: i64 = 4;
pub const FULL: i64 = 5;
pub const DAY: i64 = 86400000;
pub const PART: usize = 4194304;
pub const DENY: &str = "无权访问或内容已移除";
#[derive(Debug)]
pub struct Problem(pub u16, pub J);
pub fn err(code: u16, msg: &str) -> Problem {
    Problem(code, json!({"error":msg,"message":msg}))
}
pub fn denied() -> Problem {
    err(403, DENY)
}
pub fn invalid() -> Problem {
    err(400, "数据格式不正确")
}
pub fn missing() -> Problem {
    err(404, "不存在")
}
pub fn internal() -> Problem {
    err(500, "服务暂时不可用")
}
pub fn need(ok: bool) -> Result<()> {
    ensure(ok, 403, DENY)
}
pub fn ensure(ok: bool, code: u16, message: &str) -> Result<()> {
    if ok {
        Ok(())
    } else {
        Err(err(code, message))
    }
}
impl From<rusqlite::Error> for Problem {
    fn from(e: rusqlite::Error) -> Problem {
        if let Some(c) = e.sqlite_error_code() {
            if matches!(
                c,
                rusqlite::ErrorCode::DatabaseBusy | rusqlite::ErrorCode::DatabaseLocked
            ) {
                return err(503, "工作区正在更新，请稍后重试");
            }
            eprintln!("team sqlite failure {c:?}");
        } else {
            eprintln!("team sqlite result mismatch");
        }
        internal()
    }
}
impl From<std::io::Error> for Problem {
    fn from(e: std::io::Error) -> Problem {
        eprintln!("team I/O failure {:?}", e.kind());
        internal()
    }
}
impl From<serde_json::Error> for Problem {
    fn from(_: serde_json::Error) -> Problem {
        invalid()
    }
}
impl IntoResponse for Problem {
    fn into_response(self) -> Response {
        (
            StatusCode::from_u16(self.0).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR),
            Json(self.1),
        )
            .into_response()
    }
}
pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}
pub fn uid() -> String {
    let mut buf = [0; 12];
    OsRng.fill_bytes(&mut buf);
    hex::encode(buf)
}
pub fn token(n: usize) -> String {
    let mut buf = vec![0u8; n];
    OsRng.fill_bytes(&mut buf);
    URL64.encode(buf)
}
pub fn digest(b: impl AsRef<[u8]>) -> String {
    hex::encode(Sha256::digest(b))
}
pub fn ident(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 120
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
        && !reserved(s)
}
pub fn reserved(s: &str) -> bool {
    matches!(s, "__proto__" | "constructor" | "prototype")
}
pub fn hex64(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
pub fn text(v: &J, limit: usize, blank: bool) -> Result<&str> {
    let bad = || err(422, "请检查输入的内容和长度");
    v.as_str()
        .filter(|s| {
            s.chars().count() <= limit && (blank || !s.trim().is_empty()) && !s.contains('\0')
        })
        .ok_or_else(bad)
}
pub fn level(v: &J, limit: i64) -> Result<i64> {
    v.as_i64()
        .filter(|i| (0..=limit).contains(i))
        .ok_or_else(|| err(422, "权限级别无效"))
}
pub fn opt<'a>(j: &'a J, key: &str, default: &'a str) -> &'a str {
    if j.get(key).is_none() {
        default
    } else {
        j[key].s()
    }
}
pub fn parse(s: &str) -> Result<J> {
    Ok(serde_json::from_str(s)?)
}
pub fn dump(j: &J) -> String {
    j.to_string()
}
pub fn hdr<'a>(h: &'a HeaderMap, k: &str) -> &'a str {
    h.get(k).and_then(|v| v.to_str().ok()).unwrap_or("")
}
pub fn add_header(r: &mut Response, k: &'static str, v: &str) -> Result<()> {
    r.headers_mut().append(k, v.parse().map_err(|_| invalid())?);
    Ok(())
}
pub fn response(status: u16, v: J) -> Response {
    (
        StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR),
        Json(v),
    )
        .into_response()
}
pub fn truth(v: &J) -> bool {
    match v {
        J::Bool(x) => *x,
        J::String(s) => !s.is_empty(),
        J::Number(n) => n.as_f64() != Some(0.),
        J::Array(a) => !a.is_empty(),
        J::Object(o) => !o.is_empty(),
        J::Null => false,
    }
}
pub trait ValueExt {
    fn s(&self) -> &str;
    fn n(&self) -> i64;
    fn yes(&self) -> bool;
    fn items(&self) -> &[J];
    fn entries(&self) -> &Map<String, J>;
    fn list_mut(&mut self) -> Result<&mut Vec<J>>;
    fn map_mut(&mut self) -> Result<&mut Map<String, J>>;
    fn drop_key(&mut self, k: &str);
    fn merge(&mut self, v: J);
}
impl ValueExt for J {
    fn s(&self) -> &str {
        self.as_str().unwrap_or("")
    }
    fn n(&self) -> i64 {
        self.as_i64().unwrap_or_default()
    }
    fn yes(&self) -> bool {
        truth(self)
    }
    fn items(&self) -> &[J] {
        self.as_array().map(Vec::as_slice).unwrap_or(&[])
    }
    fn entries(&self) -> &Map<String, J> {
        static EMPTY: LazyLock<Map<String, J>> = LazyLock::new(Map::new);
        self.as_object().unwrap_or(&EMPTY)
    }
    fn list_mut(&mut self) -> Result<&mut Vec<J>> {
        self.as_array_mut().ok_or_else(invalid)
    }
    fn map_mut(&mut self) -> Result<&mut Map<String, J>> {
        self.as_object_mut().ok_or_else(invalid)
    }
    fn drop_key(&mut self, k: &str) {
        if let Some(m) = self.as_object_mut() {
            m.shift_remove(k);
        }
    }
    fn merge(&mut self, v: J) {
        if let (Some(m), J::Object(d)) = (self.as_object_mut(), v) {
            m.extend(d);
        }
    }
}
pub fn connect(file: &Path) -> Result<Db> {
    need(!file.is_symlink() && file.is_file())?;
    let db = Db::open_with_flags(
        file,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    db.busy_timeout(Duration::from_secs(10))?;
    db.execute_batch(
        "PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;",
    )?;
    Ok(db)
}
pub fn tx<T>(db: &mut Db, write: bool, work: impl FnOnce(&Db) -> Result<T>) -> Result<T> {
    let t = db.transaction_with_behavior(if write {
        rusqlite::TransactionBehavior::Immediate
    } else {
        rusqlite::TransactionBehavior::Deferred
    })?;
    let value = work(&t)?;
    t.commit()?;
    Ok(value)
}
fn row_value(row: &rusqlite::Row<'_>) -> rusqlite::Result<J> {
    let mut values = Map::new();
    for (i, k) in row.as_ref().column_names().iter().enumerate() {
        let item = match row.get_ref(i)? {
            ValueRef::Null => J::Null,
            ValueRef::Integer(n) => J::from(n),
            ValueRef::Real(n) => J::from(n),
            ValueRef::Text(b) => {
                J::from(std::str::from_utf8(b).map_err(|_| rusqlite::Error::InvalidQuery)?)
            }
            ValueRef::Blob(_) => return Err(rusqlite::Error::InvalidQuery),
        };
        values.insert(k.to_string(), item);
    }
    Ok(J::Object(values))
}
pub fn all(db: &Db, sql: &str, p: impl Params) -> Result<Vec<J>> {
    let mut st = db.prepare_cached(sql)?;
    let values = st
        .query_map(p, row_value)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(values)
}
pub fn one(db: &Db, sql: &str, p: impl Params) -> Result<Option<J>> {
    Ok(db.prepare_cached(sql)?.query_row(p, row_value).optional()?)
}
pub fn found(db: &Db, sql: &str, p: impl Params) -> Result<bool> {
    Ok(db.prepare_cached(sql)?.exists(p)?)
}
pub fn scalar<T: rusqlite::types::FromSql>(db: &Db, sql: &str, p: impl Params) -> Result<T> {
    Ok(db.prepare_cached(sql)?.query_row(p, |r| r.get(0))?)
}
pub fn maybe<T: rusqlite::types::FromSql>(db: &Db, sql: &str, p: impl Params) -> Result<Option<T>> {
    Ok(db
        .prepare_cached(sql)?
        .query_row(p, |r| r.get(0))
        .optional()?)
}
pub fn current(db: &Db) -> Result<i64> {
    scalar(db, "SELECT COALESCE(MAX(rev),0) FROM events", [])
}
pub fn meta(db: &Db, k: &str) -> Result<String> {
    Ok(maybe(db, "SELECT v FROM meta WHERE k=?", [k])?.unwrap_or_default())
}
pub fn bump(db: &Db) -> Result<()> {
    db.execute(
        "UPDATE meta SET v=CAST(v AS INTEGER)+1 WHERE k='access'",
        [],
    )?;
    Ok(())
}
pub fn event(db: &Db, user: &str, label: &str) -> Result<i64> {
    db.execute(
        "INSERT INTO events(uid,stamp,label) VALUES(?,?,?)",
        params![user, now(), label.chars().take(150).collect::<String>()],
    )?;
    Ok(db.last_insert_rowid())
}
pub fn audit(db: &Db, user: &str, action: &str, target: &str) -> Result<()> {
    db.execute(
        "INSERT INTO log(user,action,target,stamp) VALUES(?,?,?,?)",
        params![user, action, target, now()],
    )?;
    Ok(())
}
pub fn prefs(db: &Db, id: &str) -> Result<J> {
    parse(&scalar::<String>(
        db,
        "SELECT prefs FROM users WHERE id=?",
        [id],
    )?)
}
pub fn set_prefs(db: &Db, id: &str, j: &J) -> Result<()> {
    db.execute("UPDATE users SET prefs=? WHERE id=?", params![dump(j), id])?;
    Ok(())
}
pub fn raw(db: &Db, kind: &str, id: &str) -> Result<J> {
    let q = match kind {
        "pages" => "SELECT data FROM pages WHERE id=?",
        "dbs" => "SELECT data FROM dbs WHERE id=?",
        _ => return Err(invalid()),
    };
    parse(&maybe::<String>(db, q, [id])?.ok_or_else(denied)?)
}
pub fn short(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}
pub fn equal_keys(a: &J, b: &J, ks: &[&str]) -> bool {
    ks.iter().all(|k| a[*k] == b[*k])
}
pub fn changed_keys<'a>(a: &'a J, b: &'a J) -> HashSet<&'a str> {
    a.entries()
        .keys()
        .chain(b.entries().keys())
        .filter(|k| a[*k] != b[*k])
        .map(String::as_str)
        .collect()
}
pub fn string_set(v: &J) -> HashSet<&str> {
    v.items().iter().map(|i| i.s()).collect()
}
pub fn map_strings(v: &J) -> impl Iterator<Item = &str> {
    v.items().iter().map(|x| x.s())
}
pub fn ensure_keys(v: &J, keys: &[&str]) -> bool {
    v.is_object() && v.entries().keys().all(|k| keys.contains(&k.as_str()))
}
pub fn member(id: &str) -> bool {
    matches!(id, "owner" | "admin" | "member")
}
pub fn guest_art(id: &str) -> String {
    format!("g{}", &digest(format!("visitor-art/{id}"))[..8])
}
