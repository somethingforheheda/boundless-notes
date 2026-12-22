"""Run a loopback-only team service. Optionally check a dedicated TLS proxy origin."""

import argparse
import os
import re
from pathlib import Path
from urllib.parse import urlsplit

import uvicorn

from .core import Site
from .http import app_for


def served_origin(value):
    match = re.fullmatch(r"https://([a-zA-Z0-9.-]+)(?::[0-9]{1,5})?/?", value)
    if not match:
        raise argparse.ArgumentTypeError("请填写独立站点的 HTTPS 地址，不包含路径或参数")
    if any(
        not re.fullmatch(r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?", label)
        for label in match[1].split(".")
    ):
        raise argparse.ArgumentTypeError("无效的站点名称")
    parsed = urlsplit(value)
    try:
        port = parsed.port
    except ValueError:
        raise argparse.ArgumentTypeError("站点端口无效") from None
    if port == 0:
        raise argparse.ArgumentTypeError("站点端口无效")
    return "https://" + parsed.hostname + (":" + str(port) if port and port != 443 else "")


def main():
    parser = argparse.ArgumentParser(description="Boundless Team · local service")
    parser.add_argument("--data", type=Path, default=Path(".team-data"))
    parser.add_argument("--port", type=int, default=29664)
    parser.add_argument(
        "--origin", type=served_origin, help="Dedicated HTTPS origin behind a local TLS reverse proxy"
    )
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("本地端口无效")
    local = f"http://127.0.0.1:{args.port}"
    site = Site(args.data, origin=args.origin or local, master_key=os.environ.get("BOUNDLESS_VAULT_KEY"))
    if args.origin:
        from .access import eligible

        with site.db() as db:
            if eligible(db) or db.execute("SELECT 1 FROM meta WHERE k='claim'").fetchone():
                parser.error("请先通过本机服务完成所有者设置或旧数据认领，再指定 --origin")
        site.cli_host = "127.0.0.1:" + str(args.port)
    print("Boundless Team · " + site.origin, flush=True)
    uvicorn.run(
        app_for(site),
        host="127.0.0.1",
        port=args.port,
        access_log=False,
        ws_max_size=4096,
        proxy_headers=False,
        log_level="warning",
    )


if __name__ == "__main__":
    main()
