"""Run the complete application against disposable sample notes on loopback only."""

import argparse
import json
import os
import signal
import subprocess
import sys
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
import uvicorn

from team.access import Scope, account, credentials, invite, register
from team.core import Site, dump, event
from team.http import app_for
from team.workspace import save_record


def sample(site, guided=False, benchmark=False):
    with site.db(True) as db:
        pw = credentials("boundless-sample")
        user = register(db, {"username": "sample", "name": "林夏"}, pw, setup=True)
        s = Scope(db, account(db, user))
        key = invite(db, s.u, dict(kind="member"), s)["code"]
        peer = register(db, {"username": "chen", "name": "陈晨", "invite": key}, pw)
        script = "import {exampleWorkspace} from './public/seed.js';console.log(JSON.stringify(exampleWorkspace()))"
        doc = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", script], cwd=root))
        if benchmark:
            from notebook_api import make_page

            while len(doc["pages"]) < 1000:
                extra = make_page("示例 " + str(len(doc["pages"])), "jot", markdown="仅用于本机测量。" * 60)
                doc["pages"][extra["id"]] = extra
        rev = event(db, user, "示例工作区")
        for kind in ("pages", "dbs"):
            for key, p in doc[kind].items():
                save_record(db, kind, key, p, rev, user)
        db.execute(
            "UPDATE users SET prefs=? WHERE id=?",
            (dump(dict(home="library", favorites=doc["favorites"])), user),
        )
        if guided:
            from team.access import sharing
            from team.providers import prefs

            assert site.lab and site.mock
            active = account(db, user)
            sharing(site, Scope(db, active), "grant", dict(page="jot", target=peer, role=4))
            for actor in [active, account(db, peer)]:
                defaults = {kind: {"model": "quill-plus"} for kind in ("chat", "writing", "agent")}
                defaults["audio"] = {"model": "quill-audio"}
                prefs(
                    site,
                    db,
                    actor,
                    "provider",
                    dict(
                        name="示例写作组",
                        base="https://studio.example/v1",
                        secret="demo-writing",
                        models=["quill", "quill-plus", "quill-audio", "gpt-6.3-astra"],
                        defaults=defaults,
                    ),
                )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=29665)
    parser.add_argument(
        "--guided", action="store_true", help="Preconfigure the fake provider and share one sample page"
    )
    parser.add_argument(
        "--measure", action="store_true", help="Load 1000 pages and show observed frame timings"
    )
    parser.add_argument("--rust", default=os.environ.get("BOUNDLESS_TEAM_BIN"), help="Native binary")
    args = parser.parse_args()
    if args.rust and args.measure:
        parser.error("--measure injects an ASGI-only development route")
    (root / ".local/team-dev").mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="demo-", dir=root / ".local/team-dev") as tmp:
        site = Site(Path(tmp), origin="http://127.0.0.1:" + str(args.port), lab=True)
        from lab.fake_provider import Fake

        site.mock = Fake(step_delay=0.48)
        sample(site, args.guided, args.measure)
        if args.rust:
            from lab.team_process import running

            def finish(*_):
                raise SystemExit(0)

            signal.signal(signal.SIGTERM, finish)
            signal.signal(signal.SIGINT, finish)
            with running(tmp, args.port, binary=args.rust, mock=True) as process:
                print("Boundless Rust QA ready on 127.0.0.1:" + str(args.port), flush=True)
                raise SystemExit(process.wait())
        app = app_for(site)
        if args.measure:
            from starlette.responses import FileResponse
            from starlette.routing import Route

            import team.http as routes

            routes.ENTRY = routes.ENTRY.replace(
                "</body>", '<script type="module" src="/lab/paint.js"></script></body>'
            )

            async def measure(r):
                return FileResponse(root / "lab/paint.js")

            app.routes.append(Route("/lab/paint.js", measure))
        print("Boundless QA ready on 127.0.0.1:" + str(args.port), flush=True)
        uvicorn.run(
            app,
            host="127.0.0.1",
            port=args.port,
            access_log=False,
            proxy_headers=False,
            log_level="warning",
            ws_max_size=4096,
        )


if __name__ == "__main__":
    main()
