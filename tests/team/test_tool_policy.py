"""Scoped MCP reads, mutations and browser-only approval, against disposable workspaces."""

from conftest import add, commit, post
from starlette.testclient import TestClient

import notebook_api as api
from team.core import uid


def connect(app, c, rights=("read", "search"), **scope):
    spec = dict(rights=list(rights), **scope)
    key = post(c, "api-create", name="Temporary example", grant=spec)
    client = TestClient(
        app, headers={"X-Boundless": "1", "Authorization": "Bearer " + key["token"]}
    )

    def call(name, /, status=200, **args):
        result = client.post("/api/v1/tools/" + name, json=args)
        assert result.status_code == status, (
            name,
            result.status_code,
            result.text[:400],
        )
        return result.json()

    call.id = key["connection"]
    call.client = client
    return call


def fixture(c):
    state = post(c, "sync")
    root = state["doc"]["pages"][state["doc"]["home"]]
    child = api.make_page("private document", root["id"], markdown="forbidden")
    root["blocks"] = [
        api.make_block("text", "initial"),
        api.make_block("text", f'<a href="#/{child["id"]}">classified reference</a>'),
        api.make_block("page", page=child["id"]),
    ]
    commit(c, state, {root["id"]: root, child["id"]: child})
    return root["id"], child["id"]


def test_projection_consistent_for_reads_search_and_hidden_reference_writes(server):
    app, c, _ = server
    pid, hidden = fixture(c)
    call = connect(app, c, ("read", "search", "update", "delete"), pages=[pid])
    doc = call("get_page", page_id=pid)
    assert hidden not in str(doc) and "classified reference" not in str(doc)
    assert call("search_notes", query="forbidden")["total"] == 0
    assert call("workspace_info")["page_count"] == 1
    call("get_page", 404, page_id=hidden)
    call("append_markdown", page_id=hidden, markdown="bad", status=404)
    call("append_markdown", page_id=pid, markdown="new")
    after = post(c, "sync")
    assert "classified reference" in str(after["doc"]["pages"][pid])
    assert any(b.get("page") == hidden for b in after["doc"]["pages"][pid]["blocks"])
    call("trash_page", 403, page_id=pid, if_revision=after["rev"])
    broad = connect(app, c, pages=[pid], children=True)
    assert broad("search_notes", query="forbidden")["total"] == 1
    post(c, "ai-policy", page=hidden, deny=True)
    assert broad("search_notes", query="forbidden")["total"] == 0
    broad("get_page", 404, page_id=hidden)
    assert hidden not in str(broad("get_page", page_id=pid))


def test_database_does_not_include_container_or_relations(server):
    app, c, _ = server
    state = post(c, "sync")
    doc = state["doc"]
    pid = doc["home"]
    doc["pages"][pid]["title"] = "hidden parent"
    first = api.write_note(
        doc, "create_database", {"page_id": pid, "title": "visible"}, None
    )["database_id"]
    other = api.write_note(
        doc, "create_database", {"page_id": pid, "title": "unrelated"}, None
    )["database_id"]
    record = api.write_note(
        doc, "create_record", {"database_id": other, "title": "secret record"}, None
    )["id"]
    api.write_note(
        doc,
        "add_property",
        {
            "database_id": first,
            "column": {"name": "connection", "type": "relation", "target": other},
        },
        None,
    )
    row = api.write_note(
        doc,
        "create_record",
        {
            "database_id": first,
            "title": "allowed",
            "properties": {"connection": [record]},
        },
        None,
    )["id"]
    commit(c, state, doc["pages"], doc["dbs"])
    call = connect(app, c, ("read", "search", "create", "update"), dbs=[first])
    assert call("workspace_info")["database_count"] == 1
    for result in (
        call("list_databases", include_settings=True),
        call("get_page", page_id=row),
        call("search_notes", query="allowed"),
        call("query_database", database_id=first),
    ):
        assert all(
            x not in str(result)
            for x in (record, other, pid, "unrelated", "secret record", "hidden parent")
        )
    call("get_page", 404, page_id=pid)
    call("get_page", 404, page_id=record)
    call("query_database", 404, database_id=other)
    call("create_page", 403, title="unscoped")
    assert call("query_database", database_id=first)["total"] == 1
    new = call("create_record", database_id=first, title="new")
    assert pid not in str(new)
    call("update_record", if_revision=new["revision"], page_id=row, title="renamed")
    actual = post(c, "sync")["doc"]
    assert actual["pages"][pid]["title"] == "hidden parent"
    assert actual["pages"][row]["title"] == "renamed"
    assert record in str(actual["pages"][row]["props"])
    assert other in str(actual["dbs"][first]["columns"])
    assert len(actual["dbs"][first]["order"]) == 2
    assert call("list_databases", page_id=pid)["total"] == 0
    new_view = call(
        "create_view",
        database_id=first,
        name="Example",
        layout="table",
        if_revision=post(c, "sync")["rev"],
    )
    assert pid not in str(new_view)
    assert "Example" in str(call("list_databases", include_settings=True))


def test_approval_bound_to_account_scope_and_undo(server):
    app, c, _ = server
    pid, _ = fixture(c)
    outsider = add(app, c, "other")
    call = connect(app, c, ("read", "update", "delete"), pages=[pid], children=True)
    page = call("get_page", page_id=pid)
    params = {
        "page_id": pid,
        "block_id": page["blocks"][0]["id"],
        "if_revision": page["revision"],
    }
    review = call("remove_block", dry_run=True, **params)
    assert review["requiresApproval"] and review["preview"]["removed_blocks"] == 1
    proposed = call("remove_block", request_id="remove", **params)
    assert proposed["pending"] and proposed["revision"] == page["revision"]
    key = proposed["approvalId"]
    assert "initial" in str(call("get_page", page_id=pid))
    assert call("remove_block", request_id="remove", **params)["approvalId"] == key
    post(call.client, "mcp-review", 403, id=key, decision="approve")
    post(outsider, "mcp-review", 404, id=key, decision="approve")
    activity = post(c, "mcp-connections")["activity"]
    assert any(
        a["id"] == key and a["status"] == "pending" and a["details"] for a in activity
    )
    post(c, "mcp-review", id=key, decision="approve")
    assert "initial" not in str(call("get_page", page_id=pid))
    post(c, "mcp-review", 409, id=key, decision="approve")
    post(c, "mcp-review", id=key, decision="undo")
    assert "initial" in str(call("get_page", page_id=pid))
    post(c, "mcp-review", 409, id=key, decision="undo")


def test_revocation_narrowing_and_batch_escape(server):
    app, c, _ = server
    pid, _ = fixture(c)
    call = connect(app, c, ("read", "update"), pages=[pid], approval="ask")
    call("search_notes", 403, query="initial")
    names = {t["name"] for t in call.client.get("/api/v1/tools").json()["tools"]}
    assert "search_notes" not in names and "trash_page" not in names
    call(
        "batch",
        403,
        if_revision=call("workspace_info")["revision"],
        operations=[{"tool": "trash_page", "arguments": {"page_id": pid}}],
    )
    key = call("append_markdown", page_id=pid, markdown="proposal")["approvalId"]
    post(
        c,
        "mcp-restrict",
        id=call.id,
        grant={"pages": [pid], "approval": "ask", "rights": ["read"]},
    )
    post(c, "mcp-review", 403, id=key, decision="approve")
    post(c, "mcp-review", id=key, decision="reject")
    call("append_markdown", 403, page_id=pid, markdown="denied")
    assert "proposal" not in str(call("get_page", page_id=pid))
    post(c, "mcp-disconnect", id=call.id)
    call("list_pages", 401)


def test_receipts_are_per_connection_and_preview_cannot_commit(server):
    app, c, _ = server
    pid, hidden = fixture(c)
    broad = connect(app, c, ("read", "update"), all=True)
    narrow = connect(app, c, ("read", "update"), pages=[pid])
    args = {"page_id": hidden, "markdown": "once", "request_id": uid()}
    assert "activityId" in broad("append_markdown", **args)
    assert broad("append_markdown", **args)["replayed"]
    narrow("append_markdown", 404, **args)
    assert broad("get_page", page_id=hidden)["markdown"].count("once") == 1
    narrow("append_markdown", page_id=pid, markdown="preview-only", dry_run=True)
    assert "preview-only" not in str(narrow("get_page", page_id=pid))


def test_public_write_needs_review_and_only_disjoint_changes_can_rebase(server):
    app, c, _ = server
    pid, _ = fixture(c)
    post(c, "link", page=pid, role=1)
    call = connect(app, c, ("read", "update"), pages=[pid])

    def other_edit(value):
        state = post(c, "sync")
        page = state["doc"]["pages"][pid]
        page["blocks"][0]["html"] = value
        commit(c, state, {pid: page})

    result = call("append_markdown", page_id=pid, markdown="new addition")
    assert result["pending"] and result["audience"] == "public"
    other_edit("author revision")
    post(c, "mcp-review", id=result["approvalId"], decision="approve")
    page = call("get_page", page_id=pid)
    assert "new addition" in page["markdown"] and "author revision" in page["markdown"]
    post(c, "mcp-review", id=result["approvalId"], decision="undo")
    page = call("get_page", page_id=pid)
    assert (
        "new addition" not in page["markdown"] and "author revision" in page["markdown"]
    )
    explicit = call(
        "append_markdown", page_id=pid, markdown="stale", if_revision=page["revision"]
    )
    other_edit("latest revision")
    post(c, "mcp-review", 409, id=explicit["approvalId"], decision="approve")
    assert "stale" not in call("get_page", page_id=pid)["markdown"]


def test_active_collaborator_blocks_conflicting_edits(server, monkeypatch):
    from types import SimpleNamespace

    import pytest

    from team.access import Scope, account
    from team.core import Problem
    from team.tools import call_tool

    _, c, site = server
    pid, _ = fixture(c)
    state = post(c, "sync")
    bid = state["doc"]["pages"][pid]["blocks"][0]["id"]
    other = {"u": SimpleNamespace(id=uid()), "page": pid, "pos": {"block": bid}}
    monkeypatch.setattr(site.live, "peers", {object(): other})
    with site.db(True) as db:
        s = Scope(db, account(db, state["user"]["id"]))
        policy = {
            "id": uid(),
            "name": "connection",
            "pages": [pid],
            "rights": ["read", "update"],
        }
        args = {
            "page_id": pid,
            "block_id": bid,
            "text": "concurrent",
            "if_revision": state["rev"],
        }
        with pytest.raises(Problem, match="协作者"):
            call_tool(site, s, "edit_block", args, True, policy=policy)
        other["pos"]["block"] = "other"
        assert "activityId" in call_tool(
            site, s, "edit_block", args, True, policy=policy
        )


def test_staged_assets_are_bound_to_the_authorized_connection(server):
    app, c, _ = server
    pid, hidden = fixture(c)
    writer = connect(app, c, ("read", "upload"), pages=[pid])
    other = connect(app, c, ("read", "upload"), pages=[hidden])
    reader = connect(app, c, ("read",), pages=[pid])
    body = {"content": b"mcp example", "headers": {"Content-Type": "text/plain"}}
    assert reader.client.post("/api/assets", **body).status_code == 403
    asset = writer.client.post("/api/assets", **body).json()["id"]
    args = {"asset_id": asset, "filename": "sample.txt"}
    reader("attach_asset", 403, page_id=pid, **args)
    other("attach_asset", 404, page_id=hidden, **args)
    writer("attach_asset", 404, page_id=hidden, **args)
    writer("attach_asset", page_id=pid, **args)
    assert asset in str(reader("get_page", page_id=pid))
    other("attach_asset", 404, page_id=hidden, **args)


def test_nested_restore_checks_hidden_descendant_grants(server):
    app, c, _ = server
    pid, sub = fixture(c)
    state = post(c, "sync")
    doc = state["doc"]
    grandchild = api.make_page("inner", sub, markdown="grandchild content")
    doc["pages"][sub]["blocks"].append(api.make_block("page", page=grandchild["id"]))
    commit(c, state, {sub: doc["pages"][sub], grandchild["id"]: grandchild})
    broad = connect(app, c, ("read", "delete"), pages=[pid], children=True)
    narrow = connect(app, c, ("read", "delete"), pages=[sub])
    key = broad("trash_page", page_id=sub, if_revision=post(c, "sync")["rev"])[
        "approvalId"
    ]
    post(c, "mcp-review", id=key, decision="approve")
    broad("get_page", 404, page_id=grandchild["id"])
    rev = post(c, "sync")["rev"]
    narrow("restore_page", 403, page_id=sub, if_revision=rev)
    approval = broad("restore_page", page_id=sub, if_revision=rev)
    post(c, "mcp-review", id=approval["approvalId"], decision="approve")
    assert (
        "grandchild content" in broad("get_page", page_id=grandchild["id"])["markdown"]
    )


def test_append_preview_excludes_displaced_empty_placeholder(server):
    app, c, _ = server
    state = post(c, "sync")
    pid = state["doc"]["home"]
    page = state["doc"]["pages"][pid]
    page["blocks"] = [api.make_block("text", "")]
    commit(c, state, {pid: page})
    call = connect(app, c, ("read", "update"), pages=[pid], approval="ask")
    preview = call(
        "append_markdown", page_id=pid, markdown="一段新增文字", dry_run=True
    )
    assert preview["details"].startswith("新增：一段新增文字")
    assert "删除" not in preview["details"] and "操作参数" in preview["details"]
