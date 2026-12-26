//! Stream range reads from existing content-addressed files, and never publish
//! an unverified partial. Per-user partial directories preserve resume semantics.
use crate::{
    auth::{who, Actor},
    common::*,
    projection::can_download,
    scope::Scope,
    site::*,
};
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Seek, SeekFrom, Write},
    os::unix::fs::{MetadataExt, OpenOptionsExt},
};
use tokio::io::AsyncReadExt;
const MB: u64 = 1 << 20;
fn location(base: &Path, id: &str, relative: &str) -> Result<PathBuf> {
    let (dir, file) = relative.split_once('/').ok_or_else(invalid)?;
    let (stem, ext) = file.split_once('.').ok_or_else(invalid)?;
    need(
        hex64(id)
            && matches!(dir, "images" | "videos" | "files")
            && stem == id
            && (1..=12).contains(&ext.len())
            && ext
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()),
    )?;
    let p = base.join(relative);
    need(!base.is_symlink() && !base.join(dir).is_symlink() && !p.is_symlink())?;
    Ok(p)
}
fn relative(id: &str, mime: &str) -> String {
    let dir = match mime.split('/').next() {
        Some("image") => "images",
        Some("video") => "videos",
        _ => "files",
    };
    let ext = match mime {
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
    };
    format!("{dir}/{id}.{ext}")
}
fn media(mime: &str) -> &str {
    if matches!(
        mime,
        "image/png"
            | "image/jpeg"
            | "image/webp"
            | "image/gif"
            | "image/avif"
            | "audio/mpeg"
            | "audio/wav"
            | "audio/ogg"
            | "audio/mp4"
            | "video/mp4"
            | "video/webm"
            | "video/ogg"
            | "video/quicktime"
            | "audio/aac"
            | "audio/flac"
    ) {
        mime
    } else {
        "application/octet-stream"
    }
}
fn index(site: &Site) -> Result<Db> {
    let dir = site.root.join("files");
    need(!dir.is_symlink())?;
    connect(&dir.join("notebook.sqlite3"))
}
pub fn entry(site: &Site, id: &str) -> Result<(String, u64, PathBuf)> {
    let r = one(
        &index(site)?,
        "SELECT media,size,path FROM assets WHERE id=?",
        [id],
    )?
    .ok_or_else(|| err(404, "附件不存在"))?;
    let path = location(&site.root.join("files"), id, r["path"].s())?;
    let size = r["size"].as_u64().ok_or_else(invalid)?;
    ensure(
        path.is_file() && size > 0 && path.metadata()?.len() == size,
        404,
        "附件不存在",
    )?;
    Ok((media(r["media"].s()).into(), size, path))
}
fn range(value: &str, size: u64) -> Option<(u64, u64)> {
    let (first, last) = value.strip_prefix("bytes=")?.split_once('-')?;
    if !first
        .bytes()
        .chain(last.bytes())
        .all(|x| x.is_ascii_digit())
    {
        return None;
    }
    let (a, b) = if first.is_empty() {
        (size.saturating_sub(last.parse().ok()?), size - 1)
    } else {
        (
            first.parse().ok()?,
            if last.is_empty() {
                size - 1
            } else {
                (size - 1).min(last.parse().ok()?)
            },
        )
    };
    (a <= b).then_some((a, b))
}
pub fn download(s: &Scope, id: &str, h: &HeaderMap, head: bool) -> Result<Response> {
    ensure(can_download(s, id)?, 404, "附件不存在或没有访问权限")?;
    let (mime, size, path) = entry(s.site, id)?;
    let mut out = Response::builder()
        .header("accept-ranges", "bytes")
        .header("content-type", &mime);
    if mime == "application/octet-stream" {
        out = out.header("content-disposition", "attachment");
    }
    let (start, end) = if h.contains_key("range") {
        let Some((a, b)) = range(hdr(h, "range"), size) else {
            return Response::builder()
                .status(416)
                .header("content-range", format!("bytes */{size}"))
                .body(Body::empty())
                .map_err(|_| internal());
        };
        out = out
            .status(206)
            .header("content-range", format!("bytes {a}-{b}/{size}"));
        (a, b)
    } else {
        (0, size - 1)
    };
    let count = end - start + 1;
    let body = if head {
        Body::empty()
    } else {
        let mut handle = File::open(path)?;
        handle.seek(SeekFrom::Start(start))?;
        Body::from_stream(tokio_util::io::ReaderStream::with_capacity(
            tokio::fs::File::from_std(handle).take(count),
            128 * 1024,
        ))
    };
    out.header("content-length", count)
        .body(body)
        .map_err(|_| internal())
}
fn ensure_space(base: &Path, bytes: u64) -> Result<()> {
    let reserve = std::env::var("INK_DISK_RESERVE_BYTES")
        .ok()
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(128 * MB);
    ensure(
        fs2::available_space(base)? >= bytes.saturating_add(reserve),
        507,
        "磁盘可用空间不足",
    )
}
fn checksum(f: &Path, tree: bool) -> Result<(String, String)> {
    let mut file = File::open(f)?;
    let mut whole = Sha256::new();
    let mut chunks = Sha256::new();
    let mut left = file.metadata()?.len();
    let mut buf = vec![0; PART.min(left as usize)];
    while left > 0 {
        let part = &mut buf[..PART.min(left as usize)];
        file.read_exact(part)?;
        whole.update(&*part);
        if tree {
            chunks.update(Sha256::digest(&*part));
        }
        left -= part.len() as u64;
    }
    Ok((
        hex::encode(whole.finalize()),
        hex::encode(chunks.finalize()),
    ))
}
fn publish(
    site: &Site,
    src: &Path,
    id: &str,
    n: u64,
    mime: &str,
    fingerprint: Option<&str>,
) -> Result<()> {
    let root = site.root.join("files");
    tx(&mut index(site)?, true, |c| {
        let old = one(c, "SELECT path,size FROM assets WHERE id=?", [id])?;
        let rel = if let Some(r) = &old {
            ensure(r["size"] == n, 409, "附件校验失败")?;
            r["path"].s().to_string()
        } else {
            relative(id, mime)
        };
        let dest = location(&root, id, &rel)?;
        ensure(src.metadata()?.len() == n, 409, "附件校验失败")?;
        match fs::hard_link(src, &dest) {
            Ok(()) => (),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                ensure(
                    dest.is_file()
                        && dest.metadata()?.len() == n
                        && checksum(&dest, false)?.0 == id,
                    409,
                    "附件校验失败",
                )?;
            }
            Err(e) => return Err(e.into()),
        }
        File::open(dest.parent().ok_or_else(invalid)?)?.sync_all()?;
        if old.is_none() {
            c.execute(
                "INSERT INTO assets VALUES(?,?,?,?,?)",
                params![id, media(mime), now(), n, rel],
            )?;
        }
        if let Some(fp) = fingerprint {
            c.execute("INSERT OR IGNORE INTO completed VALUES(?,?)", [fp, id])?;
        }
        Ok(())
    })
}
fn parts(site: &Site, u: &Actor) -> Result<PathBuf> {
    let parts = site.root.join("files/uploads");
    need(!parts.is_symlink() && ident(&u.id))?;
    let user = if u.sid.starts_with("api:") {
        digest(format!("{}|{}", u.id, u.sid))
    } else {
        u.id.clone()
    };
    let home = parts.join(user);
    mkdir(&home)?;
    Ok(home)
}
pub fn single(site: &Site, u: &Actor, bytes: &[u8], mime: &str) -> Result<String> {
    let dir = parts(site, u)?;
    ensure_space(&dir, bytes.len() as u64)?;
    let id = digest(bytes);
    let path = dir.join(format!("{}.tmp", uid()));
    let mut f = OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&path)?;
    let res = (|| {
        f.write_all(bytes)?;
        f.sync_all()?;
        publish(site, &path, &id, bytes.len() as u64, mime, None)
    })();
    let _ = fs::remove_file(path);
    res?;
    Ok(id)
}
fn partial_info(s: &Scope, fp: &str, path: &Path) -> Result<J> {
    ensure(!path.is_symlink(), 400, "上传目录无效")?;
    if let Some(r)=one(&index(s.site)?,"SELECT a.id,a.size FROM completed c JOIN assets a ON c.asset_id=a.id WHERE c.fingerprint=?",[fp])?{
 let id=r["id"].s();
 if let Some(stamp)=maybe::<i64>(s.db,"SELECT stamp FROM media WHERE user=? AND asset=?",params![s.u.id,id])?{
 if stamp>now()-DAY||!s.u.public()&&can_download(s,id)?{
 entry(s.site,id)?;return Ok(json!({"id":id,"offset":r["size"]}))
 }
 }
 }
    Ok(json!({"offset":if path.is_file(){path.metadata()?.len()}else{0}}))
}
pub fn preflight(s: &Scope) -> Result<()> {
    need(s.can_upload())?;
    if s.u.sid.starts_with("api:") {
        need(s.u.sid.starts_with("api:1:"))?;
        let policy = crate::grants::personal(s, false)?;
        need(map_strings(&policy["rights"]).any(|v| v == "upload"))?;
    }
    Ok(())
}
pub struct Request<'a> {
    pub cfg: &'a Config,
    pub reg: &'a Registry,
    pub site: &'a Site,
    pub r: &'a Route,
    pub h: &'a HeaderMap,
    pub actor: &'a Actor,
}
impl Request<'_> {
    pub fn transfer(&self, fp: Option<&str>, data: Option<&[u8]>) -> Result<J> {
        let Self {
            cfg,
            reg,
            site,
            r,
            h,
            actor,
        } = *self;
        let mut db = site.db()?;
        let dir = parts(site, actor)?;
        let path = dir.join(format!("{}.part", fp.unwrap_or("")));
        if let Some(k) = fp {
            need(hex64(k))?;
        }
        let Some(bytes) = data else {
            return tx(&mut db, false, |db| {
                let u = who(cfg, reg, r, h, db)?;
                need(u.id == actor.id)?;
                let s = Scope::new(site, db, u)?;
                preflight(&s)?;
                partial_info(&s, fp.ok_or_else(invalid)?, &path)
            });
        };
        let size = bytes.len() as u64;
        let (start, total) = if fp.is_some() {
            static PAT: LazyLock<Regex> =
                LazyLock::new(|| Regex::new(r"^bytes ([0-9]+)-([0-9]+)/([0-9]+)$").unwrap());
            let m = PAT
                .captures(hdr(h, "content-range"))
                .ok_or_else(|| err(400, "上传范围无效"))?;
            let n = |i: usize| m[i].parse::<u64>().map_err(|_| invalid());
            let (start, end, total) = (n(1)?, n(2)?, n(3)?);
            ensure(
                start < total
                    && end >= start
                    && end < total
                    && start % PART as u64 == 0
                    && size == end - start + 1
                    && size == (total - start).min(PART as u64),
                400,
                "分片范围无效",
            )?;
            (start, total)
        } else {
            ensure(
                size > 0 && hdr(h, "content-length").parse::<u64>().ok() == Some(size),
                400,
                "缺少文件长度",
            )?;
            (0, size)
        };
        ensure(
            cfg.max_file == 0 || total <= cfg.max_file,
            413,
            "文件大小超过部署设定",
        )?;
        ensure(size > 0 && size <= PART as u64, 413, "请使用分片上传")?;
        let initial = tx(&mut db, actor.public(), |db| {
            let u = who(cfg, reg, r, h, db)?;
            need(u.id == actor.id && u.share == actor.share)?;
            let s = Scope::new(site, db, u)?;
            preflight(&s)?;
            if actor.public() {
                ensure(total <= 128 * MB, 413, "匿名上传单文件最多 128 MB")?;
                let stamp = now();
                db.execute("DELETE FROM public_usage WHERE stamp<=?", [stamp - DAY])?;
                let sent = scalar::<u64>(
                    db,
                    "SELECT COALESCE(SUM(size),0) FROM public_usage WHERE link=?",
                    [&actor.share],
                )?;
                ensure(
                    sent + size <= 512 * MB,
                    429,
                    "此公开链接近 24 小时的附件容量已用完",
                )?;
                db.execute(
                    "INSERT INTO public_usage VALUES(?,?,?)",
                    params![actor.share, size, stamp],
                )?;
            }
            if let Some(k) = fp {
                partial_info(&s, k, &path)
            } else {
                Ok(J::Null)
            }
        })?;
        let mime = hdr(h, "content-type").split(';').next().unwrap_or("");
        let response = if let Some(fp) = fp {
            if initial["id"].yes() {
                initial
            } else {
                let mut offset = initial["offset"].as_u64().ok_or_else(invalid)?;
                if path.exists() && path.metadata()?.nlink() > 1 && offset != total {
                    return Err(invalid());
                }
                if start == 0 {
                    for item in fs::read_dir(&dir)?.flatten() {
                        let p = item.path();
                        if p != path
                            && p.extension().is_some_and(|s| s == "part")
                            && !p.is_symlink()
                            && p.metadata()?
                                .modified()?
                                .elapsed()
                                .is_ok_and(|d| d.as_secs() > 7 * 86400)
                        {
                            let _ = fs::remove_file(p);
                        }
                    }
                }
                if start < offset && offset < start + size {
                    OpenOptions::new().write(true).open(&path)?.set_len(start)?;
                    offset = start;
                }
                ensure(offset == start || offset == total, 409, "Offset mismatch")?;
                if offset != total {
                    ensure_space(&dir, total - start)?;
                    let mut f = OpenOptions::new()
                        .append(true)
                        .create(true)
                        .mode(0o600)
                        .open(&path)?;
                    f.write_all(bytes)?;
                    f.sync_all()?;
                    offset = f.metadata()?.len();
                }
                if offset < total {
                    return Ok(json!({"offset":offset}));
                }
                let (id, tree) = checksum(&path, true)?;
                if tree != fp {
                    fs::remove_file(&path)?;
                    return Err(err(422, "Checksum mismatch. Please select the file again."));
                }
                publish(site, &path, &id, total, mime, Some(fp))?;
                fs::remove_file(&path)?;
                json!({"id":id,"offset":total})
            }
        } else {
            json!({"id":single(site,actor,bytes,mime)?})
        };
        tx(&mut db, true, |db| {
            let u = who(cfg, reg, r, h, db)?;
            need(u.id == actor.id && u.share == actor.share)?;
            let s = Scope::new(site, db, u)?;
            preflight(&s)?;
            let id = response["id"].s();
            if actor.sid.starts_with("api:") {
                let p = crate::grants::personal(&s, false)?;
                crate::grants::upload(&s, &p, id)?;
            }
            db.execute(
                "INSERT OR REPLACE INTO media VALUES(?,?,?)",
                params![id, actor.id, now()],
            )?;
            Ok(())
        })?;
        Ok(response)
    }
}
