"""Core storage for the opt-in team server. Never opens the legacy data directory."""

from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from threading import Lock

from cryptography.fernet import Fernet

from server import Store

VIEW, COMMENT, CONTENT, EDIT, FULL = range(1, 6)
KEY = re.compile(r"^[a-zA-Z0-9_-]{1,120}$")
RESERVED = {"__proto__", "constructor", "prototype"}


def ident(value):
    return isinstance(value, str) and KEY.fullmatch(value) is not None and value not in RESERVED


def uid():
    return secrets.token_hex(12)


def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()


def now():
    return time.time_ns() // 1_000_000


def dump(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def load(raw, default=None):
    return json.loads(raw) if raw else default


class Problem(Exception):
    def __init__(self, msg="无权访问或内容已移除", status=403, **details):
        self.status = status
        self.details = details
        super().__init__(msg)


def need(condition, msg="无权访问或内容已移除", status=403, **more):
    if not condition:
        raise Problem(msg, status, **more)


def text(value, limit=256, blank=False):
    need(
        isinstance(value, str) and len(value) <= limit and (blank or value.strip()) and "\0" not in value,
        "请检查输入的内容和长度",
        422,
    )
    return value


def level(v, high=FULL):
    need(type(v) == int and 0 <= v <= high, "权限级别无效", 422)
    return v


@dataclass(frozen=True)
class Actor:
    id: str
    name: str
    kind: str
    sid: str = ""
    share: str = ""
    portrait: str = ""

    @property
    def public(self):
        return self.kind == "anonymous"

    @property
    def member(self):
        return self.kind in ("owner", "admin", "member")

    @property
    def admin(self):
        return self.kind in ("owner", "admin")

    def info(self):
        data = dict(id=self.id, name=self.name, kind=self.kind)
        if self.portrait:
            data["portrait"] = self.portrait
        return data


SCHEMA = """
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
INSERT OR IGNORE INTO meta VALUES ('access','1'),('name','无界笔记');
CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL,
 salt BLOB, verifier BLOB, scheme TEXT, disabled INTEGER DEFAULT 0, created INTEGER,
 prefs TEXT DEFAULT '{}');
CREATE TABLE IF NOT EXISTS sessions (
 sid TEXT PRIMARY KEY, user TEXT, expires INTEGER, issued INTEGER, share TEXT DEFAULT '', agent TEXT);
CREATE INDEX IF NOT EXISTS sess_owner ON sessions(user);
CREATE TABLE IF NOT EXISTS invites (
 hash TEXT PRIMARY KEY, creator TEXT, pid TEXT, kind TEXT, role INTEGER, expires INTEGER, created INTEGER, team TEXT);
CREATE TABLE IF NOT EXISTS spaces (
 id TEXT PRIMARY KEY, name TEXT, owner TEXT, visibility TEXT, kind TEXT, default_role INTEGER);
CREATE TABLE IF NOT EXISTS membership (space TEXT,user TEXT,role INTEGER,PRIMARY KEY(space,user));
CREATE TABLE IF NOT EXISTS space_requests (space TEXT,user TEXT,created INTEGER,PRIMARY KEY(space,user));
CREATE TABLE IF NOT EXISTS creators (pid TEXT PRIMARY KEY,user TEXT);
CREATE TABLE IF NOT EXISTS public_discussions (cid TEXT PRIMARY KEY,link TEXT);
CREATE TABLE IF NOT EXISTS acl (pid TEXT, subject TEXT, role INTEGER, PRIMARY KEY(pid,subject));
CREATE TABLE IF NOT EXISTS links (
 id TEXT PRIMARY KEY, hash TEXT UNIQUE, creator TEXT, pid TEXT UNIQUE, role INTEGER,
 children INTEGER, records INTEGER, uploads INTEGER, expires INTEGER, created INTEGER, url BLOB);
CREATE TABLE IF NOT EXISTS requests (pid TEXT,user TEXT,created INTEGER,PRIMARY KEY(pid,user));
CREATE TABLE IF NOT EXISTS pages (
 id TEXT PRIMARY KEY, parent TEXT, dbid TEXT, owner TEXT, space TEXT, inherit INTEGER DEFAULT 1,
 trash INTEGER DEFAULT 0, sort INTEGER, rev INTEGER, data TEXT);
CREATE INDEX IF NOT EXISTS parent_index ON pages(parent);
CREATE INDEX IF NOT EXISTS row_index ON pages(dbid);
CREATE INDEX IF NOT EXISTS sort_index ON pages(sort);
CREATE INDEX IF NOT EXISTS rev_page_index ON pages(rev);
CREATE TABLE IF NOT EXISTS dbs (id TEXT PRIMARY KEY, page TEXT, rev INTEGER, data TEXT);
CREATE INDEX IF NOT EXISTS rev_db_index ON dbs(rev);
CREATE TABLE IF NOT EXISTS rules (dbid TEXT PRIMARY KEY, data TEXT);
CREATE TABLE IF NOT EXISTS events (
 rev INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT, stamp INTEGER, label TEXT);
CREATE TABLE IF NOT EXISTS versions (
 kind TEXT, id TEXT, rev INTEGER, data BLOB, PRIMARY KEY(kind,id,rev));
CREATE TABLE IF NOT EXISTS rich (
 pid TEXT,bid TEXT,rev INTEGER,epoch INTEGER,state BLOB, PRIMARY KEY(pid,bid,rev));
CREATE TABLE IF NOT EXISTS receipts (uid TEXT, request TEXT, fingerprint TEXT, result TEXT, PRIMARY KEY(uid,request));
CREATE TABLE IF NOT EXISTS public_usage (link TEXT,size INTEGER,stamp INTEGER);
CREATE INDEX IF NOT EXISTS link_usage ON public_usage(link,stamp);
CREATE INDEX IF NOT EXISTS expired_usage ON public_usage(stamp);
CREATE TABLE IF NOT EXISTS job_notices (notice TEXT PRIMARY KEY,chat TEXT);
CREATE TABLE IF NOT EXISTS media (asset TEXT, user TEXT, stamp INTEGER, PRIMARY KEY(asset,user));
CREATE TABLE IF NOT EXISTS refs (pid TEXT,asset TEXT,PRIMARY KEY(pid,asset));
CREATE INDEX IF NOT EXISTS asset_index ON refs(asset);
CREATE TABLE IF NOT EXISTS version_refs (pid TEXT,asset TEXT,rev INTEGER,PRIMARY KEY(pid,asset,rev));
CREATE INDEX IF NOT EXISTS version_asset_index ON version_refs(asset);
CREATE TABLE IF NOT EXISTS discussion (
 id TEXT PRIMARY KEY,pid TEXT,author TEXT,bid TEXT,quote TEXT,body TEXT,created INTEGER,
 updated INTEGER,parent TEXT,resolved INTEGER DEFAULT 0,reactions TEXT DEFAULT '{}',proposal TEXT);
CREATE INDEX IF NOT EXISTS thread_index ON discussion(pid);
CREATE TABLE IF NOT EXISTS anchors (cid TEXT PRIMARY KEY,pid TEXT,bid TEXT,pos INTEGER);
CREATE INDEX IF NOT EXISTS anchor_blocks ON anchors(pid,bid);
CREATE TRIGGER IF NOT EXISTS anchor_cleanup AFTER DELETE ON discussion BEGIN
    DELETE FROM anchors WHERE cid=OLD.id;
    DELETE FROM public_discussions WHERE cid=OLD.id;
END;
CREATE TABLE IF NOT EXISTS watch (pid TEXT, user TEXT, mode TEXT, PRIMARY KEY(pid,user));
CREATE TABLE IF NOT EXISTS inbox (
 id TEXT PRIMARY KEY, user TEXT, pid TEXT, cid TEXT, sender TEXT, kind TEXT, created INTEGER,
 seen INTEGER DEFAULT 0, archived INTEGER DEFAULT 0, due INTEGER DEFAULT 0, msg TEXT);
CREATE INDEX IF NOT EXISTS notify_index ON inbox(user,created);
CREATE TRIGGER IF NOT EXISTS job_notice_cleanup AFTER DELETE ON inbox BEGIN
    DELETE FROM job_notices WHERE notice=OLD.id;
END;
CREATE TABLE IF NOT EXISTS apikeys (hash TEXT PRIMARY KEY,user TEXT,name TEXT,scope INTEGER,created INTEGER,expires INTEGER);
CREATE TABLE IF NOT EXISTS providers (id TEXT PRIMARY KEY,user TEXT,name TEXT,base TEXT,secret BLOB,models TEXT,updated INTEGER);
CREATE TABLE IF NOT EXISTS ai_prefs (user TEXT PRIMARY KEY,data TEXT);
CREATE TABLE IF NOT EXISTS skills (id TEXT PRIMARY KEY,user TEXT,name TEXT,prompt TEXT,options TEXT,edited INTEGER);
CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY,user TEXT,name TEXT,pinned INTEGER DEFAULT 0,data BLOB,edited INTEGER);
CREATE TABLE IF NOT EXISTS portrait_images (
    user TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    version TEXT NOT NULL, png BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_page_consent (
    user TEXT NOT NULL, chat TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    pid TEXT NOT NULL, access INTEGER NOT NULL, audience TEXT NOT NULL,
    PRIMARY KEY(user,chat,pid)
);
CREATE TABLE IF NOT EXISTS ai_attempts (
    id TEXT PRIMARY KEY, user TEXT NOT NULL, chat TEXT NOT NULL, started INTEGER NOT NULL,
    mode TEXT NOT NULL, status TEXT NOT NULL, summary TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ai_attempt_chat ON ai_attempts(chat,started);
CREATE INDEX IF NOT EXISTS ai_attempt_expiry ON ai_attempts(started);
CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY,user TEXT,created INTEGER,data BLOB);
CREATE TABLE IF NOT EXISTS model_usage (user TEXT,agent TEXT,category TEXT,stamp INTEGER);
CREATE INDEX IF NOT EXISTS usage_user_index ON model_usage(user,stamp);
CREATE INDEX IF NOT EXISTS usage_expiry_index ON model_usage(stamp);
CREATE TABLE IF NOT EXISTS ai_undo (id TEXT PRIMARY KEY,user TEXT,created INTEGER,data BLOB);
CREATE TABLE IF NOT EXISTS plan_chat (id TEXT PRIMARY KEY,user TEXT,chat TEXT);
CREATE TABLE IF NOT EXISTS ai_private (pid TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY,user TEXT,name TEXT,settings TEXT,updated INTEGER);
CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY,agent TEXT,created INTEGER,status TEXT,info TEXT,done INTEGER);
CREATE TABLE IF NOT EXISTS log (id INTEGER PRIMARY KEY,user TEXT,action TEXT,target TEXT,stamp INTEGER);
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT DEFAULT '',
  owner TEXT NOT NULL,
  created INTEGER NOT NULL
);
"""


def audit(db, u, action, target):
    db.execute("INSERT INTO log(user,action,target,stamp) VALUES(?,?,?,?)", (u.id, action, target, now()))


def access_changed(db):
    db.execute("UPDATE meta SET v=CAST(v AS INTEGER)+1 WHERE k='access'")


def meta(db, k):
    return db.execute("SELECT v FROM meta WHERE k=?", (k,)).fetchone()[0]


def event(db, user, label):
    return db.execute(
        "INSERT INTO events(uid,stamp,label) VALUES(?,?,?)", (user, now(), label[:150])
    ).lastrowid


def current(db):
    return db.execute("SELECT COALESCE(MAX(rev),0) FROM events").fetchone()[0]


class Connection(sqlite3.Connection):
    """Per-transaction handle. Never shares a SQLite connection across worker threads."""


class Site:
    def __init__(self, folder: Path, *, origin: str, lab=False, master_key=None):
        self.origin = origin
        self.secure = origin.startswith("https://")
        self.lab = lab
        self._master_key = master_key
        self.workspace_id = ""
        self.primary = self
        self.manager = None
        self.remote_mcp = os.environ.get("BOUNDLESS_REMOTE_MCP", "1") != "0" and (
            lab or self.secure or origin.startswith(("http://127.0.0.1:", "http://localhost:"))
        )
        self.root = folder
        self.catalog = None
        self.catalog_lock = Lock()
        folder.mkdir(parents=True, exist_ok=True, mode=0o700)
        need(
            not folder.is_symlink()
            and not (folder / "BACKUP").exists()
            and not (folder / "notebook.sqlite3").exists()
            and not (folder / "web-access.sqlite3").exists(),
            "请指定独立的团队版目录",
            400,
        )
        self.path = folder / "team.sqlite3"
        need(
            not self.path.is_symlink()
            and not (folder / "files").is_symlink()
            and not (folder / "files" / "notebook.sqlite3").is_symlink(),
            "团队数据必须保存在独立目录中",
            400,
        )
        with self.db() as db:
            from . import oauth, connections, shared_agents, tool_policy

            db.executescript(SCHEMA + oauth.SCHEMA + connections.SCHEMA + tool_policy.SCHEMA)
            shared_agents.init(db)
        self.store = Store(folder / "files")
        # The local key is separate from the SQLite database. Deployments may supply a managed secret.
        self.key_lock = Lock()
        self.keyfile = folder / "vault.key"
        need(not self.keyfile.is_symlink())
        if not master_key and self.keyfile.exists():
            master_key = self.keyfile.read_bytes()
        self._box = Fernet(master_key) if master_key else None
        with self.db() as db:
            for name, col in [
                ("providers", "secret"),
                ("chats", "data"),
                ("links", "url"),
                ("plans", "data"),
                ("ai_undo", "data"),
                ("mcp_actions", "data"),
            ]:
                row = db.execute("SELECT " + col + " FROM " + name + " LIMIT 1").fetchone()
                if row:
                    need(self._box, "需要原密钥才能打开现有团队数据", 400)
                    self._box.decrypt(row[0])

    @property
    def box(self):
        # A blank installation needs no secret until its first encrypted write.
        with self.key_lock:
            if self._box is None:
                # The Rust server may have created the workspace key after
                # the AI worker started. First writes hold BEGIN IMMEDIATE
                # in both processes. Never replace an existing vault key.
                try:
                    fd = os.open(self.keyfile, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                except FileExistsError:
                    need(self.keyfile.is_file() and not self.keyfile.is_symlink())
                    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
                    with os.fdopen(os.open(self.keyfile, flags), "rb") as src:
                        key = src.read(45)
                    need(len(key) == 44, "工作区密钥不可用", 503)
                else:
                    with os.fdopen(fd, "wb") as out:
                        key = Fernet.generate_key()
                        out.write(key)
                        out.flush()
                        os.fsync(out.fileno())
                    if os.name == "posix":
                        directory = os.open(self.root, os.O_RDONLY)
                        try:
                            os.fsync(directory)
                        finally:
                            os.close(directory)
                self._box = Fernet(key)
            return self._box

    @contextmanager
    def db(self, write=False):
        db = sqlite3.connect(self.path, timeout=10, isolation_level=None, factory=Connection)
        db.site = self
        db.pending = None
        db.row_factory = sqlite3.Row
        try:
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield db
            db.commit()
            if db.pending is not None and db.pending[0] == db.total_changes:
                with self.catalog_lock:
                    if self.catalog is None or self.catalog[0] < db.pending[1][0]:
                        self.catalog = db.pending[1]
        finally:
            db.close()

    def seal(self, value):
        return self.box.encrypt(dump(value).encode())

    def open(self, value):
        return load(self.box.decrypt(value))
