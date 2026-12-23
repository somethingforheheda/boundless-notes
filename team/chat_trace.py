"""Minimal per-attempt diagnostics. CLI reads only metadata, never the vault or chat content."""

from __future__ import annotations

import argparse
import json
import re
import sqlite3
from dataclasses import dataclass
from pathlib import Path

from .core import dump, ident, need, now, uid

RETENTION = 7 * 86_400_000
HEADER = "X-Boundless-Chat-Id"
STEPS = {
    "start",
    "sources",
    "read",
    "query",
    "search",
    "research",
    "checklist",
    "draft",
    "review",
    "correction",
    "retry",
}


def expire(db, stamp):
    db.execute("DELETE FROM ai_attempts WHERE started < ?", (stamp - RETENTION,))


@dataclass
class Attempt:
    key: str
    user: str
    chat: str
    started: int

    @classmethod
    def begin(cls, db, user, payload, mode):
        """Reuse a failed first-turn id only for the account the server issued it to."""
        chat = payload.get("chat")
        prior = payload.get("retryChat")
        stamp = now()
        expire(db, stamp)
        if chat:
            need(
                ident(chat)
                and db.execute("SELECT 1 FROM chats WHERE id=? AND user=?", (chat, user.id)).fetchone()
            )
        elif (
            prior
            and ident(prior)
            and db.execute("SELECT 1 FROM ai_attempts WHERE chat=? AND user=?", (prior, user.id)).fetchone()
        ):
            need(
                not db.execute("SELECT 1 FROM chats WHERE id=?", (prior,)).fetchone(),
                "此对话已有保存的回复，请从对话历史打开",
                409,
            )
            chat = prior
        else:
            chat = uid()
        attempt = cls(uid(), user.id, chat, stamp)
        db.execute(
            "INSERT INTO ai_attempts(id,user,chat,started,mode,status,summary) VALUES (?,?,?,?,?,'running','{}')",
            (attempt.key, attempt.user, chat, stamp, mode),
        )
        return attempt

    def finish(self, db, status, *, code=None, gw=None, thread=None, activity=(), plan=None):
        # Only locally selected counters, numeric statuses and fixed enums. Never log
        # model errors verbatim, prompt, file names, tools' args, URLs, headers or keys.
        stats = {
            "elapsedMs": max(0, now() - self.started),
            "engine": "deepagents" if plan else ("gateway" if gw else "preflight"),
            "protocol": getattr(gw, "protocol", None),
            "scope": (
                "snippets"
                if getattr(plan, "excerpts_only", False)
                else "blocks"
                if plan.block_ids
                else "page"
                if plan.whole
                else "sources"
                if plan.page_ids or plan.db_ids
                else "none"
            )
            if plan
            else None,
            "drafts": len(plan.operations) if plan else 0,
            "calls": getattr(gw, "request_count", 0),
            "historyTurns": len(thread.turns) if thread else 0,
            "compacted": bool(thread and thread.compacted),
            "restricted": bool(thread and thread.restricted),
            "steps": [s["kind"] for s in activity if s.get("kind") in STEPS][:80],
        }
        if plan:
            from .ai_review import NAMES

            stats["operations"] = [op["tool"] for op in plan.operations if op.get("tool") in NAMES]
            stats["corrections"] = [
                step["operation"]
                for step in activity
                if step.get("kind") == "correction" and step.get("operation") in NAMES
            ][:80]
            stats["writeTools"] = bool(plan.can_write)
            stats["layoutOnly"] = bool(plan.layout_only)
        if isinstance(code, int):
            stats["code"] = code
        http_status = getattr(gw, "last_status", None)
        if isinstance(http_status, int):
            stats["providerStatus"] = http_status
        db.execute(
            "UPDATE ai_attempts SET status=?, summary=? WHERE id=? AND user=?",
            (status, dump(stats), self.key, self.user),
        )


def inspect_chat(folder, chat):
    """Local operator lookup. No public or cross-account lookup API."""
    if not re.fullmatch(r"[a-f0-9]{24}", chat):
        raise ValueError("会话 ID 应为 24 位小写十六进制字符")
    file = Path(folder).resolve() / "team.sqlite3"
    if not file.is_file() or file.is_symlink():
        raise ValueError("没有找到团队版数据文件")
    db = sqlite3.connect(file.as_uri() + "?mode=ro", uri=True)
    try:
        saved = db.execute("SELECT edited FROM chats WHERE id=?", (chat,)).fetchone()
        results = []
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ai_attempts'").fetchone():
            rows = db.execute(
                "SELECT started,mode,status,summary FROM ai_attempts WHERE chat=? AND started>=? ORDER BY started DESC LIMIT 100",
                (chat, now() - RETENTION),
            )
            for stamp, mode, status, summary in rows:
                results.append(dict(started=stamp, mode=mode, status=status, **json.loads(summary)))
        return dict(chat=chat, saved=bool(saved), edited=saved[0] if saved else None, attempts=results)
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="按会话 ID 查询近期诊断信息，仅读取状态和统计数据")
    parser.add_argument("chat")
    parser.add_argument("--data", type=Path, required=True)
    args = parser.parse_args()
    try:
        print(json.dumps(inspect_chat(args.data, args.chat.strip()), ensure_ascii=False, indent=2))
    except (ValueError, sqlite3.Error) as exc:
        parser.error(str(exc))
