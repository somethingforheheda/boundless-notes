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
