"""Disposable loopback process for wire, browser and load tests."""

from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
from contextlib import contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


@contextmanager
def running(folder, port, *, binary=None, mock=False):
    """Start either backend as a separate process so the load driver has its own GIL."""
    data = Path(folder).resolve()
    args = ["--data", str(data), "--port", str(port)]
    env = dict(os.environ)
    for key in ("BOUNDLESS_AI_URL", "BOUNDLESS_VAULT_KEY", "BOUNDLESS_REMOTE_MCP"):
        env.pop(key, None)
    if binary:
        cmd = [str(Path(binary).resolve()), "--root", str(ROOT), *args, "--lab"]
        if mock:
            cmd.extend(["--ai-python", sys.executable])
    else:
        if mock:
            raise ValueError("Use lab/qa_team.py for the ASGI fake model")
        cmd = [sys.executable, "-B", "-m", "team", *args]
    proc = subprocess.Popen(cmd, cwd=ROOT, env=env, stdout=subprocess.DEVNULL)
    try:
        deadline = time.monotonic() + 20
        while proc.poll() is None:
            try:
                socket.create_connection(("127.0.0.1", int(port)), timeout=0.2).close()
                break
            except OSError:
                if time.monotonic() > deadline:
                    raise TimeoutError("Team startup timed out")
                time.sleep(0.02)
        else:
            raise RuntimeError(f"Team process exited early ({proc.returncode})")
        yield proc
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=18)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
                raise
