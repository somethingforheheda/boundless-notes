"""Scoped file grants and resumable uploads. Blobs use the existing content store."""

import io
import re

from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse, Response, StreamingResponse

from server import MAX_FILE, PART, Store

from .access import Scope
from .core import digest, need, now
from .workspace import can_download


class Uploads(Store):
    def partial_info(self, key):
        found = super().partial_info(key)
        if found.get("id") and not self.allowed(found["id"]):
            path = self.parts / (key + ".part")
            return {"offset": path.stat().st_size if path.is_file() else 0}
        return found


def uploader(site, user, connection=None):
    store = Uploads.__new__(Uploads)
    store.__dict__.update(site.store.__dict__)
    store.parts = site.store.parts / (digest(user + "|" + connection) if connection else user)
    need(not store.parts.is_symlink(), "上传目录无效", 400)

    def allowed(asset):
        from .access import account

        with site.db() as db:
            recent = db.execute(
                "SELECT stamp FROM media WHERE user=? AND asset=?", (user, asset)
            ).fetchone()
            if not recent:
                return False
            if recent[0] > now() - 86400000:
                return True
            actor = account(db, user)
            return not actor.public and can_download(Scope(db, actor), asset)

    store.allowed = allowed
    return store


def download(site, s, key, request):
    need(can_download(s, key), "附件不存在或没有访问权限", 404)
    entry = site.store.asset(key)
    need(entry, "附件不存在", 404)
    mime, size = entry
    start, end = 0, size - 1
    status = 200
    headers = {"Accept-Ranges": "bytes", "Content-Type": mime}
    if mime == "application/octet-stream":
        headers["Content-Disposition"] = "attachment"
    if rg := request.headers.get("Range"):
        m = re.fullmatch(r"bytes=(\d*)-(\d*)", rg)
        if not m or not any(m.groups()):
            return Response(status_code=416, headers={"Content-Range": f"bytes */{size}"})
        if m[1]:
            start = int(m[1])
            end = min(end, int(m[2] or end))
        else:
            start = max(0, size - int(m[2]))
        if start > end:
            return Response(status_code=416, headers={"Content-Range": f"bytes */{size}"})
        status = 206
        headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    headers["Content-Length"] = str(end - start + 1)
    if request.method == "HEAD":
        return Response(headers=headers, status_code=status)
    return StreamingResponse(site.store.segments(key, start, end), headers=headers, status_code=status)


def reserve_upload(site, request, actor, who, size):
    # Charge the bytes actually received, including partial and failed uploads.
    # Serialize the small reservation, not the stream or disk sync.
    with site.db(actor.public) as db:
        user = who(db, request)
        need(user.id == actor.id and user.share == actor.share and Scope(db, user).can_upload())
        if not actor.public:
            return
        stamp = now()
        db.execute("DELETE FROM public_usage WHERE stamp<=?", (stamp - 86400000,))
        used = db.execute(
            "SELECT COALESCE(SUM(size),0) FROM public_usage WHERE link=?", (user.share,)
        ).fetchone()[0]
        need(used + size <= 512 << 20, "此公开链接近 24 小时的附件容量已用完", 429)
        db.execute("INSERT INTO public_usage VALUES(?,?,?)", (user.share, size, stamp))


async def upload(request, site, actor, who, part):
    with site.db() as db:
        s = Scope(db, actor)
        need(s.can_upload())
        if actor.sid.startswith("api:"):
            need(actor.sid.startswith("api:1:"))
    store = uploader(site, actor.id, actor.sid if actor.sid.startswith("api:") else None)
    if part:
        need(re.fullmatch("[a-f0-9]{64}", part))
        if request.method == "GET":
            return JSONResponse(await run_in_threadpool(store.partial_info, part))
        m = re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)", request.headers.get("Content-Range", ""))
        need(m and request.method == "PUT", "上传范围无效", 400)
        start, end, total = map(int, m.groups())
        size = end + 1 - start
        need(
            0 < size <= PART
            and total >= end + 1
            and start % PART == 0
            and size == min(PART, total - start),
            "分片范围无效",
            400,
        )
    else:
        total = size = int(request.headers.get("Content-Length", "0"))
        need(request.method == "POST" and size > 0, "缺少文件长度", 400)
    need(not MAX_FILE or total <= MAX_FILE, "文件大小超过部署设定", 413)
    if actor.public:
        need(total <= 128 << 20, "匿名上传单文件最多 128 MB", 413)
        with site.db() as db:
            sent = db.execute(
                "SELECT COALESCE(SUM(size),0) FROM public_usage WHERE link=? AND stamp>?",
                (actor.share, now() - 86400000),
            ).fetchone()[0]
            need(sent + size <= 512 << 20, "此公开链接近 24 小时的附件容量已用完", 429)
    mime = request.headers.get("Content-Type", "").split(";")[0]
    need(size <= PART, "请使用分片上传", 413)
    data = bytearray()
    async for chunk in request.stream():
        need(len(data) + len(chunk) <= size, "数据长度超出范围", 400)
        data.extend(chunk)
    need(len(data) == size, "数据不完整", 400)
    async with site.uploads:
        await run_in_threadpool(reserve_upload, site, request, actor, who, size)
        if part:
            result = await run_in_threadpool(store.partial, part, start, total, data, mime)
        else:
            store.parts.mkdir(parents=True, exist_ok=True)
            result = {"id": await run_in_threadpool(store.add_asset, io.BytesIO(data), size, mime)}
        if asset := result.get("id"):
            with site.db(True) as db:
                user = who(db, request)
                need(user.id == actor.id and Scope(db, user).can_upload())
                if user.sid.startswith("api:"):
                    from .connections import pat_policy
                    from .tool_policy import note_upload
                    policy=pat_policy(db,user)
                    need("upload" in policy["rights"])
                    note_upload(Scope(db,user),policy,asset)
                db.execute("INSERT OR REPLACE INTO media VALUES(?,?,?)", (asset, user.id, now()))
    return JSONResponse(result)
