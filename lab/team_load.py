"""Loopback integration benchmark. Runs an isolated, disposable Python or Rust service.
Usage: python lab/team_load.py --clients 10 --pages 1000 --rounds 12
"""

import argparse
import asyncio
import copy
import json
import math
import socket
import sys
import tempfile
import os
import time
from contextlib import AsyncExitStack
from pathlib import Path

import httpx

from websockets.asyncio.client import connect

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
from notebook_api import make_block, make_page
from team.access import issue
from team.core import Site, event, now, uid
from team.http import cookie
from lab.team_process import running
from team.workspace import save_record


def populate(site, n, pages):
    with site.db(True) as db:
        ids = [uid() for _ in range(n)]
        sessions = []
        for i, user in enumerate(ids):
            db.execute(
                "INSERT INTO users(id,username,name,kind,created) VALUES(?,?,?,?,?)",
                (user, "test" + str(i), "样例" + str(i), "member" if i else "owner", now()),
            )
            sessions.append(issue(db, user, "local integration")[0])
        rev = event(db, ids[0], "样例数据")
        page = make_page("共同编辑")
        page["blocks"] = [make_block("text", str(i)) for i in range(n)]
        save_record(db, "pages", page["id"], page, rev, ids[0])
        db.execute("INSERT INTO acl VALUES(?,?,?)", (page["id"], "members", 4))
        for i in range(pages - 1):
            p = make_page("样本" + str(i), page["id"], markdown="演示笔记 " + str(i) + "。" * 130)
            save_record(db, "pages", p["id"], p, rev, ids[0])
        return ids, sessions, page["id"]


def summary(t):
    values = sorted(t)
    time_for = lambda q: round(values[max(0, math.ceil(q * len(t)) - 1)] * 1000, 1)
    return dict(count=len(t), p50=time_for(0.5), p95=time_for(0.95), max=time_for(1))


async def run(site, n, page_count, rounds, binary):
    ids, tokens, pid = populate(site, n, page_count)
    port = site.origin.rsplit(":", 1)[1]
    clients = []
    channels = []
    ack = []
    distribution = []
    sizes = []

    async def post(i, **data):
        resp = await clients[i].post("/api/team", json=data)
        assert resp.is_success, (resp.status_code, resp.text[:150])
        return resp.json(), len(resp.content)

    with running(site.root, port, binary=binary) as process:
        async with AsyncExitStack() as stack:
            for user, token in zip(ids, tokens):
                key = cookie(site, "")
                http = httpx.AsyncClient(
                    base_url=site.origin,
                    headers={"Origin": site.origin, "X-Boundless": "1", "X-Actor": user},
                    cookies={key: token},
                    trust_env=False,
                    timeout=30,
                )
                clients.append(await stack.enter_async_context(http))
                ws = await stack.enter_async_context(
                    connect(
                        site.origin.replace("http:", "ws:") + "/live",
                        origin=site.origin,
                        additional_headers={"Cookie": key + "=" + token},
                        proxy=None,
                    )
                )
                channels.append(ws)
                await ws.send(json.dumps(dict(user=user, page=pid)))
            started = time.perf_counter()
            first = await clients[0].post("/api/team", json={"action": "sync"})
            first.raise_for_status()
            initial_ms = round((time.perf_counter() - started)*1000, 2)
            if binary:
                assert first.headers["x-boundless-engine"] == "rust"
            state, size = first.json(), len(first.content)
            assert len(state["doc"]["pages"]) == page_count
            for j in range(rounds):
                begin = time.perf_counter()

                async def send(i):
                    page = copy.deepcopy(state["doc"]["pages"][pid])
                    page["blocks"][i]["html"] += "测" + str(j)
                    result, _ = await post(
                        i,
                        action="commit",
                        request=uid(),
                        label="协作测试",
                        since=state["rev"],
                        access=state["access"],
                        versions={"pages": {pid: state["versions"]["pages"][pid]}},
                        delta={"pages": {pid: page}},
                    )
                    ack.append(time.perf_counter() - begin)
                    return result["commit"]

                async def confirm(i):
                    rev = state["rev"]
                    while rev < state["rev"] + n:
                        data = json.loads(await asyncio.wait_for(channels[i].recv(), 10))
                        if "sync" not in data["events"]:
                            continue
                        res, received = await post(i, action="sync", since=rev, access=state["access"])
                        assert not res["full"] and len(res["doc"]["pages"]) <= 1
                        sizes.append(received)
                        rev = res["rev"]
                    distribution.append(time.perf_counter() - begin)
                    assert all(
                        b["html"].endswith("测" + str(j)) for b in res["doc"]["pages"][pid]["blocks"]
                    )
                    return res

                result = await asyncio.gather(*[send(i) for i in range(n)], *[confirm(i) for i in range(n)])
                assert len(set(result[:n])) == n
                state = result[-1]
                if j == 0:
                    print("first round", summary(ack), summary(distribution), flush=True)
            peak = None
            stats = Path(f"/proc/{process.pid}/status")
            if stats.is_file():
                for line in stats.read_text().splitlines():
                    if line.startswith("VmHWM:"):
                        peak = int(line.split()[1])
            print(
                json.dumps(
                    dict(
                        backend="rust" if binary else "python",
                        initial_sync_ms=initial_ms,
                        server_peak_rss_kib=peak,
                        clients=n,
                        pages=page_count,
                        concurrent_writes=n * rounds,
                        initial_bytes=size,
                        maximum_delta_bytes=max(sizes),
                        ack_ms=summary(ack),
                        all_writes_visible_ms=summary(distribution),
                    ),
                    indent=2,
                ),
                flush=True,
            )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--clients", type=int, default=10)
    ap.add_argument("--pages", type=int, default=1000)
    ap.add_argument("--rounds", type=int, default=12)
    ap.add_argument("--rust", default=os.environ.get("BOUNDLESS_TEAM_BIN"), help="Native binary")
    args = ap.parse_args()
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    with tempfile.TemporaryDirectory(prefix="team-load-") as folder:
        site = Site(Path(folder), origin="http://127.0.0.1:" + str(port), lab=True)
        asyncio.run(run(site, args.clients, args.pages, args.rounds, args.rust))


if __name__ == "__main__":
    main()
