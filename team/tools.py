"""A scoped adapter for the same notebook tools used by CLI, MCP and agent previews."""

import copy

import notebook_api as api

from .core import dump, load, need
from .workspace import can_download, save, snapshot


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
    def __init__(self, site, s, simulated=False):
        self.site, self.s = site, s
        self.head = snapshot(s)
        self.initial = copy.deepcopy(self.head["doc"])
        self.simulated = simulated

    def asset(self, key):
        return self.site.store.asset(key) if can_download(self.s, key) else None

    def read(self):
        return dump({"doc": self.head["doc"], "rev": self.head["rev"]}).encode()

    def receipt(self, rid):
        row = self.s.db.execute(
            "SELECT fingerprint,result FROM receipts WHERE uid=? AND request=?",
            (self.s.u.id, "tool:" + rid),
        ).fetchone()
        if row:
            result = load(row["result"])
            need(result["access"] == self.s.access, "权限或可见内容已经发生变化，请重新读取", 409)
            return row["fingerprint"], dump(result["reply"])

    def write(self, base, doc, label, memo):
        need(base == self.head["rev"], "版本已变化", 409)
        m = dict(delta=diff(self.initial, doc), versions=self.head["versions"], label=label)
        result = save(self.s, m, strict=True)
        if memo:
            rid, fp, reply = memo
            from .core import meta

            data = dict(access=int(meta(self.s.db, "access")), reply={**reply, "revision": result["rev"]})
            self.s.db.execute(
                "INSERT INTO receipts VALUES(?,?,?,?)", (self.s.u.id, "tool:" + rid, fp, dump(data))
            )
        return True, result["rev"]


def call_tool(site, scope, name, args, write):
    need(not scope.u.public and name in api.SPEC)
    need(write or name in api.READS)
    store = ScopedStore(site, scope)
    if args.get("dry_run") and name not in api.READS:
        # Simulate the authorization and data checks as well as the tool itself.
        db = scope.db
        db.execute("SAVEPOINT preview")
        try:
            real = {k: v for k, v in args.items() if k not in ("request_id", "dry_run")}
            value = api.operation(store, name, real, 64 << 20)
            return dict(
                revision=store.head["rev"],
                dry_run=True,
                preview={k: v for k, v in value.items() if k != "revision"},
            )
        finally:
            db.execute("ROLLBACK TO preview")
            db.execute("RELEASE preview")
    return api.operation(store, name, args, 64 << 20)
