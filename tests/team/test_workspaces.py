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


def test_iter7_workspace_create_isolates_prefs_password_revokes_child_sessions_and_delete_bumps_primary_access(tmp_path):
    from team.core import dump, load
    from team.sidebar import visible_layout

    site = Site(tmp_path / "team", origin="http://testserver", lab=True)
    app = app_for(site)
    owner = TestClient(app, base_url="http://testserver")
    _setup_owner(owner)

    # Set primary favorites, sidebar layout, and notify prefs
    psync = _api(owner, "sync").json()
    home_id = psync["doc"]["home"]
    _api(owner, "notify-prefs", {"prefs": {"mentions": False}})
    _api(owner, "sidebar-save", {
        "version": 0,
        "tabs": [{"id": "home", "name": "主页", "shortcuts": ["add", f"page:{home_id}"], "sections": ["private"], "options": {}}],
    })
    with site.db(True) as pdb:
        row = pdb.execute("SELECT id, prefs FROM users WHERE kind='owner'").fetchone()
        prefs = load(row["prefs"])
        prefs["favorites"] = [home_id]
        prefs["home"] = home_id
        pdb.execute("UPDATE users SET prefs=? WHERE id=?", (dump(prefs), row["id"]))

    # Create a child workspace: portable prefs (notify) copy over, workspace-specific home/favorites/sidebar must NOT leak!
    created = _api(owner, "workspace-create", {"name": "隔离空间", "icon": "🔒"}).json()
    wid = created["id"]
    prefix = f"/w/{wid}"
    child = site.manager.resolve(wid)
    with child.db() as cdb:
        cprefs = load(cdb.execute("SELECT prefs FROM users WHERE kind='owner'").fetchone()[0])
    assert "home" not in cprefs
    assert "favorites" not in cprefs
    assert "sidebar" not in cprefs
    assert cprefs.get("notify", {}).get("mentions") is False

    # Issue a direct child session, then change password in primary -> child sessions must be revoked!
    child_client = TestClient(app, base_url="http://testserver")
    login_child = _api(child_client, "login", {"username": "owner", "password": "password123456"}, prefix=prefix)
    assert login_child.status_code == 200
    with child.db() as cdb:
        assert cdb.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] >= 1

    pw_res = _api(owner, "password", {"old": "password123456", "password": "newpassword789012"})
    assert pw_res.status_code == 200
    with child.db() as cdb:
        assert cdb.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 0

    # Delete child workspace -> primary access epoch bumps cleanly and directory is removed after db closes
    p_before = _api(owner, "sync").json()["access"]
    del_res = _api(owner, "workspace-delete", {"confirm": "隔离空间"}, prefix=prefix)
    assert del_res.status_code == 200
    p_after = _api(owner, "sync").json()["access"]
    assert p_after > p_before
    assert not (tmp_path / "team" / "workspaces" / wid).exists()

    # visible_layout must not mutate caller dict
    class FakeScope:
        def role(self, pid): return 0
        def hidden(self, pid): return False
    orig = {"tabs": [{"id": "home", "shortcuts": ["add", "page:secret123"], "sections": ["private"], "options": {"private": {"limit": 0}}}]}
    filtered = visible_layout(FakeScope(), orig)
    assert "page:secret123" in orig["tabs"][0]["shortcuts"]
    assert "page:secret123" not in filtered["tabs"][0]["shortcuts"]


def test_independent_invites_with_same_name_are_distinct(server):
    from conftest import PW, add, connect, post

    app, owner, _ = server
    primary = add(app, owner, "alex")
    wid = post(owner, "workspace-create", name="Other")["id"]
    prefix = "/w/" + wid
    code = post(owner, "invite", path=prefix, kind="member")["code"]
    second = connect(app)
    post(second, "join", path=prefix, username="alex", name="Alex Two", password="other-fixture-12", invite=code)
    one = post(primary, "me")
    two = post(second, "me", path=prefix)
    assert one["user"]["id"] != two["user"]["id"]
    assert [w["id"] for w in one["workspaces"]] == [""]
    assert [w["id"] for w in two["workspaces"]] == [wid]
    post(primary, "sync", 401, path=prefix)
    post(primary, "profile", name="Updated")
    post(primary, "password", old=PW, password="new-primary-fixture")
    assert post(second, "me", path=prefix)["user"]["name"] == "Alex Two"
    post(connect(app), "login", path=prefix, username="alex", password="other-fixture-12")
    post(connect(app), "login", 401, path=prefix, username="alex", password="new-primary-fixture")
