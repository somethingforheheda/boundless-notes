"""Shared optimistic block checks for interactive agents, inline edits and MCP."""

from .core import need
from .rich import merge
from .workspace import historical, project_page, raw

BUSY = "协作者正在编辑同一区块或记录，请稍后重新检查。"
STALE = "目标内容已被修改，请刷新后重新预览。"


def changed(before, after):
    """Identify touched blocks without marking every sibling after an insert."""
    left = {b["id"]: b for b in before["blocks"]}
    right = {b["id"]: b for b in after["blocks"]}
    ids = {i for i in left.keys() | right.keys() if left.get(i) != right.get(i)}
    a = [i for i in left if i in right]
    b = [i for i in right if i in left]
    if a != b:
        ids.update(i for i, j in zip(a, b) if i != j)
    if after.get("title") != before.get("title"):
        ids.add("_title")
    return ids


def rebase_writes(s, msg):
    # Never rebase conflicting structure changes, changed ACLs, metadata,
    # or stale read-only dependencies. Check IDs before invoking rich.merge:
    # its ordinary text merge would combine two edits inside the same block.
    vs = msg.get("versions", {}).get("pages", {})
    for pid, edit in msg["delta"].get("pages", {}).items():
        if pid not in s.pages or pid not in vs:
            continue
        rev = s.pages[pid]["rev"]
        if rev == vs[pid]:
            continue
        need(edit and s.can_write(pid) and s.ai_ok(pid), STALE, 409)
        base = project_page(s, historical(s.db, "pages", pid, vs[pid]))
        live = project_page(s, raw(s.db, "pages", pid))

        def metadata(p):
            return {k: v for k, v in p.items() if k not in ("blocks", "updated")}

        need(metadata(base) == metadata(live) == metadata(edit), STALE, 409)

        # A concurrent insert in another paragraph is harmless for an edit
        # anchored to existing block ids. Two structure edits need a fresh view.
        def order(page):
            return [b["id"] for b in page["blocks"]]

        need(order(live) == order(base) or order(edit) == order(base), STALE, 409)
        ours = changed(base, edit)
        need(ours and not ours.intersection(changed(base, live)), STALE, 409)
        msg["delta"]["pages"][pid] = merge(base, edit, live)
        vs[pid] = rev


def guard_write(site, scope, delta, whole=None):
    live = getattr(site, "live", None)
    if not live:
        return
    pages = delta.get("pages", {})
    dbs = delta.get("dbs", {})

    def check_record(row):
        dbid = scope.pages[row]["dbid"]
        if dbid and dbid in dbs:
            # Adding a different row does not disturb the active record.
            db = dbs[dbid]
            need(
                db and not db.get("trash") and raw(scope.db, "dbs", dbid)["columns"] == db.get("columns"),
                BUSY,
                409,
            )

    for peer in list(live.peers.values()):
        if peer["u"].id == scope.u.id:
            continue
        pos = peer.get("pos") or {}
        bid = pos.get("block")
        row = peer.get("editing_row")
        if row and row in scope.pages:
            need(row not in pages, BUSY, 409)
            check_record(row)
        pid = peer.get("page")
        if not pid or not bid or pid not in scope.pages:
            continue
        check_record(pid)
        if pid not in pages:
            continue
        need(scope.role(pid))
        old = project_page(scope, raw(scope.db, "pages", pid))
        new = pages[pid]
        need(new and not new.get("trash") and bid not in changed(old, new), BUSY, 409)
