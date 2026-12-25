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
    post(g, "history", 403, page=pid, latest=True)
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


def test_public_share_hands_off_only_to_an_account_with_page_access(server):
    app, owner, _ = server
    state = post(owner, "sync")
    pid = state["doc"]["home"]
    child = api.make_page("Shared child", pid)
    unrelated = api.make_page("Unrelated page")
    parent = state["doc"]["pages"][pid]
    parent["blocks"].append(api.make_block("page", page=child["id"]))
    commit(owner, state, {pid: parent, child["id"]: child, unrelated["id"]: unrelated})
    anonymous, path, _ = public(app, owner, pid, children=True)
    member = add(app, owner, "qa-reader")
    uid = post(member, "me")["user"]["id"]

    def mode(client, base="", **params):
        res = client.get(base + "/mode.json", params=params)
        assert res.status_code == 200
        return res.json()

    assert "accountPage" not in mode(anonymous, path)
    assert mode(anonymous, page=pid).get("pageAccess") is None
    assert member.get(path + "/").status_code == 200
    assert "accountPage" not in mode(member, path)
    assert mode(member, page=pid)["pageAccess"] is False
    post(owner, "grant", page=pid, target=uid, role=1)
    resolved = mode(member, path)
    assert resolved["accountPage"] == pid and resolved["actor"]["kind"] == "anonymous"
    assert mode(member, path, page=child["id"])["accountPage"] == child["id"]
    assert mode(member, page=child["id"])["pageAccess"] is True
    assert owner.get(path + "/").status_code == 200
    assert "accountPage" not in mode(owner, path, page=unrelated["id"])
    assert post(member, "sync", path=path)["public"] is True
    post(owner, "grant", page=pid, target=uid, role=0)
    assert "accountPage" not in mode(member, path)
    assert mode(member, page=pid)["pageAccess"] is False


def test_block_last_edit_ignores_later_changes_to_the_page(server):
    app, owner, _ = server
    state = post(owner, "sync")
    pid = state["doc"]["home"]
    page = state["doc"]["pages"][pid]
    block = page["blocks"][0]
    block["html"] = "Block edit"
    state = commit(owner, state, {pid: page})
    latest = post(owner, "history", page=pid, latest=True)["history"][0]

    page["title"] = "Later page title"
    state = commit(owner, state, {pid: page})
    edit = post(owner, "history", page=pid, block=block["id"])["edit"]
    assert edit == {
        "name": latest["name"],
        "stamp": latest["stamp"],
        "pageRev": state["versions"]["pages"][pid],
    }
    assert post(owner, "history", page=pid, block="not-present")["edit"] is None
    guest = add(app, owner, "block-reviewer", "guest", pid, 2)
    post(guest, "history", 403, page=pid, block=block["id"])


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
    assert post(c, "history", page=pid, latest=True)["history"] == rows[:1]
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


def test_block_deletion_rechecks_inbound_references_outside_user_scope(server):
    app, c, _ = server
    state = post(c, "sync")
    root = state["doc"]["pages"][state["doc"]["home"]]
    children = [api.make_page("Child", root["id"]) for _ in range(3)]
    root["blocks"] = [
        api.make_block("toggle", "Group", closed=True),
        *(api.make_block("page", page=b["id"], depth=1) for b in children),
    ]
    commit(c, state, {root["id"]: root, **{b["id"]: b for b in children}})
    peer = add(app, c, "reader")
    peer_id = post(peer, "me")["user"]["id"]
    post(c, "grant", page=children[0]["id"], target=peer_id, role=1)
    other = post(peer, "sync")
    hidden = api.make_page("Other workspace page")
    hidden["blocks"] = [api.make_block("link", page=children[0]["id"])]
    commit(peer, other, {hidden["id"]: hidden})
    post(c, "grant", page=children[0]["id"], target=peer_id, role=0)
    state = post(c, "sync")
    assert hidden["id"] not in state["doc"]["pages"]
    root["blocks"] = [api.make_block("text", '<a href="#/' + children[1]["id"] + '">entry</a>')]
    commit(c, state, {root["id"]: root, **{b["id"]: {**b, "trash": 123} for b in children}})
    result = post(c, "sync")["doc"]["pages"]
    assert [bool(result[b["id"]].get("trash")) for b in children] == [False, False, True]
    assert [result[b["id"]].get("parent") for b in children] == [None, None, root["id"]]


def test_remove_tree_keeps_referenced_pages_and_database_records():
    doc = api.new_doc()
    root = api.make_page("root")
    other = api.make_page("other")
    child = api.make_page("child", root["id"])
    doc["pages"] = {p["id"]: p for p in (root, other, child)}
    toggle = api.make_block("toggle", "parent", closed=True)
    root["blocks"] = [
        toggle,
        api.make_block("toggle", "inner", depth=1),
        api.make_block("page", page=child["id"], depth=2),
    ]
    created = api.write_note(doc, "create_database", {"title": "table", "page_id": root["id"]}, None)
    source = root["blocks"][-1]
    source["depth"] = 1
    did = created["database_id"]
    row = api.write_note(doc, "create_record", {"database_id": did, "title": "row"}, None)
    root["blocks"].append(api.make_block("text", "end"))
    other["blocks"] = [
        api.make_block("table", cells=[['<a data-ref="' + child["id"] + '">link</a>']]),
        dict(source, linked=True, id=api.new_id()),
    ]
    import copy

    no_refs = copy.deepcopy(doc)
    no_refs["pages"][other["id"]]["blocks"] = []
    args = {"page_id": root["id"], "block_id": toggle["id"]}
    assert api.write_note(doc, "remove_block", args, None)["removed_blocks"] == 4
    assert len(root["blocks"]) == 1 and root["blocks"][0]["html"] == "end"
    assert (
        not child.get("trash")
        and child["parent"] is None
        and not doc["dbs"][did].get("trash")
        and not doc["pages"][row["id"]].get("trash")
    )
    api.write_note(no_refs, "remove_block", args, None)
    assert no_refs["pages"][child["id"]]["trash"]
    assert no_refs["pages"][child["id"]]["parent"] == root["id"]
    assert no_refs["dbs"][did]["trash"] == no_refs["pages"][row["id"]]["trash"]


def test_mcp_nested_delete_preview_commit_and_recover(server):
    from team.access import Scope, account
    from team.tools import call_tool

    _, c, site = server
    state = post(c, "sync")
    pid = state["doc"]["home"]
    page = state["doc"]["pages"][pid]
    child = api.make_page("Sole", pid)
    toggle = api.make_block("toggle", "Nested", closed=True, depth=1)
    page["blocks"] = [
        api.make_block("h2", "Above"),
        toggle,
        api.make_block("page", page=child["id"], depth=2),
        api.make_block("text", "inside", depth=3),
        api.make_block("text", "below"),
    ]
    commit(c, state, {pid: page, child["id"]: child})
    before = post(c, "sync")
    args = {"page_id": pid, "block_id": toggle["id"], "if_revision": before["rev"]}
    with site.db(True) as db:

        def remove(**options):
            return call_tool(
                site, Scope(db, account(db, state["user"]["id"])), "remove_block", {**args, **options}, True
            )

        assert remove(dry_run=True)["preview"]["removed_blocks"] == 3
        assert api.get_page(before["doc"], pid)["blocks"] == page["blocks"]
        assert remove()["removed_blocks"] == 3
    after = post(c, "sync")
    assert after["doc"]["pages"][child["id"]]["trash"]
    assert after["doc"]["pages"][pid]["blocks"] == [page["blocks"][0], page["blocks"][-1]]
    assert post(c, "history", page=pid, rev=before["rev"])["history"]["blocks"] == page["blocks"]


def test_iter6_nested_span_merge_revise_and_safe_view_chart_value():
    from team.rich import concurrent, revise
    from team.workspace import safe_view

    base = '<span data-mark="red" class="color-red fg-mark">外层 <span data-mark="yellow" class="color-yellow bg-mark">内层</span> 后半段</span>'
    local = '<span data-mark="red" class="color-red fg-mark">外层A <span data-mark="yellow" class="color-yellow bg-mark">内层</span> 后半段</span>'
    remote = '<span data-mark="red" class="color-red fg-mark">外层 <span data-mark="yellow" class="color-yellow bg-mark">内层</span> 后半段B</span>'
    merged = concurrent(base, local, remote)
    assert '外层A ' in merged
    assert '后半段B</span>' in merged
    assert merged.count('color-red fg-mark') >= 2
    assert 'color-yellow bg-mark' in merged

    revised = revise(base, [("内层", "新内层")])
    assert 'color-red fg-mark' in revised
    assert 'color-yellow bg-mark' in revised
    assert '后半段</span>' in revised

    cross = revise(base, [("外层 内层", "合并词")])
    assert cross.startswith('<span') and 'color-red fg-mark' in cross
    assert '合并词' in cross and '后半段' in cross

    view = {"id": "v1", "layout": "chart", "group": "c_pub", "subGroup": "c_secret", "chartValue": "c_secret", "chartAgg": "avg", "widths": {"c_secret": 120}}
    safe_view(view, {"c_secret"})
    assert "chartValue" not in view
    assert "chartAgg" not in view
    assert "subGroup" not in view
    assert view["group"] == "c_pub"
    assert view["widths"] == {}


def test_iter9_comment_mentions_boundaries_delete_cleanup_and_pageless_agent_inbox(server):
    import re
    from team.access import Scope, account
    from team.social import inbox, notify

    app, c, site = server
    al = add(app, c, "al")
    alice = add(app, c, "alice")
    # Set display names to Al and Alice to test prefix collision
    post(al, "profile", name="Al")
    post(alice, "profile", name="Alice")

    sync = post(c, "sync")
    pid = sync["doc"]["home"]
    post(c, "grant", page=pid, target="members", role=4)

    # Mentioning @Alice and writing an email test@Al.com must NOT falsely notify Al
    post(c, "comment", page=pid, body="请 @Alice 看看这个方案，顺便联系 test@Al.com")
    al_feed = post(al, "feed")["inbox"]
    alice_feed = post(alice, "feed")["inbox"]
    assert not any(n["kind"] == "mention" for n in al_feed)
    assert any(n["kind"] == "mention" for n in alice_feed)

    # Soft-deleting an anchored root comment cleans anchors; hard-deleting cleans inbox rows too
    bid = sync["doc"]["pages"][pid]["blocks"][0]["id"]
    plain = re.sub("<[^>]+>", "", sync["doc"]["pages"][pid]["blocks"][0]["html"])
    q = plain[:4]
    cid = post(alice, "comment", page=pid, block=bid, quote=q, body="批注 @Al")["id"]
    post(al, "comment", page=pid, parent=cid, body="收到")
    post(alice, "delete-comment", page=pid, id=cid)
    with site.db() as db:
        assert db.execute("SELECT COUNT(*) FROM anchors WHERE cid=?", (cid,)).fetchone()[0] == 0
    post(c, "delete-comment", page=pid, id=cid)
    with site.db() as db:
        assert db.execute("SELECT COUNT(*) FROM inbox WHERE cid=?", (cid,)).fetchone()[0] == 0

    # Page-less agent chat notification must appear in inbox
    uid_owner = sync["user"]["id"]
    with site.db(True) as db:
        db.execute("INSERT INTO chats VALUES('chat_iter9',?,'Agent Digest',0,?,?)", (uid_owner, site.seal([]), 1000))
        notify(db, "", None, [uid_owner], "agent", msg="每日简报已生成", chat="chat_iter9")
        items = inbox(Scope(db, account(db, uid_owner)))
    assert any(i.get("chat") == "chat_iter9" for i in items)

    # Missing text on reminder / body on edit-comment return clean 422 instead of 500
    post(c, "reminder", 422, page=pid, due=2000000000000)
