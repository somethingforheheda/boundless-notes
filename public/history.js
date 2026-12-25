// Auto-generated from web/history.ts by ops/web-build.ts. Do not edit directly.
import {S, change, flush, title, showHistory, undo} from './state.js'
import {h, div, span, btn, grow, icon, note, modal, modalHead, toast, copyText, confirmAction, fail, L} from './ui.js'
import {clone, block} from './model.js'
import {plain} from './rich.js'
import {animateUI, flashCopied} from './motion.js'
function previewText(doc, p, b) {
  if (b.type === "database") return "\u25A6 " + (doc.dbs[b.db]?.title || L("\u6570\u636E\u5E93", "Database"));
  if (b.type === "page" || b.type === "link") return "\u2197 " + title(doc.pages[b.page]);
  if (b.type === "divider") return "\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500";
  if (b.type === "table") return b.cells.map((r) => r.map(plain).join("  \u2502  ")).join("\n");
  if (b.media) return "\u29C9 " + (b.media.name || "") + (b.caption ? " \xB7 " + b.caption : "");
  if (b.type === "bookmark") return b.url;
  const prefix = b.type === "todo" ? b.checked ? "\u2713 " : "\u25A1 " : b.type === "bullet" ? "\u2022 " : b.type === "quote" ? "\u258E" : "";
  return prefix + plain(b.html);
}
function previewLine(b, text) {
  if (b.type === "divider") return h("hr");
  const name = b.type === "database" ? "table" : ["page", "link"].includes(b.type) ? "arrowUpRight" : b.media ? "clip" : b.type === "todo" ? b.checked ? "checkSquare" : "square" : b.type === "bullet" ? "bullet" : b.type === "quote" ? "quote" : null;
  return name ? [icon(name, 16), " ", text.slice(b.type === "quote" ? 1 : 2)] : text;
}
function restoreContent(p, old) {
  const container = (b) => b.type === "database" || b.type === "page";
  const stillPresent = new Map(p.blocks.filter(container).map((b) => [b.id, b]));
  const next = [];
  for (const b of old.blocks) {
    if (container(b)) {
      const match = stillPresent.get(b.id);
      if (match) {
        next.push(match);
        stillPresent.delete(b.id);
      }
    } else next.push(clone(b));
  }
  next.push(...stillPresent.values());
  if (!next.length) next.push(block());
  change(L("\u6062\u590D\u9875\u9762 \xB7 ", "Restored page \xB7 ") + title(old), () => {
    for (const k of ["title", "icon", "cover", "position", "small", "full", "font"]) {
      if (Object.hasOwn(old, k)) p[k] = clone(old[k]);
      else delete p[k];
    }
    if (!p.database) p.blocks = next;
    if (p.database && S.doc.dbs[p.blocks[0]?.db]) S.doc.dbs[p.blocks[0].db].title = p.title;
  }, true, p);
  toast(L("\u5DF2\u6062\u590D\u9875\u9762", "Page restored"), L("\u64A4\u9500", "Undo"), () => undo());
}
async function pageHistory(p) {
  try {
    await flush();
    const versions = await S.store.history();
    const list = div("history-index"), preview = div("history-preview"), footer = div("modal-foot");
    if (!versions.length) return toast(L("\u5C1A\u65E0\u5386\u53F2\u7248\u672C", "No history yet"));
    let sequence = 0;
    async function pick(v, el) {
      const token = ++sequence;
      const switching = preview.childElementCount > 0 && !preview.firstElementChild?.classList.contains("empty-note");
      for (const other of list.children) other.classList.toggle("selected", other === el);
      if (switching) {
        preview.style.opacity = "0.6";
        preview.setAttribute("aria-busy", "true");
      } else {
        preview.replaceChildren(note(L("\u6B63\u5728\u8BFB\u53D6\u2026", "Loading\u2026")));
        footer.replaceChildren();
      }
      const { doc } = await S.store.load(v.rev);
      if (token !== sequence) return;
      preview.style.opacity = "";
      preview.removeAttribute("aria-busy");
      const old = doc.pages[p.id];
      if (!old) {
        preview.replaceChildren(note(L("\u6B64\u65F6\u8FD8\u6CA1\u6709\u8FD9\u4E2A\u9875\u9762\u3002", "This page did not exist yet.")));
        footer.replaceChildren();
        return;
      }
      const entries = old.blocks.map((b) => ({ b, text: previewText(doc, old, b) }));
      const time = new Date(v.edited).toLocaleString(L("zh-CN", "en-US"));
      preview.replaceChildren(
        span("muted", time + " \xB7 v" + v.rev),
        h("h2", "version-title", old.icon || "", title(old)),
        ...entries.map((x) => div("version-block kind-" + x.b.type, previewLine(x.b, x.text)))
      );
      preview.scrollTop = 0;
      if (switching) animateUI(preview, [{ opacity: 0.55, translate: "0 4px" }, { opacity: 1, translate: "0 0" }], 165);
      footer.replaceChildren();
      footer.append(
        btn("duplicate", L("\u590D\u5236\u7EAF\u6587\u672C", "Copy text"), (_e, t) => {
          copyText([title(old), ...entries.map((x) => x.text)].join("\n"));
          flashCopied(t);
        }, "btn subtle"),
        grow(),
        btn(null, L("\u5DE5\u4F5C\u533A\u7248\u672C", "Workspace history"), showHistory, "btn border")
      );
      if (!p.locked && v.rev !== S.rev && !p.database) {
        footer.append(btn(null, L("\u6062\u590D\u672C\u9875", "Restore page"), () => confirmAction(
          L("\u6062\u590D\u8FD9\u4E00\u9875\uFF1F", "Restore this page?"),
          L("\u6062\u590D\u6807\u9898\u3001\u5C01\u9762\u3001\u6B63\u6587\u548C\u5A92\u4F53\u3002\u4FDD\u7559\u73B0\u6709\u7684\u5B50\u9875\u9762\u3001\u6570\u636E\u5E93\u3001\u5C5E\u6027\u503C\u548C\u8BC4\u8BBA\u3002", "Restore the title, cover, blocks and media. Existing subpages, databases, property values and comments are kept."),
          () => restoreContent(p, old),
          L("\u6062\u590D", "Restore")
        ), "btn primary"));
      }
    }
    for (const v of versions) {
      const time = new Date(v.edited).toLocaleString(L("zh-CN", "en-US"), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
      const el = btn(null, [span("truncate", time), span("truncate meta", "v" + v.rev + " \xB7 " + (v.label || ""))], () => pick(v, el).catch(fail), "history-version");
      list.append(el);
    }
    modal([modalHead(L("\u9875\u9762\u5386\u53F2", "Page history")), div("history-browser", list, preview), footer], { width: 850 });
    await pick(versions[0], list.firstChild);
  } catch (err) {
    fail(err);
  }
}
export {pageHistory}
