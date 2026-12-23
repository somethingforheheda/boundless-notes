"""Per-connection MCP capabilities, resource projection, and account-side review."""

from __future__ import annotations

import copy
import json

import notebook_api as api

from .ai_review import NAMES, guard_write
from .core import audit, current, digest, dump, meta, need, now
from .workspace import assets, columns, project, project_page, raw, save

TTL = 30 * 60_000
SCHEMA = """
CREATE TABLE IF NOT EXISTS mcp_actions (
 id TEXT PRIMARY KEY, user TEXT NOT NULL, tool TEXT NOT NULL, status TEXT NOT NULL,
 created INTEGER NOT NULL, updated INTEGER NOT NULL, data BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS mcp_by_user ON mcp_actions(user,created);
CREATE TABLE IF NOT EXISTS mcp_uploads (
 user TEXT NOT NULL, client TEXT NOT NULL, asset TEXT NOT NULL, created INTEGER NOT NULL,
 PRIMARY KEY(user,client,asset)
);
"""

RIGHT = {
    "workspace_info": "read",
    "list_pages": "read",
    "get_page": "read",
    "list_databases": "read",
    "query_database": "read",
    "search_notes": "search",
    "create_page": "create",
    "create_database": "create",
    "create_record": "create",
    "add_property": "create",
    "create_view": "create",
    "update_page": "update",
    "update_record": "update",
    "append_markdown": "update",
    "replace_text": "update",
    "update_table": "update",
    "edit_block": "update",
    "reorder_blocks": "update",
    "update_view": "update",
    "trash_page": "delete",
    "remove_block": "delete",
    "restore_page": "delete",
    "attach_asset": "upload",
}
DANGEROUS = {
    "batch",
    "remove_block",
    "trash_page",
    "restore_page",
    "update_view",
    "add_property",
}
LABELS = NAMES | {
    "batch": "批量操作",
    "remove_block": "删除区块",
    "restore_page": "恢复页面",
    "attach_asset": "添加附件",
    "get_page": "读取页面",
    "list_pages": "列出页面",
    "list_databases": "列出数据库",
    "query_database": "查询数据库",
    "workspace_info": "工作区信息",
    "search_notes": "搜索笔记",
}


def legacy_policy(s, write):
    """Existing personal tokens retain the ACL ceiling and have their own approval/receipt namespace."""
    sid = s.u.sid
    return {
        "id": "pat:" + sid.split(":")[-1] if sid.startswith("api:") else "internal",
        "name": "个人令牌",
        "all": True,
        "rights": sorted(set(RIGHT.values())) if write else ["read", "search"],
    }


def fingerprint(policy):
    return digest(json.dumps(policy, sort_keys=True, ensure_ascii=False))


def allowed(policy, tool):
    rights = set(policy["rights"])
    if tool == "batch":
        return bool(rights & {"create", "update", "delete", "upload"})
    if tool not in RIGHT or RIGHT[tool] not in rights:
        return False
    return tool != "search_notes" or "read" in rights


def tool_list(policy):
    return [t for t in api.tools() if allowed(policy, t["name"])]


def check_call(policy, tool, args, write):
    need(allowed(policy, tool) and (write or tool in api.READS), "连接未获得此操作权限")
    api.check_schema(args, api.TOOL_MAP[tool]["inputSchema"])
    if tool == "batch":
        for op in args["operations"]:
            need(
                op["tool"] not in api.READS
                and op["tool"] != "batch"
                and allowed(policy, op["tool"]),
                "批量操作包含未授权的操作",
            )
    if tool == "query_database" and (args.get("query") or args.get("where")):
        need("search" in policy["rights"], "此连接未获搜索权限")


class Projection:
    """Reduce the existing user view. Selecting a DB never grants its enclosing note or linked sources."""

    def __init__(self, scope, policy):
        self.base = scope
        self.policy = policy
        self.page_ids = set(policy.get("pages", []))
        self.db_ids = {
            d
            for d in policy.get("dbs", [])
            if d in scope.dbs and scope.db_role(d) and scope.ai_ok(scope.dbs[d]["page"])
        }
        self.pids = set()
        self.dids = set()
        self.stubs = set()
        roots = set(self.page_ids)
        for pid, r in scope.pages.items():
            if not scope.role(pid):
                continue
            # Hidden trash is only ever available to the restore tool and explicit trash listing.
            if not scope.ai_ok(pid):
                if not r["trash"]:
                    continue
                parent = r["parent"]
                if pid in scope.ai_restricted or parent and not scope.ai_ok(parent):
                    continue
            if policy.get("all") or pid in roots or r["dbid"] in self.db_ids:
                self.pids.add(pid)
                continue
            if policy.get("children"):
                cursor = r["parent"]
                while cursor in scope.pages and scope.ai_ok(cursor):
                    if cursor in roots or scope.pages[cursor]["dbid"] in self.db_ids:
                        self.pids.add(pid)
                        break
                    cursor = scope.pages[cursor]["parent"]
        for did, d in scope.dbs.items():
            parent = d["page"]
            if not scope.db_role(did) or not scope.ai_ok(parent):
                continue
            if (
                policy.get("all")
                or did in self.db_ids
                or policy.get("children")
                and parent in self.pids
            ):
                self.dids.add(did)
                if parent not in self.pids:
                    self.stubs.add(parent)
        # A database grant includes only visible, AI-eligible records, even for assigned-row ACLs.
        self.pids.update(
            pid
            for pid, r in scope.pages.items()
            if r["dbid"] in self.dids and scope.ai_ok(pid)
        )

    def __getattr__(self, name):
        return getattr(self.base, name)

    def role(self, pid):
        return self.base.role(pid) if pid in self.pids else 0

    def db_role(self, did):
        return self.base.db_role(did) if did in self.dids else 0

    def sanitize_view(self, did, view):
        relations = {
            cid for cid, c in columns(self, did).items() if c["type"] == "relation"
        }

        def visible(filters):
            for f in filters:
                if "filters" in f:
                    f["filters"] = list(visible(f["filters"]))
                if f.get("col") in relations:
                    v = f.get("value")
                    vals = v if isinstance(v, list) else [v]
                    if any(
                        k and (not isinstance(k, str) or not self.role(k)) for k in vals
                    ):
                        continue
                yield f

        for key in ("filters", "colors"):
            if key in view:
                view[key] = list(visible(view[key]))

    def sanitize_results(self, result):
        # Database-only grants expose neither the container (including deep
        # links) nor restricted records saved in relation view filters.
        for row in result.get("results", [result]):
            if row.get("parent_id") in self.stubs:
                row["parent_id"] = None
            if row.get("page_id") in self.stubs:
                row["page_id"] = None
                row.pop("path", None)
            for v in row.get("views", []):
                self.sanitize_view(row["id"], v)
            if "view" in row and row.get("database_id") in self.dids:
                self.sanitize_view(row["database_id"], row["view"])

    def add_support(self, head, name):
        # The notebook API expects an owning page when querying or editing a
        # database. Only supply its source blocks. Never add it to search.
        # A full-page database may have a separately granted container
        # without its source. Do not let title changes implicitly edit it.
        for page in head["doc"]["pages"].values():
            if page.get("database") and not page["blocks"]:
                page["locked"] = True
        if name in api.READS and name not in ("list_databases", "query_database"):
            return
        for pid in self.stubs:
            parent = project_page(self.base, raw(self.db, "pages", pid))
            stub = api.make_page("")
            stub.update(
                id=pid,
                locked=bool(parent.get("locked")),
                blocks=[
                    b
                    for b in parent["blocks"]
                    if b["type"] == "database"
                    and b["db"] in self.dids
                    and not b.get("linked")
                ],
            )
            head["doc"]["pages"][pid] = stub
            head["versions"]["pages"][pid] = self.pages[pid]["rev"]

    def protect(self, initial, delta):
        """Expand the scoped mutation back to the user's projection, preserving hidden content."""
        from .workspace import overlay

        creating = {
            k: set(delta.get(k, {})) - getattr(self, k).keys() for k in ("pages", "dbs")
        }
        for kind in ("pages", "dbs"):
            changed = delta.get(kind, {})
            for k, new in list(changed.items()):
                need(new is not None)
                if k in creating[kind]:
                    if kind == "pages":
                        if new.get("db"):
                            need(new["db"] in self.dids or new["db"] in creating["dbs"])
                        else:
                            parent = new.get("parent")
                            need(
                                self.policy.get("all")
                                or parent in self.pids
                                or parent in creating["pages"],
                                "仅可在授权页面下新建内容",
                            )
                    else:
                        need(
                            new["page"] in self.pids or new["page"] in creating["pages"]
                        )
                    continue
                need(k in initial[kind], "目标超出此连接范围")
                before = initial[kind][k]
                user = project(self.base, kind, raw(self.db, kind, k))
                if kind == "pages" and k in self.stubs:
                    # A record insert touches only the container timestamp. View edits
                    # may update an existing authorized source block and nothing else.
                    need(
                        {
                            x
                            for x in set(before) | set(new)
                            if before.get(x) != new.get(x)
                        }
                        <= {"updated", "blocks"}
                    )
                    need(
                        [b["id"] for b in before["blocks"]]
                        == [b["id"] for b in new["blocks"]]
                    )
                    if before["blocks"] == new["blocks"]:
                        del changed[k]
                        continue
                    updates = {b["id"]: b for b in new["blocks"]}
                    user["blocks"] = [updates.get(b["id"], b) for b in user["blocks"]]
                    user["updated"] = new["updated"]
                    changed[k] = user
                    continue
                if kind == "pages":
                    if before.get("parent") != new.get("parent"):
                        need(
                            self.policy.get("all")
                            or new.get("parent") in self.pids | creating["pages"],
                            "不能移出授权范围",
                        )
                    if before.get("trash") != new.get("trash"):
                        # Hiding a parent hides the entire subtree, including unopened rows.
                        descendants = {k}
                        children = {}
                        for child, r in self.pages.items():
                            children.setdefault(r["parent"], []).append(child)
                        queue = [k]
                        while queue:
                            for child in children.get(queue.pop(), []):
                                if child not in descendants:
                                    descendants.add(child)
                                    queue.append(child)
                        databases = {
                            did
                            for did, d in self.dbs.items()
                            if d["page"] in descendants
                        }
                        if new.get("trash"):
                            covered = (
                                descendants <= self.pids and databases <= self.dids
                            )
                        else:
                            # Descendants of a trashed parent are absent from
                            # reads. Check their grants without exposing them.
                            subtree = self.policy.get("all") or self.policy.get(
                                "children"
                            )
                            granted = set(self.policy.get("dbs", []))
                            covered = all(
                                self.base.db_role(d) and (subtree or d in granted)
                                for d in databases
                            ) and all(
                                self.base.role(p)
                                and p not in self.ai_restricted
                                and (
                                    subtree
                                    or p in self.page_ids
                                    or self.pages[p]["dbid"] in granted
                                )
                                for p in descendants
                            )
                        need(covered, "所选页面包含未授权的子页面或数据库")
                elif new.get("trash") != before.get("trash"):
                    need(
                        set(user["order"] + user["templates"]) <= self.pids,
                        "数据库包含未授权记录",
                    )
                elif new["columns"] != before["columns"]:
                    # Retain relation targets that are outside this connection.
                    originals = {c["id"]: c for c in user["columns"]}
                    old = {c["id"]: c for c in before["columns"]}
                    new["columns"] = [
                        originals[c["id"]] if old.get(c["id"]) == c else c
                        for c in new["columns"]
                    ]
                changed[k] = overlay(self, kind, user, before, new, creating)


def authorize_upload(scope, policy, pid):
    need(scope.u.member and allowed(policy, "attach_asset"))
    view = Projection(scope, policy)
    need(view.role(pid) and scope.can_write(pid) and scope.ai_ok(pid))
    need(not raw(scope.db, "pages", pid).get("locked"), "页面已锁定")


def note_upload(scope, policy, asset_id):
    need(scope.u.member and allowed(policy, "attach_asset"))
    scope.db.execute("DELETE FROM mcp_uploads WHERE created<?", (now() - 86400000,))
    scope.db.execute(
        "INSERT OR REPLACE INTO mcp_uploads VALUES(?,?,?,?)",
        (scope.u.id, fingerprint(policy), asset_id, now()),
    )


def asset_allowed(view, key):
    from .workspace import can_download

    if not can_download(view, key):
        return False
    if view.db.execute(
        "SELECT 1 FROM mcp_uploads WHERE user=? AND client=? AND asset=? AND created>?",
        (view.u.id, fingerprint(view.policy), key, now() - 86400000),
    ).fetchone():
        return True
    return any(
        view.role(pid) and key in assets(project_page(view, raw(view.db, "pages", pid)))
        for (pid,) in view.db.execute("SELECT pid FROM refs WHERE asset=?", (key,))
    )


def review_required(policy, tool, args, delta):
    if policy.get("approval") == "ask" or tool in DANGEROUS:
        return True
    if (
        tool == "update_page"
        and "parent_id" in args
        or tool == "update_record"
        and "parent_record_id" in args
    ):
        return True
    if tool == "replace_text" and args.get("all") or len(dump(args)) > 10000:
        return True
    if tool == "update_table" and (
        len(args.get("cells", [])) > 1
        or len(args.get("append_rows", [])) > 1
        or "merges" in args
    ):
        return True
    return len(delta.get("pages", {})) > 2 or len(delta.get("dbs", {})) > 1


def describe(initial, delta, tool, args, stubs, scope):
    """Summarize the exact operation from the same restricted data available to the connection."""
    targets = []
    for kind in ("pages", "dbs"):
        for k, p in delta.get(kind, {}).items():
            if kind == "pages" and k in stubs:
                continue
            targets.append({"id": k, "title": (p.get("title") or "无标题")[:160]})
    if not targets:
        for did, db in initial["dbs"].items():
            parent = db["page"]
            if parent not in stubs or parent not in delta.get("pages", {}):
                continue

            def source(page, did=did):
                return [b for b in page["blocks"] if b.get("db") == did]

            if source(initial["pages"][parent]) != source(delta["pages"][parent]):
                targets.append({"id": did, "title": db["title"][:160]})
    from .agents import exposure

    audience = exposure(scope, delta)
    label = {"private": "个人页面", "public": "公开页面", "shared": "共享页面"}[
        audience
    ]
    title = LABELS.get(tool, tool)
    if tool == "batch":
        title += " · " + str(len(args["operations"])) + " 项"
    summary = title + " · " + str(len(targets)) + " 个对象 · " + label
    detail = {
        k: v
        for k, v in args.items()
        if k not in {"request_id", "dry_run", "if_revision"}
    }
    description = []
    for pid, page in delta.get("pages", {}).items():
        if pid in stubs:
            continue
        old = initial["pages"].get(pid, {})
        previously = {b["id"]: b for b in old.get("blocks", [])}
        incoming = {b["id"]: b for b in page.get("blocks", [])}
        if old and old["title"] != page["title"]:
            description.append("改名：" + old["title"] + " → " + page["title"])
        if page.get("trash"):
            description.append("移入回收站：" + (page.get("title") or "无标题"))
        for k, b in incoming.items():
            if b == previously.get(k):
                continue
            text = api.text_of(b.get("html")).strip()
            if not text:
                continue
            before = api.text_of(previously.get(k, {}).get("html")).strip()
            if before != text:
                description.append(
                    ("修改：" + before[:240] + " → " if before else "新增：")
                    + text[:2500]
                )
        for k, b in previously.items():
            if k in incoming:
                continue
            text = api.text_of(b.get("html")).strip()
            if not text and b["type"] == "text":
                continue
            description.append("删除：" + (text or b["type"])[:180])
    if not description:
        description.append(title + " · " + "、".join(t["title"] for t in targets))
    rendered = (
        "\n".join(description)
        + "\n\n操作参数\n"
        + json.dumps(detail, ensure_ascii=False, indent=2)
    )
    if len(rendered) > 12000:
        rendered = rendered[:12000] + "…（预览已截断）"
    return {
        "targets": targets,
        "summary": summary,
        "details": rendered,
        "audience": audience,
    }


def register(site, s, policy, tool, status, key, data):
    db = s.db
    stamp = now()
    # Never store the original bearer credential or copy a note body to the system log.
    payload = dict(
        connection=policy["name"],
        key=policy["id"],
        scope=fingerprint(policy),
        access=int(meta(db, "access")),
        **data,
    )
    if status == "pending":
        count = db.execute(
            "SELECT COUNT(*) FROM mcp_actions WHERE user=? AND status='pending' AND created>?",
            (s.u.id, stamp - TTL),
        ).fetchone()[0]
        need(count < 30, "请先处理已有的 MCP 审批申请", 429)
    db.execute(
        "INSERT INTO mcp_actions VALUES(?,?,?,?,?,?,?)",
        (key, s.u.id, tool, status, stamp, stamp, site.seal(payload)),
    )
    db.execute(
        "DELETE FROM mcp_actions WHERE user=? AND created<? AND id NOT IN "
        "(SELECT id FROM mcp_actions WHERE user=? ORDER BY created DESC LIMIT 400)",
        (s.u.id, stamp - TTL, s.u.id),
    )
    audit(db, s.u, "mcp-" + status, key)


def activity(site, s):
    need(s.u.member and s.u.sid and not s.u.sid.startswith(("api:", "oauth:")))
    from .connections import policy

    items = []
    for r in s.db.execute(
        "SELECT * FROM mcp_actions WHERE user=? ORDER BY (status='pending' AND created>?) DESC, created DESC,rowid DESC LIMIT 100",
        (s.u.id, now() - TTL),
    ):
        d = site.open(r["data"])
        state = r["status"]
        if state == "pending":
            current = policy(s.db, s.u, d["key"])
            if (
                r["created"] + TTL <= now()
                or s.access != d["access"]
                or not current
                or fingerprint(current) != d["scope"]
            ):
                state = "expired"
        # Review metadata is private to this account. Never re-serve old content after ACL changes.
        valid = s.access == d["access"]
        items.append(
            {
                "id": r["id"],
                "created": r["created"],
                "tool": r["tool"],
                "status": state,
                "connection": d["connection"],
                "targets": d["targets"] if valid else [],
                "summary": d["summary"],
                "details": d["details"] if valid and state == "pending" else "",
                "expires": r["created"] + TTL,
                "undoUntil": r["updated"] + TTL if valid and state == "applied" else 0,
            }
        )
    return {"items": items}


def apply(site, s, key, msg, append_starts):
    from .ai_edits import unreferenced
    from .providers import settings

    need(
        settings(s.db, s.u.id).get("approval") != "readonly", "当前账号的 AI 策略为只读"
    )
    for kind, items in msg["versions"].items():
        for pid, rev in items.items():
            table = getattr(s, kind)
            need(
                pid in table and table[pid]["rev"] == rev, "内容已更新，需重新预览", 409
            )
    guard_write(site, s, msg["delta"])
    before = {"pages": {}, "dbs": {}}
    for kind, saved in before.items():
        table = getattr(s, kind)
        for k, new in msg["delta"].get(kind, {}).items():
            old = project(s, kind, raw(s.db, kind, k)) if k in table else None
            if kind == "pages" and old:
                removed = {b["id"] for b in old["blocks"]} - {
                    b["id"] for b in new["blocks"]
                }
                if removed:
                    unreferenced(s.db, k, removed)
            saved[k] = old
    # save() restores protected fields into its input. Keep the reviewed payload immutable.
    rev = save(s, copy.deepcopy(msg), strict=True)["rev"]
    stamp = now()
    s.db.execute("DELETE FROM ai_undo WHERE created<?", (stamp - TTL,))
    data = {
        "before": before,
        "access": int(meta(s.db, "access")),
        "rev": rev,
        "appendStarts": append_starts,
    }
    s.db.execute(
        "INSERT INTO ai_undo VALUES(?,?,?,?)", (key, s.u.id, stamp, site.seal(data))
    )
    return rev


def resolve(site, s, id, action, lookup):
    """Only the website's ordinary authenticated account can resolve a proposal."""
    from .agents import undo

    need(s.u.member and s.u.sid and not s.u.sid.startswith(("api:", "oauth:")))
    need(
        isinstance(id, str) and action in ("approve", "reject", "undo"),
        "无效的审批请求",
        422,
    )
    r = s.db.execute(
        "SELECT * FROM mcp_actions WHERE id=? AND user=?", (id, s.u.id)
    ).fetchone()
    need(r, "找不到修改记录", 404)
    data = site.open(r["data"])
    reply = {"id": id}
    if action == "undo":
        need(r["status"] == "applied", "该修改不可撤销", 409)
        reply["revision"] = undo(site, s, id)["rev"]
        state = "undone"
    else:
        need(r["status"] == "pending", "申请已处理", 409)
        state = "rejected"
        if action == "approve":
            need(
                r["created"] + TTL > now() and s.access == data["access"],
                "审批已过期或权限已变化",
                409,
            )
            policy = lookup(data["key"])
            need(
                policy and fingerprint(policy) == data["scope"],
                "原连接已撤销或授权已变化",
            )
            # Re-evaluate scope on approval. Connections and access can
            # change between the original request and a browser decision.
            view = Projection(s, policy)
            versions = data["message"]["versions"]
            need(
                set(versions["pages"]) <= view.pids | view.stubs
                and set(versions["dbs"]) <= view.dids,
                "修改目标已超出当前授权范围",
            )
            if data.get("explicit_revision") is not None:
                need(
                    data["explicit_revision"] == current(s.db),
                    "内容已更新，需重新预览",
                    409,
                )
            else:
                from .ai_review import rebase_writes

                rebase_writes(s, data["message"])
            reply["revision"] = apply(
                site, s, id, data["message"], data["appendStarts"]
            )
            state = "applied"
    if s.access != data["access"]:
        data["targets"] = []
    data.pop("message", None)
    data["details"] = ""
    data["access"] = int(meta(s.db, "access"))
    s.db.execute(
        "UPDATE mcp_actions SET status=?, updated=?, data=? WHERE id=? AND user=?",
        (state, now(), site.seal(data), id, s.u.id),
    )
    audit(s.db, s.u, "mcp-" + state, id)
    return dict(reply, status=state)
