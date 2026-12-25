// Auto-generated from web/transfer.ts by ops/web-build.ts. Do not edit directly.
import {S, title, change, replaceWorkspace, exportAll, flush, pageURL} from './state.js'
import {workspaceName, clone, col, createDB, block, newPage, row, types, readOnly, display, visibleCols, parseDelimited, delimited, inferType, parseCell, setCell, query, trashed, safeURL, pages} from './model.js'
import {plain, cleanHTML, parseMarkdown} from './rich.js'
import {h, div, span, btn, ib, icon, item, field, label, line, note, input, select, toggle, modal, modalHead, closeModal, confirmAction, promptText, pickFiles, toast, L, download, fail, grow, copyText, sizeText} from './ui.js'
import {uniqueName, typeName} from './properties.js'
import {readZip, writeZip, directoryFiles} from './archive.js'
import {prepareMigration, saveMigration, exportEntries} from './migration.js'
function safeFilename(name, fallback = "Untitled") {
  const raw = String(name || "");
  const m = raw.match(/^(.*?)(\.[a-zA-Z0-9]{1,12})$/);
  const stem = m ? m[1] : raw, ext = m ? m[2] : "";
  const clean = stem.replace(/[\u0000-\u001f/\\:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+|\.+$/g, "");
  return (clean || fallback).slice(0, Math.max(1, 120 - ext.length)) + ext;
}
function parseImportedNote(text, filename = "") {
  const clean = String(text ?? "").replace(/^\uFEFF/, "");
  const head = clean.match(/^# ([^\r\n]+)(?:\r?\n|$)/);
  const title2 = head?.[1]?.trim() || filename.replace(/\.[^.]+$/, "") || "Untitled";
  const body = head ? clean.slice(head[0].length).trimStart() : clean;
  return { title: title2, body };
}
function saveText(name, text, type = "text/plain") {
  download(new Blob([text], { type: type + ";charset=utf-8" }), safeFilename(name));
}
function md(html, options) {
  const root = div("");
  root.innerHTML = cleanHTML(html);
  function render(el) {
    if (el.nodeType === 3) return el.data;
    const content = Array.from(el.childNodes).map(render).join("");
    switch (el.nodeName) {
      case "B":
      case "STRONG":
        return "**" + content + "**";
      case "I":
      case "EM":
        return "*" + content + "*";
      case "S":
      case "STRIKE":
      case "DEL":
        return "~~" + content + "~~";
      case "A": {
        if (el.dataset.ref && options?.relativePage) {
          const ref = options.doc.pages[el.dataset.ref];
          const path = ref && options.relativePage(ref);
          return path ? "[" + content + "](" + path + ")" : content;
        }
        const href = el.getAttribute("href");
        return href ? "[" + content + "](" + href + ")" : content;
      }
      case "SPAN":
        return el.dataset?.blEquation === "1" ? "$" + content + "$" : content;
      case "BR":
        return "\n";
      case "CODE":
        return "`" + content + "`";
      default:
        return content;
    }
  }
  return render(root);
}
function mdTable(rows) {
  if (!rows.length) return "";
  const line2 = (r) => "| " + r.map((v) => String(v || "").replace(/\|/g, "\\|").replaceAll("\n", "<br>")).join(" | ") + " |";
  return [line2(rows[0]), line2(rows[0].map(() => "---")), ...rows.slice(1).map(line2)].join("\n");
}
function matrix(ctx) {
  return [ctx.cols.map((c) => c.name), ...ctx.rows.map((p) => ctx.cols.map((c) => display(S.doc, p, c)))];
}
function contextFor(b) {
  const db = S.doc.dbs[b.db], v = b.views[0];
  return { db, v, b, cols: visibleCols(db, v), rows: query(S.doc, db, v) };
}
function toMarkdown(p, options = {}) {
  const out = ["# " + title(p), ""];
  const doc = options.doc || S.doc;
  if (p.db && !options.relativePage) for (const c of doc.dbs[p.db]?.columns.slice(1) || []) out.push("- **" + c.name + "** " + display(doc, p, c));
  let n = 0;
  for (const b of p.blocks) {
    const txt = md(b.html || "", options), pad = "  ".repeat(b.depth || 0);
    if (b.type !== "number") n = 0;
    let raw = txt;
    switch (b.type) {
      case "h1":
      case "h2":
      case "h3":
        raw = "#".repeat(+b.type.slice(1)) + " " + txt;
        break;
      case "todo":
        raw = "- [" + (b.checked ? "x" : " ") + "] " + txt;
        break;
      case "bullet":
        raw = "- " + txt;
        break;
      case "number":
        raw = ++n + ". " + txt;
        break;
      case "quote":
      case "callout":
        raw = "> " + (b.emoji ? b.emoji + " " : "") + txt;
        break;
      case "divider":
        raw = "---";
        break;
      case "code":
        raw = "```" + (b.language || "") + "\n" + plain(b.html) + "\n```";
        break;
      case "page":
      case "link": {
        const dest = doc.pages[b.page];
        const href = dest && !trashed(doc, dest) ? options.relativePage ? options.relativePage(dest) : pageURL(dest) : "";
        raw = href ? "[" + title(dest) + "](" + href + ")" : "";
        break;
      }
      case "bookmark":
        raw = b.url ? "[" + (b.name || b.url) + "](" + b.url + ")" : b.name || "";
        break;
      case "image":
      case "video":
      case "audio":
      case "file": {
        const m = b.media;
        if (m) raw = (b.type === "image" ? "!" : "") + "[" + (b.caption || m.name) + "](" + (options.media ? options.media(m) : m.url || (S.store.private ? location.origin + (globalThis.boundlessPath || "") + "/api/assets/" + m.asset : "attachment:" + m.asset)) + ")";
        break;
      }
      case "database": {
        const db = doc.dbs[b.db];
        if (!db || db.trash || trashed(doc, doc.pages[db.page])) break;
        if (options.database) {
          const href = options.database(db);
          raw = href ? "[" + (db.title || "Database") + "](" + href + ")" : "";
        } else {
          const ctx = S.context(b.id) || contextFor(b);
          raw = "## " + ctx.db.title + "\n\n" + mdTable(matrix(ctx));
        }
        break;
      }
      case "table":
        raw = mdTable(b.cells.map((r) => r.map((v) => md(v, options))));
        break;
      case "toggle":
        raw = "- " + txt;
        break;
    }
    out.push(pad + raw);
  }
  return out.join("\n");
}
function collectSubpages(root, seen = /* @__PURE__ */ new Set()) {
  const out = [];
  seen.add(root.id);
  const visit = (parent) => {
    const direct = Object.values(S.doc.pages).filter((x) => x && !x.db && !x.template && !trashed(S.doc, x) && x.parent === parent.id && !seen.has(x.id));
    for (const child of direct) {
      seen.add(child.id);
      out.push(child);
      visit(child);
    }
  };
  visit(root);
  return out;
}
function escHTML(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function htmlTable(rows, rawHTML = false) {
  if (!rows.length) return "";
  const fmt = (v) => rawHTML ? cleanHTML(v || "") : escHTML(v);
  const head = "<thead><tr>" + rows[0].map((v) => "<th>" + fmt(v) + "</th>").join("") + "</tr></thead>";
  const body = "<tbody>" + rows.slice(1).map((r) => "<tr>" + r.map((v) => "<td>" + fmt(v) + "</td>").join("") + "</tr>").join("") + "</tbody>";
  return "<table>" + head + body + "</table>";
}
function mediaHref(m) {
  if (!m) return "";
  if (m.url) return safeURL(m.url) || m.url;
  if (m.asset && S.store?.private) return location.origin + (globalThis.boundlessPath || "") + "/api/assets/" + m.asset;
  return "";
}
function pageHTMLSection(p, headingTag = "h1", subIds = /* @__PURE__ */ new Set()) {
  const parts = ["<" + headingTag + ">" + (p.icon ? escHTML(p.icon) + " " : "") + escHTML(title(p)) + "</" + headingTag + ">"];
  if (p.db && S.doc.dbs[p.db]) {
    const props = (S.doc.dbs[p.db].columns || []).slice(1).map((c) => "<li><strong>" + escHTML(c.name) + "</strong>: " + escHTML(display(S.doc, p, c)) + "</li>").join("");
    if (props) parts.push('<ul class="props">' + props + "</ul>");
  }
  const renderBlocks = (blocks) => {
    const out = [];
    let numIdx = 0;
    for (const b of blocks) {
      if (b.type !== "number") numIdx = 0;
      const html = cleanHTML(b.html || "");
      const indent = b.depth ? ' style="margin-left:' + b.depth * 20 + 'px"' : "";
      switch (b.type) {
        case "h1":
        case "h2":
        case "h3":
          out.push("<" + b.type + indent + ">" + html + "</" + b.type + ">");
          break;
        case "todo":
          out.push('<div class="todo"' + indent + '><input type="checkbox" disabled' + (b.checked ? " checked" : "") + "> <span>" + html + "</span></div>");
          break;
        case "bullet":
          out.push('<div class="bullet"' + indent + ">\u2022 " + html + "</div>");
          break;
        case "number":
          out.push('<div class="bullet"' + indent + ">" + ++numIdx + ". " + html + "</div>");
          break;
        case "toggle":
          out.push('<details open class="toggle"' + indent + "><summary>" + html + "</summary></details>");
          break;
        case "quote":
          out.push("<blockquote" + indent + ">" + html + "</blockquote>");
          break;
        case "callout":
          out.push('<div class="callout"' + indent + ">" + (b.emoji ? "<span>" + escHTML(b.emoji) + "</span> " : "") + html + "</div>");
          break;
        case "divider":
          out.push("<hr>");
          break;
        case "code":
          out.push("<pre><code>" + escHTML(plain(b.html || "")) + "</code></pre>");
          break;
        case "table":
          out.push(htmlTable(b.cells || [], true));
          break;
        case "page":
        case "link": {
          const dest = S.doc.pages[b.page];
          if (dest && !trashed(S.doc, dest)) {
            const href = subIds.has(dest.id) ? "#sub-" + dest.id : pageURL(dest);
            const label2 = (dest.icon ? escHTML(dest.icon) + " " : "\u{1F4C4} ") + escHTML(title(dest));
            out.push('<p class="page-ref"' + indent + '><a href="' + escHTML(href) + '">' + label2 + "</a></p>");
          }
          break;
        }
        case "database": {
          const db = S.doc.dbs[b.db];
          if (!db || db.trash || trashed(S.doc, S.doc.pages[db.page])) break;
          const ctx = S.context(b.id) || contextFor(b);
          out.push("<h3>" + escHTML(ctx.db.title || L("\u6570\u636E\u5E93", "Database")) + "</h3>" + htmlTable(matrix(ctx)));
          break;
        }
        case "bookmark":
          out.push("<p" + indent + '><a href="' + escHTML(safeURL(b.url) || "#") + '">' + escHTML(b.name || b.url) + "</a></p>");
          break;
        case "image": {
          const src = mediaHref(b.media);
          if (src) {
            const cap = b.caption ? "<figcaption>" + escHTML(b.caption) + "</figcaption>" : "";
            out.push("<figure" + indent + '><img src="' + escHTML(src) + '" alt="' + escHTML(b.caption || b.media?.name || "") + '">' + cap + "</figure>");
          }
          break;
        }
        case "video":
        case "audio":
        case "file": {
          const src = mediaHref(b.media);
          const name = b.caption || b.media?.name || b.type;
          if (src) out.push('<p class="attachment"' + indent + '>\u{1F4CE} <a href="' + escHTML(src) + '">' + escHTML(name) + "</a></p>");
          else if (name) out.push('<p class="attachment"' + indent + ">\u{1F4CE} " + escHTML(name) + "</p>");
          break;
        }
        default:
          if (html) out.push("<p" + indent + ">" + html + "</p>");
          break;
      }
    }
    return out.join("\n");
  };
  const allBlocks = p.blocks || [];
  let run = [];
  const flushRun = () => {
    if (!run.length) return;
    const rendered = renderBlocks(run);
    if (rendered) parts.push(rendered);
    run = [];
  };
  for (let i = 0; i < allBlocks.length; i++) {
    const b = allBlocks[i];
    if (b.columns) {
      flushRun();
      const groupId = b.columns, group = [b];
      while (allBlocks[i + 1]?.columns === groupId) group.push(allBlocks[++i]);
      const count = Math.max(2, Math.min(3, Math.max(...group.map((x) => x.side || 0)) + 1));
      const cols = Array.from({ length: count }, (_, side) => '<div class="col">' + renderBlocks(group.filter((x) => (x.side || 0) === side)) + "</div>").join("");
      parts.push('<div class="columns columns-' + count + '">' + cols + "</div>");
    } else run.push(b);
  }
  flushRun();
  return parts.join("\n");
}
function toHTML(p, includeSubpages = false) {
  const subs = includeSubpages ? collectSubpages(p) : [];
  const subIds = new Set(subs.map((x) => x.id));
  const sections = [
    "<article>" + pageHTMLSection(p, "h1", subIds) + "</article>",
    ...subs.map((sub) => '<section id="sub-' + escHTML(sub.id) + '" class="subpage">' + pageHTMLSection(sub, "h2", subIds) + "</section>")
  ];
  const css = ':root{color-scheme:light dark}body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;max-width:820px;margin:40px auto;padding:0 24px;line-height:1.7;color:#1f2328;background:#fff}@media(prefers-color-scheme:dark){body{color:#e6edf3;background:#191919}blockquote,.callout,pre{background:#242424}th,td{border-color:#333}}h1,h2,h3{line-height:1.3}blockquote{border-left:3px solid #888;margin:12px 0;padding:6px 14px;background:#f6f8fa}.callout{padding:12px 14px;border-radius:8px;background:#f6f8fa;margin:12px 0}pre{padding:12px 14px;border-radius:8px;overflow:auto;background:#f6f8fa}table{border-collapse:collapse;width:100%;margin:14px 0}th,td{border:1px solid #d0d7de;padding:7px 10px;text-align:left}img{max-width:100%;border-radius:8px}figcaption{font-size:13px;color:#666;margin-top:4px}.subpage{margin-top:40px;padding-top:24px;border-top:1px solid #d0d7de}.todo{display:flex;gap:8px;align-items:center;margin:4px 0}.toggle{margin:6px 0}.page-ref a,.attachment a{color:#2f81f7;text-decoration:none}.page-ref a:hover,.attachment a:hover{text-decoration:underline}.columns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;margin:12px 0}.columns-3{grid-template-columns:repeat(3,minmax(0,1fr))}@media(max-width:680px){.columns,.columns-3{grid-template-columns:1fr}}span[data-bl-equation="1"]{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;padding:1px 5px;border-radius:4px;background:rgba(128,128,128,.12)}';
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escHTML(title(p)) + "</title><style>" + css + "</style></head><body>" + sections.join("\n") + "</body></html>";
}
function toMarkdownBundle(p, includeSubpages = false) {
  if (!includeSubpages) return toMarkdown(p);
  const subs = collectSubpages(p);
  if (!subs.length) return toMarkdown(p);
  return [toMarkdown(p), ...subs.map((sub) => "---\n\n" + toMarkdown(sub))].join("\n\n");
}
function exportCSV(ctx) {
  saveText((ctx.db.title || "Database") + " - " + ctx.v.name + ".csv", "\uFEFF" + delimited(matrix(ctx), ",", true), "text/csv");
}
function exportMenu(p) {
  const dbs = p.blocks.filter((b) => b.type === "database" && S.doc.dbs[b.db]);
  const subs = collectSubpages(p);
  let fmt = "md";
  let includeSubs = false;
  const options = [
    ["md", L("Markdown (.md)", "Markdown (.md)"), { icon: "page" }],
    ["html", L("HTML \u7F51\u9875 (.html)", "HTML (.html)"), { icon: "globe" }],
    ...dbs.map((b) => ["csv:" + b.id, "CSV \xB7 " + (S.doc.dbs[b.db].title || title(p)) + " (.csv)", { icon: "table" }]),
    ["zip", L("\u5DE5\u4F5C\u533A Markdown\u3001CSV \u548C\u9644\u4EF6 (.zip)", "Workspace Markdown, CSV & media (.zip)"), { icon: "archive" }],
    ["ink", L("\u5B8C\u6574\u5DE5\u4F5C\u533A\u5907\u4EFD (.ink)", "Workspace backup (.ink)"), { icon: "download" }]
  ];
  const descEl = note("");
  const subWrap = div("export-opt-row");
  const refreshUI = () => {
    const tips = {
      md: L("\u5305\u542B\u9875\u9762\u6B63\u6587\u3001\u5F85\u529E\u548C\u5185\u8054\u8868\u683C\uFF0C\u9002\u5408\u5728\u5176\u4ED6 Markdown \u5DE5\u5177\u6216 AI \u4E2D\u6253\u5F00\u3002", "Includes page text, to-dos and inline tables. Great for Markdown tools or AI."),
      html: L("\u751F\u6210\u5E26\u6392\u7248\u7684\u72EC\u7ACB HTML \u7F51\u9875\u6587\u4EF6\uFF0C\u53EF\u5728\u6D4F\u89C8\u5668\u76F4\u63A5\u9605\u8BFB\u6216\u6253\u5370\u4E3A PDF\u3002", "Generates a styled standalone HTML page ready for viewing or printing to PDF."),
      zip: L("\u5BFC\u51FA\u6574\u4E2A\u5DE5\u4F5C\u533A\u7684\u9875\u9762\u3001\u6570\u636E\u5E93\u548C\u4E0A\u4F20\u9644\u4EF6\uFF0C\u4E0D\u542B\u56DE\u6536\u7AD9\u4E0E\u5386\u53F2\u8BB0\u5F55\u3002", "Exports active workspace pages, databases and media without trash or history."),
      ink: L("\u5305\u542B\u5168\u90E8\u9875\u9762\u3001\u6570\u636E\u6E90\u3001\u89C6\u56FE\u914D\u7F6E\u548C\u4E0A\u4F20\u9644\u4EF6\uFF0C\u53EF\u7528\u4E8E\u5B8C\u6574\u6062\u590D\u5DE5\u4F5C\u533A\u3002", "Full workspace archive including all pages, databases, views and attachments.")
    };
    descEl.textContent = fmt.startsWith("csv:") ? L("\u6309\u5F53\u524D\u89C6\u56FE\u5BFC\u51FA\u6570\u636E\u5E93\u8868\u683C\u4E3A UTF-8 CSV\uFF0C\u53EF\u76F4\u63A5\u7528 Excel \u6216 Numbers \u6253\u5F00\u3002", "Exports the database table as UTF-8 CSV for Excel or Numbers.") : tips[fmt] || "";
    const supportsSubs = fmt === "md" || fmt === "html";
    subWrap.hidden = !supportsSubs;
    if (supportsSubs) {
      const subToggle = toggle(
        L("\u5305\u542B\u5B50\u9875\u9762", "Include subpages") + (subs.length ? L("\uFF08\u5171 " + subs.length + " \u9875\uFF09", " (" + subs.length + ")") : L("\uFF08\u5F53\u524D\u65E0\u5B50\u9875\u9762\uFF09", " (none)")),
        subs.length ? includeSubs : false,
        (v) => {
          if (subs.length) includeSubs = v;
        }
      );
      if (!subs.length) {
        subToggle.disabled = true;
        subToggle.classList.add("unavailable");
      }
      subWrap.replaceChildren(subToggle);
    }
  };
  const picker = select(options, fmt, (v) => {
    fmt = v;
    refreshUI();
  }, "input", { label: L("\u5BFC\u51FA\u683C\u5F0F", "Export format") });
  refreshUI();
  const runExport = () => {
    closeModal();
    if (fmt === "md") {
      saveText(title(p) + ".md", toMarkdownBundle(p, includeSubs), "text/markdown");
      toast(L("\u5DF2\u5BFC\u51FA Markdown", "Exported Markdown"));
    } else if (fmt === "html") {
      saveText(title(p) + ".html", toHTML(p, includeSubs), "text/html");
      toast(L("\u5DF2\u5BFC\u51FA HTML", "Exported HTML"));
    } else if (fmt.startsWith("csv:")) {
      const bid = fmt.slice(4);
      const b = dbs.find((x) => x.id === bid);
      if (b) exportCSV(S.context(b.id) || contextFor(b));
    } else if (fmt === "zip") {
      void exportReadable();
    } else if (fmt === "ink") {
      void exportAll().catch(fail);
    }
  };
  modal([
    modalHead(L("\u5BFC\u51FA", "Export") + " \xB7 " + title(p)),
    div("modal-body stack export-form", field(L("\u5BFC\u51FA\u683C\u5F0F", "Export format"), picker), subWrap, descEl),
    div("modal-foot", btn(null, L("\u53D6\u6D88", "Cancel"), closeModal, "btn border"), btn("download", L("\u5BFC\u51FA", "Export"), runExport, "btn primary"))
  ], { width: 480 });
}
async function importBackup(file) {
  try {
    if (S.team && !S.team.info.canCreate) throw Error("\u9700\u8981\u6210\u5458\u6743\u9650\u624D\u80FD\u5BFC\u5165\u5DE5\u4F5C\u533A");
    await flush();
    const doc = await S.store.importBackup(file, (i, n) => toast(L("\u5BFC\u5165\u9644\u4EF6 ", "Importing files ") + (i + 1) + " / " + n));
    const count = Object.values(doc.pages).filter((x) => !x.db && !x.trash).length;
    if (S.team) return confirmAction(
      "\u5C06\u5907\u4EFD\u5BFC\u5165\u4E2A\u4EBA\u7A7A\u95F4\uFF1F",
      "\u5C06\u65B0\u589E " + count + " \u4E2A\u9875\u9762\u548C " + Object.keys(doc.dbs).length + " \u4E2A\u6570\u636E\u5E93\u3002\u539F\u6709\u7B14\u8BB0\u4FDD\u6301\u4E0D\u53D8\u3002\u4EBA\u5458\u548C\u5171\u4EAB\u6743\u9650\u9700\u5728\u5BFC\u5165\u540E\u91CD\u65B0\u6307\u5B9A\u3002",
      () => S.team.importCopy(doc).catch(fail),
      "\u5BFC\u5165\u526F\u672C"
    );
    confirmAction(
      L("\u7528\u5907\u4EFD\u66FF\u6362\u6B64\u5DE5\u4F5C\u533A\uFF1F", "Replace this workspace?"),
      div(
        "stack",
        span("", L("\u5907\u4EFD\u5305\u542B ", "Backup contains ") + count + L(" \u4E2A\u9875\u9762\uFF0C", " pages, ") + Object.keys(doc.dbs).length + L(" \u4E2A\u6570\u636E\u5E93\u3002", " databases.")),
        note(L("\u5F53\u524D\u5185\u5BB9\u4F1A\u4FDD\u7559\u5728\u5DE5\u4F5C\u533A\u5386\u53F2\u7248\u672C\u4E2D\u3002\u4E5F\u53EF\u4EE5\u5148\u4E0B\u8F7D\u4E00\u4EFD\u5907\u4EFD\u3002", "The current workspace is kept in version history. You may also download it first.")),
        btn("download", L("\u4E0B\u8F7D\u5F53\u524D\u5907\u4EFD", "Download current backup"), () => exportAll().catch(fail), "btn border")
      ),
      () => {
        replaceWorkspace(doc, L("\u5BFC\u5165\u5907\u4EFD", "Imported backup"));
        S.navigate(S.doc.pages[doc.home] || Object.values(doc.pages).find((p) => !p.trash && !p.db));
      },
      L("\u66FF\u6362", "Replace"),
      true
    );
  } catch (e) {
    fail(e);
  }
}
function parseCSV(text, file) {
  const clean = String(text ?? "").replace(/^\uFEFF/, "");
  const first = clean.split(/\r?\n/)[0] || "";
  const sep = /\.tsv$/i.test(file?.name || "") || first.includes("	") ? "	" : first.includes(";") && !first.includes(",") ? ";" : ",";
  const rows = parseDelimited(clean, sep);
  if (!rows.length || !rows[0].length) throw Error(L("\u8868\u683C\u4E3A\u7A7A", "Empty table"));
  const top = rows.shift().map((v, i) => v.trim() || L("\u5217 ", "Column ") + (i + 1));
  return { top, rows: rows.filter((r) => r.some((v) => String(v || "").trim())) };
}
function csvDialog(file, text, ctx) {
  const { top, rows } = parseCSV(text, file);
  const db = ctx?.db;
  const people = S.team?.info?.people || [];
  const fields = top.map((name, i) => {
    const known = db?.columns.find((c) => c.name === name && !readOnly.includes(c.type) && !["relation", "file"].includes(c.type));
    const type = known?.type || (i ? inferType(rows.slice(0, 100).map((a) => a[i])) : "title");
    return { name, type, target: known?.id || (!i && db ? "title" : "") };
  });
  const typesList = Object.keys(types).filter((t) => !readOnly.includes(t) && !["relation", "file", "title", ...people.length ? [] : ["person"]].includes(t));
  const controls = div("csv-fields");
  function draw() {
    controls.replaceChildren(...fields.map((f, i) => {
      const name = input(f.name, L("\u540D\u79F0", "Name"), (v) => f.name = v);
      const kind = select((!db && !i ? ["title"] : typesList).map((k) => [k, typeName(k), { icon: types[k]?.[2] }]), f.type, (next) => f.type = next, "input", { label: L("\u5217\u7C7B\u578B", "Column type") + " \xB7 " + f.name });
      const mapping = db ? select([["", L("\u65B0\u5EFA\u5217", "New property")], ["skip", L("\u8DF3\u8FC7", "Skip")], ...db.columns.filter((c) => !readOnly.includes(c.type) && !["file", "relation"].includes(c.type)).map((c) => [c.id, c.name, { icon: types[c.type]?.[2] }])], f.target, (id) => {
        f.target = id;
        draw();
      }, "input", { label: L("\u5BFC\u5165\u5230", "Import into") + " \xB7 " + f.name }) : null;
      return div("row", name, mapping, !f.target ? kind : null);
    }));
  }
  function run() {
    if (!db && S.team && !S.team.canNew(null)) return toast(L("\u5F53\u524D\u8D26\u53F7\u6CA1\u6709\u65B0\u5EFA\u9875\u9762\u6743\u9650", "You do not have permission to create pages"));
    if (db && S.team && !S.team.canEdit(ctx?.p?.id || db.page)) return toast(L("\u5F53\u524D\u9875\u9762\u4E3A\u53EA\u8BFB\uFF0C\u65E0\u6CD5\u5BFC\u5165\u6570\u636E", "This page is read-only"));
    closeModal();
    let target;
    change(L("\u5BFC\u5165 CSV", "Import CSV"), () => {
      let table = db;
      if (!table) {
        target = newPage(file.name.replace(/\.[^.]*$/, ""), null, { database: true, full: true });
        S.doc.pages[target.id] = target;
        const block2 = createDB(S.doc, target, target.title, []);
        target.blocks = [block2];
        table = S.doc.dbs[block2.db];
      }
      const mapping = fields.map((f, i) => {
        if (f.target === "skip") return null;
        if (f.target) return table.columns.find((c) => c.id === f.target);
        const newCol = col(!db && !i ? "title" : f.type === "title" ? "text" : f.type, uniqueName(table, f.name || top[i]));
        table.columns.push(newCol);
        return newCol;
      });
      for (const cells of rows) {
        const p = row(S.doc, table);
        cells.forEach((v, i) => {
          if (mapping[i]) setCell(S.doc, p, mapping[i], parseCell(S.doc, mapping[i], v, { people }));
        });
      }
    }, !!ctx, ctx?.p || null);
    if (target) S.navigate(target);
    toast(L("\u5BFC\u5165\u4E86 ", "Imported ") + rows.length + L(" \u6761\u8BB0\u5F55", " pages"));
  }
  draw();
  modal([
    modalHead((db ? L("\u5408\u5E76 CSV", "Merge CSV") : L("\u5BFC\u5165\u6570\u636E\u5E93", "Import database")) + " \xB7 " + rows.length + L(" \u884C", " rows")),
    div("modal-body stack", note(L("\u7B2C\u4E00\u884C\u7528\u4F5C\u5217\u540D\u3002\u68C0\u67E5\u5217\u7C7B\u578B\u540E\u5BFC\u5165\u3002", "First row is used for headers. Check each type before importing.")), controls),
    div("modal-foot", btn(null, L("\u53D6\u6D88", "Cancel"), closeModal, "btn border"), btn(null, L("\u5BFC\u5165", "Import"), run, "btn primary"))
  ], { width: 540 });
}
async function chooseCSV(ctx) {
  const [file] = await pickFiles(".csv,.tsv");
  if (!file) return;
  try {
    csvDialog(file, await file.text(), ctx);
  } catch (e) {
    fail(e);
  }
}
async function filesToNotes(files) {
  if (S.team && !S.team.canNew(null)) return toast(L("\u5F53\u524D\u8D26\u53F7\u6CA1\u6709\u65B0\u5EFA\u9875\u9762\u6743\u9650", "You do not have permission to create pages"));
  const data = await Promise.all(files.map(async (file) => [file, await file.text()]));
  let next;
  change(L("\u5BFC\u5165\u7B14\u8BB0", "Import notes"), () => {
    for (const [file, text] of data) {
      const parsed = parseImportedNote(text, file.name);
      const p = newPage(parsed.title, null, { full: S.doc.pref.defaultFull, small: S.doc.pref.defaultSmall });
      p.blocks = parseMarkdown(parsed.body);
      if (!p.blocks.length) p.blocks = [block()];
      S.doc.pages[p.id] = p;
      next ??= p;
    }
  }, false, null);
  if (next) S.navigate(next);
}
async function transferTask(caption, run) {
  const controller = new AbortController(), progress = h("progress", { class: "transfer-meter", max: 1, value: 0 });
  const count = span("meta", ""), current = span("truncate grow", "");
  const cancel = btn(null, L("\u53D6\u6D88", "Cancel"), () => {
    controller.abort();
    cancel.disabled = true;
  }, "btn border");
  const dlg = modal([
    div("modal-head", h("h2", "", caption)),
    div("modal-body stack", div("row", current, count), progress),
    div("modal-foot", cancel)
  ], { width: 440, title: caption, strict: true, cls: "strict", focus: false });
  const update = (i, total, name, ratio = 0) => {
    progress.value = (i + ratio) / Math.max(total, 1);
    count.textContent = i + 1 + " / " + total;
    current.textContent = name;
  };
  S.uploads = (S.uploads || 0) + 1;
  try {
    return await run(controller.signal, update);
  } finally {
    S.uploads--;
    if (dlg.isConnected) closeModal();
  }
}
async function exportReadable() {
  try {
    const doc = clone(S.doc);
    const entries = exportEntries(doc, pages(doc), toMarkdown, display, delimited, (id) => S.store.blob(id));
    if (!entries.length) return toast(L("\u6CA1\u6709\u53EF\u5BFC\u51FA\u7684\u9875\u9762", "No pages to export"));
    const zip = await transferTask(
      L("\u6B63\u5728\u6253\u5305 Markdown \u548C\u9644\u4EF6", "Exporting Markdown & attachments"),
      (signal, update) => writeZip(entries, update, signal)
    );
    download(zip, safeFilename(workspaceName(doc) + "-" + (/* @__PURE__ */ new Date()).toISOString().slice(0, 10) + ".zip", "workspace.zip"));
    toast(L("\u5DF2\u6253\u5305 ", "Packed ") + entries.length + L(" \u4E2A\u6587\u4EF6", " files"));
  } catch (e) {
    fail(e);
  }
}
async function importExported(folder = false, presetFiles = null) {
  closeModal();
  try {
    if (S.team && !S.team.canNew(null)) throw Error(L("\u5F53\u524D\u8D26\u53F7\u6CA1\u6709\u65B0\u5EFA\u9875\u9762\u6743\u9650", "You do not have permission to create pages"));
    const chosen = presetFiles || await pickFiles(folder ? "" : ".zip", folder, folder);
    if (!chosen.length) return;
    const label2 = folder ? chosen[0].webkitRelativePath.split("/")[0] : chosen[0].name.replace(/\.zip$/i, "");
    const plan = await transferTask(L("\u6B63\u5728\u8BFB\u53D6\u7B14\u8BB0\u548C\u8868\u683C", "Reading notes and tables"), async (signal, update) => {
      const src = folder ? directoryFiles(chosen) : await readZip(chosen[0]);
      return prepareMigration(src, label2, parseMarkdown, signal, (i, total, name2) => update(i - 1, total, name2, 1));
    });
    const name = input(plan.root.title, L("\u5BFC\u5165\u9875\u9762\u540D\u79F0", "Import page title"));
    const max = S.store.config.maxDocument;
    if (max && new Blob([JSON.stringify(S.doc), JSON.stringify(plan.doc)]).size > max - 1024) {
      throw Error(L("\u6587\u5B57\u548C\u8868\u683C\u8D85\u8FC7\u5F53\u524D\u5DE5\u4F5C\u533A\u5BB9\u91CF\uFF0C\u8BF7\u62C6\u6210\u51E0\u6B21\u5BFC\u5165\u6216\u8C03\u6574\u5143\u6570\u636E\u4E0A\u9650\u3002", "The combined notes exceed the workspace metadata limit. Adjust the limit or reduce the selection."));
    }
    const save = async () => {
      closeModal();
      try {
        plan.root.title = name.value.trim() || plan.root.title;
        if (plan.media.length) await transferTask(
          L("\u5BFC\u5165\u5F15\u7528\u7684\u9644\u4EF6", "Importing referenced files"),
          (signal, update) => saveMigration(plan, S.store, signal, update)
        );
        if (S.team && !S.team.canNew(null)) throw Error(L("\u5F53\u524D\u8D26\u53F7\u6CA1\u6709\u65B0\u5EFA\u9875\u9762\u6743\u9650", "You do not have permission to create pages"));
        if (S.status === "conflict") throw Error(L("\u8BF7\u5148\u5904\u7406\u4FDD\u5B58\u51B2\u7A81", "Resolve save conflicts first"));
        change(L("\u5BFC\u5165\u5DE5\u4F5C\u533A", "Import pages"), () => {
          Object.assign(S.doc.pages, plan.doc.pages);
          Object.assign(S.doc.dbs, plan.doc.dbs);
          if (!S.doc.home) S.doc.home = plan.root.id;
        }, false, null);
        S.navigate(plan.root);
        await flush();
        toast(L("\u5DF2\u6DFB\u52A0\u5230\u65B0\u9875\u9762\uFF0C\u53EF\u64A4\u9500\u672C\u6B21\u5BFC\u5165", "Added as a new page. You can undo this import."));
      } catch (e) {
        fail(e);
      }
    };
    const rows = [
      [L("Markdown \u6587\u4EF6", "Markdown files"), plan.notes],
      [L("\u6570\u636E\u5E93", "Databases"), plan.tables],
      [L("\u8BB0\u5F55", "Records"), plan.rows],
      [L("\u5F15\u7528\u7684\u9644\u4EF6", "Referenced files"), plan.media.length + " \xB7 " + sizeText(plan.mediaBytes)]
    ];
    modal([
      modalHead(L("\u5BFC\u5165\u4E3A\u65B0\u9875\u9762", "Import as new page")),
      div(
        "modal-body stack",
        field(L("\u9875\u9762\u540D\u79F0", "Page title"), name),
        line(),
        rows.map(([key, n]) => div("row", span("", key), grow(), span("meta", n))),
        plan.root.columnLayout ? note(L("\u5DF2\u8BFB\u53D6\u5206\u680F\u5E03\u5C40\u3001\u9875\u9762\u56FE\u6807\u548C\u6570\u636E\u5E93\u89C6\u56FE\u3002", "Column layout, icons and database views loaded.")) : plan.notes > 1 ? note(L("\u6309\u76EE\u5F55\u8FD8\u539F\u9875\u9762\u5C42\u7EA7\u3002\u666E\u901A Markdown \u5BFC\u51FA\u4E0D\u5305\u542B\u539F\u59CB\u5C01\u9762\u3001\u5206\u680F\u548C\u89C6\u56FE\u8BBE\u7F6E\u3002", "Folders restore the page hierarchy. Plain Markdown omits cover, column and view settings.")) : null,
        plan.unresolved ? note(plan.unresolved + L(" \u4E2A\u672C\u5730\u94FE\u63A5\u627E\u4E0D\u5230\u6587\u4EF6\uFF0C\u5C06\u4FDD\u7559\u539F\u6587\u3002", " unresolved local links will remain as text.")) : null,
        line(),
        note(S.store.private ? L("\u70B9\u51FB\u300C\u5BFC\u5165\u300D\u540E\uFF0C\u9875\u9762\u548C\u5F15\u7528\u7684\u6587\u4EF6\u4F1A\u4FDD\u5B58\u5230\u79C1\u6709\u670D\u52A1\u5668\u3002", "Import saves the pages and referenced files on your private server.") : L("\u9875\u9762\u548C\u5F15\u7528\u7684\u6587\u4EF6\u4F1A\u4FDD\u5B58\u5728\u5F53\u524D\u6D4F\u89C8\u5668\u4E2D\u3002", "Pages and referenced files will be saved in this browser."))
      ),
      div("modal-foot", btn(null, L("\u53D6\u6D88", "Cancel"), closeModal, "btn border"), btn(null, L("\u5BFC\u5165", "Import"), save, "btn primary"))
    ], { width: 460, focus: name });
  } catch (e) {
    fail(e);
  }
}
async function handleDroppedFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  const zip = files.find((f) => /\.zip$/i.test(f.name));
  if (zip) {
    await importExported(false, [zip]);
    return;
  }
  const ink = files.find((f) => /\.ink$/i.test(f.name));
  if (ink) {
    closeModal();
    await importBackup(ink);
    return;
  }
  const csv = files.find((f) => /\.(csv|tsv)$/i.test(f.name));
  if (csv) {
    closeModal();
    try {
      csvDialog(csv, await csv.text());
    } catch (e) {
      fail(e);
    }
    ;
    return;
  }
  const docs = files.filter((f) => /\.(md|markdown|txt)$/i.test(f.name));
  if (docs.length) {
    closeModal();
    try {
      await filesToNotes(docs);
    } catch (e) {
      fail(e);
    }
    ;
    return;
  }
  toast(L("\u6682\u4E0D\u652F\u6301\u8BE5\u6587\u4EF6\u683C\u5F0F\uFF0C\u8BF7\u62D6\u5165 .md\u3001.csv\u3001.zip \u6216 .ink \u6587\u4EF6", "Unsupported file type. Drop .md, .csv, .zip or .ink files."));
}
function importMenu() {
  const choose = async (type, many, fn) => {
    closeModal();
    try {
      const files = await pickFiles(type, many);
      if (files.length) await fn(files);
    } catch (e) {
      fail(e);
    }
  };
  const dropzone = h(
    "button",
    {
      type: "button",
      class: "import-dropzone",
      onclick: async () => {
        try {
          const files = await pickFiles(".md,.markdown,.txt,.csv,.tsv,.zip,.ink", true);
          if (files.length) await handleDroppedFiles(files);
        } catch (e) {
          fail(e);
        }
      },
      ondragenter: (e) => {
        e.preventDefault();
        dropzone.classList.add("drag-over");
      },
      ondragover: (e) => {
        e.preventDefault();
        dropzone.classList.add("drag-over");
      },
      ondragleave: (e) => {
        if (e.target === dropzone) dropzone.classList.remove("drag-over");
      },
      ondrop: (e) => {
        e.preventDefault();
        dropzone.classList.remove("drag-over");
        void handleDroppedFiles(e.dataTransfer?.files);
      }
    },
    div("import-dropzone-title", icon("upload", 18), span("", L("\u62D6\u62FD\u6587\u4EF6\u5230\u6B64\u5904\uFF0C\u6216\u70B9\u51FB\u9009\u62E9\u6587\u4EF6", "Drop files here, or click to browse"))),
    div("meta", L("\u81EA\u52A8\u8BC6\u522B .md / .txt\u3001.csv / .tsv\u3001Notion .zip \u4E0E .ink \u5907\u4EFD", "Auto-detects .md/.txt, .csv/.tsv, Notion .zip & .ink backups"))
  );
  modal([modalHead(L("\u5BFC\u5165", "Import")), div(
    "modal-body",
    dropzone,
    line(),
    item("archive", L("Notion \u5BFC\u51FA\u5305 (.zip)", "Notion export (.zip)"), () => importExported()),
    item("upload", L("\u5BFC\u5165\u5DF2\u89E3\u538B\u7684\u6587\u4EF6\u5939", "Import an extracted folder"), () => importExported(true)),
    note(L("\u8BF7\u9009\u62E9 Markdown & CSV \u683C\u5F0F\u3002\u4F1A\u5728\u65B0\u9875\u9762\u4E2D\u8FD8\u539F\u5C42\u7EA7\u3001\u8868\u683C\u548C\u5F15\u7528\u7684\u9644\u4EF6\u3002\u5BFC\u5165\u524D\u53EF\u67E5\u770B\u6570\u91CF\u3002", "Use Markdown & CSV. Preview the pages, tables and linked files before adding them under a new page.")),
    line(),
    item("page", L("Markdown \u6216\u7EAF\u6587\u672C", "Markdown or plain text"), () => choose(".md,.markdown,.txt", true, filesToNotes)),
    note(L("\u6BCF\u4E2A\u6587\u4EF6\u521B\u5EFA\u4E00\u4E2A\u72EC\u7ACB\u9875\u9762\u3002", "Each file becomes its own page.")),
    line(),
    item("table", "CSV / TSV", () => {
      closeModal();
      chooseCSV();
    }),
    note(L("\u5BFC\u5165\u4E3A\u65B0\u7684\u6570\u636E\u5E93\u3002", "Import as a new database.")),
    line(),
    item("archive", L("\u6062\u590D .ink \u5DE5\u4F5C\u533A\u5907\u4EFD", "Restore .ink backup"), () => choose(".ink", false, ([file]) => importBackup(file))),
    note(L("\u6062\u590D\u5907\u4EFD\u4F1A\u66FF\u6362\u6574\u4E2A\u5DE5\u4F5C\u533A\uFF0C\u5BFC\u5165\u524D\u4F1A\u518D\u6B21\u786E\u8BA4\u3002", "Restore replaces the workspace after confirmation."))
  )], { width: 440 });
}
async function importKind(kind) {
  const choose = async (type, many, fn) => {
    try {
      const files = await pickFiles(type, many);
      if (files.length) await fn(files);
    } catch (e) {
      fail(e);
    }
  };
  if (kind === "zip") return importExported(false);
  if (kind === "folder") return importExported(true);
  if (kind === "md") return choose(".md,.markdown,.txt", true, filesToNotes);
  if (kind === "csv") return chooseCSV();
  if (kind === "ink") return choose(".ink", false, ([file]) => importBackup(file));
  if (kind === "any") return choose(".md,.markdown,.txt,.csv,.tsv,.zip,.ink", true, handleDroppedFiles);
}
function setupTransfer() {
  Object.assign(S, { export: exportMenu, exportCSV, exportReadable, toHTML, importFiles: importMenu, importDrop: handleDroppedFiles, importKind, mergeCSV: chooseCSV, copyMarkdown: (p) => copyText(toMarkdown(p)), aiTools });
}
function aiTools(p) {
  const hasServer = S.store.private;
  const cli = "python3 boundless.py" + (location.port && location.port !== "18644" ? " --port " + location.port : "");
  const example = (cmd, hint) => div("tool-example", span("meta", hint), div("row", h("code", "grow", cmd), ib("duplicate", L("\u590D\u5236", "Copy"), () => copyText(cmd), "tiny", 16)));
  const db = p?.db || p?.blocks.find((b) => b.type === "database")?.db;
  modal([modalHead(L("AI \u5DE5\u5177\u4E0E Markdown", "AI tools & Markdown")), div(
    "modal-body stack",
    p ? [
      item("duplicate", L("\u590D\u5236\u672C\u9875\u4E3A Markdown", "Copy page as Markdown"), () => S.copyMarkdown(p)),
      !p.database && !p.locked ? item("plus", L("\u5C06 Markdown \u8FFD\u52A0\u5230\u672C\u9875", "Append Markdown to page"), () => {
        promptText(L("\u8FFD\u52A0 Markdown", "Append Markdown"), "", (v) => {
          if (!v.trim()) return;
          const blocks = parseMarkdown(v);
          change(title(p), () => {
            const last = p.blocks.at(-1);
            if (last?.type === "text" && !last.html && !last.columns) p.blocks.pop();
            p.blocks.push(...blocks);
          }, true, p);
          S.jumpTo(p, blocks[0].id);
        }, L("\u7C98\u8D34 AI \u6574\u7406\u597D\u7684 Markdown \u5185\u5BB9", "Paste Markdown here"), true);
      }) : null
    ] : null,
    item("upload", L("\u4ECE\u6587\u4EF6\u5BFC\u5165\u7B14\u8BB0", "Import notes from files"), importMenu),
    line(),
    label(L("\u8FDE\u63A5\u5916\u90E8 AI \u52A9\u624B", "Connect an external AI assistant")),
    hasServer ? [
      note(L("\u5728\u6E90\u4EE3\u7801\u76EE\u5F55\u8FD0\u884C\u3002AI \u53EF\u901A\u8FC7 MCP \u641C\u7D22\u3001\u8BFB\u53D6\u548C\u7F16\u8F91\u7B14\u8BB0\u3002\u53EA\u8BFB\u547D\u4EE4\u4EC5\u63D0\u4F9B\u67E5\u8BE2\u5DE5\u5177\u3002", "Run in the source directory. MCP provides note tools to AI clients. Read-only mode exposes queries only.")),
      example(cli + " --read-only mcp", L("\u53EA\u8BFB MCP", "Read-only MCP")),
      example(cli + " mcp", L("\u53EF\u7F16\u8F91 MCP", "Read and write MCP")),
      p ? example(cli + " get " + p.id, L("\u8BFB\u53D6\u5F53\u524D\u9875\u9762\u548C\u5757 ID", "Read this page and its block IDs")) : null,
      db ? example(cli + " query " + db, L("\u8BFB\u53D6\u6570\u636E\u5E93", "Query database")) : null,
      example(cli + " openapi", L("\u5BFC\u51FA\u63A5\u53E3\u5B9A\u4E49", "Export API schema")),
      note(L("\u7F16\u8F91\u5DF2\u6709\u5185\u5BB9\u65F6\u8BF7\u4F20\u5165\u6700\u65B0\u7248\u672C\u53F7\u3002\u5220\u9664\u7684\u9875\u9762\u4F1A\u8FDB\u5165\u56DE\u6536\u7AD9\u3002", "Use the current revision to edit existing content. Deleted pages go to Trash."))
    ] : note(L("\u6B64\u5165\u53E3\u7684\u6570\u636E\u7559\u5728\u6D4F\u89C8\u5668\u4E2D\u3002\u53EF\u590D\u5236 Markdown \u7ED9 AI\uFF0C\u6216\u5BFC\u51FA\u5B8C\u6574\u5907\u4EFD\u5E76\u5728\u79C1\u6709\u5165\u53E3\u5BFC\u5165\u540E\u4F7F\u7528 MCP\u3002", "Notes stay in this browser. Copy Markdown into your AI client, or transfer a backup to the private server to use MCP."))
  )], { width: 560 });
}
export {parseCSV, parseImportedNote, safeFilename, setupTransfer, toHTML, toMarkdown}
