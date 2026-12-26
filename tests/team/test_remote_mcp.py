"""Exercise actual MCP HTTP requests with a browserless client, plus account UI commands."""

import base64
import json
from urllib.parse import parse_qs, urlsplit

from conftest import add, commit, post
from starlette.testclient import TestClient
from test_oauth import authorize, exchange, refresh, register

import notebook_api as api


class Remote:
    def __init__(self, app, browser, grant, client=None):
        self.client = client or register(browser)
        self.http = TestClient(app)
        self.grant = grant
        key = authorize(browser, self.client)
        redirect = post(browser, "oauth-decide", id=key, allow=True, grant=grant)["redirect"]
        code = parse_qs(urlsplit(redirect).query)["code"][0]
        credentials = exchange(self.http, self.client, code)
        self.token = credentials["access_token"]
        self.refresh = credentials["refresh_token"]

    def request(self, method, params=None, status=200, notification=False):
        message = {"jsonrpc": "2.0", "method": method, "params": params or {}}
        if not notification:
            message["id"] = "example-request"
        res = self.http.post(
            "/mcp",
            json=message,
            headers={
                "Authorization": "Bearer " + self.token,
                "MCP-Protocol-Version": "2025-11-25",
                "Accept": "application/json, text/event-stream",
            },
        )
        assert res.status_code == status, (method, res.status_code)
        if notification:
            assert not res.content
            return
        payload = res.json()
        if status == 200:
            assert payload["id"] == message["id"] and payload["jsonrpc"] == "2.0"
        return payload

    def names(self):
        return {tool["name"] for tool in self.request("tools/list")["result"]["tools"]}

    def tool(self, name, /, failed=False, **arguments):
        reply = self.request("tools/call", {"name": name, "arguments": arguments})
        assert "result" in reply, reply.get("error")
        result = reply["result"]
        assert result["isError"] is failed, (name, result["structuredContent"])
        assert json.loads(result["content"][0]["text"]) == result["structuredContent"]
        return result["structuredContent"]


def pages(browser):
    state = post(browser, "sync")
    root = state["doc"]["home"]
    page = api.make_page("Selected sample", root, markdown="Scoped fixture text")
    hidden = api.make_page("Unrelated sample", root, markdown="Unrelated fixture text")
    commit(browser, state, {page["id"]: page, hidden["id"]: hidden})
    return page["id"], hidden["id"]


def test_ui_options_and_remote_grants_are_account_specific(server):
    app, owner, _ = server
    peer = add(app, owner, "peer")
    chosen, hidden = pages(owner)
    peer_page, _ = pages(peer)
    options = post(owner, "mcp-options")["items"]
    assert all(set(item) == {"id", "title", "kind"} for item in options)
    assert chosen in {item["id"] for item in options} and peer_page not in str(options)
    assert chosen not in str(post(peer, "mcp-options"))
    reader = Remote(app, owner, {"rights": ["read"], "pages": [chosen]})
    # One external app may be used by several accounts. The same client ID
    # must not select a common workspace or authorize another person's token.
    other = Remote(app, peer, {"rights": ["read", "search"], "pages": [peer_page]}, reader.client)
    init = reader.request("initialize", {"protocolVersion": "2025-11-25"})
    assert init["result"]["protocolVersion"] == "2025-11-25"
    reader.request("notifications/initialized", status=202, notification=True)
    assert "search_notes" not in reader.names() and "search_notes" in other.names()
    assert {"append_markdown", "trash_page", "upload_attachment"}.isdisjoint(reader.names())
    assert (
        reader.request(
            "tools/call", {"name": "append_markdown", "arguments": {"page_id": chosen, "markdown": "NO"}}
        )["error"]["code"]
        == -32602
    )
    assert "Scoped fixture text" in str(reader.tool("get_page", page_id=chosen))
    assert hidden not in str(reader.tool("list_pages"))
    assert reader.tool("get_page", failed=True, page_id=hidden)["status"] == 404
    assert other.tool("get_page", failed=True, page_id=chosen)["status"] == 404
    assert "NO" not in str(post(owner, "sync")["doc"]["pages"][chosen])
    key = post(owner, "mcp-connections")["connections"][0]["id"]
    post(peer, "mcp-disconnect", status=404, id=key)
    post(owner, "mcp-restrict", status=403, id=key, grant={"rights": ["read"], "pages": [hidden]})
    assert reader.tool("workspace_info")["page_count"] == 1
    post(owner, "mcp-disconnect", id=key)
    assert reader.request("tools/list", status=401)["error"] == "invalid_token"
    refresh(reader.http, reader.client, reader.refresh, status=400)
    assert other.tool("workspace_info")["page_count"] == 1


def test_authorize_restrict_and_undo_via_browser_only(server):
    app, owner, _ = server
    chosen, _ = pages(owner)
    grant = {"rights": ["read", "update"], "pages": [chosen], "approval": "ask"}
    client = Remote(app, owner, grant)

    def append():
        return client.tool("append_markdown", page_id=chosen, markdown="Pending edit")

    def content():
        return str(post(owner, "sync")["doc"]["pages"][chosen])

    change = append()
    key = change["approvalId"]
    assert change["pending"] and "Pending edit" not in content()
    activity = post(owner, "mcp-connections")
    assert any(x["id"] == key and x["status"] == "pending" for x in activity["activity"])
    assert client.token not in str(activity) and client.refresh not in str(activity)
    # An OAuth access token alone cannot authorize its own website approval.
    denied = client.http.post(
        "/api/team",
        json={"action": "mcp-review", "id": key, "decision": "approve"},
        headers={"Authorization": "Bearer " + client.token, "X-Boundless": "1"},
    )
    assert denied.status_code in (401, 403)
    assert "Pending edit" not in content()
    assert post(owner, "mcp-review", id=key, decision="approve")["status"] == "applied"
    assert "Pending edit" in content()
    assert post(owner, "mcp-review", id=key, decision="undo")["status"] == "undone"
    assert "Pending edit" not in content()
    second = append()
    connection = activity["connections"][0]["id"]
    post(owner, "mcp-restrict", id=connection, grant={**grant, "rights": ["read"]})
    assert "append_markdown" not in client.names()
    expired = next(
        item for item in post(owner, "mcp-connections")["activity"] if item["id"] == second["approvalId"]
    )
    assert expired["status"] == "expired" and not expired["details"]
    post(owner, "mcp-review", status=403, id=second["approvalId"], decision="approve")
    post(owner, "mcp-review", id=second["approvalId"], decision="reject")
    assert "Pending edit" not in content()


def test_upload_and_attach_are_bound_to_granted_page_and_connection(server):
    app, browser, _ = server
    chosen, hidden = pages(browser)
    grant = {"rights": ["read", "upload"], "pages": [chosen], "approval": "ask"}
    first = Remote(app, browser, grant)
    second = Remote(app, browser, grant, first.client)
    assert {"upload_attachment", "attach_asset"} <= first.names()
    body = b"Boundless disposable test"
    file = {"base64": base64.b64encode(body).decode(), "mime": "text/plain"}
    assert first.tool("upload_attachment", failed=True, page_id=hidden, **file)["status"] == 403
    assert (
        first.tool("upload_attachment", failed=True, page_id=chosen, base64="%%%", mime="text/plain")[
            "status"
        ]
        == 422
    )
    asset = first.tool("upload_attachment", page_id=chosen, **file)
    assert asset["size"] == len(body)
    attachment = {"page_id": chosen, "asset_id": asset["asset_id"], "filename": "example.txt"}
    # Knowing the pending upload's id doesn't grant another connection access.
    assert second.tool("attach_asset", failed=True, **attachment)["status"] == 404
    queued = first.tool("attach_asset", **attachment)
    assert queued["pending"] and "example.txt" not in str(post(browser, "sync")["doc"])
    post(browser, "mcp-review", id=queued["approvalId"], decision="approve")
    doc = post(browser, "sync")["doc"]
    assert "example.txt" in str(doc["pages"][chosen]) and "example.txt" not in str(doc["pages"][hidden])
    assert browser.get("/api/assets/" + asset["asset_id"]).content == body
    post(browser, "mcp-review", id=queued["approvalId"], decision="undo")
    assert "example.txt" not in str(post(browser, "sync")["doc"])
