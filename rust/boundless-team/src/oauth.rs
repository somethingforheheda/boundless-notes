//! Stateless HTTPS MCP uses the existing public-client authorization code
//! flow. Only the authenticated web session may approve a pending request.
use crate::{
    auth::{account, Actor},
    common::*,
    grants,
    scope::Scope,
    site::{cookie, Config, Site},
};
use form_urlencoded::Serializer;
const METHODS: [&str; 2] = ["authorization_code", "refresh_token"];
const LOOPBACK: [&str; 3] = ["127.0.0.1", "[::1]", "localhost"];
pub fn discovery(cfg: &Config, path: &str) -> Option<J> {
    let o = &cfg.origin;
    match path {
        "/.well-known/oauth-protected-resource" | "/.well-known/oauth-protected-resource/mcp" => {
            Some(
                json!({"resource":format!("{o}/mcp"),"authorization_servers":[o],"scopes_supported":["mcp"],"bearer_methods_supported":["header"]}),
            )
        }
        "/.well-known/oauth-authorization-server" => Some(json!({
        "issuer":o,"authorization_endpoint":format!("{o}/oauth/authorize"),"token_endpoint":format!("{o}/oauth/token"),"registration_endpoint":format!("{o}/oauth/register"),"revocation_endpoint":format!("{o}/oauth/revoke"),
        "response_types_supported":["code"],"grant_types_supported":METHODS,"token_endpoint_auth_methods_supported":["none"],"revocation_endpoint_auth_methods_supported":["none"],"scopes_supported":["mcp"],"code_challenge_methods_supported":["S256"],"authorization_response_iss_parameter_supported":true
        })),
        _ => None,
    }
}
fn browser(cfg: &Config) -> &'static str {
    if cfg.secure {
        "__Host-bl_oauth_browser"
    } else {
        "bl_oauth_browser"
    }
}
fn bad(name: &str) -> Problem {
    Problem(400, json!({"error":name}))
}
fn require(b: bool, k: &str) -> Result<()> {
    if b {
        Ok(())
    } else {
        Err(bad(k))
    }
}
fn printable(s: &str) -> bool {
    s.chars().all(|c|(!c.is_control()&&!c.is_whitespace()&&!matches!(c,'\u{200b}'..='\u{200f}'|'\u{202a}'..='\u{202e}'|'\u{2060}'..='\u{206f}'|'\u{feff}'))||c==' ')
}
fn code_chars(v: &str) -> bool {
    v.len() == 43
        && v.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
}
fn check_scope(cfg: &Config, data: &J) -> Result<()> {
    require(
        data.get("resource")
            .is_none_or(|v| v.s() == format!("{}/mcp", cfg.origin)),
        "invalid_target",
    )?;
    require(
        data.get("scope").is_none_or(|v| v == "mcp"),
        "invalid_scope",
    )
}
fn callback(uri: &str) -> Result<(String, String, bool)> {
    let invalid = || bad("invalid_redirect_uri");
    if uri.is_empty()
        || uri.len() > 2048
        || !uri
            .bytes()
            .all(|c| c.is_ascii_graphic() && !b"#\\@".contains(&c))
    {
        return Err(invalid());
    }
    let (scheme, raw) = uri.split_once("://").ok_or_else(invalid)?;
    let end = raw.find(['/', '?']).unwrap_or(raw.len());
    let host_port = raw[..end].to_ascii_lowercase();
    let path = &raw[end..];
    let (host, port) = if host_port.ends_with(']') {
        (host_port.as_str(), None)
    } else if let Some((h, p)) = host_port.rsplit_once(':') {
        let n = p.parse::<u16>().map_err(|_| invalid())?;
        if n == 0 || n.to_string() != p {
            return Err(invalid());
        }
        (h, Some(n))
    } else {
        (host_port.as_str(), None)
    };
    let local = LOOPBACK.contains(&host);
    if !matches!(scheme, "http" | "https")
        || !local
            && (scheme != "https"
                || !host.contains('.')
                || host.split('.').any(|label| {
                    label.is_empty()
                        || label.len() > 63
                        || label.starts_with('-')
                        || label.ends_with('-')
                        || !label
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
                }))
    {
        return Err(invalid());
    }
    if let Some((_, q)) = path.split_once('?') {
        if q.split('&').count() > 32
            || form_urlencoded::parse(q.as_bytes())
                .any(|(k, _)| matches!(k.as_ref(), "code" | "error" | "state" | "iss"))
        {
            return Err(invalid());
        }
    }
    Ok((
        format!("{scheme}://{host}"),
        path.to_owned(),
        local && scheme == "http" && port.is_some(),
    ))
}
fn matches_registered(uri: &str, v: &J) -> Result<bool> {
    let (a, b, alternate) = callback(uri)?;
    Ok(map_strings(v)
        .any(|s| s == uri || alternate && callback(s).is_ok_and(|(c, d, _)| c == a && d == b)))
}
fn register(cfg: &Config, db: &Db, data: &J) -> Result<Response> {
    let redirects = &data["redirect_uris"];
    require(
        (1..=8).contains(&redirects.items().len()),
        "invalid_redirect_uri",
    )?;
    for uri in map_strings(redirects) {
        callback(uri)?;
    }
    let name = opt(data, "client_name", "MCP");
    let types = data
        .get("grant_types")
        .cloned()
        .unwrap_or_else(|| json!(METHODS));
    require(
        (1..=80).contains(&name.trim().chars().count())
            && printable(name)
            && opt(data, "token_endpoint_auth_method", "none") == "none"
            && map_strings(&types).any(|x| x == "authorization_code")
            && map_strings(&types).all(|x| METHODS.contains(&x))
            && data
                .get("response_types")
                .is_none_or(|x| x == &json!(["code"])),
        "invalid_client_metadata",
    )?;
    check_scope(cfg, data)?;
    let stamp = now();
    db.execute("DELETE FROM oauth_clients WHERE seen<?", [stamp - 90 * DAY])?;
    require(
        scalar::<i64>(db, "SELECT count(*) FROM oauth_clients", [])? < 10000,
        "temporarily_unavailable",
    )?;
    let key = uid();
    db.execute(
        "INSERT INTO oauth_clients VALUES(?,?,?,?)",
        params![key, name.trim(), dump(redirects), stamp],
    )?;
    Ok(response(
        201,
        json!({"client_id":key,"client_id_issued_at":stamp/1000,"client_name":name.trim(),"redirect_uris":redirects,"token_endpoint_auth_method":"none","scope":"mcp","grant_types":METHODS,"response_types":["code"]}),
    ))
}
fn purge(db: &Db, t: i64) -> Result<()> {
    db.execute("DELETE FROM mcp_grants WHERE token_hash IS NULL AND id IN (SELECT connection FROM oauth_codes WHERE used=0 AND expires<=? UNION SELECT connection FROM oauth_tokens WHERE deadline<=?)",[t,t])?;
    for q in [
        "DELETE FROM oauth_requests WHERE expires<=?",
        "DELETE FROM oauth_codes WHERE expires<=?",
        "DELETE FROM oauth_tokens WHERE deadline<=?",
    ] {
        db.execute(q, [t])?;
    }
    Ok(())
}
fn authorize(cfg: &Config, db: &Db, h: &HeaderMap, d: &J) -> Result<Response> {
    let cid = d["client_id"].s();
    let redir = d["redirect_uri"].s();
    let list = maybe::<String>(db, "SELECT redirects FROM oauth_clients WHERE id=?", [cid])?
        .ok_or_else(|| bad("invalid_client"))?;
    require(
        matches_registered(redir, &parse(&list)?)?,
        "invalid_redirect_uri",
    )?;
    check_scope(cfg, d)?;
    require(d["response_type"] == "code", "unsupported_response_type")?;
    let challenge = d["code_challenge"].s();
    let state = d["state"].s();
    require(
        d["code_challenge_method"] == "S256"
            && code_chars(challenge)
            && printable(state)
            && state.chars().count() <= 2048,
        "invalid_request",
    )?;
    let old = cookie(h, browser(cfg));
    let nonce = if code_chars(old) {
        old.to_owned()
    } else {
        token(32)
    };
    let stamp = now();
    purge(db, stamp)?;
    require(
        scalar::<i64>(db, "SELECT count(*) FROM oauth_requests", [])? < 5000,
        "temporarily_unavailable",
    )?;
    db.execute(
        "UPDATE oauth_clients SET seen=? WHERE id=?",
        params![stamp, cid],
    )?;
    let key = uid();
    db.execute(
        "INSERT INTO oauth_requests VALUES(?,?,?,?,?,?,?,?)",
        params![
            digest(&key),
            digest(&nonce),
            cid,
            redir,
            format!("{}/mcp", cfg.origin),
            challenge,
            state,
            stamp + 600000
        ],
    )?;
    let mut out = StatusCode::SEE_OTHER.into_response();
    add_header(&mut out, "location", &format!("/#oauth={key}"))?;
    add_header(
        &mut out,
        "set-cookie",
        &format!(
            "{}={nonce}; Path=/; Max-Age=600; SameSite=Lax; HttpOnly{}",
            browser(cfg),
            if cfg.secure { "; Secure" } else { "" }
        ),
    )?;
    Ok(out)
}
pub fn consent(cfg: &Config, s: &Scope, h: &HeaderMap, m: &J) -> Result<J> {
    let u = &s.u;
    let db = s.db;
    need(
        cfg.remote_mcp
            && u.member()
            && !u.sid.is_empty()
            && !u.sid.starts_with("api:")
            && !u.sid.starts_with("oauth:"),
    )?;
    need(m["id"].is_string() && m["id"].s().len() <= 80)?;
    let r=one(db,"SELECT p.*,c.name FROM oauth_requests p JOIN oauth_clients c ON c.id=p.client WHERE p.id=? AND p.browser=? AND p.expires>? AND p.resource=?",params![digest(m["id"].s()),digest(cookie(h,browser(cfg))),now(),format!("{}/mcp",cfg.origin)])?.ok_or_else(||err(400,"授权请求已失效，请从原应用重新连接"))?;
    let redir = r["redirect"].s();
    if m["action"] == "oauth-info" {
        return Ok(json!({"name":r["name"],"redirect":redir,"scope":"mcp","expires":r["expires"]}));
    }
    ensure(
        m["action"] == "oauth-decide" && m["allow"].is_boolean(),
        422,
        "请选择授权或取消",
    )?;
    db.execute("DELETE FROM oauth_requests WHERE id=?", [r["id"].s()])?;
    let mut items = Serializer::new(String::new());
    items.append_pair("iss", &cfg.origin);
    if r["state"].yes() {
        items.append_pair("state", r["state"].s());
    }
    if m["allow"] == true {
        ensure(m["grant"].is_object(), 422, "请确认授权范围")?;
        let id = grants::create(s, r["name"].s(), &m["grant"], r["client"].s(), None)?;
        let code = token(36);
        db.execute("INSERT INTO oauth_codes(hash,client,redirect,user,connection,resource,challenge,expires) VALUES (?,?,?,?,?,?,?,?)",params![digest(&code),r["client"].s(),redir,u.id,id,r["resource"].s(),r["challenge"].s(),now()+90000])?;
        items.append_pair("code", &code);
    } else {
        items.append_pair("error", "access_denied");
    }
    Ok(
        json!({"redirect":format!("{redir}{}{}",if redir.contains('?'){"&"}else{"?"},items.finish())}),
    )
}
fn principal(db: &Db, r: &J) -> Result<Actor> {
    let mut u = account(db, r["user"].s())?;
    ensure(
        u.member()
            && found(
                db,
                "SELECT 1 FROM mcp_grants WHERE id=? AND user=? AND token_hash IS NULL",
                params![r["connection"].s(), u.id],
            )?,
        401,
        "连接已过期或已撤销",
    )?;
    u.sid = format!("oauth:{}", r["connection"].s());
    Ok(u)
}
pub fn authenticate(cfg: &Config, db: &Db, bearer: &str) -> Result<(Actor, String)> {
    ensure((1..=256).contains(&bearer.len()), 401, "访问令牌无效")?;
    let t = now();
    let r=one(db,"SELECT user,connection FROM oauth_tokens WHERE access=? AND used=0 AND resource=? AND expires>? AND deadline>?",params![digest(bearer),format!("{}/mcp",cfg.origin),t,t])?.ok_or_else(||err(401,"访问令牌过期或无效"))?;
    Ok((principal(db, &r)?, r["connection"].s().into()))
}
fn tokens(cfg: &Config, db: &Db, d: &J) -> Result<Response> {
    let t = now();
    check_scope(cfg, d)?;
    purge(db, t)?;
    let client = d["client_id"].s();
    require(
        !client.is_empty() && !d["client_secret"].yes(),
        "invalid_client",
    )?;
    let resource = format!("{}/mcp", cfg.origin);
    let (r, deadline) = if d["grant_type"] == "authorization_code" {
        let verifier = d["code_verifier"].s();
        require(
            (43..=128).contains(&verifier.len())
                && verifier
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"._~-".contains(&b)),
            "invalid_grant",
        )?;
        let challenge = URL64.encode(Sha256::digest(verifier.as_bytes()));
        let hash = digest(d["code"].s());
        let row=one(db,"SELECT used,connection,user FROM oauth_codes WHERE hash=? AND client=? AND redirect=? AND challenge=? AND resource=?",params![hash,client,d["redirect_uri"].s(),challenge,resource])?.ok_or_else(||bad("invalid_grant"))?;
        db.execute("UPDATE oauth_codes SET used=1 WHERE hash=?", [hash])?;
        (row, t + 30 * DAY)
    } else {
        require(d["grant_type"] == "refresh_token", "unsupported_grant_type")?;
        let hash = digest(d["refresh_token"].s());
        let row=one(db,"SELECT used,connection,user,deadline FROM oauth_tokens WHERE refresh=? AND client=? AND resource=?",params![hash,client,resource])?.ok_or_else(||bad("invalid_grant"))?;
        db.execute("UPDATE oauth_tokens SET used=1 WHERE refresh=?", [hash])?;
        let deadline = row["deadline"].n();
        (row, deadline)
    };
    if r["used"].yes() {
        // Commit revocation on code or refresh-token reuse even though the response is an OAuth error.
        grants::disconnect(db, r["connection"].s())?;
        return Ok(response(400, json!({"error":"invalid_grant"})));
    }
    principal(db, &r).map_err(|_| bad("invalid_grant"))?;
    let access = format!("bla_{}", token(36));
    let refresh = format!("blr_{}", token(36));
    let issued = now();
    let ttl = 3600.min((deadline - issued) / 1000);
    require(ttl > 0, "invalid_grant")?;
    db.execute("INSERT INTO oauth_tokens(access,refresh,user,client,connection,resource,expires,deadline) VALUES(?,?,?,?,?,?,?,?)",params![digest(&access),digest(&refresh),r["user"].s(),client,r["connection"].s(),resource,issued+ttl*1000,deadline])?;
    Ok(response(
        200,
        json!({"token_type":"Bearer","access_token":access,"refresh_token":refresh,"expires_in":ttl,"scope":"mcp"}),
    ))
}
pub fn pairs(data: &[u8]) -> Result<J> {
    let mut fields = json!({});
    require(
        data.len() <= 16384
            && std::str::from_utf8(data).is_ok()
            && data.split(|b| *b == b'&').count() <= 32,
        "invalid_request",
    )?;
    for (k, v) in form_urlencoded::parse(data) {
        require(
            fields.get(k.as_ref()).is_none() && !k.contains('\u{fffd}') && !v.contains('\u{fffd}'),
            "invalid_request",
        )?;
        fields[k.as_ref()] = v.as_ref().into();
    }
    Ok(fields)
}
pub fn endpoint(
    cfg: &Config,
    site: &Site,
    path: &str,
    headers: &HeaderMap,
    b: &[u8],
) -> Result<Response> {
    let kind = hdr(headers, "content-type")
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let data = if path == "/oauth/register" {
        ensure(kind == "application/json", 400, "请使用 JSON")?;
        let j: J = serde_json::from_slice(b).map_err(|_| bad("invalid_request"))?;
        ensure(j.is_object(), 400, "请求格式错误")?;
        j
    } else {
        require(
            path == "/oauth/authorize"
                || kind == "application/x-www-form-urlencoded"
                    && !headers.contains_key("authorization"),
            "invalid_request",
        )?;
        pairs(b)?
    };
    tx(&mut *site.db()?, true, |db| match path {
        "/oauth/register" => register(cfg, db, &data),
        "/oauth/authorize" => authorize(cfg, db, headers, &data),
        "/oauth/token" => tokens(cfg, db, &data),
        "/oauth/revoke" => {
            require(
                data["token"].yes() && data["client_id"].yes(),
                "invalid_request",
            )?;
            let key = digest(data["token"].s());
            if let Some(c)=maybe::<String>(db,"SELECT connection FROM oauth_tokens WHERE (access=? OR refresh=?) AND client=? AND resource=?",params![key,key,data["client_id"].s(),format!("{}/mcp",cfg.origin)])?{grants::disconnect(db,&c)?;}
            Ok(StatusCode::OK.into_response())
        }
        _ => Err(missing()),
    })
}
