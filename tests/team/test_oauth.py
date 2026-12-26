"""Remote MCP OAuth on the same ASGI application as the browser UI."""

import base64
import hashlib
import os
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import pytest
from conftest import ORIGIN, PW, add, connect, post

from team import oauth
from team.core import Problem

RESOURCE = ORIGIN + "/mcp"
CALLBACK = "http://127.0.0.1:33445/callback"
VERIFIER = "sample-client-verifier-for-a-bounded-oauth-test-session"
CHALLENGE = base64.urlsafe_b64encode(hashlib.sha256(VERIFIER.encode()).digest()).decode().rstrip("=")


def register(c, callback=CALLBACK):
    res = c.post(
        "/oauth/register",
        json={
            "client_name": "Codex",
            "redirect_uris": [callback],
            "token_endpoint_auth_method": "none",
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
        },
    )
    assert res.status_code == 201, res.text[:160]
    info = res.json()
    assert info["redirect_uris"] == [callback]
    assert "client_secret" not in info
    return info["client_id"]


def authorize(c, client, callback=CALLBACK, status=303, **extra):
    params = {
        "response_type": "code",
        "client_id": client,
        "redirect_uri": callback,
        "code_challenge_method": "S256",
        "code_challenge": CHALLENGE,
        "resource": RESOURCE,
        "state": "session + 1",
        **extra,
    }
    res = c.get("/oauth/authorize", params=params, follow_redirects=False)
    assert res.status_code == status, res.text[:120]
    if status != 303:
        assert "location" not in res.headers
        return res.json()
    redirect = res.headers["location"]
    assert redirect.startswith("/#oauth=")
    assert "httponly" in res.headers["set-cookie"].lower()
    return redirect.split("=", 1)[1]


def approve(c, key, callback=CALLBACK, allow=True):
    info = post(c, "oauth-info", id=key)
    assert (info["name"], info["redirect"], info["scope"]) == ("Codex", callback, "mcp")
    grant = {"all": True, "children": False, "rights": ["read", "search"], "pages": [], "dbs": []}
    target = post(c, "oauth-decide", id=key, allow=allow, grant=grant)["redirect"]
    assert target.startswith(callback)
    response = parse_qs(urlsplit(target).query)
    assert response["state"] == ["session + 1"] and response["iss"] == [ORIGIN]
    return response


def exchange(c, client, code, callback=CALLBACK, status=200, **extra):
    reply = c.post(
        "/oauth/token",
        data={
            "grant_type": "authorization_code",
            "client_id": client,
            "redirect_uri": callback,
            "resource": RESOURCE,
            "code": code,
            "code_verifier": VERIFIER,
            **extra,
        },
    )
    assert reply.status_code == status, reply.text[:100]
    assert "no-store" in reply.headers["cache-control"]
    return reply.json()


def refresh(c, client, token, status=200):
    res = c.post(
        "/oauth/token",
        data={
            "grant_type": "refresh_token",
            "client_id": client,
            "refresh_token": token,
            "resource": RESOURCE,
        },
    )
    assert res.status_code == status, res.text[:100]
    return res.json()


def principal(site, token):
    with site.db() as db:
        return oauth.authenticate(site, db, token)


def test_discovery_and_native_login(server):
    app, c, site = server
    metadata = c.get("/.well-known/oauth-protected-resource/mcp").json()
    assert metadata["resource"] == RESOURCE and metadata["authorization_servers"] == [ORIGIN]
    assert c.get("/.well-known/oauth-protected-resource").json() == metadata
    info = c.get("/.well-known/oauth-authorization-server").json()
    assert info["issuer"] == ORIGIN
    assert info["code_challenge_methods_supported"] == ["S256"]
    assert info["registration_endpoint"] == ORIGIN + "/oauth/register"
    client = register(c)
    browser = connect(app)
    callback = "http://127.0.0.1:45677/callback"
    key = authorize(browser, client, callback)
    post(browser, "oauth-info", status=401, id=key)
    post(browser, "login", username="owner", password=PW)
    post(c, "oauth-info", status=400, id=key)
    code = approve(browser, key, callback)["code"][0]
    post(browser, "oauth-decide", status=400, id=key, allow=True)
    # A native client has no session cookie and uses a code and verifier.
    native = connect(app)
    data = exchange(native, client, code, callback)
    assert data["scope"] == "mcp" and data["token_type"] == "Bearer" and data["expires_in"] <= 3600
    actor, connection = principal(site, data["access_token"])
    assert actor.id == post(c, "sync")["user"]["id"] and actor.member
    with site.db() as db:
        row = db.execute(
            "SELECT access,refresh FROM oauth_tokens WHERE connection=?", (connection,)
        ).fetchone()
        assert row["access"] != data["access_token"] and row["refresh"] != data["refresh_token"]
    with pytest.raises(Problem):
        principal(site, data["refresh_token"])
    with site.db(True) as db:
        oauth.disconnect(db, connection)
    with pytest.raises(Problem):
        principal(site, data["access_token"])
    assert refresh(native, client, data["refresh_token"], 400)["error"] == "invalid_grant"


def test_registration_and_authorization_reject_invalid_grants(server):
    _, c, _ = server
    for url in [
        "http://docs.example/callback",
        "javascript:alert(1)",
        "https://safe.example@evil.example/",
        "http://127.0.0.1.evil.example/",
        "http://localhost/callback#x",
        "https://docs.example/cb?code=1",
        "https://docs.example\\@login.example/",
        "http://[::1]:999999/cb",
    ]:
        r = c.post("/oauth/register", json={"redirect_uris": [url]})
        assert r.status_code == 400 and r.json()["error"] == "invalid_redirect_uri"
    callback = "https://desktop.example/finish?tag=ok"
    client = register(c, callback)
    authorize(c, client, callback + "x", 400)
    authorize(c, client, callback, 400, code_challenge_method="plain")
    authorize(c, client, callback, 400, code_challenge="")
    authorize(c, client, callback, 400, scope="admin")
    authorize(c, client, callback, 400, resource=ORIGIN + "/api/team")
    denied = approve(c, authorize(c, client, callback), callback, allow=False)
    assert denied["tag"] == ["ok"] and denied["error"] == ["access_denied"] and "code" not in denied


def test_code_and_refresh_are_one_time_and_client_bound(server):
    _, c, site = server
    client, other = register(c), register(c)
    code = approve(c, authorize(c, client))["code"][0]
    for overrides in [
        {"code_verifier": "a" * 45},
        {"resource": ORIGIN + "/other"},
        {"redirect_uri": CALLBACK + "/extra"},
        {"client_id": other},
    ]:
        exchange(c, client, code, status=400, **overrides)
    first = exchange(c, client, code)
    refresh(c, other, first["refresh_token"], 400)
    second = refresh(c, client, first["refresh_token"])
    assert second["refresh_token"] != first["refresh_token"]
    assert principal(site, second["access_token"])
    with pytest.raises(Problem):
        principal(site, first["access_token"])
    refresh(c, client, first["refresh_token"], 400)
    with pytest.raises(Problem):
        principal(site, second["access_token"])
    refresh(c, client, second["refresh_token"], 400)
    code = approve(c, authorize(c, client))["code"][0]
    last = exchange(c, client, code)
    exchange(c, client, code, status=400)
    with pytest.raises(Problem):
        principal(site, last["access_token"])


def test_revocation_and_expiration(server, monkeypatch):
    _, c, site = server
    client = register(c)
    clock = oauth.now()
    monkeypatch.setattr(oauth, "now", lambda: clock)
    code = approve(c, authorize(c, client))["code"][0]
    clock += 91_000
    exchange(c, client, code, status=400)
    credentials = exchange(c, client, approve(c, authorize(c, client))["code"][0])
    clock += 3601_000
    with pytest.raises(Problem):
        principal(site, credentials["access_token"])
    refreshed = refresh(c, client, credentials["refresh_token"])
    for _ in range(2):
        assert (
            c.post(
                "/oauth/revoke", data={"client_id": client, "token": refreshed["refresh_token"]}
            ).status_code
            == 200
        )
    with pytest.raises(Problem):
        principal(site, refreshed["access_token"])
    refresh(c, client, refreshed["refresh_token"], 400)


def test_connection_identity_is_not_shared_between_users(server):
    app, c, site = server
    peer = add(app, c, "other")
    client = register(c)
    owner = exchange(c, client, approve(c, authorize(c, client))["code"][0])
    member = exchange(peer, client, approve(peer, authorize(peer, client))["code"][0])
    first, one = principal(site, owner["access_token"])
    second, two = principal(site, member["access_token"])
    assert first.id != second.id and one != two
    with site.db(True) as db:
        oauth.disconnect(db, one)
    with pytest.raises(Problem):
        principal(site, owner["access_token"])
    assert principal(site, member["access_token"])[0].id == second.id


def test_expired_pending_grants_removed_without_affecting_active_users(server, monkeypatch):
    _, c, site = server
    client = register(c, "http://localhost/callback")
    clock = oauth.now()
    monkeypatch.setattr(oauth, "now", lambda: clock)
    loopback = "http://localhost:33001/callback"
    authorize(c, client, "http://localhost:33001/elsewhere", 400)
    authorize(c, client, "http://localhost:33001/callback?extra=true", 400)
    first = approve(c, authorize(c, client, loopback), loopback)
    credentials = exchange(c, client, first["code"][0], loopback)
    approve(c, authorize(c, client, loopback), loopback)
    clock += 601_000
    authorize(c, client, loopback)
    with site.db() as db:
        assert db.execute("SELECT count(*) FROM mcp_grants WHERE token_hash IS NULL").fetchone()[0] == 1
    principal(site, credentials["access_token"])
    clock += 31 * oauth.DAY
    authorize(c, client, loopback)
    with site.db() as db:
        assert db.execute("SELECT count(*) FROM mcp_grants WHERE token_hash IS NULL").fetchone()[0] == 0
    refresh(c, client, credentials["refresh_token"], 400)


def test_mcp_needs_access_token_and_limits_granted_tools(server):
    _, c, _ = server
    args = {"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}}
    denied = c.post("/mcp", json=args)
    assert denied.status_code == 401
    assert ORIGIN + "/.well-known/oauth-protected-resource/mcp" in denied.headers["www-authenticate"]
    client = register(c)
    credentials = exchange(c, client, approve(c, authorize(c, client))["code"][0])

    def tools(token):
        return c.post("/mcp", headers={"Authorization": "Bearer " + token}, json=args)

    assert tools(credentials["refresh_token"]).status_code == 401
    active = tools(credentials["access_token"])
    assert active.status_code == 200
    names = {t["name"] for t in active.json()["result"]["tools"]}
    assert "get_page" in names and "create_page" not in names
    assert (
        c.post("/oauth/revoke", data={"client_id": client, "token": credentials["access_token"]}).status_code
        == 200
    )
    assert tools(credentials["access_token"]).status_code == 401


@pytest.mark.skipif(
    os.environ.get("BOUNDLESS_TEST_CODEX") != "1" or os.name != "posix",
    reason="Set BOUNDLESS_TEST_CODEX=1 with a local Codex CLI to run loopback OAuth smoke",
)
@pytest.mark.parametrize("desktop", [False, True], ids=["cli", "desktop"])
def test_codex_mcp_login(tmp_path, desktop):
    """Drive a real CLI with no browser and no persistence outside pytest's scratch directory."""
    from contextlib import ExitStack
    import json
    import re
    import select
    import shutil
    import socket
    import subprocess
    import tempfile
    import threading
    import time

    import httpx
    import uvicorn

    from team.core import Site
    from team.http import app_for

    codex = shutil.which("codex")
    assert codex is not None, "Codex CLI required for this opt-in test"
    with tempfile.TemporaryDirectory(dir=tmp_path) as scratch, socket.socket() as sock, ExitStack() as stack:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        origin = f"http://127.0.0.1:{port}"
        site = Site(Path(scratch) / "workspace", origin=origin, lab=True)
        if binary := os.environ.get("BOUNDLESS_TEAM_BIN"):
            from lab.team_process import running

            sock.close()
            stack.enter_context(running(site.root, port, binary=binary))
        else:
            app = app_for(site)
            server = uvicorn.Server(
                uvicorn.Config(app, host="127.0.0.1", port=port, access_log=False, log_level="error")
            )
            thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
            thread.start()

            def stop():
                server.should_exit = True
                thread.join(timeout=5)

            stack.callback(stop)
            for _ in range(100):
                if server.started:
                    break
                time.sleep(0.05)
            assert server.started
        config = Path(scratch) / "client"
        config.mkdir()
        (config / "config.toml").write_text(
            'mcp_oauth_credentials_store = "file"\ncli_auth_credentials_store = "file"\n'
            f'[analytics]\nenabled = false\n[mcp_servers.boundless]\nurl = "{origin}/mcp"\n'
        )
        env = {
            "HOME": scratch,
            "CODEX_HOME": str(config),
            "PATH": os.environ["PATH"],
            "TMPDIR": scratch,
            "NO_PROXY": "127.0.0.1,localhost",
            "HTTPS_PROXY": "http://127.0.0.1:1",
            "HTTP_PROXY": "http://127.0.0.1:1",
        }
        cli = [codex] + (["--enable", "secret_auth_storage"] if desktop else [])

        def auth_status():
            listing = subprocess.check_output(
                [*cli, "mcp", "list", "--json"], cwd=scratch, env=env, timeout=15
            )
            return next(x["auth_status"] for x in json.loads(listing) if x["name"] == "boundless")

        assert auth_status() == "not_logged_in"
        proc = subprocess.Popen(
            [*cli, "mcp", "login", "boundless", "--no-browser"],
            cwd=scratch,
            env=env,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )
        try:
            buf = b""
            limit = time.monotonic() + 20
            url = None
            while time.monotonic() < limit:
                if not select.select([proc.stdout], [], [], 0.25)[0]:
                    continue
                chunk = os.read(proc.stdout.fileno(), 32768)
                if not chunk:
                    break
                buf += chunk
                match = re.search(
                    re.escape(origin) + r"/oauth/authorize\?[^\s]+\s", buf.decode(errors="replace")
                )
                if match:
                    url = match[0].strip()
                    break
            assert url, "Codex didn't discover the local OAuth server"
            with httpx.Client(
                base_url=origin, trust_env=False, headers={"X-Boundless": "1", "Origin": origin}
            ) as c:
                post(c, "setup", username="example", password=PW)
                r = c.get(url)
                assert r.status_code == 303
                key = r.headers["location"].split("oauth=")[1]
                redirect = post(
                    c, "oauth-decide", id=key, allow=True, grant={"all": True, "rights": ["read"]}
                )["redirect"]
                assert urlsplit(redirect).hostname in ("127.0.0.1", "localhost", "::1")
                proc.communicate((redirect + "\n").encode(), timeout=15)
                assert proc.returncode == 0
            assert (config / ".credentials.json").is_file()
            # Fresh clients must find the original login without another authorization.
            assert auth_status() == auth_status() == "o_auth"
            with site.db() as db:
                assert db.execute("SELECT count(*) FROM oauth_tokens WHERE used=0").fetchone()[0] == 1
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait(timeout=5)
