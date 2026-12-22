"""Exercise real agent loops against identical scripted responses. No model/network credentials."""

import asyncio
import json
import os
import statistics
import subprocess
import threading
import time
from contextvars import ContextVar
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib.metadata import version
from pathlib import Path

BASE = Path(__file__).resolve().parent
for k in list(os.environ):
    if k.startswith(("OPENAI_", "LANGCHAIN_", "LANGSMITH_", "LOGFIRE_", "ANTHROPIC_")):
        del os.environ[k]
os.environ.update(
    PYDANTIC_AI_NO_BANNER="1",
    PYDANTIC_AI_NO_VERSION_CHECK="1",
    OPENAI_AGENTS_DISABLE_TRACING="1",
    LANGSMITH_TRACING="false",
    LOGFIRE_SEND_TO_LOGFIRE="false",
    NO_PROXY="127.0.0.1,localhost",
)


class Mock(BaseHTTPRequestHandler):
    requests = []

    def log_message(self, *a):
        pass

    def do_POST(self):
        assert self.path == "/v1/chat/completions"
        assert self.headers["Authorization"] == "Bearer not-a-key"
        req = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        assert req["tools"][0]["function"]["name"] == "lookup"
        msgs = req["messages"]
        task = next(m["content"] for m in msgs if m["role"] == "user")
        if isinstance(task, list):
            task = task[0]["text"]
        tool = [m for m in msgs if m["role"] == "tool"]
        Mock.requests.append(task)
        last = str(tool[-1]["content"]) if tool else ""
        if (
            task == "loop"
            or not tool
            or (task == "invalid" and len(tool) == 1 and "page-data-42" not in last)
        ):
            args = (
                {}
                if task == "invalid" and not tool
                else dict(page={"denied": "secret", "cancel": "waiting"}.get(task, "a"))
            )
            call = dict(
                id="call_" + str(len(tool)),
                type="function",
                function=dict(name="lookup", arguments=json.dumps(args)),
            )
            message = dict(role="assistant", tool_calls=[call], content=None)
            reason = "tool_calls"
        else:
            expected = {"scope-a": "private-note-a", "scope-b": "private-note-b", "denied": "DENIED"}.get(
                task, "page-data-42"
            )
            text = (
                "ok"
                if expected in last
                and not (
                    task.startswith("scope-")
                    and ("private-note-b" if task == "scope-a" else "private-note-a") in last
                )
                else "wrong"
            )
            message = dict(role="assistant", content=text)
            reason = "stop"
        answer = dict(
            id="chatcmpl-test",
            object="chat.completion",
            created=12345678,
            model="boundless-test",
            choices=[dict(index=0, finish_reason=reason, message=message)],
            usage=dict(prompt_tokens=12, completion_tokens=3, total_tokens=15),
        )
        raw = json.dumps(answer).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


async def bench(url):
    from agents import Agent as OpenAgent
    from agents import (
        OpenAIChatCompletionsModel,
        Runner,
        function_tool,
        set_tracing_disabled,
    )
    from langchain.agents import create_agent
    from langchain_openai import ChatOpenAI
    from openai import AsyncOpenAI
    from pydantic_ai import Agent
    from pydantic_ai.models.openai import OpenAIChatModel
    from pydantic_ai.providers.openai import OpenAIProvider
    from pydantic_ai.usage import UsageLimits

    set_tracing_disabled(True)
    client = AsyncOpenAI(base_url=url, api_key="not-a-key", max_retries=0, timeout=5)
    reads = []
    active = ContextVar("active", default=None)
    entered = asyncio.Event()
    stopped = asyncio.Event()

    async def lookup(page: str) -> str:
        """Return a note inside the current scope."""
        reads.append(page)
        if page == "waiting":
            entered.set()
            try:
                await asyncio.sleep(4)
            finally:
                stopped.set()
        if active.get():
            await asyncio.sleep(0.015)
            return "private-note-" + active.get()
        return "page-data-42" if page == "a" else "DENIED"

    model = "boundless-test"
    pyd = Agent(
        OpenAIChatModel(model, provider=OpenAIProvider(openai_client=client)), tools=[lookup], retries=1
    )
    oa = OpenAgent(
        name="bench", model=OpenAIChatCompletionsModel(model, client), tools=[function_tool(lookup)]
    )
    graph = create_agent(
        ChatOpenAI(
            model=model,
            base_url=url,
            api_key="not-a-key",
            max_retries=0,
            timeout=5,
            use_responses_api=False,
        ),
        tools=[lookup],
    )

    async def p(task):
        return (await pyd.run(task, usage_limits=UsageLimits(request_limit=4))).output

    async def o(task):
        return (await Runner.run(oa, task, max_turns=4)).final_output

    async def g(task):
        r = await graph.ainvoke({"messages": [{"role": "user", "content": task}]}, {"recursion_limit": 8})
        return r["messages"][-1].content

    def report(name, rows):
        assert len(rows) == 15
        for row in rows:
            task = row["task"]
            assert row["reads"] == (
                ["a"] * 4 if task == "loop" else ["secret" if task == "denied" else "a"]
            ), row
            if task != "loop":
                assert row.get("output") == "ok", row
        samples = rows[4:]
        print(name, flush=True)
        for row in rows[:4]:
            print(" ", row["task"], row.get("output") or row.get("error", "stop"), row["reads"], flush=True)
        if not all(r.get("output") == "ok" for r in samples):
            print("failed warm benchmark")
        else:
            print("  p50 ms", round(statistics.median(r["elapsed"] for r in samples), 2))

    for name, fn in [("pydantic-ai-slim", p), ("openai-agents", o), ("langgraph", g)]:
        rows = []
        for task in ["normal", "denied", "invalid", "loop"] + ["normal"] * 11:
            reads.clear()
            start = time.perf_counter()
            try:
                row = {"output": await asyncio.wait_for(fn(task), 6)}
            except Exception as e:
                row = {"error": type(e).__name__}
                if task != "loop" and len(rows) < 4:
                    print(str(e)[:210])
            rows.append(
                dict(task=task, elapsed=(time.perf_counter() - start) * 1000, reads=reads[:], **row)
            )
        report(name + " " + version(name), rows)

        async def scoped(user):
            active.set(user)
            return await fn("scope-" + user)

        concurrent = await asyncio.wait_for(asyncio.gather(*(scoped(user) for user in "abab")), 5)
        assert concurrent == ["ok"] * 4, concurrent
        start = Mock.requests.count("cancel")
        entered.clear()
        stopped.clear()
        running = asyncio.create_task(fn("cancel"))
        await asyncio.wait_for(entered.wait(), 3)
        running.cancel()
        try:
            await asyncio.wait_for(running, 2)
        except asyncio.CancelledError:
            pass
        else:
            raise AssertionError("did not cancel")
        await asyncio.wait_for(stopped.wait(), 1)
        assert Mock.requests.count("cancel") == start + 1
        print("  four concurrent scopes + cancellation OK", flush=True)
    await client.close()
    start = Mock.requests.count("cancel")
    proc = subprocess.run(
        ["node", str(BASE / "vercel.mjs"), url], capture_output=True, text=True, timeout=25
    )
    assert proc.returncode == 0, proc.stderr[-600:]
    rows = [json.loads(line) for line in proc.stdout.splitlines()]
    checks = rows.pop()
    report("Vercel AI SDK " + json.loads((BASE / "package.json").read_text())["dependencies"]["ai"], rows)
    assert (
        checks == {"concurrent": ["ok"] * 4, "aborted": True, "stopped": True}
        and Mock.requests.count("cancel") == start + 1
    ), checks
    print("  four concurrent scopes + cancellation OK", flush=True)


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Mock) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            asyncio.run(bench(f"http://127.0.0.1:{server.server_port}/v1"))
        finally:
            server.shutdown()
