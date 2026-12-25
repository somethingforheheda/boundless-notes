"""Tests for multi-workspace lifecycle, isolation, federated auth, and public-links listing."""

from starlette.testclient import TestClient

from team.core import Site
from team.http import app_for


def _setup_owner(client, username="owner", name="Owner", password="password123456"):
    r = client.post(
        "/api/team",
        json={"action": "setup", "username": username, "name": name, "password": password},
        headers={"Origin": "http://testserver", "X-Boundless": "1"},
    )
    assert r.status_code == 200, r.text


def _api(client, action, body=None, prefix=""):
    payload = {"action": action, **(body or {})}
    return client.post(
        prefix + "/api/team",
        json=payload,
        headers={"Origin": "http://testserver", "X-Boundless": "1"},
    )


def test_multi_workspace_create_isolate_rename_public_links_and_delete(tmp_path):
    site = Site(tmp_path / "team", origin="http://testserver", lab=True)
    app = app_for(site)
    owner = TestClient(app, base_url="http://testserver")
    _setup_owner(owner)

    # 1. Primary workspace sync returns workspace metadata & workspaces list
    snap = _api(owner, "sync").json()
    assert snap["workspace"]["isPrimary"] is True
    assert len(snap["workspaces"]) == 1
    assert snap["workspaces"][0]["current"] is True

    # 2. Create a new isolated workspace
    created = _api(owner, "workspace-create", {"name": "研发空间", "icon": "🚀"})
    assert created.status_code == 200, created.text
    ws = created.json()
    wid = ws["id"]
    prefix = f"/w/{wid}"
    assert ws["url"] == f"/w/{wid}/"

    # Trailing slash redirect works
    redir = owner.get(prefix, follow_redirects=False)
    assert redir.status_code == 302
    assert redir.headers["location"] == prefix + "/"

    # 3. Seamless federated access to child workspace using primary cookie
    mode = owner.get(prefix + "/mode.json")
    assert mode.status_code == 200
    assert mode.json()["actor"]["name"] == "Owner"

    child_snap = _api(owner, "sync", prefix=prefix).json()
    assert child_snap["doc"]["name"] == "研发空间"
    assert child_snap["workspace"]["id"] == wid
    assert child_snap["workspace"]["icon"] == "🚀"
    assert child_snap["workspace"]["isPrimary"] is False
    assert len(child_snap["workspaces"]) == 2
    assert [w["current"] for w in child_snap["workspaces"]] == [False, True]

    # 4. Data isolation: pages created in child workspace never appear in primary
    child_pid = next(iter(child_snap["doc"]["pages"]))
    primary_snap = _api(owner, "sync").json()
    assert child_pid not in primary_snap["doc"]["pages"]

    # 5. Security isolation: another primary member cannot access child workspace
    inv = _api(owner, "invite", {"kind": "member", "role": 4, "minutes": 60}).json()
    member = TestClient(app, base_url="http://testserver")
    r_join = member.post(
        "/api/team",
        json={"action": "join", "invite": inv["code"], "username": "alice", "name": "Alice", "password": "password123456"},
        headers={"Origin": "http://testserver", "X-Boundless": "1"},
    )
    assert r_join.status_code == 200
    denied = _api(member, "sync", prefix=prefix)
    assert denied.status_code == 401
    # Alice's workspace list only shows primary workspace
    alice_snap = _api(member, "sync").json()
    assert len(alice_snap["workspaces"]) == 1
    assert alice_snap["workspaces"][0]["isPrimary"] is True

    # 6. Public links inside child workspace & public-links overview endpoint
    prev = _api(owner, "public-preview", {"page": child_pid, "role": 1}, prefix=prefix).json()
    pub = _api(
        owner,
        "link",
        {"page": child_pid, "role": 1, "days": 7, "scopeHash": prev["scopeHash"]},
        prefix=prefix,
    )
    assert pub.status_code == 200, pub.text
    listed = _api(owner, "public-links", prefix=prefix).json()
    assert len(listed["links"]) == 1
    entry = listed["links"][0]
    assert entry["page"] == child_pid
    assert entry["live"] is True
    assert entry["canManage"] is True
    assert entry["code"]

    # Anonymous visitor can open child workspace public share link!
    guest = TestClient(app, base_url="http://testserver")
    share_prefix = f"{prefix}/s/{entry['code']}"
    page_res = guest.get(share_prefix + "/")
    assert page_res.status_code == 200
    guest_mode = guest.get(share_prefix + "/mode.json")
    assert guest_mode.status_code == 200
    assert guest_mode.json()["public"] is True

    # Primary public-links stays empty (isolated from child workspace)
    assert _api(owner, "public-links").json()["links"] == []

    # 7. Rename & icon update syncs back to primary workspace switcher
    upd = _api(owner, "workspace-update", {"name": "新研发空间", "icon": "🧪"}, prefix=prefix)
    assert upd.status_code == 200
    after_upd = _api(owner, "me").json()
    child_entry = [w for w in after_upd["workspaces"] if w["id"] == wid][0]
    assert child_entry["name"] == "新研发空间"
    assert child_entry["icon"] == "🧪"

    # 8. Delete safety: primary workspace cannot be deleted; wrong confirm name fails; exact name succeeds
    assert _api(owner, "workspace-delete", {"confirm": "无界笔记"}).status_code == 400
    assert _api(owner, "workspace-delete", {"confirm": "wrong"}, prefix=prefix).status_code == 422
    deleted = _api(owner, "workspace-delete", {"confirm": "新研发空间"}, prefix=prefix)
    assert deleted.status_code == 200
    assert deleted.json()["redirect"] == "/"
    assert _api(owner, "sync", prefix=prefix).status_code == 404
    assert len(_api(owner, "me").json()["workspaces"]) == 1


def test_cross_workspace_profile_and_notify_sync(server):
    app, owner, _ = server
    res = _api(owner, "workspace-create", {"name": "同步测试空间", "icon": "🔄"})
    assert res.status_code == 200, res.text
    wid = res.json()["id"]
    prefix = f"/w/{wid}"

    # Update display name & notify-prefs in primary -> reflected in child workspace
    assert _api(owner, "profile", {"name": "主空间新昵称"}).status_code == 200
    assert _api(owner, "notify-prefs", {"prefs": {"mentions": False, "agents": False}}).status_code == 200
    child_me = _api(owner, "me", prefix=prefix).json()
    assert child_me["user"]["name"] == "主空间新昵称"
    assert child_me["notifyPrefs"]["mentions"] is False
    assert child_me["notifyPrefs"]["agents"] is False

    # Update from child workspace -> reflected back in primary workspace
    assert _api(owner, "profile", {"name": "子空间回写昵称"}, prefix=prefix).status_code == 200
    assert _api(owner, "notify-prefs", {"prefs": {"mentions": True}}, prefix=prefix).status_code == 200
    primary_me = _api(owner, "me").json()
    assert primary_me["user"]["name"] == "子空间回写昵称"
    assert primary_me["notifyPrefs"]["mentions"] is True
    assert primary_me["notifyPrefs"]["agents"] is False


def test_purge_trashed_database_with_teammate_rows(server):
    from conftest import add, commit, post

    app, owner, _ = server
    teammate = add(app, owner, "row-author")
    teammate_id = post(teammate, "sync")["user"]["id"]

    state = post(owner, "sync")
    host_id = state["doc"]["home"]
    host = state["doc"]["pages"][host_id]
    db_id = "db00112233445566"
    blk_id = "blk0011223344556"
    db_block = dict(
        id=blk_id,
        type="database",
        db=db_id,
        views=[dict(id="v00112233445566", name="表格", layout="table", filters=[], sorts=[], hidden=[], widths={}, wrap={}, calc={})],
    )
    host["blocks"].append(db_block)
    db_obj = dict(
        id=db_id,
        title="协作任务表",
        page=host_id,
        seq=0,
        order=[],
        templates=[],
        columns=[dict(id="title", type="title", name="名称", width=260, options=[])],
    )
    commit(owner, state, {host_id: host}, {db_id: db_obj})
    post(owner, "grant", page=host_id, target=teammate_id, role=4)

    # Teammate creates a row inside owner's database
    t_state = post(teammate, "sync")
    row_id = "row0011223344556"
    row_page = dict(
        id=row_id,
        title="成员新建行",
        parent=host_id,
        db=db_id,
        num=1,
        props={},
        blocks=[dict(id="rb0011223344556", type="text", html="")],
        created=1,
        updated=1,
    )
    t_db = t_state["doc"]["dbs"][db_id]
    t_db["order"].append(row_id)
    t_db["seq"] = 1
    commit(teammate, t_state, {row_id: row_page}, {db_id: t_db})

    # Owner trashes the database (soft-deleting DB and its rows)
    o_state = post(owner, "sync")
    o_host = o_state["doc"]["pages"][host_id]
    o_host["blocks"] = [b for b in o_host["blocks"] if b["id"] != blk_id]
    o_db = o_state["doc"]["dbs"][db_id]
    o_db["trash"] = 123456
    o_db["removed"] = dict(block=db_block, index=0, rows=[row_id])
    o_row = o_state["doc"]["pages"][row_id]
    o_row["trash"] = 123456
    commit(owner, o_state, {host_id: o_host, row_id: o_row}, {db_id: o_db})

    # Owner permanently purges the trashed DB + teammate's row in one commit -> must succeed!
    p_state = post(owner, "sync")
    res = post(
        owner,
        "commit",
        since=p_state["rev"],
        access=p_state["access"],
        versions=dict(
            pages={row_id: p_state["versions"]["pages"][row_id]},
            dbs={db_id: p_state["versions"]["dbs"][db_id]},
        ),
        delta=dict(pages={row_id: None}, dbs={db_id: None}),
        label="永久删除数据库",
    )
    assert db_id not in res["doc"]["dbs"]
    assert row_id not in res["doc"]["pages"]


def test_workspace_update_bumps_access_and_deleted_workspace_returns_html_404_and_clears_cookie(tmp_path):
    """Updating workspace metadata bumps access; deleting clears child cookie and renders HTML 404 on visit."""
    site = Site(tmp_path / "team", origin="http://testserver", lab=True)
    app = app_for(site)
    owner = TestClient(app, base_url="http://testserver")
    _setup_owner(owner)

    created = _api(owner, "workspace-create", {"name": "待删空间", "icon": "🧪"}).json()
    wid = created["id"]
    prefix = f"/w/{wid}"

    before = _api(owner, "sync", prefix=prefix).json()
    p_before = _api(owner, "sync").json()
    upd = _api(owner, "workspace-update", {"name": "改名空间", "icon": "✨"}, prefix=prefix)
    assert upd.status_code == 200
    after = _api(owner, "sync", prefix=prefix).json()
    p_after = _api(owner, "sync").json()
    assert after["access"] > before["access"]
    assert p_after["access"] > p_before["access"]
    assert after["workspace"]["name"] == "改名空间"
    assert after["workspace"]["icon"] == "✨"

    del_resp = _api(owner, "workspace-delete", {"confirm": "改名空间"}, prefix=prefix)
    assert del_resp.status_code == 200
    set_cookie = del_resp.headers.get("set-cookie", "")
    assert f"/w/{wid}" in set_cookie and ("Max-Age=0" in set_cookie or "max-age=0" in set_cookie.lower())

    page_resp = owner.get(f"{prefix}/")
    assert page_resp.status_code == 404
    assert "text/html" in page_resp.headers.get("content-type", "")
    assert "返回默认工作空间" in page_resp.text
    assert 'href="/"' in page_resp.text
