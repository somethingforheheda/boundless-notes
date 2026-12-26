use crate::{auth, common::*, dispatch, files, live, oauth, scope::Scope, site::*};
use axum::{
    body::{to_bytes, Bytes},
    extract::{FromRequestParts, Request, State, WebSocketUpgrade},
    response::Html,
    Router,
};
use std::{collections::VecDeque, net::IpAddr, time::Instant};
use tokio::sync::Semaphore;
struct Asset {
    data: Bytes,
    mime: &'static str,
    tag: String,
}
pub struct App {
    pub cfg: Config,
    pub reg: Registry,
    pub live: live::Hub,
    entry: String,
    files: HashMap<String, Asset>,
    limits: Mutex<HashMap<String, VecDeque<Instant>>>,
    auth: Arc<Semaphore>,
    writes: Arc<Semaphore>,
    reads: Arc<Semaphore>,
    uploads: Arc<Semaphore>,
    requests: Arc<Semaphore>,
    payloads: Arc<Semaphore>,
    sockets: Arc<Semaphore>,
}
pub async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T> + Send + 'static,
) -> Result<T> {
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|_| internal())?
}
impl App {
    pub fn init(cfg: Config, site: Site) -> Result<Arc<Self>> {
        let entry = std::fs::read_to_string(cfg.base.join("public/index.html"))?
            .replace("./", "/")
            .replace("src=\"/app.js\"", "src=\"/team.js\"")
            .replace(
                "</head>",
                "<link rel=\"stylesheet\" href=\"/team.css\"></head>",
            );
        let mut files = HashMap::new();
        for file in [
            "team.css",
            "team.js",
            "math.js",
            "base.css",
            "editor.css",
            "database.css",
            "motion.css",
            "boundless.svg",
            "favicon.ico",
            "apple-touch-icon.png",
        ] {
            let base = if matches!(file, "team.css" | "team.js" | "math.js") {
                "team/static"
            } else {
                "public"
            };
            let path = cfg.base.join(base).join(file);
            need(!path.is_symlink())?;
            let data = Bytes::from(std::fs::read(&path)?);
            let mime = match file.split('.').next_back() {
                Some("css") => "text/css; charset=utf-8",
                Some("js") => "text/javascript; charset=utf-8",
                Some("ico") => "image/x-icon",
                Some("svg") => "image/svg+xml",
                _ => "image/png",
            };
            let tag = format!("\"{}\"", &digest(&data)[..24]);
            files.insert(format!("/{file}"), Asset { data, mime, tag });
        }
        let lane = |n| Arc::new(Semaphore::new(n));
        Ok(Arc::new(Self {
            cfg,
            entry,
            files,
            reg: Registry::new(site),
            live: live::Hub::new(),
            limits: Mutex::default(),
            auth: lane(1),
            writes: lane(1),
            reads: lane(3),
            uploads: lane(1),
            requests: lane(120),
            payloads: lane(96),
            sockets: lane(120),
        }))
    }
    fn rate(&self, key: String, max: usize) -> Result<()> {
        let mut limits = self.limits.lock().map_err(|_| internal())?;
        let t = Instant::now();
        if limits.len() > 4096 {
            limits.retain(|_, q| {
                q.back()
                    .is_some_and(|last| t.duration_since(*last).as_secs() <= 60)
            });
        }
        let q = limits.entry(key).or_default();
        while q
            .front()
            .is_some_and(|stamp| t.duration_since(*stamp) > Duration::from_secs(60))
        {
            q.pop_front();
        }
        ensure(q.len() < max, 429, "操作过于频繁，请稍后重试")?;
        q.push_back(t);
        Ok(())
    }
    fn serve_file(&self, path: &str, h: &HeaderMap) -> Option<Response> {
        let a = self.files.get(path)?;
        let matches = hdr(h, "if-none-match")
            .split(',')
            .any(|v| v.trim().strip_prefix("W/").unwrap_or(v.trim()) == a.tag);
        let head = [
            ("etag", a.tag.as_str()),
            ("cache-control", "public, max-age=0, must-revalidate"),
        ];
        Some(if matches {
            (StatusCode::NOT_MODIFIED, head).into_response()
        } else {
            (head, [("content-type", a.mime)], a.data.clone()).into_response()
        })
    }
}
fn home(app: &App, r: &Route, h: &HeaderMap) -> Result<Response> {
    let site = match app.reg.resolve(&r.ws) {
        Ok(site) => site,
        Err(Problem(404, _)) => {
            return Ok((StatusCode::NOT_FOUND, Html(include_str!("missing.html"))).into_response())
        }
        Err(e) => return Err(e),
    };
    let mut out = Html(app.entry.clone()).into_response();
    if !r.link.is_empty() {
        match tx(&mut *site.db()?, true, |db| {
            auth::visit(&app.cfg, &site, r, h, db)
        }) {
            Ok(Some(session)) => set_session(&mut out, &app.cfg, r, session)?,
            Ok(None) => (),
            Err(Problem(410, _)) => {
                return Ok((StatusCode::GONE, Html(include_str!("expired.html"))).into_response())
            }
            Err(e) => return Err(e),
        }
    }
    Ok(out)
}
pub fn protect(cfg: &Config, mut r: Response) -> Response {
    let h = r.headers_mut();
    h.entry("cache-control")
        .or_insert(axum::http::HeaderValue::from_static("no-store"));
    for (k, v) in [
        ("x-content-type-options", "nosniff"),
        ("x-frame-options", "DENY"),
        ("referrer-policy", "no-referrer"),
        ("cross-origin-resource-policy", "same-origin"),
        ("x-boundless-engine", "rust"),
    ] {
        h.insert(k, axum::http::HeaderValue::from_static(v));
    }
    let csp=format!("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' {}; img-src 'self' blob: data: https:; media-src 'self' blob: https:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",cfg.origin.replacen("http","ws",1));
    if let Ok(v) = csp.parse() {
        h.insert("content-security-policy", v);
    }
    r
}
fn check_change(cfg: &Config, h: &HeaderMap) -> Result<()> {
    need(
        (hdr(h, "origin") == cfg.origin || hdr(h, "authorization").starts_with("Bearer "))
            && hdr(h, "x-boundless") == "1"
            && !matches!(hdr(h, "sec-fetch-site"), "cross-site" | "same-site"),
    )
}
fn client(cfg: &Config, h: &HeaderMap) -> Result<String> {
    if cfg.secure && !hdr(h, "x-real-ip").is_empty() {
        return Ok(hdr(h, "x-real-ip")
            .parse::<IpAddr>()
            .map_err(|_| denied())?
            .to_string());
    }
    Ok("127.0.0.1".into())
}
fn validate_host(
    cfg: &Config,
    cli: bool,
    h: &HeaderMap,
    method: &str,
    path: &str,
) -> Result<Option<Response>> {
    for k in [
        "host",
        "origin",
        "x-actor",
        "x-boundless",
        "x-real-ip",
        "sec-fetch-site",
        "content-length",
        "content-type",
        "content-range",
    ] {
        need(h.get_all(k).iter().count() <= 1 && h.get(k).is_none_or(|x| x.to_str().is_ok()))?;
    }
    let host = hdr(h, "host");
    let key = hdr(h, "authorization");
    if cli {
        need(
            host == format!("127.0.0.1:{}", cfg.cli.ok_or_else(denied)?)
                && !h.contains_key("origin")
                && !h.contains_key("cookie"),
        )?;
        if method == "GET" && key.is_empty() {
            if path == "/" {
                let mut res = StatusCode::FOUND.into_response();
                add_header(&mut res, "location", &format!("{}/", cfg.origin))?;
                return Ok(Some(res));
            }
            if path == "/mode.json" {
                return Ok(Some(Json(json!({"app":"boundless-notes","team":true,"lab":false,"mode":"private","authenticated":false,"version":"2.0.0-team","origin":cfg.origin})).into_response()));
            }
        }
        ensure(key.starts_with("Bearer "), 401, "请登录无界笔记")?;
        need(hdr(h, "x-boundless") == "1")?;
        ensure(
            path == "/mode.json"
                || path.starts_with("/api/v1/")
                || path.starts_with("/api/uploads/")
                || path == "/api/assets",
            404,
            "不可用",
        )?;
    } else {
        ensure(
            host == cfg.host,
            if cfg.secure { 404 } else { 403 },
            "站点地址不匹配",
        )?;
        if cfg.secure {
            ensure(
                (!h.contains_key("authorization") || path == "/mcp")
                    && !path.starts_with("/api/v1/"),
                404,
                "不可用",
            )?;
            ensure(
                !matches!(path, "/api/state" | "/api/revision" | "/api/history")
                    && !path.starts_with("/api/history/"),
                401,
                "请登录无界笔记",
            )?;
        }
    }
    ensure(
        !h.contains_key("origin") || hdr(h, "origin") == cfg.origin,
        403,
        "仅允许同源操作",
    )?;
    if path != "/mcp" {
        need(h.get_all("authorization").iter().count() <= 1)?;
    }
    Ok(None)
}
pub async fn bytes(body: Body, max: usize) -> Result<Bytes> {
    tokio::time::timeout(Duration::from_secs(90), to_bytes(body, max))
        .await
        .map_err(|_| err(408, "请求超时"))?
        .map_err(|_| err(413, "请求过大"))
}
pub fn require_json(h: &HeaderMap) -> Result<()> {
    ensure(
        hdr(h, "content-type").split(';').next() == Some("application/json"),
        400,
        "请使用 JSON",
    )
}
pub async fn permit(lane: &Arc<Semaphore>) -> Result<tokio::sync::OwnedSemaphorePermit> {
    lane.clone().acquire_owned().await.map_err(|_| internal())
}
pub async fn db_lane(app: &App, write: bool) -> Result<tokio::sync::OwnedSemaphorePermit> {
    permit(if write { &app.writes } else { &app.reads }).await
}
async fn handle(app: Arc<App>, cli: bool, req: Request) -> Result<Response> {
    let _inflight = app
        .requests
        .clone()
        .try_acquire_owned()
        .map_err(|_| err(503, "服务繁忙"))?;
    let (mut parts, body) = req.into_parts();
    let path = parts.uri.path().to_owned();
    let method = parts.method.as_str();
    let read = matches!(method, "GET" | "HEAD");
    let post = method == "POST";
    let h = parts.headers.clone();
    let bad_method = || err(405, "请求方式不正确");
    if let Some(reply) = validate_host(&app.cfg, cli, &h, method, &path)? {
        return Ok(reply);
    }
    if read {
        if let Some(reply) = app.serve_file(&path, &h) {
            return Ok(reply);
        }
    }
    let host = client(&app.cfg, &h)?;
    if read && app.cfg.remote_mcp {
        if let Some(d) = oauth::discovery(&app.cfg, &path) {
            return Ok(Json(d).into_response());
        }
    }
    let r = Route::parse(&path)?;
    if read && r.path.is_empty() && !r.ws.is_empty() {
        let mut out = StatusCode::FOUND.into_response();
        add_header(&mut out, "location", &format!("{path}/"))?;
        return Ok(out);
    }
    if read && r.path == "/" {
        if !r.link.is_empty() {
            app.rate(format!("visit:{host}"), 120)?;
        }
        if r.primary() {
            return Ok(Html(app.entry.clone()).into_response());
        }
        let permit = db_lane(&app, !r.link.is_empty()).await?;
        return blocking(move || {
            let _guard = permit;
            home(&app, &r, &h)
        })
        .await;
    }
    if read && r.path == "/mode.json" {
        let target = parts
            .uri
            .query()
            .and_then(|q| form_urlencoded::parse(q.as_bytes()).find(|(k, _)| k == "page"))
            .map(|(_, s)| s.into_owned())
            .unwrap_or_default();
        let permit = db_lane(&app, false).await?;
        return blocking(move || {
            let _guard = permit;
            dispatch::mode(&app, &r, &h, &target)
        })
        .await;
    }
    if r.path == "/live" {
        need(hdr(&h, "origin") == app.cfg.origin && !h.contains_key("authorization"))?;
        let a = app.clone();
        let route = r.clone();
        let headers = h.clone();
        let actor = blocking(move || {
            let site = a.reg.resolve(&route.ws)?;
            tx(&mut *site.db()?, false, |db| {
                auth::who(&a.cfg, &a.reg, &route, &headers, db)
            })
        })
        .await
        .map_err(|_| denied())?;
        let ws = WebSocketUpgrade::from_request_parts(&mut parts, &())
            .await
            .map_err(|_| invalid())?;
        let socket = app
            .sockets
            .clone()
            .try_acquire_owned()
            .map_err(|_| err(503, "服务繁忙"))?;
        return Ok(ws.max_message_size(4096).max_frame_size(4096).on_upgrade(
            move |sock| async move {
                let _permit = socket;
                live::session(sock, app, r, h, actor).await
            },
        ));
    }
    let cl = hdr(&h, "content-length").parse::<usize>().ok();
    let cap = if r.path == "/api/team" {
        64 << 20
    } else if r.path.starts_with("/api/assets") || r.path.starts_with("/api/uploads/") {
        PART
    } else if r.path.starts_with("/oauth/") {
        16384
    } else if matches!(
        r.path.as_str(),
        "/api/ai" | "/api/transcribe" | "/api/extract"
    ) {
        26 << 20
    } else {
        16 << 20
    };
    ensure(cl.is_none_or(|len| len <= cap), 413, "请求过大")?;
    let units = if read {
        1
    } else {
        cl.unwrap_or(cap).div_ceil(1 << 20).max(1) as u32
    };
    let payload = app
        .payloads
        .clone()
        .acquire_many_owned(units)
        .await
        .map_err(|_| internal())?;
    if app.cfg.remote_mcp && path.starts_with("/oauth/") {
        let auth = path == "/oauth/authorize";
        if !(auth && read || !auth && post) {
            return Err(bad_method());
        }
        if !matches!(
            path.as_str(),
            "/oauth/authorize" | "/oauth/token" | "/oauth/register" | "/oauth/revoke"
        ) {
            return Err(missing());
        }
        app.rate(
            format!("{path}:{host}"),
            if path == "/oauth/register" { 30 } else { 150 },
        )?;
        let b = if auth {
            Bytes::copy_from_slice(parts.uri.query().unwrap_or("").as_bytes())
        } else {
            bytes(body, cap).await?
        };
        let permit = db_lane(&app, true).await?;
        return blocking(move || {
            let _guard = permit;
            oauth::endpoint(&app.cfg, &app.reg.primary, &path, &h, &b)
        })
        .await;
    }
    if matches!(
        r.path.as_str(),
        "/api/ai" | "/api/transcribe" | "/api/extract"
    ) {
        if !post {
            return Err(bad_method());
        }
        if !r.link.is_empty() {
            return Err(missing());
        }
        check_change(&app.cfg, &h)?;
        let _payload = payload;
        return crate::worker::forward(app, r, h, body).await;
    }
    if r.primary() && path == "/mcp" && app.cfg.remote_mcp {
        app.rate(format!("mcp:{host}"), 360)?;
        if h.get_all("authorization").iter().count() != 1
            || !hdr(&h, "authorization")
                .strip_prefix("Bearer ")
                .is_some_and(|b| (1..=256).contains(&b.len()))
        {
            return Ok(crate::mcp::unauthorized(&app.cfg));
        }
        if !post {
            return Ok((StatusCode::METHOD_NOT_ALLOWED, [("allow", "POST")]).into_response());
        }
        let data = bytes(body, cap).await?;
        let lane = db_lane(&app, true).await?;
        return blocking(move || {
            let _lane = lane;
            let _payload = payload;
            crate::mcp::remote(&app, &h, &data)
        })
        .await;
    }
    if r.primary()
        && (matches!(path.as_str(), "/api/v1/info" | "/api/v1/tools") && read
            || path.starts_with("/api/v1/tools/") && post)
    {
        let args = if post {
            check_change(&app.cfg, &h)?;
            require_json(&h)?;
            serde_json::from_slice::<J>(&bytes(body, cap).await?)?
        } else {
            json!({})
        };
        ensure(args.is_object(), 400, "请求格式错误")?;
        let lane = db_lane(&app, true).await?;
        return blocking(move || {
            let _lane = lane;
            let _payload = payload;
            crate::mcp::cli(&app, &h, &path, &args)
        })
        .await;
    }
    if r.path == "/api/team" {
        if !post {
            return Err(bad_method());
        }
        check_change(&app.cfg, &h)?;
        require_json(&h)?;
        let b = bytes(body, cap).await?;
        // Parse large editor batches off the socket reactor.
        let m = blocking(move || Ok(serde_json::from_slice::<J>(&b)?)).await?;
        ensure(m.is_object(), 400, "请求格式错误")?;
        let cmd = m["action"].as_str().ok_or_else(|| err(422, "无效操作"))?;
        let lane = if dispatch::auth_cmd(cmd) {
            app.rate(format!("auth:{host}"), if app.cfg.secure { 6 } else { 24 })?;
            permit(&app.auth).await?
        } else {
            if !dispatch::read(cmd) && cmd != "inbox" {
                app.rate(format!("write:{host}"), 1250)?;
            }
            if matches!(
                cmd,
                "comment" | "reminder" | "invite" | "request" | "accept" | "workspace-create"
            ) {
                app.rate(format!("social:{host}"), 80)?;
            }
            db_lane(&app, !dispatch::read(cmd)).await?
        };
        return blocking(move || {
            let _lane = lane;
            let _payload = payload;
            dispatch::api(&app, &r, &h, m)
        })
        .await;
    }
    if r.path.starts_with("/api/assets/") && read {
        let lane = db_lane(&app, false).await?;
        let head = method == "HEAD";
        return blocking(move || {
            let _guard = lane;
            let site = app.reg.resolve(&r.ws)?;
            tx(&mut *site.db()?, false, |db| {
                let u = auth::who(&app.cfg, &app.reg, &r, &h, db)?;
                need(!u.sid.starts_with("api:"))?;
                files::download(&Scope::new(&site, db, u)?, &r.path[12..], &h, head)
            })
        })
        .await;
    }
    if r.path == "/api/assets" && post
        || r.path.starts_with("/api/uploads/") && matches!(method, "GET" | "HEAD" | "PUT")
    {
        if !read {
            check_change(&app.cfg, &h)?;
        }
        let a = app.clone();
        let route = r.clone();
        let headers = h.clone();
        let (site, user) = blocking(move || {
            let site = a.reg.resolve(&route.ws)?;
            let actor = tx(&mut *site.db()?, false, |db| {
                let u = auth::who(&a.cfg, &a.reg, &route, &headers, db)?;
                files::preflight(&Scope::new(&site, db, u.clone())?)?;
                Ok(u)
            })?;
            Ok((site, actor))
        })
        .await?;
        let data = if read {
            None
        } else {
            Some(bytes(body, cap).await?)
        };
        let lane = permit(&app.uploads).await?;
        return blocking(move || {
            let _guard = lane;
            let _payload = payload;
            let request = files::Request {
                cfg: &app.cfg,
                reg: &app.reg,
                site: &site,
                r: &r,
                h: &h,
                actor: &user,
            };
            Ok(
                Json(request.transfer(r.path.strip_prefix("/api/uploads/"), data.as_deref())?)
                    .into_response(),
            )
        })
        .await;
    }
    Err(missing())
}
pub fn routes(app: Arc<App>, cli: bool) -> Router {
    Router::new()
        .fallback(move |State(a): State<Arc<App>>, req: Request| async move {
            let started = Instant::now();
            let mut outcome = handle(a.clone(), cli, req)
                .await
                .unwrap_or_else(IntoResponse::into_response);
            let duration = format!("app;dur={:.2}", started.elapsed().as_secs_f64() * 1000.);
            let _ = add_header(&mut outcome, "server-timing", &duration);
            protect(&a.cfg, outcome)
        })
        .with_state(app)
}
