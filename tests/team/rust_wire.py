"""Additional public contract tests shared by ASGI and the Rust wire adapter."""

import base64
import copy

import pytest
from conftest import ORIGIN, add, commit, post, request
from test_oauth import approve, authorize, exchange, refresh, register
from test_remote_mcp import Remote

import notebook_api as api
from team.connections import RIGHTS
from team.remote_mcp import UPLOAD


def test_tools_round_trip(server):
    app, browser, _ = server
    remote = Remote(app, browser, {"rights": list(RIGHTS), "all": True})
    definitions = remote.request("tools/list")["result"]["tools"]
    expected = [*api.tools(), UPLOAD]
    assert {t["name"]: t for t in definitions} == {t["name"]: t for t in expected}
    seen = set()

    def use(tool, **args):
        seen.add(tool)
        schema = next(t["inputSchema"] for t in definitions if t["name"] == tool)
        if "if_revision" in schema["properties"]:
            args["if_revision"] = post(browser, "sync")["rev"]
        result = remote.tool(tool, **args)
        if result.get("pending"):
            decision = post(browser, "mcp-review", id=result["approvalId"], decision="approve")
            assert decision["status"] == "applied"
        return result

    assert use("workspace_info")["page_count"] == 1
    pid = use("create_page", title="演示 🌻", markdown="First\n\nSecond")["id"]
    use("update_page", page_id=pid, title="API example")
    assert use("list_pages")["total"] == 2
    assert use("search_notes", query="api example")["total"] == 1
    use("append_markdown", page_id=pid, markdown="Third")
    old = post(browser, "sync")
    page = old["doc"]["pages"][pid]
    ids = [b["id"] for b in page["blocks"]]
    assert len(ids) >= 3
    use("edit_block", page_id=pid, block_id=ids[0], text="Revised")
    use("replace_text", page_id=pid, block_id=ids[0], old="Revised", new="Changed")
    use("reorder_blocks", page_id=pid, block_ids=list(reversed(ids)))
    assert "Changed" in str(use("get_page", page_id=pid))
    use("remove_block", page_id=pid, block_id=ids[0])
    assert "Changed" not in str(use("get_page", page_id=pid))

    state = post(browser, "sync")
    page = state["doc"]["pages"][pid]
    block = api.make_block("table", widths=[140, 140], cells=[["Name", "Value"], ["A", "B"]])
    page["blocks"].append(block)
    commit(browser, state, {pid: page})
    use("update_table", page_id=pid, block_id=block["id"], cells=[{"row": 1, "column": 1, "text": "示例"}])
    assert "示例" in str(post(browser, "sync")["doc"]["pages"][pid])
    asset = use(
        "upload_attachment", page_id=pid, base64=base64.b64encode(b"disposable").decode(), mime="text/plain"
    )
    use("attach_asset", page_id=pid, asset_id=asset["asset_id"], filename="example.txt")
    assert browser.get("/api/assets/" + asset["asset_id"]).content == b"disposable"

    db = use("create_database", page_id=pid, title="工单", title_column="名称")
    did = db["database_id"]
    use("add_property", database_id=did, column={"name": "数量", "type": "number"})
    view = use("create_view", database_id=did, name="临时", layout="table")
    use("update_view", database_id=did, view_id=view["view_id"], name="永久")
    assert "永久" in str(use("list_databases", include_settings=True))
    row = use("create_record", database_id=did, title="任务", properties={"数量": 12})["id"]
    use("update_record", page_id=row, title="已更新", properties={"数量": 8})
    assert use("query_database", database_id=did, where={"数量": 8})["total"] == 1
    use(
        "batch",
        operations=[
            {"tool": "create_page", "arguments": {"title": "批量测试甲"}},
            {"tool": "create_page", "arguments": {"title": "批量测试乙"}},
        ],
    )
    assert use("search_notes", query="批量测试")["total"] == 2
    spare = use("create_page", title="Trash me")["id"]
    use("trash_page", page_id=spare)
    assert post(browser, "sync")["doc"]["pages"][spare]["trash"]
    use("restore_page", page_id=spare)
    assert not post(browser, "sync")["doc"]["pages"][spare].get("trash")
    assert seen == remote.names() and len(seen) == 25


def test_real_websocket_blocks_only_conflicting_changes(server):
    app, owner, _ = server
    pid = post(owner, "sync")["doc"]["home"]
    peer = add(app, owner, "tester")
    actor = post(peer, "me")["user"]["id"]
    post(owner, "grant", page=pid, target=actor, role=4)
    remote = Remote(app, owner, {"rights": ["read", "update"], "pages": [pid]})
    state = post(owner, "sync")
    old = state["doc"]["pages"][pid]
    bid = old["blocks"][0]["id"]
    with peer.websocket_connect("/live", headers={"origin": ORIGIN}) as ws:
        ws.send_json({"page": pid, "user": actor, "block": bid})
        assert any(p.get("block") == bid for p in ws.receive_json()["presence"])
        args = {"page_id": pid, "block_id": bid, "text": "冲突", "if_revision": state["rev"]}
        assert remote.tool("edit_block", failed=True, **args)["status"] == 409
        page = copy.deepcopy(old)
        page["blocks"][0]["html"] = "The same block"
        post(owner, "commit", 409, aiWrite=True, versions=state["versions"], delta={"pages": {pid: page}})
        page = copy.deepcopy(old)
        page["blocks"][1]["html"] = "Independent block"
        post(owner, "commit", aiWrite=True, versions=state["versions"], delta={"pages": {pid: page}})
        new = post(owner, "sync")
        assert new["doc"]["pages"][pid]["blocks"][1]["html"] == "Independent block"
        ws.send_json({"page": pid, "user": actor, "block": old["blocks"][1]["id"]})
        for _ in range(10):
            if "presence" in ws.receive_json():
                break
        args["if_revision"] = new["rev"]
        ok = remote.tool("edit_block", **args)
        assert ok["pending"]
        post(owner, "mcp-review", id=ok["approvalId"], decision="approve")
        assert post(owner, "sync")["doc"]["pages"][pid]["blocks"][0]["html"] == "冲突"


def test_expiry_and_revocation_on_disk(server):
    app, browser, site = server
    client = register(browser)
    code = approve(browser, authorize(browser, client))["code"][0]
    with site.db(True) as db:
        db.execute("UPDATE oauth_codes SET expires=1")
    exchange(browser, client, code, status=400)
    remote = Remote(app, browser, {"rights": ["read"], "all": True}, client)
    approve(browser, authorize(browser, client))
    with site.db(True) as db:
        db.execute("UPDATE oauth_tokens SET expires=1")
        db.execute("UPDATE oauth_codes SET expires=1")
    authorize(browser, client)
    with site.db() as db:
        assert db.execute("SELECT count(*) FROM mcp_grants WHERE token_hash IS NULL").fetchone()[0] == 1
    remote.request("tools/list", status=401)
    new = refresh(browser, client, remote.refresh)
    remote.token = new["access_token"]
    assert remote.names()
    for _ in range(2):
        assert (
            browser.post(
                "/oauth/revoke", data={"client_id": client, "token": new["refresh_token"]}
            ).status_code
            == 200
        )
    remote.request("tools/list", status=401)
    refresh(browser, client, new["refresh_token"], status=400)
    second = Remote(app, browser, {"rights": ["read"], "all": True}, client)
    with site.db(True) as db:
        db.execute("UPDATE oauth_tokens SET deadline=1")
    refresh(browser, client, second.refresh, status=400)
    authorize(browser, client)
    with site.db() as db:
        assert not db.execute("SELECT 1 FROM mcp_grants WHERE token_hash IS NULL").fetchone()


@pytest.mark.parametrize("linked", [False, True])
def test_tree_references_survive_commit_and_undo(server, linked):
    app, owner, _ = server
    state = post(owner, "sync")
    doc = state["doc"]
    pid = doc["home"]
    root = doc["pages"][pid]
    other = api.make_page("other")
    child = api.make_page("child", pid)
    doc["pages"].update({p["id"]: p for p in (other, child)})
    toggle = api.make_block("toggle", "parent", closed=True)
    root["blocks"] = [
        toggle,
        api.make_block("toggle", "inner", depth=1),
        api.make_block("page", page=child["id"], depth=2),
    ]
    created = api.write_note(doc, "create_database", {"title": "table", "page_id": pid}, None)
    source = root["blocks"][-1]
    source["depth"] = 1
    did = created["database_id"]
    row = api.write_note(doc, "create_record", {"database_id": did, "title": "row"}, None)
    root["blocks"].append(api.make_block("text", "end"))
    if linked:
        other["blocks"] = [
            api.make_block("table", widths=[140], cells=[['<a data-ref="' + child["id"] + '">link</a>']]),
            dict(source, linked=True, id=api.new_id()),
        ]
    commit(owner, state, doc["pages"], doc["dbs"])
    remote = Remote(app, owner, {"rights": list(RIGHTS), "all": True})
    effect = remote.tool(
        "remove_block", page_id=pid, block_id=toggle["id"], if_revision=post(owner, "sync")["rev"]
    )
    key = effect["approvalId"]
    post(owner, "mcp-review", id=key, decision="approve")
    updated = post(owner, "sync")["doc"]
    assert updated["pages"][pid]["blocks"] == [root["blocks"][-1]]
    assert (updated["pages"][child["id"]].get("parent") is None) == linked
    for item in (updated["pages"][child["id"]], updated["dbs"][did], updated["pages"][row["id"]]):
        assert bool(item.get("trash")) != linked
    post(owner, "mcp-review", id=key, decision="undo")
    restored = post(owner, "sync")["doc"]
    assert restored["pages"][pid]["blocks"] == root["blocks"]
    assert restored["pages"][child["id"]]["parent"] == pid
    assert not restored["dbs"][did].get("trash")


def test_worker_sees_live_edits_and_notifies_on_commit(models):
    app, browser, _, _ = models
    pid = post(browser, "sync")["doc"]["home"]
    peer = add(app, browser, "peer")
    uid = post(peer, "me")["user"]["id"]
    post(browser, "grant", page=pid, target=uid, role=4)
    state = post(browser, "sync")
    before = state["doc"]["pages"][pid]
    result = request(browser, "generate", mode="agent", pages=[pid], prompt="给这个页面改名")
    plan = result[-1]["finished"]["plan"]
    assert plan["operations"][0]["tool"] == "update_page"
    with peer.websocket_connect("/live", headers={"origin": ORIGIN}) as ws:
        ws.send_json({"page": pid, "user": uid, "block": "_title"})
        assert any(p.get("block") == "_title" for p in ws.receive_json()["presence"])
        assert "协作者" in request(browser, "approve", 409, id=plan["id"], shared=True)["error"]
        assert post(peer, "sync")["doc"]["pages"][pid]["title"] == before["title"]
        ws.send_json({"page": pid, "user": uid, "block": before["blocks"][0]["id"]})
        assert any(p.get("block") == before["blocks"][0]["id"] for p in ws.receive_json()["presence"])
        request(browser, "approve", id=plan["id"], shared=True)
        assert "sync" in ws.receive_json()["events"]
        assert post(peer, "sync")["doc"]["pages"][pid]["title"] == "更新后的计划"
