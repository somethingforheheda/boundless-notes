from conftest import PW, add, commit, connect, post, public
from starlette.testclient import TestClient

import notebook_api as api
from team.rich import concurrent


def test_login_and_single_invitation(server):
    app, c, site = server
    assert c.get("/api/state").status_code == 404
    post(c, "setup", 409, username="foo", password=PW)
    g = connect(app)
    post(g, "sync", 401)
    post(g, "login", 401, username="owner", password="wrong")
    post(g, "join", 410, username="anna", password=PW, invite="fake")
    code = post(c, "invite", kind="member")["code"]
    post(g, "join", username="anna", password=PW, invite=code)
    post(c, "join", 410, username="other", password=PW, invite=code)
    a = post(c, "sync")
    b = post(g, "sync")
    assert not a["doc"]["pages"].keys() & b["doc"]["pages"].keys()
    pid = a["doc"]["home"]
    post(g, "history", 403, page=pid)
    post(g, "invite", 403, kind="member")
    post(c, "disable", user=b["user"]["id"], disabled=True)
    post(g, "sync", 401)
    post(g, "login", 401, username="anna", password=PW)


def test_guest_and_revoke(server):
    app, c, _ = server
    a = post(c, "sync")
    pid = a["doc"]["home"]
    g = add(app, c, "reader", "guest", pid, 2)
    b = post(g, "sync")
    assert list(b["doc"]["pages"]) == [pid] and b["doc"]["pages"][pid]["locked"]
    post(g, "link", 403, page=pid, role=4)
    b["doc"]["pages"][pid]["title"] = "guest"
    commit(g, b, b["doc"]["pages"], status=403)
    post(g, "comment", page=pid, body="good")
    assert post(c, "feed")["inbox"][0]["msg"] == "good"
    post(c, "grant", page=pid, target=b["user"]["id"], role=0)
    assert not post(g, "sync")["doc"]["pages"]
    post(g, "discussion", 403, page=pid)


def test_public_isolation(server):
    app, c, _ = server
    a = post(c, "sync")
    pid = a["doc"]["home"]
    secret = api.make_page("private", pid, markdown="must not leak")
    page = a["doc"]["pages"][pid]
    page["blocks"].append(api.make_block("page", page=secret["id"]))
    commit(c, a, {pid: page, secret["id"]: secret})
    g, path, b = public(app, c, pid)
    assert "private" not in str(b) and secret["id"] not in str(b)
    p = b["doc"]["pages"][pid]
    p["blocks"][0]["html"] = "new"
    commit(g, b, {pid: p}, path=path)
    updated = post(c, "sync")["doc"]["pages"][pid]
    assert updated["blocks"][0]["html"] == "new"
    assert updated["blocks"][-1]["page"] == secret["id"]
    commit(g, b, {secret["id"]: secret}, path=path, status=403)
    post(g, "history", 403, path, page=pid)
    post(g, "api-create", 403, path, name="test")
    post(g, "sync", 401)
    post(c, "link", page=pid, role=1)
    p["title"] = "no"
    commit(g, b, {pid: p}, path=path, status=403)
    post(c, "link", page=pid, role=0)
    post(g, "sync", 410, path)
    assert g.get(path + "/").status_code == 410


def test_guest_upload_switch_and_ranges(server):
    app, c, _ = server
    a = post(c, "sync")
    pid = a["doc"]["home"]
    g, path, b = public(app, c, pid)
    assert g.post(path + "/api/assets", content=b"test").status_code == 403
    asset = c.post("/api/assets", content=b"test", headers={"Content-Type": "video/mp4"}).json()["id"]
    target = path + "/api/assets/" + asset
    assert g.get(target).status_code == 404
    block = api.make_block("video", media={"asset": asset, "mime": "video/mp4"})
    p = b["doc"]["pages"][pid]
    p["blocks"].append(block)
    commit(g, b, {pid: p}, path=path, status=403)
    commit(c, a, {pid: p})
    r = g.get(target, headers={"Range": "bytes=1-2"})
    assert r.status_code == 206 and r.content == b"es"
    post(c, "link", page=pid, role=4, uploads=True)
    assert g.post(path + "/api/assets", content=b"abc").status_code == 200
    post(c, "link", page=pid, role=4, rotate=True)
    assert g.get(target).status_code in (401, 410)


def test_concurrent(server):
    app, c, _ = server
    a = post(c, "sync")
    pid = a["doc"]["home"]
    g, path, b = public(app, c, pid)
    pa = a["doc"]["pages"][pid]
    pb = b["doc"]["pages"][pid]
    body = pa["blocks"][0]["html"]
    pa["blocks"][0]["html"] = "🌱" + body
    pb["blocks"][0]["html"] = body + "🍐"
    commit(c, a, {pid: pa})
    commit(g, b, {pid: pb}, path=path)
    result = post(c, "sync")["doc"]["pages"][pid]
    assert result["blocks"][0]["html"] == "🌱" + body + "🍐"
    rows = post(c, "history", page=pid)["history"]
    assert len(rows) == 3
    assert post(c, "history", page=pid, rev=rows[-1]["rev"])["history"]["blocks"][0]["html"] == body
    assert concurrent("中文", "<b>中文</b>", "中文啊").startswith("<b>中")


def test_suggest_reply_notify(server):
    app, c, _ = server
    a = post(c, "sync")
    pid = a["doc"]["home"]
    g = add(app, c, "reviewer", "guest", pid, 2)
    block = a["doc"]["pages"][pid]["blocks"][0]
    op = post(
        g,
        "comment",
        page=pid,
        block=block["id"],
        body="@owner 请查看",
        quote="第一条",
        replacement="下一条",
    )
    post(g, "review", 403, page=pid, id=op["id"], accept=True)
    post(c, "reaction", page=pid, id=op["id"], emoji="👍")
    post(c, "comment", page=pid, parent=op["id"], body="收到")
    post(c, "review", page=pid, id=op["id"], accept=True)
    assert len(post(g, "feed")["inbox"]) == 2
    assert "下一条" in post(c, "sync")["doc"]["pages"][pid]["blocks"][0]["html"]
    post(c, "review", 409, page=pid, id=op["id"], accept=True)


def test_scoped_mcp(server):
    app, c, _ = server
    a = post(c, "sync")
    member = add(app, c, "two")
    token = post(member, "api-create", name="test", write=True)["token"]
    tool = TestClient(app, headers={"Authorization": "Bearer " + token, "X-Boundless": "1"})

    def call(name, **kwargs):
        return tool.post("/api/v1/tools/" + name, json=kwargs)

    assert call("get_page", page_id=a["doc"]["home"]).status_code == 404
    assert call("create_page", title="first", dry_run=True).status_code == 200
    assert len(post(member, "sync")["doc"]["pages"]) == 1
    resp = call("create_page", title="first", request_id="testing001")
    assert resp.status_code == 200, resp.text
    assert len(post(member, "sync")["doc"]["pages"]) == 2
    key = post(member, "api-list")["keys"][0]["id"]
    post(member, "api-delete", id=key)
    assert call("list_pages").status_code == 401
