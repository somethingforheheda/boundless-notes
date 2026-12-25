// Auto-generated from web/app.ts by ops/web-build.ts. Do not edit directly.
import {S, initialize, page, editing, undo, flush, pageURL, locationFor} from './state.js'
import {pages, trashed, clamp} from './model.js'
import {$, $$, h, div, span, btn, ib, icon, grow, pref, preferences, initUI, onBackdrop, fail, copyText, closeModal, isModal, hasPop, dismiss, stop, dragResize, tip, L} from './ui.js'
import {setupNav, renderSidebar, renderBar, topActions, sidebarClosed, search, recordVisit} from './navigation.js'
import {setupDB, renderDatabase, refreshDatabase} from './database.js'
import {setupEditor, documentView, jumpTo} from './editor.js'
import {caret} from './rich.js'
import {setupTransfer} from './transfer.js'
import {reconcileUploads} from './media.js'
import {peekIn, peekOut, reveal, editorPositions, editorMove, setupBack, surfaceState, morphSurface, databaseBefore, databaseAfter} from './motion.js'
const small = () => matchMedia("(max-width:760px)").matches;
function route() {
  const [id, params] = location.hash.replace(/^#\/?/, "").split("?");
  if (S.team && !S.team.public && /^ai\/[a-zA-Z0-9_-]*$/.test(id)) {
    if (!page()) navigate(currentHome(), { history: false });
    S.team.ai.chatPage(id.slice(3), true);
    return;
  }
  const args = new URLSearchParams(params);
  const p = Object.hasOwn(S.doc.pages, id) ? S.doc.pages[id] : null;
  const view = args.get("view"), block = args.get("block");
  if (p && !trashed(S.doc, p)) {
    if (S.team?.ai.inChatPage() && S.pageId === p.id && !params && !S.expanded) {
      S.team.ai.leaveChatPage();
      S.team.visit(p);
      if (small()) sidebarClosed(true);
      reveal($("#scroll").firstElementChild, 0, 5, 190);
      return;
    }
    if (view && block && p.blocks.find((b) => b.id === block)?.views?.some((v) => v.id === view)) {
      pref.views[block] = view;
      preferences();
    }
    navigate(p, { block, history: false, expanded: args.get("db") });
  } else navigate(currentHome(), { replace: true });
}
function currentHome() {
  const active = S.doc.pages[S.doc.home];
  return trashed(S.doc, active) ? pages(S.doc, false)[0] : active;
}
let peekRevision = 0, peekOrigin = null;
function navigate(p, opts = {}) {
  S.team?.ai.leaveChatPage();
  clearTimeout(S.hoverTimer);
  S.releaseBlocks?.();
  if (S.pageId !== p?.id) S.store.release();
  dismiss();
  if (isModal()) closeModal();
  if (p && trashed(S.doc, p)) p = currentHome();
  S.peekId = null;
  S.peekFrom = null;
  S.expanded = null;
  S.cell = null;
  S.rows.clear();
  S.pageId = p?.id || null;
  S.team?.visit(p);
  recordVisit(p && !p.template && opts.history !== false ? p.id : null, opts.fromRecents);
  if (p) {
    if (!p.template && opts.history !== false) {
      const hash = locationFor(p, opts.block ? { block: opts.block } : {});
      if (opts.replace) history.replaceState(null, "", hash);
      else if (location.hash !== hash) history.pushState({ boundlessBack: true }, "", hash);
    }
    if (opts.expanded) S.expanded = p.blocks.find((b) => b.id === opts.expanded && b.type === "database");
  }
  $("#workspace").classList.remove("float");
  if (small()) sidebarClosed(true);
  const matched = S.render("reset", opts.block);
  if (p && opts.focus) queueMicrotask(() => caret($(".page-title", $("#scroll")), "all"));
  if (p && opts.block && !matched) requestAnimationFrame(() => jumpTo(p, opts.block));
}
function expandDB(p, b) {
  if (S.expanded) {
    navigate(p, { block: b.id });
    return;
  }
  if (S.peekId) S.peekId = null;
  S.pageId = p.id;
  S.expanded = b;
  S.cell = null;
  S.team?.ai.contextChanged?.();
  history.pushState({ boundlessBack: true }, "", locationFor(p, { db: b.id }));
  S.render("reset");
}
function closePeek() {
  if (!S.peekId) return;
  dismiss();
  S.peekId = null;
  S.peekFrom = null;
  S.cell = null;
  S.team?.ai.contextChanged?.();
  peekOut($("#peek"));
  if (peekRevision !== S.editSerial) render();
  else $$(".db-cell.focused,.db-cell.in-range").forEach((el) => el.classList.remove("focused", "in-range"));
  if (peekOrigin?.isConnected) peekOrigin.focus({ preventScroll: true });
  peekOrigin = null;
}
function openRow(p, opts = {}) {
  if (!p || trashed(S.doc, p)) return;
  dismiss();
  if (S.team?.ai.inChatPage() || opts.mode === "full" || p.id === S.pageId || !p.db) return navigate(p, opts);
  if (!S.peekId) {
    peekRevision = S.editSerial;
    peekOrigin = document.activeElement;
  }
  S.peekId = p.id;
  S.team?.ai.contextChanged?.();
  S.peekMode = opts.mode || S.peekMode || "side";
  S.peekFrom = opts.ctx?.b.id || null;
  S.cell = null;
  renderPeek();
  if (opts.focus) queueMicrotask(() => caret($("#peek .page-title"), "all"));
}
let peekDir = 1;
function peekCandidates(p) {
  const ctx = S.context(S.peekFrom);
  return { ctx, candidates: ctx?.rows || S.doc.dbs[p.db]?.order.map((id) => S.doc.pages[id]).filter((x) => x && !x.trash) || [] };
}
function stepPeek(n) {
  const p = S.doc.pages[S.peekId];
  if (!p) return;
  const { ctx, candidates } = peekCandidates(p);
  const i = candidates.indexOf(p);
  if (i >= 0 && candidates[i + n]) {
    peekDir = n;
    openRow(candidates[i + n], { ctx, mode: S.peekMode });
  }
}
function renderPeek() {
  const root = $("#peek"), p = S.doc.pages[S.peekId];
  if (!p || trashed(S.doc, p)) {
    S.peekId = null;
    peekOut(root);
    return;
  }
  const previous = $(".peek-scroll", root);
  const prevTop = previous?.querySelector("[data-doc]")?.dataset.doc === p.id ? previous.scrollTop : 0;
  const center = S.peekMode === "center";
  const prior = previous && previous.closest(".peek-overlay")?.classList.contains("center") !== center ? surfaceState(previous.closest(".peek-panel")) : null;
  const expand = () => {
    const before = surfaceState(panel);
    const body = $(".peek-scroll", panel), scrollTop = body.scrollTop;
    const offset = ($(".page-content", body)?.getBoundingClientRect().top || 0) - body.getBoundingClientRect().top;
    peekOut(root, true);
    navigate(p);
    const dest = $("#scroll");
    if (scrollTop > 0) {
      const y = ($(".page-content", dest)?.getBoundingClientRect().top || 0) - dest.getBoundingClientRect().top;
      dest.scrollTop = Math.max(0, y - offset);
    }
    morphSurface($("#main"), before, 410);
  };
  const { candidates } = peekCandidates(p), idx = candidates.indexOf(p);
  const prevBtn = ib("up", L("\u4E0A\u4E00\u6761", "Previous page"), () => stepPeek(-1), "desktop peek-prev", 16);
  const nextBtn = ib("down", L("\u4E0B\u4E00\u6761", "Next page"), () => stepPeek(1), "desktop peek-next", 16);
  prevBtn.disabled = idx <= 0;
  nextBtn.disabled = idx < 0 || idx >= candidates.length - 1;
  const bar = div(
    "peek-bar",
    ib(center ? "x" : "expand", tip(L("\u5173\u95ED", "Close"), "Esc"), closePeek, center ? "peek-close-x" : "peek-close"),
    ib("maximize", L("\u6574\u9875\u6253\u5F00", "Open as full page"), expand, "peek-expand"),
    ib(center ? "panelRight" : "panel", L("\u5207\u6362\u9884\u89C8\u65B9\u5F0F", "Change peek mode"), () => {
      S.peekMode = center ? "side" : "center";
      renderPeek();
    }, "peek-mode"),
    prevBtn,
    nextBtn,
    grow(),
    topActions(p)
  );
  const resize = div("peek-resize");
  resize.onpointerdown = (e) => {
    const start2 = $(".peek-panel").offsetWidth;
    dragResize(e, (dx) => {
      pref.resizedPeek = true;
      pref.width = clamp(start2 - dx, 380, Math.min(innerWidth * 0.95, 1300));
      document.documentElement.style.setProperty("--peek", pref.width + "px");
    }, preferences);
  };
  const panel = div("peek-panel", center ? null : resize, bar, div("scroller peek-scroll", documentView(p, true)));
  const overlay = div("peek-overlay" + (center ? " center" : ""), panel);
  onBackdrop(overlay, closePeek);
  root.replaceChildren(overlay);
  if (prevTop) $("#peek .peek-scroll").scrollTop = prevTop;
  const dir = peekDir;
  peekDir = 1;
  peekIn(overlay, center, p.id, closePeek, prior, dir);
}
let titleObserver;
function followTitle(scroll) {
  titleObserver?.disconnect();
  const title2 = scroll.querySelector(".page-title");
  const bar = $("#bar");
  bar.classList.toggle("past-title", !title2 || scroll.scrollTop > 0);
  if (!title2) return;
  titleObserver = new IntersectionObserver(([entry]) => {
    if (entry.target.isConnected) bar.classList.toggle("past-title", entry.boundingClientRect.bottom <= scroll.getBoundingClientRect().top);
  }, { root: scroll });
  titleObserver.observe(title2);
}
function render(mode = true, target) {
  if (!S.doc) return;
  reconcileUploads();
  if (typeof mode === "string" && mode.startsWith("db:")) {
    refreshDatabase(mode.slice(3));
    return;
  }
  if (mode && typeof mode === "object" && mode.type === "db") {
    refreshDatabase(mode.db, mode);
    return;
  }
  if (trashed(S.doc, page())) S.pageId = currentHome()?.id || null;
  const p = page();
  const scroll = $("#scroll");
  const database = mode === "reset" ? databaseBefore(scroll, p?.id, S.expanded?.id, target) : null;
  const current = database && S.context(database.id);
  if (current && current.p === p && current.revision === S.rev && current.serial === S.editSerial && current.access === S.team?.access && (!pref.recent.length || $("#sidebar .recent-pages .side-page")?.dataset.page === pref.recent[0])) {
    for (const row of $$("#sidebar .side-page")) row.classList.toggle("active", row.dataset.page === p.id && !S.expanded);
  } else renderSidebar();
  renderBar();
  if (mode === "nav") {
    if (S.peekId) renderPeek();
    return;
  }
  S.releaseBlocks?.();
  const top = mode === "reset" ? 0 : scroll.scrollTop, prev = mode === "reset" ? 0 : $("#peek .peek-scroll")?.scrollTop || 0;
  const before = mode === "reset" ? null : editorPositions(scroll);
  const beforePeek = S.peekId && mode !== "reset" ? editorPositions($("#peek")) : null;
  const offsets = mode === "reset" ? null : new Map($$("[data-scroll-key]").map((x) => [x.dataset.scrollKey, x.scrollLeft]));
  S.clearContexts(database?.id);
  if (!p) {
    scroll.replaceChildren(div("empty-state", icon("page", 39), L("\u8FD8\u6CA1\u6709\u9875\u9762", "No pages yet"), btn("plus", L("\u65B0\u5EFA\u9875\u9762", "New page"), () => S.newPage(), "btn primary")));
  } else {
    if (S.expanded) S.expanded = p.blocks.find((b) => b.id === S.expanded.id);
    if (S.expanded) {
      const root = h("article", { class: "doc full expanded-doc", "data-doc": p.id }, div("page-content", renderDatabase(p, S.expanded, true)));
      scroll.replaceChildren(root);
    } else scroll.replaceChildren(documentView(p));
  }
  renderPeek();
  if (offsets) for (const el of $$("[data-scroll-key]")) el.scrollLeft = offsets.get(el.dataset.scrollKey) || 0;
  scroll.scrollTop = top;
  followTitle(scroll);
  if (S.peekId && $("#peek .peek-scroll")) $("#peek .peek-scroll").scrollTop = prev;
  if (mode === "reset") {
    scroll.style.translate = "";
    if (databaseAfter(scroll, database)) return true;
    reveal(scroll.firstElementChild, small() ? 12 : 0, small() ? 0 : 7, 225);
  } else {
    editorMove(before, scroll);
    if (beforePeek) editorMove(beforePeek, $("#peek"));
  }
}
function keys(e) {
  if (!S.doc || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
  if (isModal() || hasPop()) return;
  const mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase();
  if (key === "escape") {
    if (S.peekId) {
      stop(e);
      closePeek();
    } else if (S.expanded) {
      stop(e);
      navigate(page(), { block: S.expanded.id });
    } else if (small()) sidebarClosed(true);
    return;
  }
  if (!mod) return;
  if (key === "p" && !e.shiftKey || key === "k" && !e.shiftKey) {
    stop(e);
    search();
    return;
  }
  if (key === "n" && !e.shiftKey) {
    stop(e);
    S.newPage();
    return;
  }
  if (key === "," && !e.shiftKey && S.team && !S.team.public) {
    stop(e);
    S.team.settings();
    return;
  }
  if (key === "\\") {
    stop(e);
    sidebarClosed(!$("#workspace").classList.contains("closed"));
    return;
  }
  if (key === "s" && !e.shiftKey) {
    stop(e);
    flush();
    return;
  }
  if (S.team?.ai.inChatPage()) return;
  if (key === "l" && e.shiftKey && editing()) {
    stop(e);
    copyText(pageURL(editing()));
    return;
  }
  if (key === "/" && e.shiftKey) {
    stop(e);
    S.shortcuts();
    return;
  }
  if (e.target.closest("input,textarea,select,.picker,.bl-prompt")) return;
  if (key === "z" || key === "y") {
    stop(e);
    undo(e.shiftKey || key === "y");
  }
  if (S.peekId && e.ctrlKey && e.shiftKey && ["k", "j"].includes(key)) {
    stop(e);
    stepPeek(key === "j" ? 1 : -1);
  }
}
async function start() {
  initUI();
  Object.assign(S, { render, navigate, openRow, expandDB, closePeek });
  await initialize();
  setupNav();
  setupDB();
  setupEditor();
  setupTransfer();
  setupBack(() => history.state?.boundlessBack && !S.peekId && !hasPop() && !isModal(), () => history.back());
  $("#workspace").hidden = false;
  const requested = location.hash.split("?")[0].slice(2);
  route();
  S.team?.ready(requested);
  $("#boot").hidden = true;
  window.addEventListener("popstate", route);
  document.addEventListener("keydown", keys);
  function report(err) {
    const trace = String(err?.stack || "");
    if (/(?:chrome|moz|safari-web)-extension:\/\//.test(trace) && !trace.includes(location.origin + "/")) return;
    fail(err);
  }
  window.addEventListener("unhandledrejection", (e) => report(e.reason));
  window.addEventListener("error", (e) => {
    if (e.error) report(e.error);
  });
}
start().catch((err) => {
  console.error(err);
  $("#workspace").hidden = true;
  $("#boot").replaceChildren(icon("alert", 30), span("", L("\u5DE5\u4F5C\u533A\u672A\u80FD\u6253\u5F00", "Unable to open workspace")), span("note", err.message), btn("refresh", L("\u91CD\u65B0\u52A0\u8F7D", "Reload"), () => location.reload(), "btn border"));
});
