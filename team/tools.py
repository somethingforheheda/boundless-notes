"""A scoped adapter for the same notebook tools used by CLI, MCP and agent previews."""

import copy

import notebook_api as api

from . import tool_policy as policy_ops
from .core import digest, dump, meta, need, now, uid
from .workspace import snapshot


def diff(old, new):
    delta = {}
    for k in ("pages", "dbs"):
        items = {id: item for id, item in new[k].items() if old[k].get(id) != item}
        items.update({id: None for id in old[k] if id not in new[k]})
        if items:
            delta[k] = items
    for k in ("favorites", "home", "name"):
        if old.get(k) != new.get(k):
            delta[k] = new.get(k)
    return delta


class ScopedStore:
    def __init__(self, site, s, policy, tool, args, *, internal=False):
        self.site, self.s, self.policy = site, s, policy
        self.tool, self.args, self.internal = tool, args, internal
        self.view = policy_ops.Projection(s, policy)
        self.head = snapshot(self.view)
        self.view.add_support(self.head, tool)
        self.initial = copy.deepcopy(self.head["doc"])
        self.extra = {}

    def asset(self, key):
        return (
            self.site.store.asset(key)
            if policy_ops.asset_allowed(self.view, key)
            else None
        )

    def read(self):
        return dump({"doc": self.head["doc"], "rev": self.head["rev"]}).encode()

    def receipt_key(self, rid):
        return "tool:" + digest(dump([self.policy["id"], rid]))

    def receipt(self, rid):
        row = self.s.db.execute(
            "SELECT fingerprint,result FROM receipts WHERE uid=? AND request=?",
            (self.s.u.id, self.receipt_key(rid)),
        ).fetchone()
        if row:
            result = self.site.open(row["result"])
            need(
                result["access"] == self.s.access
                and result["scope"] == policy_ops.fingerprint(self.policy),
                "权限或可见内容已经发生变化，请重新读取",
                409,
            )
            reply = result["reply"]
            if reply.get("pending"):
                state = self.s.db.execute(
                    "SELECT status,created FROM mcp_actions WHERE id=? AND user=?",
                    (reply["approvalId"], self.s.u.id),
                ).fetchone()
                need(
                    state
                    and state["status"] == "pending"
                    and state["created"] + policy_ops.TTL > now(),
                    "申请已处理或过期，请在修改记录中查看",
                    409,
                )
            return row["fingerprint"], dump(reply)

    def write(self, base, doc, label, memo):
        need(base == self.head["rev"], "版本已变化", 409)
        delta = {
            k: copy.deepcopy(v)
            for k, v in diff(self.initial, doc).items()
            if k in ("pages", "dbs")
        }
        info = policy_ops.describe(
            self.initial, delta, self.tool, self.args, self.view.stubs, self.s
        )
        if "update" not in self.policy["rights"]:
            # A relation mirror or automatically created select option is a separate edit.
            for k, p in delta.get("pages", {}).items():
                old = self.initial["pages"].get(k)
                if (
                    old
                    and old.get("props") != p.get("props")
                    and self.tool != "attach_asset"
                ):
                    need(False, "该操作需要修改关联记录，请授予更新权限")
            for k, d in delta.get("dbs", {}).items():
                old = self.initial["dbs"].get(k)
                if old:
                    need(
                        d["columns"][: len(old["columns"])] == old["columns"],
                        "修改现有属性需要更新权限",
                    )
                    need(
                        d.get("subitems") == old.get("subitems"),
                        "修改子项设置需要更新权限",
                    )
        self.view.protect(self.initial, delta)
        versions = {
            kind: {
                k: ver
                for k, ver in self.head["versions"][kind].items()
                if k in delta.get(kind, {})
            }
            for kind in ("pages", "dbs")
        }
        msg = {
            "delta": delta,
            "versions": versions,
            "label": "MCP · " + policy_ops.LABELS.get(self.tool, self.tool),
        }
        key = uid()
        append = []
        if self.tool == "append_markdown" and not self.args.get("after_block_id"):
            page = self.args["page_id"]
            before = {b["id"] for b in self.initial["pages"][page]["blocks"]}
            append = [
                b["id"] for b in delta["pages"][page]["blocks"] if b["id"] not in before
            ]
        review = not self.internal and (
            info["audience"] != "private"
            or policy_ops.review_required(self.policy, self.tool, self.args, delta)
        )
        db = self.s.db
        if review or self.args.get("dry_run"):
            db.execute("SAVEPOINT mcp_preview")
            try:
                policy_ops.apply(self.site, self.s, key, msg, append)
            finally:
                db.execute("ROLLBACK TO mcp_preview")
                db.execute("RELEASE mcp_preview")
            if self.args.get("dry_run"):
                self.extra = dict(info, requiresApproval=review)
                return True, base
            policy_ops.register(
                self.site,
                self.s,
                self.policy,
                self.tool,
                "pending",
                key,
                dict(
                    info,
                    message=msg,
                    appendStarts=append,
                    explicit_revision=self.args.get("if_revision"),
                ),
            )
            self.extra = dict(
                info,
                pending=True,
                approvalId=key,
                expires=now() + policy_ops.TTL,
                message="未写入。请在网站设置 → MCP 的修改记录中确认。",
            )
            rev = base
        else:
            rev = policy_ops.apply(self.site, self.s, key, msg, append)
            policy_ops.register(
                self.site,
                self.s,
                self.policy,
                self.tool,
                "applied",
                key,
                dict(info, details=""),
            )
            self.extra = {"activityId": key, "undoUntil": now() + policy_ops.TTL}
        if memo:
            rid, fp, reply = memo
            result = (
                dict(self.extra, revision=rev)
                if review
                else dict(reply, **self.extra, revision=rev)
            )
            data = {
                "access": int(meta(db, "access")),
                "scope": policy_ops.fingerprint(self.policy),
                "reply": result,
            }
            db.execute(
                "INSERT INTO receipts VALUES(?,?,?,?)",
                (self.s.u.id, self.receipt_key(rid), fp, self.site.seal(data)),
            )
            db.execute(
                "DELETE FROM receipts WHERE uid=? AND request LIKE 'tool:%' AND rowid NOT IN "
                "(SELECT rowid FROM receipts WHERE uid=? AND request LIKE 'tool:%' ORDER BY rowid DESC LIMIT 512)",
                (self.s.u.id, self.s.u.id),
            )
        return True, rev


def call_tool(site, scope, name, args, write, policy=None):
    need(scope.u.member and name in api.SPEC)
    internal = policy is None and not scope.u.sid
    if policy is None:
        if scope.u.sid.startswith("api:"):
            from .connections import pat_policy

            policy = pat_policy(scope.db, scope.u)
        else:
            need(internal)
            policy = policy_ops.legacy_policy(scope, write)
    need("read" in policy["rights"])
    policy_ops.check_call(policy, name, args, write)
    site = site or getattr(scope.db, "site", None)
    store = ScopedStore(site, scope, policy, name, args, internal=internal)
    if name == "list_databases" and args.get("page_id") in store.view.stubs:
        store.head["doc"]["pages"].pop(args["page_id"], None)
    dry = name not in api.READS and args.get("dry_run")
    request = (
        {k: v for k, v in args.items() if k not in ("request_id", "dry_run")}
        if dry
        else args
    )
    result = api.operation(store, name, request, 64 << 20)
    store.view.sanitize_results(result)
    if name == "workspace_info":
        result["database_count"] = sum(
            not d.get("trash") for d in store.initial["dbs"].values()
        )
    if name in api.READS:
        targets = []
        for key, kind in (("page_id", "pages"), ("database_id", "dbs")):
            k = args.get(key)
            if k and k not in store.view.stubs and k in store.initial[kind]:
                targets.append(
                    {"id": k, "title": store.initial[kind][k]["title"][:160]}
                )
        policy_ops.register(
            site,
            scope,
            policy,
            name,
            "read",
            uid(),
            {"targets": targets, "summary": policy_ops.LABELS[name], "details": ""},
        )
    if dry:
        return dict(
            store.extra,
            revision=store.head["rev"],
            dry_run=True,
            preview={k: v for k, v in result.items() if k != "revision"},
        )
    if store.extra.get("pending"):
        return dict(store.extra, revision=store.head["rev"])
    return result | store.extra
