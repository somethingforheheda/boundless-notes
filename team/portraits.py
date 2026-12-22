"""Account pictures are separate from notebook files and never sent to a model."""

from __future__ import annotations

import base64
import binascii
import re
import struct
import zlib

from .core import audit, digest, dump, ident, load, need, uid

# v1 face, skin, hair, hair ink, eyes, glasses, smile, accessory, clothes,
# fabric, background and horizontal flip. The browser owns the SVG paths.
RECIPE = re.compile(r"[a-d]1:[0-3][0-5][0-9ab][0-7][0-3][0-4][0-4][0-5][0-4][0-8][0-9ab][01]")
SIZE = 192
RGB_BYTES = 3 * SIZE * SIZE


def guest_key(user_id):
    """The randomly assigned guest id seeds the art for the lifetime of the visit."""
    return "g" + digest("visitor-art/" + user_id)[:8]


def image_png(value):
    """Accept only a square of RGB pixels. Build the PNG without any file metadata."""
    need(isinstance(value, str) and len(value) == 4 * (RGB_BYTES // 3), "请重新选择图片", 422)
    try:
        raw = base64.b64decode(value, validate=True)
    except (ValueError, binascii.Error):
        raw = b""
    need(len(raw) == RGB_BYTES, "头像像素不完整", 422)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    stride = SIZE * 3
    scanlines = b"".join(b"\0" + raw[i : i + stride] for i in range(0, len(raw), stride))
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(scanlines, 6))
        + chunk(b"IEND", b"")
    )


def save_portrait(db, u, m):
    need(not u.public and not u.sid.startswith("api:") and not m.get("user"))
    need(m.get("previous") == u.portrait, "头像已经在其他设备更新，请重新打开设置", 409)
    choice = m.get("portrait")
    need(isinstance(choice, str) and len(choice) <= 20, "头像格式不正确", 422)
    if choice == "photo":
        png = image_png(m.get("pixels"))
        choice = "photo:" + uid()
        db.execute("INSERT OR REPLACE INTO portrait_images VALUES(?,?,?)", (u.id, choice, png))
    else:
        need((not choice or RECIPE.fullmatch(choice)) and "pixels" not in m, "请使用内置头像或上传照片", 422)
        if u.portrait.startswith("photo:"):
            db.execute("DELETE FROM portrait_images WHERE user=?", (u.id,))
    prefs = load(db.execute("SELECT prefs FROM users WHERE id=?", (u.id,)).fetchone()[0])
    if choice:
        prefs["portrait"] = choice
    else:
        prefs.pop("portrait", None)
    db.execute("UPDATE users SET prefs=? WHERE id=?", (dump(prefs), u.id))
    audit(db, u, "portrait-save", u.id)
    return {"portrait": choice}


def read_photo(scope, m):
    from .access import Scope, account

    u, db = scope.u, scope.db
    other, version, pid = m.get("user"), m.get("portrait"), m.get("page")
    need(not u.public and not u.sid.startswith("api:") and ident(other) and isinstance(version, str))
    target = account(db, other)
    need(not target.public and version == target.portrait and version.startswith("photo:"))
    # Membership and a shared page are the same visibility boundaries as the directory and live peers.
    if u.id != other and not (u.admin or u.member and target.member):
        need(ident(pid) and scope.role(pid) and Scope(db, target, scope).role(pid))
    row = db.execute(
        "SELECT png FROM portrait_images WHERE user=? AND version=?", (other, version)
    ).fetchone()
    need(row, "头像已更新", 404)
    return {"png": base64.b64encode(row[0]).decode("ascii")}
