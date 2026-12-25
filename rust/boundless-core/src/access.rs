#![forbid(unsafe_code)]

//! Single-owner password gate for an optional HTTPS reverse proxy, 100% interoperable
//! on disk and on wire with Python `web_access.py` (`web-access.sqlite3`, `__Host-inkstone`).

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use hmac::Hmac;
use rand::RngCore;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::VecDeque;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use subtle::ConstantTimeEq;

pub const COOKIE_NAME: &str = "__Host-inkstone";
pub const SESSION_SECS: i64 = 12 * 3600;
pub const REMEMBER_SECS: i64 = 30 * 86400;
pub const MIN_PASSWORD: usize = 12;

fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub fn is_valid_https_host(host: &str) -> bool {
    if host.is_empty() || host.len() > 253 || !host.contains('.') {
        return false;
    }
    let labels: Vec<&str> = host.split('.').collect();
    if labels.len() < 2 {
        return false;
    }
    for (idx, lbl) in labels.iter().enumerate() {
        if lbl.is_empty() || lbl.len() > 63 {
            return false;
        }
        let b = lbl.as_bytes();
        if idx == labels.len() - 1 {
            if lbl.len() < 2 || !b.iter().all(|c| c.is_ascii_lowercase()) {
                return false;
            }
        } else {
            if !b[0].is_ascii_lowercase() && !b[0].is_ascii_digit() {
                return false;
            }
            if !b[b.len() - 1].is_ascii_lowercase() && !b[b.len() - 1].is_ascii_digit() {
                return false;
            }
            if !b
                .iter()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
            {
                return false;
            }
        }
    }
    true
}

pub fn derive_password_hash(password: &str, salt: &[u8], scheme: &str) -> Result<Vec<u8>, String> {
    let mut out = vec![0u8; 32];
    match scheme {
        "scrypt-17" => {
            let params = scrypt::Params::new(17, 8, 1, 32).map_err(|e| e.to_string())?;
            scrypt::scrypt(password.as_bytes(), salt, &params, &mut out)
                .map_err(|e| e.to_string())?;
            Ok(out)
        }
        "pbkdf2-sha256-600000" => {
            pbkdf2::pbkdf2::<Hmac<Sha256>>(password.as_bytes(), salt, 600_000, &mut out)
                .map_err(|e| e.to_string())?;
            Ok(out)
        }
        _ => Err("Password algorithm unavailable".into()),
    }
}

pub fn extract_cookie_digest(cookie_header: Option<&str>) -> Option<Vec<u8>> {
    let raw = cookie_header?;
    for part in raw.split(';') {
        let trimmed = part.trim();
        if let Some((k, v)) = trimmed.split_once('=') {
            if k.trim() == COOKIE_NAME {
                let val = v.trim();
                if val.len() == 43
                    && val
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
                {
                    return Some(Sha256::digest(val.as_bytes()).to_vec());
                }
            }
        }
    }
    None
}

pub struct AccessGate {
    pub host: String,
    pub db_path: PathBuf,
    pub repo_root: PathBuf,
    auth_lock: Mutex<()>,
    attempts: Mutex<VecDeque<i64>>,
}

pub struct AuthReply {
    pub status: u16,
    pub body: Vec<u8>,
    pub content_type: &'static str,
    pub extra_headers: Vec<(&'static str, String)>,
}

impl AccessGate {
    pub fn open(folder: &Path, host: String, repo_root: PathBuf) -> Result<Self, String> {
        if !is_valid_https_host(&host) {
            return Err("Specify the exact HTTPS hostname without a path or port".into());
        }
        fs::create_dir_all(folder).map_err(|e| e.to_string())?;
        let db_path = folder.join("web-access.sqlite3");
        if let Ok(m) = fs::symlink_metadata(&db_path) {
            if m.file_type().is_symlink() {
                return Err("Unexpected linked access file".into());
            }
        }
        let con = Connection::open(&db_path).map_err(|e| e.to_string())?;
        con.busy_timeout(Duration::from_secs(4))
            .map_err(|e| e.to_string())?;
        con.execute_batch(
            "CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK(id=1), salt BLOB, verifier BLOB, scheme TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS sessions (digest BLOB PRIMARY KEY, expires INTEGER NOT NULL);",
        )
        .map_err(|e| e.to_string())?;
        Ok(Self {
            host,
            db_path,
            repo_root,
            auth_lock: Mutex::new(()),
            attempts: Mutex::new(VecDeque::new()),
        })
    }

    fn connect(&self) -> Result<Connection, String> {
        let con = Connection::open(&self.db_path).map_err(|e| e.to_string())?;
        con.busy_timeout(Duration::from_secs(4))
            .map_err(|e| e.to_string())?;
        Ok(con)
    }

    pub fn is_ready(&self) -> bool {
        self.connect()
            .ok()
            .and_then(|c| {
                c.query_row("SELECT 1 FROM owner WHERE id=1", [], |r| r.get::<_, i64>(0))
                    .optional()
                    .ok()
            })
            .flatten()
            .is_some()
    }

    pub fn is_valid_token(&self, token_digest: Option<&[u8]>) -> bool {
        let Some(digest) = token_digest else {
            return false;
        };
        let now = now_secs();
        self.connect()
            .ok()
            .and_then(|c| {
                c.query_row(
                    "SELECT 1 FROM sessions WHERE digest=?1 AND expires>?2",
                    params![digest, now],
                    |r| r.get::<_, i64>(0),
                )
                .optional()
                .ok()
            })
            .flatten()
            .is_some()
    }

    pub fn render_panel(&self, setup: bool) -> AuthReply {
        let html_path = self.repo_root.join("access.html");
        let tpl = fs::read_to_string(&html_path).unwrap_or_else(|_| {
            "<!doctype html><html><body data-mode=\"%%STATE%%\">Boundless Access (%%HOST%%, min %%MIN%%)</body></html>".into()
        });
        let ready = self.is_ready();
        let state = if setup {
            if ready { "configured" } else { "setup" }
        } else if ready {
            "login"
        } else {
            "pending"
        };
        let body = tpl
            .replace("%%HOST%%", &self.host)
            .replace("%%STATE%%", state)
            .replace("%%MIN%%", &MIN_PASSWORD.to_string());
        AuthReply {
            status: 200,
            body: body.into_bytes(),
            content_type: "text/html; charset=utf-8",
            extra_headers: Vec::new(),
        }
    }

    pub fn read_access_js(&self) -> AuthReply {
        let js_path = self.repo_root.join("access.js");
        let bytes = fs::read(&js_path).unwrap_or_default();
        AuthReply {
            status: 200,
            body: bytes,
            content_type: "text/javascript; charset=utf-8",
            extra_headers: Vec::new(),
        }
    }

    pub fn logout(&self, token_digest: Option<&[u8]>) -> AuthReply {
        if let (Some(digest), Ok(con)) = (token_digest, self.connect()) {
            let _ = con.execute("DELETE FROM sessions WHERE digest=?1", params![digest]);
        }
        AuthReply {
            status: 200,
            body: b"{\"ok\":true}".to_vec(),
            content_type: "application/json; charset=utf-8",
            extra_headers: vec![
                (
                    "Set-Cookie",
                    format!("{COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"),
                ),
                ("Clear-Site-Data", "\"cache\", \"storage\"".into()),
            ],
        }
    }

    pub fn authenticate(&self, setup: bool, payload: &Value) -> AuthReply {
        let json_err = |status: u16, msg: &str| AuthReply {
            status,
            body: serde_json::to_vec(&serde_json::json!({ "error": msg })).unwrap(),
            content_type: "application/json; charset=utf-8",
            extra_headers: Vec::new(),
        };

        let Some(password) = payload.get("password").and_then(Value::as_str) else {
            return json_err(
                400,
                &format!("密码长度需为 {MIN_PASSWORD} 至 256 个字符"),
            );
        };
        let char_len = password.chars().count();
        let trimmed_len = password.trim().chars().count();
        if char_len > 256 || trimmed_len < MIN_PASSWORD {
            return json_err(
                400,
                &format!("密码长度需为 {MIN_PASSWORD} 至 256 个字符"),
            );
        }

        let Ok(_lock) = self.auth_lock.try_lock() else {
            return json_err(429, "请稍后重试");
        };

        let Ok(con) = self.connect() else {
            return json_err(503, "Storage unavailable");
        };
        let user: Option<(Vec<u8>, Vec<u8>, String)> = con
            .query_row("SELECT salt, verifier, scheme FROM owner WHERE id=1", [], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .optional()
            .unwrap_or(None);

        if setup {
            if user.is_some() {
                return json_err(409, "已完成初始化");
            }
            let mut salt = [0u8; 32];
            rand::rngs::OsRng.fill_bytes(&mut salt);
            // Use memory-hard scrypt-17 on Linux/Windows; pbkdf2-sha256-600000 on macOS
            // so macOS system Python (LibreSSL, which omits hashlib.scrypt) stays 100% interoperable.
            // Both schemes are always accepted during login on all platforms.
            #[cfg(target_os = "macos")]
            let scheme = "pbkdf2-sha256-600000";
            #[cfg(not(target_os = "macos"))]
            let scheme = "scrypt-17";
            let Ok(verifier) = derive_password_hash(password, &salt, scheme) else {
                return json_err(503, "Password algorithm unavailable");
            };
            if con
                .execute(
                    "INSERT INTO owner VALUES(1, ?1, ?2, ?3)",
                    params![salt.as_slice(), verifier.as_slice(), scheme],
                )
                .is_err()
            {
                return json_err(503, "Storage unavailable");
            }
            return AuthReply {
                status: 201,
                body: b"{\"ok\":true}".to_vec(),
                content_type: "application/json; charset=utf-8",
                extra_headers: Vec::new(),
            };
        }

        let Some((salt, verifier, scheme)) = user else {
            return json_err(403, "站点尚未开放");
        };

        let now = now_secs();
        {
            let mut attempts = self.attempts.lock().unwrap();
            while let Some(&front) = attempts.front() {
                if front <= now - 60 {
                    attempts.pop_front();
                } else {
                    break;
                }
            }
            if attempts.len() >= 15 {
                return json_err(429, "尝试次数较多，请一分钟后再试");
            }
            attempts.push_back(now);
        }

        let Ok(candidate) = derive_password_hash(password, &salt, &scheme) else {
            return json_err(503, "Password algorithm unavailable");
        };
        if candidate.len() != verifier.len() || !bool::from(candidate.ct_eq(&verifier)) {
            return json_err(401, "密码不正确");
        }

        let mut token_bytes = [0u8; 32];
        rand::rngs::OsRng.fill_bytes(&mut token_bytes);
        let raw_token = URL_SAFE_NO_PAD.encode(token_bytes);
        let digest = Sha256::digest(raw_token.as_bytes());
        let remember = payload.get("remember").and_then(Value::as_bool) == Some(true);
        let ttl = if remember { REMEMBER_SECS } else { SESSION_SECS };

        let _ = con.execute("DELETE FROM sessions WHERE expires<=?1", params![now]);
        if con
            .execute(
                "INSERT INTO sessions VALUES (?1, ?2)",
                params![digest.as_slice(), now + ttl],
            )
            .is_err()
        {
            return json_err(503, "Storage unavailable");
        }

        let mut cookie =
            format!("{COOKIE_NAME}={raw_token}; Path=/; HttpOnly; Secure; SameSite=Lax");
        if remember {
            cookie.push_str(&format!("; Max-Age={ttl}"));
        }
        AuthReply {
            status: 200,
            body: b"{\"ok\":true}".to_vec(),
            content_type: "application/json; charset=utf-8",
            extra_headers: vec![("Set-Cookie", cookie)],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host_validation_and_cookie_parsing() {
        assert!(is_valid_https_host("notes.example.org"));
        assert!(!is_valid_https_host("localhost"));
        assert!(!is_valid_https_host("notes.example.org:443"));
        assert!(!is_valid_https_host("https://notes.example.org"));

        let token = "A".repeat(43);
        let hdr = format!("foo=bar; {COOKIE_NAME}={token}; other=1");
        assert!(extract_cookie_digest(Some(&hdr)).is_some());
        assert!(extract_cookie_digest(Some(&format!("{COOKIE_NAME}=short"))).is_none());
    }

    #[test]
    fn pbkdf2_and_scrypt_roundtrip() {
        let salt = [7u8; 32];
        let h1 = derive_password_hash("correct-horse-battery", &salt, "pbkdf2-sha256-600000").unwrap();
        let h2 = derive_password_hash("correct-horse-battery", &salt, "pbkdf2-sha256-600000").unwrap();
        assert_eq!(h1.len(), 32);
        assert_eq!(h1, h2);
        let s1 = derive_password_hash("correct-horse-battery", &salt, "scrypt-17").unwrap();
        let s2 = derive_password_hash("correct-horse-battery", &salt, "scrypt-17").unwrap();
        assert_eq!(s1.len(), 32);
        assert_eq!(s1, s2);
    }
}
