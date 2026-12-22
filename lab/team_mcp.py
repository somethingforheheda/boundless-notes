"""Exercise the real stdio bridge against an empty, disposable loopback server."""

import json
import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]


def invoke(port, token, operations, *, expect_error=False):
    messages = [
        dict(
            jsonrpc="2.0",
            method="initialize",
            id=0,
            params=dict(protocolVersion="2025-11-25", capabilities={}),
        ),
        dict(jsonrpc="2.0", method="notifications/initialized"),
        dict(jsonrpc="2.0", method="tools/list", id=1),
    ]
    for i, (name, args) in enumerate(operations, 2):
        messages.append(
            dict(jsonrpc="2.0", method="tools/call", id=i, params=dict(name=name, arguments=args))
        )
    env = dict(os.environ, BOUNDLESS_TEAM_PORT=str(port), BOUNDLESS_TEAM_TOKEN=token)
    result = subprocess.run(
        [sys.executable, "-B", "boundless.py", "--port", str(port), "mcp"],
        cwd=ROOT,
        env=env,
        input="\n".join(json.dumps(x) for x in messages) + "\n",
        capture_output=True,
        text=True,
        timeout=12,
    )
    assert token not in result.stdout + result.stderr
    if expect_error:
        assert result.returncode and not result.stdout
        return
    assert result.returncode == 0
    return [json.loads(x)["result"] for x in result.stdout.splitlines()]


def test(folder):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    origin = f"http://127.0.0.1:{port}"

    def post(c, action, **kw):
        r = c.post("/api/team", json=dict(action=action, **kw))
        r.raise_for_status()
        return r.json()

    def client():
        return httpx.Client(
            trust_env=False, base_url=origin, headers={"Origin": origin, "X-Boundless": "1"}
        )

    with (
        subprocess.Popen(
            [sys.executable, "-B", "-m", "team", "--port", str(port), "--data", folder],
            cwd=ROOT,
            env={k: v for k, v in os.environ.items() if not k.startswith("BOUNDLESS_")},
            stdout=subprocess.DEVNULL,
        ) as proc,
        client() as owner,
        client() as member,
    ):
        try:
            for _ in range(120):
                if proc.poll() is not None:
                    raise RuntimeError("temporary service failed to start")
                try:
                    if owner.get("/mode.json").json().get("team"):
                        break
                except httpx.ConnectError:
                    time.sleep(0.04)
            else:
                raise RuntimeError("temporary service timed out")
            post(owner, "setup", username="test", password="temporary-sample")
            secret = post(owner, "sync")["doc"]["home"]
            invite = post(owner, "invite", kind="member")["code"]
            post(member, "join", username="mcp", password="temporary-sample", invite=invite)
            r = post(member, "api-create", name="reader")["token"]
            w = post(member, "api-create", name="writer", write=True)["token"]
            reader = invoke(port, r, [("list_pages", {}), ("get_page", dict(page_id=secret))])
            assert "create_page" not in {tool["name"] for tool in reader[1]["tools"]}
            assert secret not in str(reader[2]) and reader[3]["isError"]
            calls = [("create_page", dict(title="MCP 记录", request_id="test-integration"))] * 2
            written = invoke(port, w, calls)
            assert not written[2]["isError"] and not written[3]["isError"]
            obj = json.loads(written[2]["content"][0]["text"])
            assert json.loads(written[3]["content"][0]["text"]) == obj | {"replayed": True}
            key = obj["id"]
            result = invoke(
                port,
                w,
                [("append_markdown", dict(page_id=key, markdown="已同步", if_revision=obj["revision"]))],
            )
            assert not result[-1]["isError"]
            current = post(member, "sync")
            assert (
                len(current["doc"]["pages"]) == 2
                and "已同步" in str(current["doc"]["pages"][key])
                and key not in post(owner, "sync")["doc"]["pages"]
            )
            post(
                member,
                "api-delete",
                id=next(k["id"] for k in post(member, "api-list")["keys"] if k["scope"]),
            )
            invoke(port, w, [], expect_error=True)
            print(
                "MCP stdio OK · isolation, read-only discovery, idempotent insert, revision-checked update, revocation"
            )
        finally:
            proc.terminate()
            proc.wait(timeout=8)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="team-mcp-") as temp:
        test(temp)
