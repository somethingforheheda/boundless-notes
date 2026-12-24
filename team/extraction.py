"""Explicit file context only. No URL fetches or persistence."""

import asyncio
import io
import zipfile

from starlette.responses import JSONResponse

from .core import Problem, need
from .http import check, resolve_site, who


def extract_text(kind, raw):
    try:
        if kind == "pdf":
            import pypdf

            reader = pypdf.PdfReader(io.BytesIO(raw), strict=True)
            need(not reader.is_encrypted, "请提供未加密的文件", 422)
            need(len(reader.pages) < 301, "PDF 页数超过 300 页，请拆分", 413)
            chunks = []
            length = 0
            for page in reader.pages:
                value = page.extract_text() or ""
                chunks.append(value)
                length += len(value)
                need(length < 170000, "文字超过 17 万字，请拆分", 413)
            out = "\n".join(chunks)
        elif kind == "docx":
            from xml.etree import ElementTree

            with zipfile.ZipFile(io.BytesIO(raw)) as doc:
                item = doc.getinfo("word/document.xml")
                need(item.file_size <= 15 << 20, "Word 文档内容太大", 413)
                data = doc.read(item)
                need(b"<!DOCTYPE" not in data.upper())
                tree = ElementTree.fromstring(data)
                ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
                out = "\n".join(
                    "".join(t.text or "" for t in p.iter(ns + "t")) for p in tree.iter(ns + "p")
                )
        else:
            raise Problem("文件类型不支持", 422)
        need(out.strip(), "未提取到文本，扫描件可改用图片", 422)
        need(len(out) < 180000, "文件文字过长", 413)
        return out
    except Problem:
        raise
    except Exception:
        raise Problem("无法读取文档，请检查格式", 422) from None


async def extract(r):
    site = resolve_site(r)
    check(site, r, True)
    with site.db() as db:
        u = who(db, r)
        need(not u.public and not u.sid.startswith("api:"))
        site.limits.rate(("extract", u.id), 20)
    data = bytearray()
    async for chunk in r.stream():
        data.extend(chunk)
        need(len(data) <= 15 << 20, "文件太大", 413)
    kind = r.headers.get("X-Document-Type")
    async with site.model_slots:
        return JSONResponse({"text": await asyncio.to_thread(extract_text, kind, data)})
