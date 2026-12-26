"""Private AI runtime for the native server. No TCP listener or general API."""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import json
import os
import socket
import stat
import sys
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlsplit

import uvicorn

from .core import Problem, Site, dump, need
from .http import app_for


class Presence:
    """Resolve active block conflicts at write time, never from a request header."""

    def __init__(self, site, events):
        self.site = site
        self.events = events

    def exchange(self, operation):
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as channel:
            channel.settimeout(2)
            channel.connect(str(self.events))
            channel.sendall((dump({"op": operation, "ws": self.site.workspace_id}) + "\n").encode())
            with channel.makefile("rb") as f:
                reply = f.readline(256 * 1024)
                if not reply.endswith(b"\n"):
                    raise ValueError("Incomplete collaboration state")
                return json.loads(reply)

    @property
    def peers(self):
        try:
            entries = self.exchange("peers")
            if not isinstance(entries, list):
                raise TypeError("Missing collaboration state")
            return {
                n: {
                    "u": SimpleNamespace(id=row["user"]),
                    "page": row["page"],
                    "pos": row["pos"],
                    "editing_row": row["editing_row"],
                }
                for n, row in enumerate(entries)
            }
        except (OSError, ValueError, KeyError, TypeError):
            raise Problem("暂时无法确认协作状态，请稍后再试", 503) from None

    def broadcast(self, event="sync"):
        # Loss of a notification cannot roll back a committed write. The web
        # client also checks revisions after reconnecting.
        if event in {"sync", "discussion"}:
            with contextlib.suppress(OSError, ValueError):
                self.exchange(event)


def worker_app(site, events, *, mock=False):
    if mock:
        need(site.lab and not site.secure)
        from lab.fake_provider import Fake

        site.mock = Fake(step_delay=0.015)
    app = app_for(site, live_factory=lambda ws: Presence(ws, events), ai_only=True)
    # The original implementation caches workspace handles. Revalidate the
    # registry for every child request because the Rust process owns deletion.
    resolve = site.manager.resolve

    def active(wid):
        with site.db() as db:
            need(db.execute("SELECT id FROM workspaces WHERE id=?", (wid,)).fetchone(), "工作空间不存在", 404)
        return resolve(wid)

    site.manager.resolve = active
    return app


async def serve(args):
    directory = args.socket.parent
    mode = directory.stat()
    if (
        args.events.parent != directory
        or directory.is_symlink()
        or mode.st_uid != os.geteuid()
        or stat.S_IMODE(mode.st_mode) != 0o700
        or not stat.S_ISSOCK(args.events.lstat().st_mode)
    ):
        raise RuntimeError("Expected a private supervisor directory")
    if not (args.data / "team.sqlite3").is_file():
        raise RuntimeError("Expected an initialized team workspace")
    if args.mock and urlsplit(args.origin).hostname not in ("testserver", "127.0.0.1"):
        raise RuntimeError("Sample provider is local only")
    site = Site(
        args.data, origin=args.origin, lab=args.mock, master_key=os.environ.get("BOUNDLESS_VAULT_KEY")
    )
    app = worker_app(site, args.events, mock=args.mock)
    cfg = uvicorn.Config(
        app,
        access_log=False,
        proxy_headers=False,
        server_header=False,
        log_level="warning",
        ws="none",
        timeout_graceful_shutdown=12,
        timeout_keep_alive=3,
        limit_concurrency=24,
    )
    server = uvicorn.Server(cfg)
    control = asyncio.Event()
    loop = asyncio.get_running_loop()
    loop.add_reader(sys.stdin.fileno(), control.set)
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
            sock.bind(str(args.socket))
            os.chmod(args.socket, 0o600)
            sock.listen(32)
            sock.setblocking(False)
            task = asyncio.create_task(server.serve(sockets=[sock]))
            eof = asyncio.create_task(control.wait())
            await asyncio.wait({task, eof}, return_when=asyncio.FIRST_COMPLETED)
            loop.remove_reader(sys.stdin.fileno())
            server.should_exit = True
            eof.cancel()
            await task
    finally:
        loop.remove_reader(sys.stdin.fileno())
        args.socket.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin", required=True)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--socket", type=Path, required=True)
    parser.add_argument("--events", type=Path, required=True)
    parser.add_argument("--mock", action="store_true")
    asyncio.run(serve(parser.parse_args()))


if __name__ == "__main__":
    main()
