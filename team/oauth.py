"""Browser authorization for the first-party /mcp resource.

Remote clients are public PKCE clients. Only the existing same-origin session
endpoint can approve a connection. Opaque credentials never enter page data.
"""

from __future__ import annotations

import base64
import hashlib
import re
import secrets
from dataclasses import replace
from urllib.parse import parse_qsl, urlencode, urlsplit

from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse, RedirectResponse, Response
from starlette.routing import Route

from .access import DAY, account
from .core import Problem, digest, dump, load, need, now, uid

SCHEMA = """
CREATE TABLE IF NOT EXISTS oauth_clients(
    id TEXT PRIMARY KEY, name TEXT NOT NULL, redirects TEXT NOT NULL, seen INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_requests(
    id TEXT PRIMARY KEY, browser TEXT NOT NULL, client TEXT NOT NULL, redirect TEXT NOT NULL,
    resource TEXT NOT NULL, challenge TEXT NOT NULL, state TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_codes(
    hash TEXT PRIMARY KEY, client TEXT NOT NULL, redirect TEXT NOT NULL, user TEXT NOT NULL,
    connection TEXT NOT NULL, resource TEXT NOT NULL, challenge TEXT NOT NULL,
    expires INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS oauth_tokens(
    access TEXT PRIMARY KEY, refresh TEXT UNIQUE NOT NULL, user TEXT NOT NULL, client TEXT NOT NULL,
    connection TEXT NOT NULL, resource TEXT NOT NULL, expires INTEGER NOT NULL, deadline INTEGER NOT NULL,
    used INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS oauth_token_connection ON oauth_tokens(connection);
CREATE INDEX IF NOT EXISTS oauth_code_connection ON oauth_codes(connection);
CREATE INDEX IF NOT EXISTS oauth_token_deadline ON oauth_tokens(deadline);
CREATE INDEX IF NOT EXISTS oauth_pending_expiry ON oauth_requests(expires);
CREATE INDEX IF NOT EXISTS oauth_code_expiry ON oauth_codes(expires);
"""

SCOPE = "mcp"
LIFETIME = 3600
_COOKIE = "bl_oauth_browser"
_LOOPBACK = {"127.0.0.1", "::1", "localhost"}
_METHODS = ["authorization_code", "refresh_token"]


class OAuthError(Exception):
    pass


def _require(ok, error="invalid_request"):
    if not ok:
        raise OAuthError(error)


def _resource(site):
    return site.origin + "/mcp"


def _cookie(site):
    return ("__Host-" if site.secure else "") + _COOKIE


def _url(value):
    """Reject ambiguous and non-web callback URLs before browser navigation."""
    _require(isinstance(value, str) and 1 <= len(value) <= 2048, "invalid_redirect_uri")
    _require(
        re.fullmatch(r"[!-~]+", value) and not any(c in value for c in "#\\@"),
        "invalid_redirect_uri",
    )
    try:
        url = urlsplit(value)
        host = url.hostname or ""
        port = url.port
        query = parse_qsl(url.query, max_num_fields=32)
    except ValueError:
        raise OAuthError("invalid_redirect_uri") from None
    _require(url.scheme in ("http", "https") and host and port != 0, "invalid_redirect_uri")
    canonical = "[::1]" if host == "::1" else host
    if port is not None:
        canonical += ":" + str(port)
    _require(url.netloc.lower() == canonical, "invalid_redirect_uri")
    _require(url.scheme == "https" or host in _LOOPBACK, "invalid_redirect_uri")
    if host not in _LOOPBACK:
        _require(
            "." in host
            and all(
                re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label) for label in host.split(".")
            ),
            "invalid_redirect_uri",
        )
    _require(
        not any(k in ("code", "error", "state", "iss") for k, _ in query),
        "invalid_redirect_uri",
    )
    return url


def _matches(value, registered):
    uri = _url(value)
    if value in registered:
        return True
    if uri.hostname not in _LOOPBACK or uri.scheme != "http" or not uri.port:
        return False
    # RFC 8252 allows an ephemeral port for native application callbacks.
    return any(
        (uri.scheme, uri.hostname, uri.path, uri.query) == (r.scheme, r.hostname, r.path, r.query)
        for r in map(urlsplit, registered)
    )


def _scope(data, site):
    # RFC 8707 allows a single default audience. Never mint a token for
    # another path, web origin or tenant, including during refresh.
    _require(data.get("resource", _resource(site)) == _resource(site), "invalid_target")
    _require(data.get("scope", SCOPE) == SCOPE, "invalid_scope")


def _register(site, db, data):
    redirects = data.get("redirect_uris")
    _require(isinstance(redirects, list) and 0 < len(redirects) <= 8, "invalid_redirect_uri")
    for uri in redirects:
        _url(uri)
    name = data.get("client_name", "MCP")
    _require(isinstance(name, str) and 0 < len(name.strip()) <= 80, "invalid_client_metadata")
    _require(name.isprintable(), "invalid_client_metadata")
    _require(
        data.get("token_endpoint_auth_method", "none") == "none",
        "invalid_client_metadata",
    )
    methods = data.get("grant_types", _METHODS)
    _require(
        isinstance(methods, list) and "authorization_code" in methods and all(g in _METHODS for g in methods),
        "invalid_client_metadata",
    )
    _require(data.get("response_types", ["code"]) == ["code"], "invalid_client_metadata")
    _scope(data, site)
    stamp = now()
    db.execute("DELETE FROM oauth_clients WHERE seen<?", (stamp - 90 * DAY,))
    _require(
        db.execute("SELECT count(*) FROM oauth_clients").fetchone()[0] < 10000,
        "temporarily_unavailable",
    )
    cid = uid()
    db.execute(
        "INSERT INTO oauth_clients VALUES(?,?,?,?)",
        (cid, name.strip(), dump(redirects), stamp),
    )
    return JSONResponse(
        {
            "client_id": cid,
            "client_id_issued_at": stamp // 1000,
            "client_name": name.strip(),
            "redirect_uris": redirects,
            "token_endpoint_auth_method": "none",
            "scope": SCOPE,
            "grant_types": _METHODS,
            "response_types": ["code"],
        },
        status_code=201,
    )


def _authorize(site, db, data, r):
    client = db.execute("SELECT * FROM oauth_clients WHERE id=?", (data.get("client_id"),)).fetchone()
    _require(client, "invalid_client")
    redirect = data.get("redirect_uri")
    _require(_matches(redirect, load(client["redirects"])), "invalid_redirect_uri")
    _scope(data, site)
    _require(data.get("response_type") == "code", "unsupported_response_type")
    challenge = data.get("code_challenge", "")
    _require(data.get("code_challenge_method") == "S256" and re.fullmatch("[a-zA-Z0-9_-]{43}", challenge))
    state = data.get("state", "")
    _require(state.isprintable() and len(state) <= 2048)
    browser = r.cookies.get(_cookie(site), "")
    if not re.fullmatch("[a-zA-Z0-9_-]{43}", browser):
        browser = secrets.token_urlsafe(32)
    key = uid()
    stamp = now()
    _purge(db, stamp)
    _require(
        db.execute("SELECT count(*) FROM oauth_requests").fetchone()[0] < 5000,
        "temporarily_unavailable",
    )
    db.execute("UPDATE oauth_clients SET seen=? WHERE id=?", (stamp, client["id"]))
    db.execute(
        "INSERT INTO oauth_requests VALUES(?,?,?,?,?,?,?,?)",
        (
            digest(key),
            digest(browser),
            client["id"],
            redirect,
            _resource(site),
            challenge,
            state,
            stamp + 600_000,
        ),
    )
    res = RedirectResponse("/#oauth=" + key, status_code=303)
    res.set_cookie(
        _cookie(site),
        browser,
        max_age=600,
        httponly=True,
        secure=site.secure,
        samesite="lax",
        path="/",
    )
    return res


def consent(site, db, u, m, r):
    """Invoked by authenticated, same-origin /api/team under its normal transaction."""
    from .connections import create_grant

    need(u.member and u.sid and not u.sid.startswith(("api:", "oauth:")))
    key = m.get("id")
    need(isinstance(key, str) and len(key) <= 80)
    pending = db.execute(
        "SELECT p.*,c.name FROM oauth_requests p JOIN oauth_clients c ON c.id=p.client "
        "WHERE p.id=? AND p.browser=? AND p.expires>? AND p.resource=?",
        (digest(key), digest(r.cookies.get(_cookie(site), "")), now(), _resource(site)),
    ).fetchone()
    need(pending, "授权请求已失效，请从原应用重新连接", 400)
    redirect = pending["redirect"]
    if m.get("action") == "oauth-info":
        return {
            "name": pending["name"],
            "redirect": redirect,
            "scope": SCOPE,
            "expires": pending["expires"],
        }
    need(
        m.get("action") == "oauth-decide" and type(m.get("allow")) is bool,
        "请选择授权或取消",
        422,
    )
    db.execute("DELETE FROM oauth_requests WHERE id=?", (pending["id"],))
    params = {"iss": site.origin}
    if pending["state"]:
        params["state"] = pending["state"]
    if m["allow"]:
        grant = m.get("grant")
        need(isinstance(grant, dict), "请确认授权范围", 422)
        connection = create_grant(db, u, pending["name"], grant, pending["client"])
        code = secrets.token_urlsafe(36)
        db.execute(
            "INSERT INTO oauth_codes(hash,client,redirect,user,connection,resource,challenge,expires) "
            "VALUES (?,?,?,?,?,?,?,?)",
            (
                digest(code),
                pending["client"],
                redirect,
                u.id,
                connection,
                _resource(site),
                pending["challenge"],
                now() + 90_000,
            ),
        )
        params["code"] = code
    else:
        params["error"] = "access_denied"
    return {"redirect": redirect + ("&" if "?" in redirect else "?") + urlencode(params)}


def disconnect(db, connection_id):
    db.execute("DELETE FROM oauth_codes WHERE connection=?", (connection_id,))
    db.execute("DELETE FROM oauth_tokens WHERE connection=?", (connection_id,))
    db.execute("DELETE FROM mcp_grants WHERE id=? AND token_hash IS NULL", (connection_id,))


def _purge(db, stamp):
    # A user may grant consent without the client ever redeeming the code.
    db.execute(
        "DELETE FROM mcp_grants WHERE token_hash IS NULL AND id IN ("
        "SELECT connection FROM oauth_codes WHERE used=0 AND expires<=? UNION "
        "SELECT connection FROM oauth_tokens WHERE deadline<=?)",
        (stamp, stamp),
    )
    db.execute("DELETE FROM oauth_requests WHERE expires<=?", (stamp,))
    db.execute("DELETE FROM oauth_codes WHERE expires<=?", (stamp,))
    db.execute("DELETE FROM oauth_tokens WHERE deadline<=?", (stamp,))


def _grant_user(db, row):
    from .connections import valid_grant

    user = account(db, row["user"])
    need(
        user.member and valid_grant(db, user, row["connection"]),
        "连接已过期或已撤销",
        401,
    )
    return replace(user, sid="oauth:" + row["connection"])


def authenticate(site, db, token):
    need(isinstance(token, str) and 0 < len(token) <= 256, "访问令牌无效", 401)
    stamp = now()
    row = db.execute(
        "SELECT * FROM oauth_tokens WHERE access=? AND used=0 AND resource=? AND expires>? AND deadline>?",
        (digest(token), _resource(site), stamp, stamp),
    ).fetchone()
    need(row, "访问令牌过期或无效", 401)
    return _grant_user(db, row), row["connection"]


def _issue(db, row, deadline):
    try:
        _grant_user(db, row)
    except Problem:
        raise OAuthError("invalid_grant") from None
    access = "bla_" + secrets.token_urlsafe(36)
    refresh = "blr_" + secrets.token_urlsafe(36)
    issued = now()
    ttl = min(LIFETIME, (deadline - issued) // 1000)
    _require(ttl > 0, "invalid_grant")
    db.execute(
        "INSERT INTO oauth_tokens(access,refresh,user,client,connection,resource,expires,deadline) "
        "VALUES (?,?,?,?,?,?,?,?)",
        (
            digest(access),
            digest(refresh),
            row["user"],
            row["client"],
            row["connection"],
            row["resource"],
            issued + ttl * 1000,
            deadline,
        ),
    )
    return JSONResponse(
        {
            "access_token": access,
            "refresh_token": refresh,
            "token_type": "Bearer",
            "expires_in": ttl,
            "scope": SCOPE,
        }
    )


def _tokens(site, db, data):
    _scope(data, site)
    stamp = now()
    _purge(db, stamp)
    client = data.get("client_id")
    _require(client and not data.get("client_secret"), "invalid_client")
    if data.get("grant_type") == "authorization_code":
        verifier = data.get("code_verifier", "")
        _require(re.fullmatch(r"[A-Za-z0-9._~-]{43,128}", verifier), "invalid_grant")
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
        row = db.execute(
            "SELECT * FROM oauth_codes WHERE hash=? AND client=? AND redirect=? AND challenge=? AND resource=?",
            (
                digest(data.get("code", "")),
                client,
                data.get("redirect_uri"),
                challenge,
                _resource(site),
            ),
        ).fetchone()
        _require(row, "invalid_grant")
        deadline = stamp + 30 * DAY
        db.execute("UPDATE oauth_codes SET used=1 WHERE hash=?", (row["hash"],))
    else:
        _require(data.get("grant_type") == "refresh_token", "unsupported_grant_type")
        row = db.execute(
            "SELECT * FROM oauth_tokens WHERE refresh=? AND client=? AND resource=?",
            (digest(data.get("refresh_token", "")), client, _resource(site)),
        ).fetchone()
        _require(row, "invalid_grant")
        deadline = row["deadline"]
        db.execute("UPDATE oauth_tokens SET used=1 WHERE refresh=?", (row["refresh"],))
    if row["used"]:
        # Return an error *inside* the write transaction so revocation commits.
        disconnect(db, row["connection"])
        return JSONResponse({"error": "invalid_grant"}, status_code=400)
    return _issue(db, row, deadline)


def _revoke(site, db, data):
    _require(data.get("token") and data.get("client_id"))
    token = digest(data["token"])
    row = db.execute(
        "SELECT connection FROM oauth_tokens WHERE (access=? OR refresh=?) AND client=? AND resource=?",
        (token, token, data["client_id"], _resource(site)),
    ).fetchone()
    if row:
        disconnect(db, row["connection"])
    return Response(status_code=200)


def _single(pairs):
    data = dict(pairs)
    _require(len(data) == len(pairs))
    return data


async def _form(r):
    kind = r.headers.get("content-type", "").split(";")[0].strip().lower()
    _require(kind == "application/x-www-form-urlencoded" and not r.headers.get("authorization"))
    body = bytearray()
    async for chunk in r.stream():
        _require(len(body) + len(chunk) <= 16_384)
        body.extend(chunk)
    return _single(parse_qsl(body.decode(), keep_blank_values=True, max_num_fields=32, errors="strict"))


async def _endpoint(r):
    from .http import payload

    site = r.app.state.site
    path = r.url.path
    origin = site.origin
    if path.startswith("/.well-known/oauth-protected-resource"):
        return JSONResponse(
            {
                "resource": _resource(site),
                "authorization_servers": [origin],
                "scopes_supported": [SCOPE],
                "bearer_methods_supported": ["header"],
            }
        )
    if path == "/.well-known/oauth-authorization-server":
        return JSONResponse(
            {
                "issuer": origin,
                "authorization_endpoint": origin + "/oauth/authorize",
                "token_endpoint": origin + "/oauth/token",
                "registration_endpoint": origin + "/oauth/register",
                "revocation_endpoint": origin + "/oauth/revoke",
                "response_types_supported": ["code"],
                "grant_types_supported": _METHODS,
                "token_endpoint_auth_methods_supported": ["none"],
                "revocation_endpoint_auth_methods_supported": ["none"],
                "scopes_supported": [SCOPE],
                "code_challenge_methods_supported": ["S256"],
                "authorization_response_iss_parameter_supported": True,
            }
        )
    try:
        site.limits.rate(("oauth", path, r.client.host), 30 if path == "/oauth/register" else 150)
        if path == "/oauth/register":
            data = await payload(r, 16_384)
        elif path == "/oauth/authorize":
            _require(len(r.scope["query_string"]) <= 16_384)
            data = _single(r.query_params.multi_items())
        else:
            data = await _form(r)

        def transaction():
            with site.db(True) as db:
                if path == "/oauth/register":
                    return _register(site, db, data)
                if path == "/oauth/authorize":
                    return _authorize(site, db, data, r)
                if path == "/oauth/revoke":
                    return _revoke(site, db, data)
                return _tokens(site, db, data)

        async with site.write_lane:
            return await run_in_threadpool(transaction)
    except OAuthError as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    except (ValueError, UnicodeError, RecursionError):
        return JSONResponse({"error": "invalid_request"}, status_code=400)


def routes():
    return [
        Route("/.well-known/oauth-protected-resource/mcp", _endpoint),
        Route("/.well-known/oauth-protected-resource", _endpoint),
        Route("/.well-known/oauth-authorization-server", _endpoint),
        Route("/oauth/authorize", _endpoint),
        Route("/oauth/register", _endpoint, methods=["POST"]),
        Route("/oauth/token", _endpoint, methods=["POST"]),
        Route("/oauth/revoke", _endpoint, methods=["POST"]),
    ]
