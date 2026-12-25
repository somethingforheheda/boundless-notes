"""Functional isolation checks using disposable sample data."""

import hashlib
import time

from conftest import add, commit, post, public

from notebook_api import make_block, make_page
from server import PART
from team.core import uid


def group_db(c, member):
    snap = post(c, "sync")
    pid = snap["doc"]["home"]
    p = snap["doc"]["pages"][pid]
    did = uid()
    names = [
        ("title", "title"),
        ("person", "assignee"),
        ("text", "confidential"),
        ("text", "body"),
        ("file", "media"),
    ]
    cols = [dict(type=t, id=i, width=200, name=i, options=[]) for t, i in names]
    db = dict(id=did, title="清单", page=pid, seq=2, order=[], templates=[], columns=cols)
    view = dict(
        id=uid(), name="全部", layout="table", widths={}, wrap={}, calc={}, sorts=[], hidden=[], filters=[]
    )
    p["blocks"].append(make_block("database", db=did, views=[view]))
    pages = {pid: p}
    for position, who in enumerate([member, snap["user"]["id"]]):
        record = make_page("可见" if not position else "不公开", pid, db=did, num=position + 1)
        record["props"] = dict(assignee=[who], confidential="保密", body="初始值")
        pages[record["id"]] = record
        db["order"].append(record["id"])
    commit(c, snap, pages, {did: db})
    return pid, did, *db["order"]


def test_assigned_records_and_fields(server):
    app, c, _ = server
    member = add(app, c, "ben")
    user = post(member, "sync")["user"]["id"]
    pid, did, yes, no = group_db(c, user)
    post(c, "grant", page=pid, target=user, role=1)
    post(
        c,
        "rules",
        page=pid,
        db=did,
        rules=dict(
            person="assignee", onlyAssigned=True, assigned=3, columns=dict(confidential={"default": 0})
        ),
    )
    b = post(member, "sync")
    assert b["roles"][pid] == 1 and b["roles"][yes] == 3 and no not in str(b)
    assert "保密" not in str(b) and "confidential" not in str(b)
    assert "assignee" in b["readOnly"][did]
    rp = b["doc"]["pages"][yes]
    rp["props"]["body"] = "更新"
    commit(member, b, {yes: rp})
    b = post(member, "sync")
    rp = b["doc"]["pages"][yes]
    rp["props"]["confidential"] = "禁止"
    commit(member, b, {yes: rp}, status=403)
    rp["props"].pop("confidential")
    rp["props"]["assignee"] = []
    commit(member, b, {yes: rp}, status=403)
    a = post(c, "sync")
    actual = a["doc"]["pages"][yes]
    assert actual["props"]["confidential"] == "保密" and actual["props"]["body"] == "更新"
    actual["props"]["assignee"] = []
    commit(c, a, {yes: actual})
    assert yes not in post(member, "sync")["doc"]["pages"]


def test_space_roles_and_inheritance(server):
    app, c, _ = server
    m = add(app, c, "drew")
    user = post(m, "sync")["user"]["id"]
    a = post(c, "sync")
    pid = a["doc"]["home"]
    child = make_page("内部", pid)
    commit(c, a, {child["id"]: child})
    space = post(c, "space", name="创作", visibility="private")["id"]
    post(c, "move-space", page=pid, space=space)
    assert not post(m, "members")["spaces"]
    post(c, "membership", id=space, user=user, role=2)
    snap = post(m, "sync")
    assert snap["roles"][child["id"]] == 2 and snap["areas"][pid] == space
    post(c, "inherit", page=child["id"], on=False)
    assert child["id"] not in post(m, "sync")["doc"]["pages"]
    g, path, res = public(app, c, pid, children=True)
    assert child["id"] not in res["doc"]["pages"]
    post(c, "membership", id=space, user=user, role=0)
    assert pid not in post(m, "sync")["doc"]["pages"]
    post(m, "join-space", 403, id=space)
    post(c, "space", name="创作", id=space, visibility="open", role=1)
    post(m, "join-space", id=space)
    assert post(m, "sync")["roles"][pid] == 1
    post(m, "leave", id=space)
    assert pid not in post(m, "sync")["doc"]["pages"]


def test_public_records_and_concurrent_inserts(server):
    app, c, _ = server
    pid, did, yes, no = group_db(c, post(c, "sync")["user"]["id"])
    g, path, b = public(app, c, pid)
    assert not b["doc"]["dbs"] and len(b["doc"]["pages"]) == 1
    post(c, "link", page=pid, role=4, records=True)
    b = post(g, "sync", path=path)
    assert "assignee" not in b["doc"]["pages"][yes]["props"]

    def insert(client, state, title, prefix):
        db = state["doc"]["dbs"][did]
        row = make_page(title, pid, db=did, num=3)
        db["order"].append(row["id"])
        db["seq"] += 1
        part = commit(
            client,
            state,
            {row["id"]: row},
            {did: db},
            path=prefix,
            page_order=list(state["doc"]["pages"]) + [row["id"]],
        )
        assert not part["full"] and part["roles"][row["id"]] >= 4
        return row["id"]

    first = insert(c, post(c, "sync"), "a", "")
    second = insert(g, b, "b", path)
    after = post(c, "sync")["doc"]
    assert after["pages"][first]["num"] == 3 and after["pages"][second]["num"] == 4
    assert set(after["dbs"][did]["order"]) == {yes, no, first, second}
    assert after["dbs"][did]["seq"] == 4
    b = post(g, "sync", path=path)
    d = b["doc"]["dbs"][did]
    d["columns"][0]["name"] = "改结构"
    commit(g, b, dbs={did: d}, status=403, path=path)


def test_stable_receipt_and_separate_preferences(server):
    app, c, _ = server
    a = post(c, "sync")
    pid = a["doc"]["home"]
    g = add(app, c, "vera", "guest", pid, 4)
    post(c, "watch", page=pid, mode="all")
    b = post(g, "sync")
    p = b["doc"]["pages"][pid]
    p["title"] = "第一次"
    payload = dict(
        request="first-edit", versions=b["versions"], delta={"pages": {pid: p}, "favorites": [pid]}
    )
    x = post(g, "commit", **payload)
    y = post(g, "commit", **payload)
    assert x["commit"] == y["commit"] and y["duplicate"] and y["user"] == b["user"]
    assert len(post(c, "feed")["inbox"]) == 1
    p["title"] = "再次"
    post(g, "commit", 409, **payload)
    assert post(c, "sync")["doc"]["favorites"] == []
    assert post(g, "sync")["doc"]["favorites"] == [pid]


def test_chunk_authorization_and_revocation(server):
    app, c, _ = server
    a = post(c, "sync")
    pid = a["doc"]["home"]
    g = add(app, c, "min", "guest", pid, 4)
    data = [b"z" * PART, b"end"]
    key = hashlib.sha256(b"".join(hashlib.sha256(piece).digest() for piece in data)).hexdigest()
    path = "/api/uploads/" + key

    def upload(part):
        start = part * PART
        total = PART + 3
        res = g.put(
            path,
            headers={
                "Content-Range": f"bytes {start}-{start + len(data[part]) - 1}/{total}",
                "Content-Type": "video/mp4",
            },
            content=data[part],
        )
        assert res.status_code == 200, res.text
        return res.json()

    assert upload(0) == {"offset": PART}
    assert g.get(path).json()["offset"] == PART
    assert c.get(path).json()["offset"] == 0
    result = upload(1)
    b = post(g, "sync")
    p = b["doc"]["pages"][pid]
    p["blocks"].append(make_block("video", media=dict(asset=result["id"], mime="video/mp4")))
    commit(g, b, {pid: p})
    url = "/api/assets/" + result["id"]
    assert c.get(url, headers={"Range": "bytes=-3"}).content == b"end"
    assert g.get(url, headers={"Range": "bytes=3-8"}).status_code == 206
    assert g.head(url).headers["content-length"] == str(PART + 3)
    post(c, "grant", page=pid, target=b["user"]["id"], role=0)
    assert g.get(url).status_code == 404
    assert c.head(url).status_code == 200


def test_invalid_table_is_not_saved(server):
    app, c, _ = server
    a = post(c, "sync")
    pid = a["doc"]["home"]
    p = a["doc"]["pages"][pid]
    p["blocks"].append(
        make_block(
            "table", cells=[["a", "b"]], widths=[60, 60], merges=[dict(top=0, left=0, right=2, bottom=0)]
        )
    )
    commit(c, a, {pid: p}, status=422)
    assert post(c, "sync")["rev"] == a["rev"]
    pid, did, *_ = group_db(c, a["user"]["id"])
    a = post(c, "sync")
    p = a["doc"]["pages"][pid]
    p["blocks"][-1]["views"][0]["filters"] = ["invalid"]
    commit(c, a, {pid: p}, status=422)
    d = a["doc"]["dbs"][did]
    d["columns"][1]["options"] = [None]
    commit(c, a, dbs={did: d}, status=422)


def test_mentions_do_not_grant_access(server):
    app, c, _ = server
    a = post(c, "sync")
    pid = a["doc"]["home"]
    member = add(app, c, "lin")
    other = add(app, c, "fran")
    recipient = post(member, "sync")["user"]["id"]
    private = post(other, "sync")["user"]["id"]
    post(c, "grant", page=pid, target=recipient, role=1)
    page = a["doc"]["pages"][pid]
    page["blocks"][0]["html"] = (
        f'<span data-person="{recipient}">@lin</span> <span data-person="{private}">@fran</span>'
    )
    commit(c, a, {pid: page})
    a = post(c, "sync")
    page["blocks"][0]["html"] += " 你好"
    commit(c, a, {pid: page})
    feed = post(member, "feed")["inbox"]
    assert [x["kind"] for x in feed].count("mention") == 1
    assert not post(other, "feed")["inbox"]
    assert pid not in post(other, "sync")["doc"]["pages"]


def test_overlapping_replacement_conflict(server):
    app, c, _ = server
    a = post(c, "sync")
    pid = a["doc"]["home"]
    g, path, b = public(app, c, pid)
    owner = a["doc"]["pages"][pid]
    guest = b["doc"]["pages"][pid]
    owner["blocks"][0]["html"] = "tomorrow"
    guest["blocks"][0]["html"] = "yesterday"
    commit(c, a, {pid: owner})
    commit(g, b, {pid: guest}, path=path, status=409)
    assert post(c, "sync")["doc"]["pages"][pid]["blocks"][0]["html"] == "tomorrow"


def test_existing_account_invitation(server):
    app, c, _ = server
    pid = post(c, "sync")["doc"]["home"]
    m = add(app, c, "lee")
    code = post(c, "invite", kind="guest", page=pid, role=2)["code"]
    post(c, "accept", 409, invite=code)
    post(m, "accept", invite=code)
    b = post(m, "sync")
    assert b["user"]["kind"] == "member" and b["roles"][pid] == 2
    post(m, "accept", 410, invite=code)
    other = post(c, "invite", kind="guest", page=pid, role=1)["code"]
    post(m, "accept", invite=other)
    assert post(m, "sync")["roles"][pid] == 2


def test_public_discussions_are_link_scoped(server):
    app, c, _ = server
    pid = post(c, "sync")["doc"]["home"]
    private = post(c, "comment", page=pid, body="仅在内部讨论")["id"]
    visitor, path, session = public(app, c, pid)
    assert post(visitor, "discussion", path=path, page=pid)["items"] == []
    post(visitor, "comment", 403, path, page=pid, parent=private, body="不应加入内部讨论")
    visible = post(visitor, "comment", path=path, page=pid, body="公开讨论")["id"]
    post(c, "comment", page=pid, parent=visible, body="公开答复")
    items = post(visitor, "discussion", path=path, page=pid)["items"]
    assert [item["body"] for item in items] == ["公开讨论", "公开答复"]
    post(c, "link", page=pid, role=4, rotate=True)
    second, path2, _ = public(app, c, pid)
    assert post(second, "discussion", path=path2, page=pid)["items"] == []
    assert len(post(c, "discussion", page=pid)["items"]) == 3


def test_review_across_marks_and_atomic_batch(server):
    app, c, _ = server
    a = post(c, "sync")
    pid = a["doc"]["home"]
    p = a["doc"]["pages"][pid]
    b = p["blocks"][0]
    b["html"] = "A<b>项目</b>说明，不变的<b>结尾</b>。"
    commit(c, a, {pid: p})
    g = add(app, c, "reader", "guest", pid, 2)

    def propose(q, r):
        return post(g, "comment", page=pid, block=b["id"], quote=q, replacement=r, body="建议")["id"]

    first = propose("项目说明", "计划")
    second = propose("不变的", "确认后")
    third = propose("说明", "介绍")
    post(c, "review", 409, page=pid, accept=True, ids=[first, third])
    rows = post(c, "discussion", page=pid)["items"]
    assert all("before" not in m["proposal"] and m["proposal"]["status"] == "pending" for m in rows)
    post(c, "review", page=pid, accept=True, ids=[first, second])
    assert post(c, "sync")["doc"]["pages"][pid]["blocks"][0]["html"] == "A计划，确认后<b>结尾</b>。"
    post(c, "review", 409, page=pid, accept=True, id=third)


def test_move_and_role_preview_and_space_requests(server):
    app, c, _ = server
    m = add(app, c, "ping")
    user = post(m, "sync")["user"]["id"]
    pid, did, yes, no = group_db(c, user)
    space = post(c, "space", name="编辑部", visibility="closed")["id"]
    post(m, "request-space", id=space)
    assert post(c, "members")["spaces"][0]["requests"] == [user]
    post(c, "membership", id=space, role=4, user=user)
    change = post(c, "move-preview", page=pid, space=space)
    assert change["changes"] == [dict(name="ping", old=0, role=4)]
    post(c, "move-space", page=pid, space=space, access=change["access"])
    post(
        c,
        "rules",
        page=pid,
        db=did,
        rules=dict(
            person="assignee", onlyAssigned=True, assigned=3, columns={"confidential": {"default": 0}}
        ),
    )
    r = post(c, "preview", page=pid, target=user)
    assert r["role"] == 4 and r["tables"][0]["rows"] == 1
    assert r["tables"][0]["samples"] == ["可见"] and "confidential" not in str(r)
    post(m, "preview", 403, page=pid, target=user)
    post(c, "rules", page=pid, db=did, rules=dict(person="@creator", onlyAssigned=True, assigned=3))
    b = post(m, "sync")
    assert not b["doc"]["dbs"][did]["order"]
    record = make_page("个人记录", pid, db=did, num=3)
    d = b["doc"]["dbs"][did]
    d["order"].append(record["id"])
    d["seq"] += 1
    commit(m, b, {record["id"]: record}, {did: d})
    assert post(m, "sync")["doc"]["dbs"][did]["order"] == [record["id"]]
    post(c, "transfer-space", id=space, user=user)
    post(c, "remove-space", 403, id=space)
    post(m, "remove-space", id=space)
    assert pid not in post(m, "sync")["doc"]["pages"] and pid in post(c, "sync")["doc"]["pages"]


def test_protected_inline_refs_are_not_sent_or_destroyed(server):
    app, c, _ = server
    a = post(c, "sync")
    pid = a["doc"]["home"]
    person = a["user"]["id"]
    private = make_page("保密的页面")
    original = f'<a href="#/{private["id"]}?block=demo"><strong>保密的页面</strong></a>'
    p = a["doc"]["pages"][pid]
    p["blocks"][0]["html"] = f'开头 {original} <span data-person="{person}">@某同事</span>'
    p["blocks"].append(make_block("table", widths=[100, 180], cells=[[original, "备注"]]))
    commit(c, a, {pid: p, private["id"]: private})
    g, path, b = public(app, c, pid)
    assert (
        private["id"] not in str(b)
        and "保密的页面" not in str(b)
        and person not in str(b)
        and "@某同事" not in str(b)
    )
    shown = b["doc"]["pages"][pid]
    assert shown["blocks"][0]["html"].count("data-bl-private") == 2
    shown["blocks"][0]["html"] += " 外部留言"
    shown["blocks"][-1]["cells"][0][1] = "访客备注"
    commit(g, b, {pid: shown}, path=path)
    latest = post(c, "sync")["doc"]["pages"][pid]
    assert original in latest["blocks"][0]["html"] and latest["blocks"][0]["html"].endswith(" 外部留言")
    assert "@某同事" in latest["blocks"][0]["html"]
    assert latest["blocks"][-1]["cells"] == [[original, "访客备注"]]
    b = post(g, "sync", path=path)
    shown = b["doc"]["pages"][pid]
    shown["blocks"][0]["html"] = "移除隐藏链接"
    commit(g, b, {pid: shown}, path=path, status=409)
    assert post(c, "sync")["doc"]["pages"][pid] == latest


def test_anonymous_upload_budget_charges_incomplete_parts(server):
    from team.core import now

    app, c, site = server
    pid = post(c, "sync")["doc"]["home"]
    visitor, url, state = public(app, c, pid, uploads=True)
    with site.db(True) as db:
        link = db.execute("SELECT id FROM links WHERE pid=?", (pid,)).fetchone()[0]
        db.execute("INSERT INTO public_usage VALUES(?,?,?)", (link, (512 << 20) - PART - 1, now()))
    part = url + "/api/uploads/" + "0" * 64
    response = visitor.put(
        part, headers={"Content-Range": f"bytes 0-{PART - 1}/{PART + 32}"}, content=b"a" * PART
    )
    assert response.status_code == 200 and response.json()["offset"] == PART
    assert visitor.post(url + "/api/assets", content=b"xx").status_code == 429
    assert visitor.post(url + "/api/assets", content=b"x").status_code == 200
    with site.db(True) as db:
        db.execute("UPDATE public_usage SET stamp=?", (now() - 86400001,))
    assert visitor.post(url + "/api/assets", content=b"ab").status_code == 200
    with site.db() as db:
        assert db.execute("SELECT sum(size) FROM public_usage").fetchone()[0] == 2
    post(c, "link", page=pid, role=0)
    response = visitor.get(url + "/")
    assert response.status_code == 410 and "已失效" in response.text and pid not in response.text


def test_assignment_notifications_follow_current_access(server):
    app, c, _ = server
    member = add(app, c, "ann")
    person = post(member, "sync")["user"]["id"]
    pid, did, row, _ = group_db(c, post(c, "sync")["user"]["id"])
    a = post(c, "sync")
    p = a["doc"]["pages"][row]
    p["props"]["assignee"] = [person]
    commit(c, a, {row: p})
    assert not post(member, "feed")["inbox"]
    post(c, "grant", page=pid, target=person, role=1)
    for ids in ([], [person], [person]):
        a = post(c, "sync")
        p = a["doc"]["pages"][row]
        p["props"]["assignee"] = ids
        p["props"]["body"] += "!"
        commit(c, a, {row: p})
    assigned = [n for n in post(member, "feed")["inbox"] if n["kind"] == "assigned"]
    assert len(assigned) == 1 and assigned[0]["pid"] == row
    key = assigned[0]["id"]
    for seen in (True, False):
        feed = post(member, "inbox", id=key, seen=seen)["inbox"]
        assert bool(next(n["seen"] for n in feed if n["id"] == key)) == seen
    post(c, "grant", page=pid, target=person, role=0)
    assert not post(member, "feed")["inbox"]


def test_comment_anchor_repeated_unicode_and_collision(server):
    app, c, _ = server
    a = post(c, "sync")
    pid = a["doc"]["home"]
    p = a["doc"]["pages"][pid]
    b = p["blocks"][0]
    b["html"] = "📚 第一个<strong>测试</strong>，第二个<b>测试</b>。"
    commit(c, a, {pid: p})
    guest = add(app, c, "reader", "guest", pid, 2)
    pos = "📚 第一个测试，第二个测试。".rindex("测试")
    params = dict(page=pid, block=b["id"], body="第二个位置", quote="测试", replacement="验收")
    post(guest, "comment", 409, **params)
    chosen = post(guest, "comment", **params, offset=pos)["id"]
    a = post(c, "sync")
    p = a["doc"]["pages"][pid]
    p["blocks"][0]["html"] = "开头" + p["blocks"][0]["html"]
    commit(c, a, {pid: p})
    assert post(guest, "discussion", page=pid)["items"][0]["offset"] == pos + 2
    post(c, "review", page=pid, id=chosen, accept=True)
    a = post(c, "sync")
    p = a["doc"]["pages"][pid]
    assert p["blocks"][0]["html"] == "开头📚 第一个<strong>测试</strong>，第二个<b>验收</b>。"
    conflict = post(guest, "comment", **params)["id"]
    p["blocks"][0]["html"] = "开头📚 第一个已修改，第二个验收。"
    commit(c, a, {pid: p})
    post(c, "review", 409, page=pid, id=conflict, accept=True)
    assert post(guest, "discussion", page=pid)["items"][-1]["offset"] is None


def test_preflight_public_scope_and_concurrent_change(server):
    app, c, site = server
    a = post(c, "sync")
    pid, did, yes, no = group_db(c, a["user"]["id"])
    a = post(c, "sync")
    child = make_page("继承", pid)
    secret = make_page("额外限制", pid)
    media = c.post("/api/assets", content=b"abc").json()
    child["blocks"].append(make_block("file", media=dict(asset=media["id"], name="示例.txt")))
    commit(c, a, {child["id"]: child, secret["id"]: secret})
    post(c, "inherit", page=secret["id"], on=False)
    options = dict(page=pid, role=4)
    root = post(c, "public-preview", **options)
    assert root["total"] == root["missing"] == 1 and root["files"] == root["databases"] == 0
    options.update(records=True, children=True)
    all = post(c, "public-preview", **options)
    assert (
        all["total"] == 4
        and all["children"] == 1
        and all["databases"] == 1
        and all["records"] == 2
        and all["files"] == 1
    )
    assert post(c, "sharing", page=pid)["public"] is None
    with site.db() as db:
        assert db.execute("SELECT COUNT(*) FROM users WHERE kind='anonymous'").fetchone()[0] == 0
    a = post(c, "sync")
    another = make_page("新子页面", pid)
    commit(c, a, {another["id"]: another})
    post(c, "link", 409, scopeHash=all["scopeHash"], **options)
    assert post(c, "sharing", page=pid)["public"] is None
    details = post(c, "public-preview", **options)
    post(c, "link", scopeHash=details["scopeHash"], **options)
    _, _, state = public(app, c, pid, records=True, children=True)
    assert len(state["doc"]["pages"]) == details["total"] == 5


def test_sidebar_layout_belongs_to_one_account_and_filters_revoked_pins(server):
    app, owner, _ = server
    peer = add(app, owner, "sidebar-peer")
    member = post(peer, "sync")["user"]["id"]
    pid = post(owner, "sync")["doc"]["home"]
    tabs = [dict(id="home", name="主页", shortcuts=["library", "page:" + pid],
                 sections=["shared", "recent"], options={"shared": {"limit": 5, "source": "mine"}})]
    post(peer, "sidebar-save", 403, version=0, tabs=tabs)
    post(owner, "grant", page=pid, target=member, role=1)
    layout = post(peer, "sidebar-save", version=0, tabs=tabs)
    assert layout["version"] == 1
    assert post(peer, "sync")["sidebar"] == layout
    assert post(owner, "sync")["sidebar"] is None
    post(peer, "sidebar-save", 409, version=0, tabs=tabs)
    post(peer, "sidebar-save", 422, version=1, tabs=tabs * 2)
    post(peer, "sidebar-save", 422, version=1, tabs=[dict(tabs[0], sections=["unknown"])])
    post(owner, "grant", page=pid, target=member, role=0)
    revoked = post(peer, "sync")
    assert pid not in revoked["doc"]["pages"]
    assert revoked["sidebar"]["tabs"][0]["shortcuts"] == ["library"]


def test_shared_area_tracks_direct_grants_links_and_return_to_private(server):
    app, owner, _ = server
    peer = add(app, owner, "sharing-peer")
    account_id = post(peer, "sync")["user"]["id"]
    state = post(owner, "sync")
    pid = state["doc"]["home"]
    assert state["areas"][pid] == "mine"
    child = make_page("独立授权子页面", pid)
    commit(owner, state, {child["id"]: child})
    post(owner, "grant", page=pid, target=account_id, role=1)
    post(owner, "grant", page=child["id"], target=account_id, role=2)
    mine = post(owner, "sync")
    theirs = post(peer, "sync")
    assert mine["areas"][pid] == theirs["areas"][pid] == "shared"
    assert pid in mine["outgoing"] and pid not in theirs["outgoing"]
    assert post(peer, "my-access", page=pid)["role"] == 1
    post(peer, "request", page=pid, edit=True)
    post(peer, "request", page=pid, edit=True)
    assert post(owner, "sharing", page=pid)["editRequests"] == [account_id]
    post(owner, "dismiss-request", page=pid, target=account_id)
    assert not post(peer, "my-access", page=pid)["pending"]
    assert post(peer, "sync")["roles"][pid] == 1
    post(peer, "make-private", 403, page=pid, access=mine["access"])
    post(owner, "grant", page=pid, target=account_id, role=0)
    assert post(owner, "sync")["areas"][pid] == "mine"
    guest, path, public_state = public(app, owner, pid, days=7)
    assert "sidebar" not in public_state and "outgoing" not in public_state
    post(guest, "sidebar-save", 403, path=path, version=0, tabs=[])
    link = post(owner, "sharing", page=pid)["public"]
    assert post(owner, "sync")["areas"][pid] == "shared"
    post(owner, "link", page=pid, role=1, rotate=True, keepExpiry=True)
    new_link = post(owner, "sharing", page=pid)["public"]
    assert new_link["expires"] == link["expires"] and new_link["code"] != link["code"]
    assert guest.get(path + "/").status_code == 410
    post(owner, "grant", page=pid, target=account_id, role=4)
    post(owner, "make-private", 409, page=pid, access=mine["access"])
    post(owner, "make-private", page=pid, access=post(owner, "sync")["access"])
    after = post(owner, "sync")
    assert after["areas"][pid] == "mine" and pid not in after["published"]
    assert guest.get("/s/" + new_link["code"] + "/").status_code == 410
    received = post(peer, "sync")
    assert pid not in received["doc"]["pages"]
    assert received["doc"]["pages"][child["id"]]["parent"] is None
    assert received["roles"][child["id"]] == 2


def test_make_private_clears_requests_and_sharing_reports_pending_invites(server):
    app, owner, _ = server
    peer = add(app, owner, "pending-peer")
    peer_id = post(peer, "sync")["user"]["id"]
    pid = post(owner, "sync")["doc"]["home"]
    post(owner, "grant", page=pid, target=peer_id, role=1)
    post(peer, "request", page=pid, edit=True)
    post(owner, "invite", page=pid, kind="guest", role=1, minutes=60)
    meta = post(owner, "sharing", page=pid)
    assert meta["requests"] == [peer_id] and meta["editRequests"] == [peer_id]
    assert meta["hasInvites"] is True
    post(owner, "make-private", page=pid, access=meta["access"])
    after = post(owner, "sharing", page=pid)
    assert after["grants"] == {} and after["requests"] == [] and after["editRequests"] == []
    assert after["hasInvites"] is False


def test_disabled_user_is_removed_from_shared_area_and_sharing_list(server):
    app, owner, site = server
    peer = add(app, owner, "disabled-peer")
    peer_id = post(peer, "sync")["user"]["id"]
    pid = post(owner, "sync")["doc"]["home"]
    post(owner, "grant", page=pid, target=peer_id, role=1)
    post(peer, "request", page=pid, edit=True)
    assert post(owner, "sync")["areas"][pid] == "shared"
    post(owner, "disable", user=peer_id, disabled=True)
    synced = post(owner, "sync")
    assert synced["areas"][pid] == "mine" and pid not in synced["outgoing"]
    meta = post(owner, "sharing", page=pid)
    assert meta["grants"] == {} and meta["requests"] == []
    # Even if a legacy disabled-user ACL row exists, outgoing and sharing ignore it.
    with site.db(True) as db:
        db.execute("INSERT INTO acl VALUES(?,?,?)", (pid, peer_id, 1))
        db.execute("INSERT INTO requests VALUES(?,?,?)", (pid, peer_id, 1))
    synced = post(owner, "sync")
    assert synced["areas"][pid] == "mine" and pid not in synced["outgoing"]
    meta = post(owner, "sharing", page=pid)
    assert meta["grants"] == {} and meta["requests"] == []


def test_team_space_subpage_stays_in_space_when_shared_or_published(server):
    app, owner, _ = server
    teammate = add(app, owner, "space-teammate")
    outsider = add(app, owner, "space-outsider")
    teammate_id = post(teammate, "sync")["user"]["id"]
    outsider_id = post(outsider, "sync")["user"]["id"]
    sid = post(owner, "space", name="工程团队", kind="space", visibility="private", role=4)["id"]
    post(owner, "membership", id=sid, user=teammate_id, role=4)
    state = post(owner, "sync")
    root_id = state["doc"]["home"]
    post(owner, "move-space", page=root_id, space=sid)
    state = post(owner, "sync")
    child = make_page("接口设计", root_id)
    grand = make_page("鉴权细节", child["id"])
    commit(owner, state, {child["id"]: child, grand["id"]: grand})
    assert post(owner, "sync")["areas"][child["id"]] == sid
    assert post(teammate, "sync")["areas"][child["id"]] == sid
    post(owner, "grant", page=child["id"], target=outsider_id, role=1)
    public(app, owner, child["id"], days=7)
    owner_sync = post(owner, "sync")
    assert owner_sync["areas"][root_id] == sid
    assert owner_sync["areas"][child["id"]] == sid
    assert owner_sync["areas"][grand["id"]] == sid
    assert child["id"] in owner_sync["published"]
    teammate_sync = post(teammate, "sync")
    assert teammate_sync["areas"][child["id"]] == sid
    assert teammate_sync["areas"][grand["id"]] == sid
    outsider_sync = post(outsider, "sync")
    assert outsider_sync["areas"][child["id"]] == "shared"
    assert outsider_sync["areas"][grand["id"]] == "shared"
    post(owner, "inherit", page=child["id"], on=False)
    assert post(owner, "sync")["areas"][child["id"]] == "shared"
    assert child["id"] not in post(teammate, "sync")["doc"]["pages"]
    post(owner, "make-private", page=child["id"], access=post(owner, "sync")["access"])
    assert post(owner, "sync")["areas"][child["id"]] == "mine"


def test_notification_preferences_and_archive_read(server):
    app, owner, _ = server
    teammate = add(app, owner, "notify-teammate")
    teammate_sync = post(teammate, "sync")
    teammate_id = teammate_sync["user"]["id"]
    assert teammate_sync["notifyPrefs"]["mentions"] is True
    assert teammate_sync["notifyPrefs"]["comments"] is True

    state = post(owner, "sync")
    root_id = state["doc"]["home"]
    post(owner, "grant", page=root_id, target=teammate_id, role=4)

    # Disable mention notifications for teammate
    res = post(teammate, "notify-prefs", prefs={"mentions": False})
    assert res["notifyPrefs"]["mentions"] is False
    assert post(teammate, "me")["notifyPrefs"]["mentions"] is False

    # Owner mentions teammate in a comment -> suppressed (only initial "shared" notice exists)
    post(owner, "comment", page=root_id, body="@notify-teammate 请看这里")
    mentions_after_off = [n for n in post(teammate, "feed")["inbox"] if n["kind"] == "mention"]
    assert len(mentions_after_off) == 0

    # Re-enable mentions -> subsequent mention arrives
    post(teammate, "notify-prefs", prefs={"mentions": True})
    post(owner, "comment", page=root_id, body="@notify-teammate 再次提醒")
    mentions = [n for n in post(teammate, "feed")["inbox"] if n["kind"] == "mention"]
    assert len(mentions) == 1
    assert mentions[0]["seen"] == 0
    assert mentions[0]["archived"] == 0

    # Mark all read, then add a new unread mention
    post(teammate, "inbox", id="all")
    post(owner, "comment", page=root_id, body="@notify-teammate 第三条未读")
    before = post(teammate, "feed")["inbox"]
    assert len(before) == 3

    # Archive only read notifications (2 read archived, 1 unread remains active)
    after = post(teammate, "inbox", archiveRead=True)["inbox"]
    archived = [n for n in after if n["archived"]]
    active = [n for n in after if not n["archived"]]
    assert len(archived) == 2 and all(n["seen"] == 1 for n in archived)
    assert len(active) == 1 and active[0]["seen"] == 0

    # Sidebar layout accepts the new templates shortcut
    saved = post(teammate, "sidebar-save", version=0, tabs=[
        dict(id="home", name="主页", shortcuts=["add", "templates"], sections=["recent"], options={})
    ])
    assert "templates" in saved["tabs"][0]["shortcuts"]


def test_upcoming_reminder_returns_id_and_can_be_cancelled(server):
    _app, owner, _ = server
    snap = post(owner, "sync")
    pid = snap["doc"]["home"]
    future = int(time.time() * 1000) + 3600_000
    post(owner, "reminder", page=pid, due=future, text="验收提醒事项")
    feed1 = post(owner, "feed")
    items = [x for x in feed1["upcoming"] if x["msg"] == "验收提醒事项"]
    assert len(items) == 1
    assert items[0].get("id"), "upcoming reminder must expose id for cancellation"
    post(owner, "inbox", id=items[0]["id"], archive=True)
    feed2 = post(owner, "feed")
    assert not [x for x in feed2["upcoming"] if x.get("id") == items[0]["id"]]

def test_sidebar_save_defaults_unlimited_for_private_and_shared_sections(server):
    app, owner, _ = server
    tabs = [
        dict(
            id="home",
            name="主页",
            shortcuts=["library"],
            sections=["recent", "favorite", "shared", "private", "spaces"],
            options={
                "private": {"sort": "edited"},
                "shared": {"source": "mine"},
                "favorite": {"sort": "title"},
                "spaces": {},
                "recent": {"sort": "default"},
            },
        )
    ]
    saved = post(owner, "sidebar-save", version=0, tabs=tabs)
    opts = saved["tabs"][0]["options"]
    assert opts["private"]["limit"] == 0
    assert opts["shared"]["limit"] == 0
    assert opts["favorite"]["limit"] == 0
    assert opts["spaces"]["limit"] == 0
    assert opts["recent"]["limit"] == 10
