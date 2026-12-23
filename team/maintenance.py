"""Offline conversion and verified backups. No command writes to the input directory."""

from __future__ import annotations

import argparse
import contextlib
import gzip
import json
import os
import sqlite3
import tempfile
import zlib
from pathlib import Path

from cryptography.fernet import Fernet

import media_store

from .access import Scope, account
from .core import Problem, Site, dump, ident, load, need, now, uid
from .schema import cell, validate, validate_db, validate_page
from .workspace import assets, snapshot


@contextlib.contextmanager
def source(path):
    need(path.is_file() and not path.is_symlink(), "找不到有效的源数据库", 422)
    with contextlib.closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("PRAGMA query_only=ON")
        db.execute("BEGIN")
        need(db.execute("PRAGMA integrity_check").fetchall() == [("ok",)], "源数据库未通过完整性检查", 422)
        yield db


@contextlib.contextmanager
def staging(src, out):
    need(src.is_dir() and not src.is_symlink(), "请选择原数据目录", 422)
    need(
        not out.exists()
        and not out.is_symlink()
        and out.parent.is_dir()
        and not out.resolve().is_relative_to(src.resolve()),
        "目标需为原目录外的新路径",
        422,
    )
    with tempfile.TemporaryDirectory(dir=out.parent, prefix=".boundless-") as temp:
        dst = Path(temp) / "workspace"
        dst.mkdir(mode=0o700)
        yield dst
        need(not out.exists() and not out.is_symlink(), "目标已存在，请指定新目录", 409)
        os.rename(dst, out)
        media_store.sync_dir(out.parent)


def old_verifier(src, access):
    path = access if access is not None else src / "web-access.sqlite3"
    if access is None and not path.exists():
        return None
    with source(path) as db:
        row = db.execute("SELECT salt,verifier,scheme FROM owner WHERE id=1").fetchone()
        if row:
            need(row[2] in ("scrypt-17", "pbkdf2-sha256-600000"), "旧密码验证器不兼容", 422)
        return row


def validate_document(doc):
    validate(doc)
    need(
        doc.get("schema") == 1 and isinstance(doc.get("pages"), dict) and isinstance(doc.get("dbs"), dict),
        "工作区格式无效",
        422,
    )
    pages, dbs = doc["pages"], doc["dbs"]
    for key, d in dbs.items():
        need(ident(key) and d.get("id") == key and d.get("page") in pages, "数据库缺少源页面", 422)
        validate_db(d)
        need(
            all(k in pages and pages[k].get("db") == key for k in d["order"] + d["templates"]),
            "数据库记录缺失",
            422,
        )
    for key, p in pages.items():
        need(ident(key) and p.get("id") == key, "页面标识无效", 422)
        validate_page(p)
        seen = set()
        current = key
        while current:
            need(current in pages and current not in seen and len(seen) < 128, "父页面缺失或循环引用", 422)
            seen.add(current)
            current = pages[current].get("parent")
        if p.get("db"):
            d = dbs.get(p["db"])
            need(d, "记录所属数据库缺失", 422)
            for col in d["columns"]:
                cell(col, p["props"].get(col["id"]))
    return dict(
        pages=len(pages),
        databases=len(dbs),
        records=sum(bool(p.get("db")) for p in pages.values()),
        blocks=sum(len(p["blocks"]) for p in pages.values()),
    )


def inspect(src, access=None):
    verifier = old_verifier(src, access)
    with source(src / "notebook.sqlite3") as old:
        heads = old.execute("SELECT COUNT(*),MAX(rev) FROM versions").fetchone()
        need(heads[0], "此目录没有可迁移的工作区版本", 422)
        legacy = bool(old.execute("SELECT 1 FROM sqlite_master WHERE name='chunks'").fetchone())
        total = 0
        keys = set()
        for key, size in old.execute("SELECT id,size FROM assets"):
            keys.add(key)
            total += size
            if not legacy:
                path = old.execute("SELECT path FROM assets WHERE id=?", (key,)).fetchone()[0]
                media_store.verify(media_store.location(src, key, path), key, size)
            else:
                import hashlib

                dig = hashlib.sha256()
                got = 0
                for i, (index, part) in enumerate(
                    old.execute("SELECT n,content FROM chunks WHERE id=? ORDER BY n", (key,))
                ):
                    need(index == i and part, "旧版附件分片缺失", 422)
                    dig.update(part)
                    got += len(part)
                need(got == size and dig.hexdigest() == key, "旧版附件校验失败", 422)
        stats = {}
        for rev, content in old.execute("SELECT rev,content FROM versions ORDER BY rev"):
            doc = load(gzip.decompress(content))
            need(set(assets(doc)) <= keys, "版本中有缺失附件", 422)
            if rev == heads[1]:
                stats = validate_document(doc)
        return stats | dict(
            revision=heads[1],
            versions=heads[0],
            files=len(keys),
            bytes=total,
            existing_password=bool(verifier),
        )


def migrate(src, out, access=None, allow_unclaimed=False):
    """Retain original gzip snapshots and project historical edits into per-page versions."""
    info = inspect(src, access)
    verifier = old_verifier(src, access)
    need(
        verifier or allow_unclaimed,
        "未找到旧密码验证器。请指定 --access 文件，或显式选择 --allow-unclaimed 在本机首次设置",
        422,
    )
    with staging(src, out) as dst:
        files = dst / "files"
        files.mkdir(mode=0o700)
        copied = media_store.snapshot(src / "notebook.sqlite3", files / "notebook.sqlite3", parts=True)
        need(
            (copied["files"], copied["versions"], copied["bytes"])
            == (info["files"], info["versions"], info["bytes"]),
            "复制期间原数据发生变化，请重试",
            409,
        )
        site = Site(dst, origin="http://127.0.0.1:29664")
        owner = uid()
        with source(site.store.path) as old, site.db(True) as db:
            db.execute(
                "INSERT INTO users(id,username,name,kind,salt,verifier,scheme,created) VALUES(?,?,?,'owner',?,?,?,?)",
                (owner, "!unclaimed", "原工作区所有者", *(verifier or (None, None, None)), now()),
            )
            db.executemany("INSERT INTO meta VALUES(?,?)", [("claim", owner), ("migrated", owner)])
            head = old.execute("SELECT rev,content FROM versions ORDER BY rev DESC LIMIT 1").fetchone()
            need(head and head[0] == info["revision"], "工作区在复制期间已修改", 409)
            latest = load(gzip.decompress(head[1]))
            validate_document(latest)
            db.execute("UPDATE meta SET v=? WHERE k='name'", (latest.get("name") or "无界笔记",))
            prefs = {"home": latest.get("home"), "favorites": latest.get("favorites", [])}
            db.execute("UPDATE users SET prefs=? WHERE id=?", (dump(prefs), owner))
            previous = {}
            revisions = {}
            for rev, stamp, label, content in old.execute(
                "SELECT rev,edited,label,content FROM versions ORDER BY rev"
            ):
                db.execute("INSERT INTO events VALUES(?,?,?,?)", (rev, owner, stamp, label))
                doc = load(gzip.decompress(content))
                for kind in ("pages", "dbs"):
                    for key, item in doc[kind].items():
                        if key not in latest[kind]:
                            continue
                        encoded = dump(item).encode()
                        identity = (kind, key)
                        if previous.get(identity) == encoded:
                            continue
                        db.execute(
                            "INSERT INTO versions VALUES(?,?,?,?)",
                            (kind, key, rev, zlib.compress(encoded, 3)),
                        )
                        if kind == "pages":
                            db.executemany(
                                "INSERT INTO version_refs VALUES(?,?,?)",
                                [(key, a, rev) for a in set(assets(item))],
                            )
                        previous[identity] = encoded
                        revisions[identity] = rev
            for idx, (pid, p) in enumerate(latest["pages"].items()):
                db.execute(
                    "INSERT INTO pages(id,parent,dbid,owner,trash,sort,rev,data) VALUES(?,?,?,?,?,?,?,?)",
                    (
                        pid,
                        p.get("parent"),
                        p.get("db"),
                        owner,
                        bool(p.get("trash")),
                        idx,
                        revisions["pages", pid],
                        dump(p),
                    ),
                )
                db.execute("INSERT INTO creators VALUES(?,?)", (pid, owner))
                db.executemany("INSERT INTO refs VALUES(?,?)", [(pid, a) for a in set(assets(p))])
                for c in p.get("comments", []):
                    if not isinstance(c, dict) or not isinstance(c.get("text"), str):
                        continue
                    when = c.get("time") or now()
                    db.execute(
                        "INSERT INTO discussion(id,pid,author,bid,quote,body,created,updated,resolved) VALUES(?,?,?,?,?,?,?,?,?)",
                        (
                            uid(),
                            pid,
                            owner,
                            c.get("block"),
                            c.get("quote", ""),
                            c["text"],
                            when,
                            when,
                            bool(c.get("resolved")),
                        ),
                    )
            for did, d in latest["dbs"].items():
                db.execute(
                    "INSERT INTO dbs VALUES(?,?,?,?)", (did, d["page"], revisions["dbs", did], dump(d))
                )
            for kind in ("pages", "dbs"):
                rows = {key: load(blob) for key, blob in db.execute("SELECT id,data FROM " + kind)}
                need(rows == latest[kind], "迁移后内容比对不一致", 409)
            view = snapshot(Scope(db, account(db, owner)))["doc"]
            need(
                list(view["pages"]) == list(latest["pages"]) and set(view["dbs"]) == set(latest["dbs"]),
                "迁移后页面顺序或数据库不一致",
                409,
            )
            need(db.execute("PRAGMA integrity_check").fetchall()[0][0] == "ok")
        with source(src / "notebook.sqlite3") as db:
            need(
                db.execute("SELECT MAX(rev) FROM versions").fetchone()[0] == info["revision"]
                and verifier == old_verifier(src, access),
                "迁移期间原数据发生变化，请重试",
                409,
            )
        if copied["partials"]:
            partials = files / "uploads"
            (partials / owner).mkdir(mode=0o700)
            for path in partials.glob("*.part"):
                path.rename(partials / owner / path.name)
        return info | dict(partials=copied["partials"], verified=True, claim_required=True)


def copy_site(src, out, *, restore=False, vault=None):
    """Produce an independent offline data copy, preserving the original vault separately."""
    with staging(src, out) as dst:
        with (
            source(src / "team.sqlite3") as old,
            contextlib.closing(sqlite3.connect(dst / "team.sqlite3")) as db,
        ):
            old.backup(db)
            need(db.execute("PRAGMA integrity_check").fetchall() == [("ok",)], "备份完整性检查失败", 422)
            # In-flight capabilities are not portable between instances.
            for name in (
                "sessions",
                "invites",
                "plans",
                "plan_chat",
                "ai_undo",
                "apikeys",
                "links",
                "receipts",
            ):
                db.execute("DELETE FROM " + name)
            for name in ("oauth_clients","oauth_codes","oauth_requests","oauth_tokens","mcp_grants","mcp_actions","mcp_uploads"):
                if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",(name,)).fetchone():
                    db.execute("DELETE FROM " + name)
            if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='agent_runs'").fetchone():
                db.execute(
                    """UPDATE agent_runs SET status='interrupted',done=?,plan=NULL
                       WHERE status IN ('pending','running')""",
                    (now(),),
                )
            for entry, data in db.execute("SELECT id,settings FROM agents").fetchall():
                cfg = load(data)
                cfg["enabled"] = False
                db.execute("UPDATE agents SET settings=? WHERE id=?", (dump(cfg), entry))
            db.execute(
                "UPDATE jobs SET status='failed',info='备份中未完成，恢复后需要手动重试' WHERE status IN ('queued','running')"
            )
            db.execute("UPDATE meta SET v=CAST(v AS INTEGER)+1 WHERE k='access'")
            db.commit()
            doc = dict(schema=1)
            for kind in ("pages", "dbs"):
                doc[kind] = {key: load(value) for key, value in db.execute("SELECT id,data FROM " + kind)}
            summary = validate_document(doc)
            media = set(assets(doc))
            for (value,) in db.execute("SELECT data FROM versions WHERE data IS NOT NULL"):
                media.update(assets(load(zlib.decompress(value))))
            protected = bool(
                db.execute("SELECT 1 FROM providers UNION SELECT 1 FROM chats LIMIT 1").fetchone()
            )
            if restore and protected:
                need(
                    vault and vault.is_file() and not vault.is_symlink(),
                    "请用 --vault 单独指定原 vault.key 的安全副本",
                    422,
                )
                key = vault.read_bytes()
                box = Fernet(key)
                for table, col in [("providers", "secret"), ("chats", "data")]:
                    for (raw,) in db.execute("SELECT " + col + " FROM " + table):
                        box.decrypt(raw)
                with os.fdopen(
                    os.open(dst / "vault.key", os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb"
                ) as file:
                    file.write(key)
                    file.flush()
                    os.fsync(file.fileno())
        files = dst / "files"
        files.mkdir(mode=0o700)
        summary.update(media_store.snapshot(src / "files/notebook.sqlite3", files / "notebook.sqlite3"))
        with source(files / "notebook.sqlite3") as store:
            keys = {r[0] for r in store.execute("SELECT id FROM assets")}
            need(media <= keys, "团队版本中有附件缺失", 422)
        if not restore:
            (dst / "BACKUP").write_text(
                "Boundless Team offline copy. Restore into a new directory before use.\n"
            )
        return summary | dict(verified=True, vault_required=protected)


def main():
    parser = argparse.ArgumentParser(description="无界笔记 · 离线迁移与备份")
    cmds = parser.add_subparsers(dest="cmd", required=True)
    for command in ("inspect", "migrate", "backup", "restore"):
        sub = cmds.add_parser(command)
        sub.add_argument("src", type=Path)
        if command != "inspect":
            sub.add_argument("out", type=Path)
        if command in ("inspect", "migrate"):
            sub.add_argument("--access", type=Path)
        if command == "migrate":
            sub.add_argument("--allow-unclaimed", action="store_true")
        if command == "restore":
            sub.add_argument("--vault", type=Path)
    args = parser.parse_args()
    try:
        if args.cmd == "inspect":
            result = inspect(args.src, args.access)
        elif args.cmd == "migrate":
            result = migrate(args.src, args.out, args.access, args.allow_unclaimed)
        else:
            result = copy_site(
                args.src, args.out, restore=args.cmd == "restore", vault=getattr(args, "vault", None)
            )
    except (Problem, ValueError, sqlite3.Error, OSError) as e:
        parser.exit(1, "操作未完成，目标未发布。" + str(e) + "\n")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
