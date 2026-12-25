// Auto-generated from web/migration.ts by ops/web-build.ts. Do not edit directly.
import {workspace, newPage, block, createDB, col, row, parseDelimited, inferType, parseCell, setCell, escapeText, validateDoc, uid, newView, colors, importedCaption} from './model.js'
import {filePath} from './archive.js'
const directory = (path) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const base = (path) => path.split("/").at(-1);
const stem = (path) => path.replace(/\.[^./]+$/, "").replace(/([a-f0-9]{32})_all$/i, "$1");
const displayName = (name) => name.replace(/(?:\s+|^)[a-f0-9]{32}(?:_all)?$/i, "").trim() || name;
const ext = (path) => path.split(".").at(-1).toLowerCase();
const mediaTypes = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  ogv: "video/ogg",
  m4a: "audio/mp4",
  mp3: "audio/mpeg",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  flac: "audio/flac",
  pdf: "application/pdf"
};
function relativePath(source, target) {
  const from = directory(source).split("/").filter(Boolean), to = target.split("/");
  while (from.length && from[0] === to[0]) {
    from.shift();
    to.shift();
  }
  return "../".repeat(from.length) + to.map((x) => encodeURIComponent(x).replaceAll("(", "%28").replaceAll(")", "%29")).join("/");
}
function resolveLink(source, link) {
  const name = link.trim().replace(/^<|>$/g, "").split(/[?#]/)[0];
  if (!name || /^([a-z][a-z\d+.-]*:|\/|\\)/i.test(name)) return "";
  try {
    const parts = directory(source).split("/").filter(Boolean);
    for (const item of decodeURIComponent(name).split("/")) {
      if (!item || item === ".") continue;
      if (item === "..") {
        if (!parts.length) return "";
        parts.pop();
      } else parts.push(item);
    }
    return filePath(parts.join("/"));
  } catch {
    return "";
  }
}
function ensureActive(signal) {
  if (signal?.aborted) throw new DOMException("\u5DF2\u53D6\u6D88", "AbortError");
}
const notionId = (path) => base(stem(path)).match(/(?:^|\s)([a-f0-9]{32})$/i)?.[1];
const folderName = (path) => stem(path).replace(/\s+[a-f0-9]{32}$/i, "");
const dateValue = (s) => s.replace(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/, (_, y, m, d) => y + "-" + m.padStart(2, "0") + "-" + d.padStart(2, "0"));
function tableViews(db, settings) {
  if (!Array.isArray(settings?.views)) return [];
  const field = (name) => db.columns.find((c) => c.name === name)?.id;
  return settings.views.filter((v) => v.type === "table" && typeof v.name === "string").map((v) => {
    const view = newView("table", v.name);
    view.wrapAll = v.wrapAll === true;
    view.compactTitle = v.compactTitle === true;
    view.columnOrder = (v.displayProperties || []).map(field).filter(Boolean);
    if (view.columnOrder.length) view.hidden = db.columns.filter((c) => c.type !== "title" && !view.columnOrder.includes(c.id)).map((c) => c.id);
    for (const [name, width] of Object.entries(v.columnWidths || {})) {
      if (field(name) && Number.isFinite(width)) view.widths[field(name)] = Math.max(82, Math.min(1e3, width));
    }
    for (const s of v.sorts || []) if (field(s.property)) view.sorts.push({ col: field(s.property), desc: s.direction === "descending" });
    for (const f of v.advancedFilter?.filters || []) {
      if (field(f.property) && ["enum_is", "enum_is_not"].includes(f.operator) && typeof f.value?.value === "string") {
        view.filters.push({ col: field(f.property), op: f.operator === "enum_is" ? "eq" : "neq", value: f.value.value });
      }
    }
    if (v.advancedFilter?.operator === "or") view.logic = "or";
    return view;
  });
}
function importTable(doc, p, source, raw, getFile, settings) {
  const rows = parseDelimited(raw, ext(source.path) === "tsv" ? "	" : ",");
  const names = rows.shift() || [];
  if (!names.length) throw Error("\u8868\u683C\u6CA1\u6709\u5217\u540D " + base(source.path));
  const taken = /* @__PURE__ */ new Set();
  for (let i = 0; i < names.length; i++) {
    const proposed = names[i].trim() || "\u5217 " + (i + 1);
    let name = proposed, k = 2;
    while (taken.has(name)) name = proposed + " " + k++;
    taken.add(name);
    names[i] = name;
  }
  const configured = names.findIndex((x) => settings?.schema?.[x]?.type === "title");
  const initial = configured >= 0 ? configured : Math.max(0, names.findIndex((x) => /^(名称|名字|标题|姓名|name|title)$/i.test(x)));
  function attached(value) {
    return value.split(/,\s+/).map((part) => getFile(source.path, part.match(/^!?\[.*?\]\((.+)\)$/)?.[1] || part, false));
  }
  const columns = names.map((name, i) => {
    if (i === initial) return col("title", name);
    const values = rows.map((r) => r[i]?.trim()).filter(Boolean);
    const spec = settings?.schema?.[name];
    let kind = inferType(values.map(dateValue));
    if (values.length && values.every((v) => attached(v).every(Boolean))) kind = "file";
    else if (["text", "url", "select", "multi_select", "date"].includes(spec?.type)) kind = spec.type === "multi_select" ? "multi" : spec.type;
    else if (/^(状态|阶段|status)$/i.test(name)) kind = "status";
    else if (/^(标签|分类标签|tags|multi-select)$/i.test(name)) kind = "multi";
    else if (/^(类别|类型|type|category|select)$/i.test(name)) kind = "select";
    else if (kind === "text" && values.length && values.every((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))) kind = "email";
    if (kind === "date" && values.some((v) => !parseCell(doc, { type: kind }, dateValue(v)))) kind = "text";
    const c = col(kind, name, void 0, kind === "status" ? { options: [] } : void 0);
    if (["select", "multi"].includes(kind) && Array.isArray(spec?.options)) {
      c.options = spec.options.filter((o) => typeof o.name === "string").map((o) => ({ name: o.name, color: colors.includes(o.color) ? o.color : "gray" }));
    }
    return c;
  });
  const titleCol = columns[initial];
  p.database = true;
  p.full = true;
  const b = createDB(doc, p, p.title, [titleCol, ...columns.filter((c) => c !== titleCol)]);
  p.blocks = [b];
  const db = doc.dbs[b.db], records = /* @__PURE__ */ new Map(), metadata = /* @__PURE__ */ new Map();
  if (typeof settings?.description === "string") db.description = settings.description;
  if (settings?.singleToolbar === true) b.singleToolbar = true;
  const views = tableViews(db, settings);
  if (views.length) b.views = views;
  for (const fields of rows) {
    if (!fields.some(Boolean)) continue;
    if (fields.length > columns.length) throw Error(base(source.path) + " \u6709\u4E00\u884C\u8D85\u51FA\u5217\u6570\uFF0C\u8BF7\u68C0\u67E5 CSV \u6587\u4EF6\u3002");
    const title = fields[initial] || "";
    const record = row(doc, db, title);
    metadata.set(record.id, new Set(names.map((name, i) => name + ": " + (fields[i] || ""))));
    columns.forEach((c, i) => {
      if (c === titleCol) return;
      const value = fields[i] || "";
      if (c.type === "file") {
        const files = attached(value).filter(Boolean).map((f) => getFile(source.path, relativePath(source.path, f.path), true));
        if (files.length) setCell(doc, record, c, files);
      } else setCell(doc, record, c, parseCell(doc, c, c.type === "date" ? dateValue(value) : value));
    });
    const key = title.normalize("NFC").trim();
    if (!records.has(key)) records.set(key, []);
    records.get(key).push(record);
  }
  if (Array.isArray(settings?.recordOrder)) {
    const order = new Map(settings.recordOrder.map((title, index) => [title, index]));
    db.order.sort((a, b2) => (order.get(doc.pages[a].title) ?? Infinity) - (order.get(doc.pages[b2].title) ?? Infinity));
    db.order.forEach((id, i) => doc.pages[id].num = i + 1);
  }
  return { db, records, metadata };
}
async function prepareMigration(sources, title, parse, signal, notify) {
  const doc = workspace();
  let root = newPage(title || "\u5BFC\u5165\u7684\u7B14\u8BB0", null, { icon: "\u{1F4E6}", blocks: [] });
  doc.home = root.id;
  doc.pages[root.id] = root;
  const all = new Map(sources.map((f) => [f.path, f]));
  const pages = /* @__PURE__ */ new Map(), byStem = /* @__PURE__ */ new Map(), dbs = /* @__PURE__ */ new Map(), attachments = /* @__PURE__ */ new Map();
  const documents = sources.filter((f) => /\.(md|markdown|csv|tsv)$/i.test(f.path));
  const tables = documents.filter((f) => /\.(csv|tsv)$/i.test(f.path));
  const notes = documents.filter((f) => /\.m(?:arkdown|d)$/i.test(f.path));
  if (!documents.length) throw Error("\u627E\u4E0D\u5230 Markdown \u6216 CSV \u6587\u4EF6\u3002\u8BF7\u5BFC\u51FA Markdown & CSV\uFF0C\u5982\u6709\u5185\u5C42 ZIP \u8BF7\u5148\u89E3\u538B\u3002");
  if (documents.reduce((a, f) => a + f.size, 0) > 128 * 1024 * 1024) throw Error("Markdown \u548C CSV \u603B\u91CF\u8D85\u8FC7 128 MiB\uFF0C\u8BF7\u5206\u6279\u5BFC\u5165\u3002\u56FE\u7247\u548C\u89C6\u9891\u4E0D\u8BA1\u5165\u6B64\u503C\u3002");
  const paths = new Set(documents.map((f) => f.path));
  const aliases = /* @__PURE__ */ new Map(), views = /* @__PURE__ */ new Map();
  let layout = {};
  const manifest = sources.find((f) => ["boundless-layout.json", "inkstone-layout.json"].includes(base(f.path)));
  if (manifest && manifest.size <= 4 * 1024 * 1024) {
    const data = JSON.parse(await (await manifest.read(signal)).text());
    if (["boundless-layout-v1", "inkstone-layout-v1"].includes(data?.format)) layout = data.pages || {};
  }
  const settings = (path) => layout[notionId(path)] || {};
  for (const f of documents) {
    const key = stem(f.path), short = folderName(f.path);
    if (short === key) continue;
    if (!aliases.has(short)) aliases.set(short, key);
    else if (aliases.get(short) !== key) aliases.set(short, null);
  }
  function owner(folder) {
    return byStem.has(folder) || dbs.has(folder) ? folder : aliases.get(folder) || folder;
  }
  const candidates = /* @__PURE__ */ new Map();
  for (const f of tables) {
    if (!notionId(f.path) || !paths.has(stem(f.path) + "_all.csv") || /_all\.csv$/i.test(f.path)) continue;
    const key = directory(f.path) + "/" + f.size;
    if (!candidates.has(key)) candidates.set(key, []);
    candidates.get(key).push(f);
  }
  for (const f of tables) {
    const source = settings(f.path).source;
    if (!notionId(f.path) || paths.has(stem(f.path) + "_all.csv") || !source && !/^(无标题|Untitled)$/i.test(displayName(base(stem(f.path))))) continue;
    const matches = (candidates.get(directory(f.path) + "/" + f.size) || []).filter((x) => !source || notionId(x.path) === source);
    if (matches.length !== 1) continue;
    const other = matches[0];
    const viewText = await (await f.read(signal)).text();
    if (viewText === await (await other.read(signal)).text()) views.set(f.path, other.path);
  }
  const fileFor = (path, url, attach) => {
    const src = all.get(resolveLink(path, url));
    if (!src || paths.has(src.path) || !src.size) return null;
    if (!attach) return src;
    if (!attachments.has(src.path)) {
      const media2 = { name: base(src.path), mime: mediaTypes[ext(src.path)] || "application/octet-stream", size: src.size };
      attachments.set(src.path, { src, media: media2 });
    }
    return attachments.get(src.path).media;
  };
  const docs = [...tables.sort((a, b) => Number(/_all\.csv$/i.test(b.path)) - Number(/_all\.csv$/i.test(a.path))), ...notes.sort((a, b) => a.path.split("/").length - b.path.split("/").length)];
  const bodies = [];
  let counter = 0;
  for (const file of docs) {
    ensureActive(signal);
    notify?.(++counter, docs.length, file.path);
    if (views.has(file.path)) continue;
    const key = stem(file.path), database = /\.(csv|tsv)$/i.test(file.path), name = displayName(base(key));
    if (database && dbs.has(key)) {
      pages.set(file.path, byStem.get(key));
      continue;
    }
    let text = (await (await file.read(signal)).text()).replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
    const heading = !database && text.match(/^# (.+)(?:\n|$)/);
    if (heading) text = text.slice(heading[0].length).replace(/^\n/, "");
    const label = (heading?.[1]?.trim() || name).normalize("NFC");
    const table = dbs.get(owner(directory(file.path)));
    const queue = database ? null : table?.records.get(label);
    const p = queue?.shift() || newPage(label, null, { blocks: [] });
    const style = settings(file.path);
    if (notionId(file.path)) p.notionLayout = true;
    if (typeof style.icon === "string" && style.icon.length <= 24) p.icon = style.icon;
    if (style.full === true) p.full = true;
    if (typeof style.cover === "string") {
      const cover = fileFor(file.path, style.cover, true);
      if (cover?.mime.startsWith("image/")) {
        p.cover = cover;
        p.position = Number.isFinite(style.position) ? Math.max(0, Math.min(100, style.position)) : 50;
      }
    }
    pages.set(file.path, p);
    byStem.set(key, p);
    doc.pages[p.id] = p;
    if (database) dbs.set(key, importTable(doc, p, file, text, fileFor, style));
    else {
      const meta = table?.metadata.get(p.id);
      const prefix = text.match(/^([\s\S]+?)(?:\n\n|\n?$)/);
      if (notionId(file.path) && meta && prefix && prefix[1].split("\n").every((line) => meta.has(line))) text = text.slice(prefix[0].length);
      bodies.push({ p, file, text });
    }
  }
  for (const [path, source] of views) pages.set(path, pages.get(source));
  for (const [path, p] of pages) {
    if (p.db || views.has(path)) continue;
    let folder = directory(path), parent;
    while (folder) {
      parent = byStem.get(owner(folder));
      if (parent && parent !== p && !parent.database) break;
      parent = null;
      folder = directory(folder);
    }
    p.parent = (parent || root).id;
  }
  let unresolved = 0;
  const inlines = [];
  for (const { p, file, text } of bodies) {
    ensureActive(signal);
    const out = [], pending = [];
    let inCode = false, aside = null;
    const flush = () => {
      while (pending[0] === "") pending.shift();
      while (pending.at(-1) === "") pending.pop();
      if (!pending.length) return;
      const blocks = parse(pending.join("\n"));
      let lastLine = null;
      for (const b of blocks) {
        if (b.type !== "code" && b.html) b.html = b.html.replace(/\[([^\]<]+)\]\(([^)<]+)\)/g, (full, label, link) => {
          const target = pages.get(resolveLink(file.path, link.replaceAll("&amp;", "&")));
          return target ? '<a href="#/' + target.id + '" class="mention" data-ref="' + target.id + '">' + label + "</a>" : full;
        });
        if (p.notionLayout && b.type === "text" && b.html && lastLine && lastLine.depth === b.depth) {
          lastLine.html += "<br>" + b.html;
        } else {
          out.push(b);
          lastLine = b.type === "text" && b.html ? b : null;
        }
      }
      pending.length = 0;
    };
    for (const line of text.split("\n")) {
      if (/^\s*```/.test(line)) {
        inCode = !inCode;
        pending.push(line);
        continue;
      }
      if (inCode) {
        pending.push(line);
        continue;
      }
      if (/^\s*<aside[ >]/i.test(line)) {
        flush();
        aside = [];
      }
      if (aside) {
        aside.push(line.replace(/<[^>]*>/g, "").trim());
        if (/<\/aside>/i.test(line)) {
          const lines = aside.filter(Boolean);
          const emoji = new RegExp("^\\p{Extended_Pictographic}[\\uFE0F\\u200D\\p{Extended_Pictographic}\\p{Emoji_Modifier}]*$", "u").test(lines[0] || "") ? lines.shift() : "\u{1F4A1}";
          const html = lines.map((line2) => parse(line2).map((b) => b.html || escapeText(line2)).join("<br>")).join("<br><br>");
          out.push(block("callout", "", { emoji, html }));
          aside = null;
        }
        continue;
      }
      const match = line.trim().match(/^(!?)\[([^\]]*)\]\((.+)\)$/);
      if (match && !/^(https?:|mailto:|#)/i.test(match[3])) {
        const [, image, caption, link] = match;
        const dest = resolveLink(file.path, link);
        const target = pages.get(dest);
        if (target && target !== p) {
          flush();
          if (target.database && (views.has(dest) || settings(dest).inline === true)) {
            const source = target.blocks[0], db = doc.dbs[source.db];
            if (views.has(dest)) {
              const configured = tableViews(db, settings(dest));
              out.push(block("database", "", { db: db.id, linked: true, hideTitle: settings(dest).hideTitle === true, views: configured.length ? configured : [newView()] }));
            } else if (target.parent === p.id && !inlines.some((x) => x.target === target)) {
              inlines.push({ p, target, db });
              out.push(source);
            } else out.push(block("link", "", { page: target.id }));
            continue;
          }
          const owned = target.parent === p.id && !target.db && !out.some((b) => b.type === "page" && b.page === target.id);
          out.push(block(owned ? "page" : "link", "", { page: target.id }));
          continue;
        }
        const media2 = fileFor(file.path, link, true);
        if (media2) {
          flush();
          const kind = media2.mime.split("/")[0];
          out.push(block(["image", "video", "audio"].includes(kind) ? kind : "file", "", { media: media2, alt: caption, caption: caption !== media2.name ? caption : "" }));
          continue;
        }
        unresolved++;
      }
      pending.push(line);
    }
    if (aside) pending.push(...aside);
    flush();
    p.blocks = out;
    const style = settings(file.path);
    if (style.pairedImages === true) {
      const images = out.flatMap((b, i) => b.type === "image" ? [i] : []);
      for (let n = 0; n + 1 < images.length; n += 2) {
        const a = images[n], b = images[n + 1];
        if (b > a + 2 || b === a + 2 && out[a + 1].type !== "text") continue;
        const columns = uid();
        for (const [index, side] of [[a, 0], [b, 1]]) {
          Object.assign(out[index], { columns, side });
          const caption = out[index + 1];
          if (caption?.type === "text" && caption.html) {
            Object.assign(caption, { columns, side, mediaCaption: true });
            if (out[index].caption === caption.html) out[index].caption = "";
          }
        }
      }
    }
    const callouts = out.filter((b) => b.type === "callout");
    callouts.forEach((b, i) => {
      const color = style.callouts?.[i];
      if (colors.includes(color)) {
        b.color = color;
        b.bg = true;
      }
    });
    if (Array.isArray(style.columns)) for (const group of style.columns) {
      const { start, split, end, ratio } = group;
      if (![start, split, end].every(Number.isInteger) || start < 0 || start >= split || split >= end || end > out.length) continue;
      const columns = uid();
      for (let i = start; i < end; i++) Object.assign(out[i], { columns, side: i < split ? 0 : 1, columnRatio: Number.isFinite(ratio) ? Math.max(20, Math.min(80, ratio)) : 50 });
    }
    if (out.some((b) => b.columns)) {
      p.columnLayout = true;
      p.blocks = out.filter((b, i) => !(b.columns && b.type === "text" && !b.html && out[i + 1]?.type === "h2" && b.side === out[i + 1].side));
    }
    if (p.notionLayout) {
      p.blocks = p.blocks.filter((b, i, list) => b.type !== "text" || b.html || b.columns || list[i - 1]?.type === "code" || list[i + 1]?.type === "code");
      p.blocks.forEach((b, i) => {
        const next = p.blocks[i + 1], kind = importedCaption(b, next);
        if (kind === "paragraph") next.mediaCaption = true;
        if (kind) b.caption = "";
      });
      if (Number.isInteger(style.spaceBeforeTable) && style.spaceBeforeTable > 0) {
        const at = p.blocks.findIndex((b) => b.type === "page" && doc.pages[b.page]?.database);
        if (at >= 0) p.blocks.splice(at, 0, ...Array.from({ length: Math.min(4, style.spaceBeforeTable) }, () => block()));
      }
    }
  }
  for (const { p, target, db } of inlines) {
    db.page = p.id;
    for (const child of Object.values(doc.pages)) {
      if (child.parent === target.id) child.parent = p.id;
      for (const b of child.blocks) {
        if (b.page === target.id) {
          b.type = "link";
          b.page = p.id;
        }
        if (b.html?.includes(target.id)) b.html = b.html.replaceAll("#/" + target.id, "#/" + p.id).replaceAll('data-ref="' + target.id + '"', 'data-ref="' + p.id + '"');
      }
    }
    delete doc.pages[target.id];
  }
  const linked = new Set(Object.values(doc.pages).flatMap((p) => p.blocks.filter((b) => b.type === "page").map((b) => b.page)));
  for (const p of Object.values(doc.pages)) {
    if (p.parent && !p.db && !linked.has(p.id)) doc.pages[p.parent].blocks.push(block("page", "", { page: p.id }));
  }
  if (root.blocks.length === 1) {
    const landing = doc.pages[root.blocks[0].page];
    const file = notes.find((f) => pages.get(f.path) === landing);
    if (file && notionId(file.path) && (settings(file.path).landing || documents.some((f) => directory(f.path) === folderName(file.path)))) {
      delete doc.pages[root.id];
      root = landing;
      root.parent = null;
      doc.home = root.id;
    }
  }
  for (const p of Object.values(doc.pages)) if (!p.blocks.length) p.blocks.push(block());
  validateDoc(doc);
  const media = [...attachments.values()];
  return {
    doc,
    root,
    media,
    unresolved,
    mediaBytes: media.reduce((n, m) => n + m.src.size, 0),
    rows: Object.values(doc.pages).filter((p) => p.db).length,
    tables: dbs.size,
    notes: notes.length
  };
}
async function saveMigration(plan, store, signal, notify) {
  for (let i = 0; i < plan.media.length; i++) {
    ensureActive(signal);
    const { media, src } = plan.media[i];
    notify?.(i, plan.media.length, media.name, 0);
    const blob = await src.read(signal);
    if (blob.size !== src.size) throw Error("\u6587\u4EF6\u5927\u5C0F\u53D1\u751F\u53D8\u5316 " + media.name);
    const data = new File([blob], media.name, { type: media.mime });
    const saved = await store.upload(data, (n) => notify?.(i, plan.media.length, media.name, n), signal);
    media.asset = saved.asset;
  }
  ensureActive(signal);
  return plan.doc;
}
function safePart(text, fallback) {
  const clean = String(text || "").normalize("NFC").replace(/[/\\:*?"<>|\u0000-\u001f]/g, "-").trim().replace(/^\.+|\.+$/g, "");
  return [...clean || fallback].slice(0, 52).join("");
}
function suffix(id) {
  let n = 0n;
  for (const ch of id) n = n * 131n + BigInt(ch.codePointAt(0)) & (1n << 128n) - 1n;
  return n.toString(16).padStart(32, "0");
}
function exportEntries(doc, active, render, display, delimited, loadFile) {
  const ids = new Set(active.map((p) => p.id)), paths = /* @__PURE__ */ new Map(), tables = /* @__PURE__ */ new Map(), assets = /* @__PURE__ */ new Map();
  function tablePath(db) {
    if (tables.has(db.id)) return tables.get(db.id);
    const owner = doc.pages[db.page];
    let path;
    if (owner?.database) path = notePath(owner);
    else path = stem(notePath(owner)) + "/" + safePart(db.title, "Database") + " " + suffix(db.id) + ".csv";
    tables.set(db.id, path);
    return path;
  }
  function notePath(p) {
    if (paths.has(p.id)) return paths.get(p.id);
    const file = safePart(p.title, "Untitled") + " " + suffix(p.id) + (p.database ? ".csv" : ".md");
    const parent = doc.pages[p.parent];
    const folder = p.db ? tablePath(doc.dbs[p.db]) : parent && ids.has(parent.id) ? notePath(parent) : "";
    const path = folder ? stem(folder) + "/" + file : file;
    paths.set(p.id, path);
    return path;
  }
  function mediaPath(m, from) {
    if (m.url) return m.url;
    if (!m.asset) return "";
    if (!assets.has(m.asset)) {
      const extension = /\.([a-zA-Z0-9]{1,12})$/.exec(m.name || "")?.[0] || "";
      const filename = safePart(extension ? m.name.slice(0, -extension.length) : m.name, "File") + extension;
      assets.set(m.asset, "assets/" + m.asset + "-" + filename);
    }
    return relativePath(from, assets.get(m.asset));
  }
  const out = [];
  for (const p of active) {
    if (p.database) continue;
    const path = notePath(p);
    const opts = {
      doc,
      relativePage: (ref) => ids.has(ref.id) ? relativePath(path, notePath(ref)) : "",
      media: (m) => mediaPath(m, path),
      database: (db) => relativePath(path, tablePath(db))
    };
    let data = render(p, opts);
    if (p.cover?.asset) data += "\n\n![Cover](" + mediaPath(p.cover, path) + ")";
    out.push({ path, data });
  }
  for (const db of Object.values(doc.dbs)) {
    if (db.trash || !ids.has(db.page)) continue;
    const path = tablePath(db);
    const matrix = [db.columns.map((c) => c.name)];
    for (const id of db.order) {
      if (!ids.has(id)) continue;
      const record = doc.pages[id];
      matrix.push(db.columns.map((c) => c.type === "file" ? (record.props[c.id] || []).map((m) => mediaPath(m, path)).join(", ") : display(doc, record, c)));
    }
    out.push({ path, data: "\uFEFF" + delimited(matrix, ",", true) });
  }
  for (const [id, path] of assets) out.push({ path, data: () => loadFile(id) });
  return out;
}
export {exportEntries, prepareMigration, relativePath, resolveLink, saveMigration}
