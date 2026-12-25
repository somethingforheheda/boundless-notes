// Auto-generated from web/navigation.ts by ops/web-build.ts. Do not edit directly.
import {S, change, undo, canUndo, canRedo, title, editing, page, pageURL, showHistory, exportAll, flush, statusText, checkConnection} from './state.js'
import {pageHistory} from './history.js'
import {recentTracker, moveRecent} from './recents.js'
import {workspaceName, pages, ancestors, children, trashed, trashPage, restorePage, restoreDatabase, purgePage, purgeDatabase, movePage, copyPage, newPage, block, createDB, dayKey, pageSearchText} from './model.js'
import {$, $$, h, div, span, btn, ib, grow, line, icon, pageIcon, tip, toggle, input, select, item, label, note, L, pref, preferences, pop, submenu, closeFlyout, dismiss, toast, fail, modal, modalHead, closeModal, confirmAction, promptText, copyText, dragResize, prettyTime, stop, pos, append} from './ui.js'
import {plain} from './rich.js'
import {setupSideMotion, slideSidebar, pulse, flashCopied, positions, reorder, motionPreference, reveal, animateUI} from './motion.js'
const small = () => matchMedia("(max-width:760px)").matches;
const recent = () => pref.recent.map((id) => S.doc.pages[id]).filter((p) => p && !p.template && !trashed(S.doc, p));
const recordVisit = recentTracker(
  pref,
  (id) => S.pageId === id && !trashed(S.doc, page()) && !page().template,
  (id, delayed) => {
    preferences();
    if (delayed) moveRecent($("#sidebar .recent-pages"), id);
  }
);
const fav = (p) => S.doc.favorites.includes(p?.id);
function favorite(p) {
  const adding = !fav(p);
  change(title(p), () => {
    if (!adding) S.doc.favorites = S.doc.favorites.filter((x) => x !== p.id);
    else S.doc.favorites.push(p.id);
  }, "nav", null);
  const btnEl = $(S.peekId === p.id ? "#peek .favorite-action" : "#bar .favorite-action");
  const svg = btnEl?.querySelector(".ic");
  if (adding) {
    pulse(svg, true);
    if (btnEl) animateUI(btnEl, [{ boxShadow: "0 0 0 0 rgba(232,185,49,.45)" }, { boxShadow: "0 0 0 7px rgba(232,185,49,0)" }], 340, "ease-out");
  } else if (svg) {
    animateUI(svg, [{ transform: "scale(.84)" }, { transform: "scale(1)" }], 180);
  }
}
function newNote(parent = null, database = false, kind = "", initialTitle = "") {
  if (S.team && !S.team.canNew(parent)) return;
  let p;
  change(L("\u65B0\u5EFA\u9875\u9762", "New page"), () => {
    p = newPage(initialTitle, parent?.id || null);
    S.doc.pages[p.id] = p;
    if (parent) {
      parent.blocks.push(block("page", "", { page: p.id }));
      if (!pref.open.includes(parent.id)) {
        pref.open.push(parent.id);
        preferences();
      }
    }
    if (database) {
      p.database = true;
      p.full = true;
      p.blocks = [createDB(S.doc, p, "")];
    } else {
      if (pref.defaultFull) p.full = true;
      if (pref.defaultSmall) p.small = true;
    }
    if (kind === "meeting") {
      p.title = dayKey() + " " + L("\u4F1A\u8BAE\u8BB0\u5F55", "Meeting notes");
      p.icon = "\u{1F4DD}";
      p.blocks = [block("h2", L("\u8BAE\u9898", "Agenda")), block("bullet"), block("h2", L("\u8BA8\u8BBA\u8BB0\u5F55", "Notes")), block(), block("h2", L("\u884C\u52A8\u9879", "Action items")), block("todo")];
    } else if (kind === "journal") {
      p.title = dayKey();
      p.icon = "\u{1F4D4}";
      p.blocks = [block("h2", L("\u4ECA\u5929\u7684\u91CD\u70B9", "Focus")), block("todo"), block("h2", L("\u968F\u60F3", "Thoughts")), block(), block("h2", L("\u4ECA\u5929\u7684\u6536\u83B7", "Reflections")), block()];
    }
  }, false, parent);
  S.navigate(p, { focus: true });
}
function trash(p) {
  if (!p || p.locked) return;
  const parent = S.doc.pages[p.parent];
  change(L("\u79FB\u5230\u56DE\u6536\u7AD9", "Move to trash"), () => {
    trashPage(S.doc, p);
  }, false, p);
  if (S.peekId && trashed(S.doc, S.doc.pages[S.peekId])) S.peekId = null;
  if (trashed(S.doc, page())) S.navigate(!trashed(S.doc, parent) ? parent : pages(S.doc, false)[0], { replace: true });
  else S.render();
  toast(L("\u5DF2\u79FB\u5230\u56DE\u6536\u7AD9", "Moved to trash"), L("\u64A4\u9500", "Undo"), () => undo());
}
function duplicate(p) {
  const rawParent = p.parent && !p.db ? S.doc.pages[p.parent] : null;
  const canPlaceInParent = !!rawParent && !rawParent.locked && !rawParent.database && (!S.team || S.team.canEdit(rawParent));
  const targetParent = canPlaceInParent ? rawParent : null;
  if (S.team && !S.team.canNew(targetParent)) return;
  let copy;
  change(L("\u521B\u5EFA\u526F\u672C", "Duplicate"), () => {
    copy = copyPage(S.doc, p, { title: title(p) + L(" \u526F\u672C", " copy"), locked: false, ...targetParent ? {} : { parent: null } });
    if (targetParent) {
      const blocks = targetParent.blocks;
      const idx = blocks.findIndex((b) => b.page === p.id);
      blocks.splice(idx < 0 ? blocks.length : idx + 1, 0, block("page", "", { page: copy.id }));
    }
  }, false, null);
  if (copy) S.navigate(copy);
}
function chooseParent(p) {
  const canNestInto = (dest) => !dest.locked && !dest.database && (!S.team || S.team.canEdit(dest)) && !ancestors(S.doc, dest.id).some((a) => a.id === p.id);
  S.pickPage(L("\u79FB\u52A8\u5230", "Move to"), (dest) => {
    if (dest && !canNestInto(dest)) return;
    change(L("\u79FB\u52A8\u9875\u9762", "Move page"), () => {
      movePage(S.doc, p, dest?.id || null);
    }, true, p);
  }, canNestInto, true);
}
function rename(p) {
  promptText(L("\u91CD\u547D\u540D", "Rename"), p.title, (v) => change(title(p), () => {
    p.title = v.trim();
    if (p.database && S.doc.dbs[p.blocks[0]?.db]) S.doc.dbs[p.blocks[0].db].title = p.title;
  }, true, p));
}
function editedTime(stamp) {
  if (!stamp) return "";
  const minutes = Math.max(0, Math.floor((Date.now() - stamp) / 6e4));
  const relative = new Intl.RelativeTimeFormat(L("zh-CN", "en-US"), { numeric: "auto" });
  if (minutes < 1) return L("\u521A\u521A", "just now");
  if (minutes < 60) return relative.format(-minutes, "minute");
  if (minutes < 1440) return relative.format(-Math.floor(minutes / 60), "hour");
  if (minutes < 10080) return relative.format(-Math.floor(minutes / 1440), "day");
  return prettyTime(stamp);
}
function pageMenuMeta(p) {
  let count = 0;
  for (const b of p.blocks) for (const text of [plain(b.html || ""), b.caption || "", ...(b.cells || []).flat().map(plain)])
    count += Array.from(text.replace(/\s/g, "")).length;
  const last = div("page-menu-date", prettyTime(p.updated, true));
  const footer = div(
    "page-menu-meta",
    span("meta", L("\u4E0A\u6B21\u7F16\u8F91\u65E5\u671F", "Last edited")),
    last,
    span("meta", L("\u6B63\u6587 ", "Content: ") + count + L(" \u5B57", " characters"))
  );
  if (S.team?.lastEdit) void S.team.lastEdit(p).then((edit) => {
    if (edit?.name && last.closest("#pop")) last.textContent = edit.name + " \xB7 " + prettyTime(edit.stamp || p.updated, true);
  });
  return footer;
}
function pageMenu(p, target, short = false) {
  const footer = pageMenuMeta(p);
  if (S.team?.restrictedMenu(p, target, footer)) return;
  const r = pos(target);
  const open = () => pageMenu(p, r, short);
  const fontRow = div("font-row", ...[["default", L("\u9ED8\u8BA4", "Default")], ["serif", L("\u886C\u7EBF", "Serif")], ["mono", L("\u7B49\u5BBD", "Mono")]].map(([id, text]) => {
    const b = btn(null, [span("font-preview", "Ag"), span("", text)], () => {
      change(title(p), () => p.font = id, true, p);
      open();
    }, "font-btn " + id + ((p.font || "default") === id ? " selected" : ""));
    return b;
  }));
  fontRow.dataset.search = L("\u5B57\u4F53", "Font");
  const locked = !!p.locked;
  const actions = (nodes) => nodes.flat(Infinity).filter((n) => n instanceof HTMLElement && !n.matches(".line"));
  const renameItems = locked ? [] : [item("pen", L("\u91CD\u547D\u540D", "Rename"), () => rename(p)), item("smile", L("\u66F4\u6362\u56FE\u6807", "Change icon"), () => S.emoji(p, r))];
  const appearance = actions([!short && !p.database && !locked ? [
    fontRow,
    toggle(L("\u5C0F\u53F7\u6587\u672C", "Small text"), p.small, (v) => change(title(p), () => p.small = v, true, p), "paragraph"),
    toggle(L("\u5168\u5BBD", "Full width"), p.full, (v) => change(title(p), () => p.full = v, true, p), "maximize")
  ] : null, !short ? renameItems : null]);
  const ai = short ? [] : actions([S.team?.ai.pageItems(p)]);
  const collaboration = actions([S.team?.pageItems(p, true)]);
  const common = actions([
    item("link", L("\u590D\u5236\u94FE\u63A5", "Copy link"), () => copyText(pageURL(p)), "\u2318 \u21E7 L"),
    !short ? item("code", L("\u590D\u5236\u9875\u9762\u5185\u5BB9", "Copy page content"), () => S.copyMarkdown(p), "Markdown") : null,
    short ? renameItems : null,
    item("duplicate", L("\u521B\u5EFA\u526F\u672C", "Duplicate"), () => duplicate(p)),
    !p.db && !locked ? item("corner", L("\u79FB\u52A8\u5230", "Move to"), () => chooseParent(p)) : null,
    item("history", L("\u7248\u672C\u5386\u53F2", "Version history"), () => S.team ? S.team.history(p) : pageHistory(p))
  ]);
  const management = actions([
    !short ? item("upload", L("\u5BFC\u5165", "Import"), () => S.importFiles(p)) : null,
    item("download", L("\u5BFC\u51FA\u9875\u9762", "Export page"), () => S.export(p)),
    toggle(L("\u9501\u5B9A\u9875\u9762", "Lock page"), locked, (v) => {
      dismiss();
      change(title(p), () => p.locked = v, true, p);
    }, "lock"),
    !locked ? item("trash", L("\u79FB\u5230\u56DE\u6536\u7AD9", "Move to trash"), () => trash(p), null, "danger") : null
  ]);
  const other = actions([
    !short ? item("monitor", L("\u6253\u5370\u6216\u53E6\u5B58\u4E3A PDF", "Print or save as PDF"), () => window.print()) : null,
    item("star", fav(p) ? L("\u53D6\u6D88\u6536\u85CF", "Remove from favorites") : L("\u6DFB\u52A0\u5230\u6536\u85CF", "Add to favorites"), () => favorite(p)),
    !p.db && S.doc.home !== p.id ? item("home", L("\u8BBE\u4E3A\u4E3B\u9875", "Set as home"), () => change(title(p), () => S.doc.home = p.id, "nav", null)) : null,
    !short && S.store.private ? item("id", L("\u590D\u5236\u9875\u9762 ID", "Copy page ID"), () => copyText(p.id)) : null,
    !short && matchMedia("(max-width:680px)").matches ? S.mobilePageActions(p, r) : null,
    !short ? [item("undo", L("\u64A4\u9500", "Undo"), () => undo(false), "\u2318 Z", canUndo() ? "" : "unavailable"), item("redo", L("\u91CD\u505A", "Redo"), () => undo(true), "\u2318 \u21E7 Z", canRedo() ? "" : "unavailable")] : null
  ]);
  const body = div("page-menu-actions");
  const searchable = [...common, ...appearance, ...ai, ...collaboration, ...management, ...other];
  const searchBox = input("", L("\u641C\u7D22\u64CD\u4F5C\u2026", "Search actions\u2026"), draw, { autocomplete: "off" });
  const viewHeight = window.visualViewport?.height || innerHeight;
  const compact = viewHeight < 600, veryCompact = viewHeight < 550;
  let menu;
  function draw() {
    closeFlyout(false, true);
    body.replaceChildren();
    searchable.forEach((node) => node.classList.remove("current"));
    const query = searchBox.value.trim().toLowerCase();
    if (query) {
      const matches = searchable.filter((node) => [node.textContent, node.dataset.search, node.getAttribute("aria-label")].join(" ").toLowerCase().includes(query));
      append(body, matches.length ? matches : note(L("\u6CA1\u6709\u627E\u5230\u64CD\u4F5C", "No matching actions")));
      $(".item:not(.unavailable)", body)?.classList.add("current");
    } else {
      append(
        body,
        common,
        appearance.length || ai.length ? [
          line(),
          appearance.length ? submenu("type", L("\u5916\u89C2\u548C\u5E03\u5C40", "Appearance & layout"), () => appearance) : null,
          ai.length ? submenu("bulb", L("\u4E0E AI \u4E00\u8D77\u4F7F\u7528", "Use with AI"), () => ai) : null
        ] : null,
        collaboration.length && !veryCompact ? [line(), compact ? submenu("group", L("\u534F\u4F5C\u4E0E\u901A\u77E5", "Collaboration & alerts"), () => collaboration) : collaboration] : null,
        !veryCompact ? [line(), management] : null,
        line(),
        submenu("more", L("\u66F4\u591A", "More"), () => veryCompact ? [collaboration.length ? [collaboration, line()] : null, management, line(), other] : other)
      );
    }
    menu?.reposition();
  }
  draw();
  menu = pop(
    r,
    [!short ? div("page-menu-search", icon("search", 15), searchBox) : null, body, line(), footer],
    { align: "right", width: 290, cls: "page-menu", sheet: true, focus: !short && !small() ? searchBox : null }
  );
}
async function signOut() {
  if (S.team) return S.team.logout();
  try {
    await flush();
    if (S.uploads || S.status !== "saved") return toast(L("\u8BF7\u7B49\u5F85\u7B14\u8BB0\u548C\u9644\u4EF6\u4FDD\u5B58\u5B8C\u6210\u3002", "Wait for notes and uploads to finish saving."));
    const response = await fetch("/logout", { method: "POST", headers: { "X-Boundless": "1", "Content-Type": "application/json" }, body: "{}" });
    if (!response.ok) throw Error(L("\u672A\u80FD\u9000\u51FA\u767B\u5F55", "Sign out failed"));
    if ("BroadcastChannel" in window) new BroadcastChannel("inkstone-logout").postMessage("logout");
    location.replace("/");
  } catch (error) {
    fail(error);
  }
}
function workspaceMenu(target) {
  if (S.team && !S.team.public && S.team.workspaceMenu) return S.team.workspaceMenu(target);
  const r = pos(target);
  pop(r, [
    S.team?.accountItems(),
    label(workspaceName(S.doc)),
    div(
      "workspace-info",
      icon(S.store.private ? "server" : "monitor", 20),
      div(
        "stack",
        span("", S.store.private ? L("\u79C1\u6709\u5DE5\u4F5C\u533A", "Private workspace") : L("\u6D4F\u89C8\u5668\u5DE5\u4F5C\u533A", "Browser workspace")),
        span("note", S.store.config.authenticated ? L("\u901A\u8FC7 HTTPS \u4FDD\u5B58\u5230\u670D\u52A1\u5668", "Saved via HTTPS") : S.store.private ? L("\u901A\u8FC7 SSH \u4FDD\u5B58\u5230\u670D\u52A1\u5668", "Saved on the server via SSH") : L("\u4EC5\u4FDD\u5B58\u5728\u6B64\u6D4F\u89C8\u5668\u3002\u6E05\u9664\u7F51\u7AD9\u6570\u636E\u524D\u8BF7\u5148\u5BFC\u51FA\u3002", "Stored here only. Back up before clearing site data."))
      )
    ),
    S.store.config.authenticated ? item("lock", L("\u9000\u51FA\u767B\u5F55", "Sign out"), signOut) : null,
    S.team && !S.team.admin ? null : item("pen", L("\u5DE5\u4F5C\u533A\u540D\u79F0", "Workspace name"), () => promptText(L("\u5DE5\u4F5C\u533A\u540D\u79F0", "Workspace name"), workspaceName(S.doc), (v) => {
      if (v.trim()) change(v, () => S.doc.name = v.trim(), "nav", null);
    })),
    line(),
    label(L("\u5916\u89C2", "Appearance")),
    div("choices", ...[
      ["sun", "light", L("\u6D45\u8272", "Light")],
      ["moon", "dark", L("\u6DF1\u8272", "Dark")],
      ["monitor", "system", L("\u7CFB\u7EDF", "System")]
    ].map(([ic, mode, txt]) => btn(ic, txt, () => {
      pref.theme = mode;
      preferences();
      workspaceMenu(r);
    }, "btn " + (pref.theme === mode ? "active" : "")))),
    toggle(L("\u51CF\u5C11\u52A8\u6001\u6548\u679C", "Reduce motion"), !!pref.reduceMotion, (on) => {
      pref.reduceMotion = on;
      preferences();
      motionPreference(on);
    }),
    item("language", L("\u754C\u9762\u8BED\u8A00", "Language"), () => {
      pref.lang = pref.lang === "zh" ? "en" : "zh";
      preferences();
      S.render();
    }, L("English", "\u7B80\u4F53\u4E2D\u6587")),
    line(),
    item("book", L("\u6A21\u677F\u4E2D\u5FC3", "Templates"), () => S.templates?.()),
    item("upload", L("\u5BFC\u5165\u6587\u4EF6\u6216\u5907\u4EFD", "Import files or backup"), () => S.importFiles(page())),
    item("archive", L("\u5BFC\u51FA Markdown \u548C\u9644\u4EF6", "Export Markdown & media"), () => S.exportReadable()),
    item("download", L("\u5BFC\u51FA\u5B8C\u6574\u5907\u4EFD", "Back up workspace"), () => exportAll().catch(fail)),
    item("code", L("AI \u5DE5\u5177\u4E0E Markdown", "AI tools & Markdown"), () => S.aiTools(editing())),
    item("history", L("\u5DE5\u4F5C\u533A\u5386\u53F2\u7248\u672C", "Version history"), showHistory),
    item("trash", L("\u56DE\u6536\u7AD9", "Trash"), trashView)
  ], { width: 281, above: true, sheet: true });
}
function sidebarMore(target) {
  const canCreate = !S.team || !!S.team.info?.canCreate;
  pop(target, [
    item("library", L("\u9875\u9762\u5E93", "Library"), () => search("", { library: true })),
    item("book", L("\u6A21\u677F\u4E2D\u5FC3", "Templates"), () => S.templates?.()),
    canCreate ? item("table", L("\u65B0\u5EFA\u6570\u636E\u5E93", "New database"), () => newNote(null, true)) : null,
    canCreate ? item("upload", L("\u5BFC\u5165", "Import"), () => S.importFiles(page())) : null,
    item("download", L("\u5BFC\u51FA\u5B8C\u6574\u5907\u4EFD", "Back up workspace"), () => exportAll().catch(fail)),
    item("code", L("AI \u5DE5\u5177\u4E0E Markdown", "AI tools & Markdown"), () => S.aiTools(editing())),
    item("history", L("\u5386\u53F2\u7248\u672C", "Version history"), showHistory),
    canCreate ? item("trash", L("\u56DE\u6536\u7AD9", "Trash"), trashView) : null
  ], { above: true });
}
function shortcutHelp() {
  const commands = [
    ["\u2318 / Ctrl  K", L("\u5168\u5C40\u641C\u7D22", "Search workspace")],
    ["\u2318 / Ctrl  N", L("\u65B0\u5EFA\u9875\u9762\uFF08\u6D4F\u89C8\u5668\u53EF\u80FD\u4FDD\u7559\u6B64\u5FEB\u6377\u952E\uFF09", "New page (browser may reserve this shortcut)")],
    ["\u2318 / Ctrl  \\", L("\u663E\u793A\u6216\u6536\u8D77\u4FA7\u680F", "Toggle sidebar")],
    ["\u2318 / Ctrl  ,", L("\u6253\u5F00\u8BBE\u7F6E", "Open settings")],
    ["\u2318 / Ctrl  Z", L("\u64A4\u9500", "Undo")],
    ["\u2318 / Ctrl  \u21E7 Z", L("\u91CD\u505A", "Redo")],
    ["\u2318 / Ctrl  \u21E7 L", L("\u590D\u5236\u9875\u9762\u94FE\u63A5", "Copy link")],
    ["/", L("\u63D2\u5165\u5185\u5BB9\u5757", "Insert a block")],
    ["@", L("\u63D0\u53CA\u9875\u9762", "Mention a page")],
    ["#  ##  ###", L("\u52A0\u7A7A\u683C\u53D8\u6210\u4E09\u7EA7\u6807\u9898", "Space to create headings")],
    ["-   1.   []   >", L("\u52A0\u7A7A\u683C\u521B\u5EFA\u5217\u8868\u3001\u5F85\u529E\u6216\u6298\u53E0\u5757", "Space for lists, to-dos or toggles")],
    ["Tab / \u21E7 Tab", L("\u7F29\u8FDB\u6216\u53D6\u6D88\u7F29\u8FDB", "Indent or outdent")],
    ["\u2318 / Ctrl  D", L("\u590D\u5236\u5F53\u524D\u5757", "Duplicate block")],
    ["\u2318 B / I / U / K", L("\u52A0\u7C97\u3001\u659C\u4F53\u3001\u4E0B\u5212\u7EBF\u3001\u94FE\u63A5", "Bold, italic, underline, link")],
    ["\u2318 / Ctrl  \u21B5", L("\u5207\u6362\u5F85\u529E\u6216\u6253\u5F00\u6570\u636E\u5E93\u884C", "Toggle to-do or open row")],
    ["Esc", L("\u9000\u51FA\u7F16\u8F91\u3001\u5173\u95ED\u5F39\u7A97", "Stop editing or close")]
  ];
  modal([modalHead(L("\u5FEB\u6377\u952E", "Keyboard shortcuts")), div("modal-body", commands.map(([k, v]) => div("shortcut-row", span("", v), h("kbd", "", k))))], { width: 500 });
}
function trashView(initialQuery = "", initialKind = "all") {
  const list = div("trash-list");
  const filters = div("trash-filters");
  const foot = div("modal-foot trash-foot");
  let kind = initialKind;
  const searchBox = input(initialQuery, L("\u641C\u7D22\u56DE\u6536\u7AD9\u4E2D\u7684\u9875\u9762\u6216\u6570\u636E\u5E93\u2026", "Search pages or databases in trash\u2026"), render);
  const canRestore = (p) => !S.team || !p || S.team.canEdit(p);
  const canPurgePage = (p) => !S.team || !p || !!S.team.info?.owners?.[p.id];
  const canPurgeDb = (db) => !S.team || S.team.info?.dbRoles?.[db.id] === 5;
  function originOf(p) {
    if (p.db && S.doc.dbs[p.db]) return L("\u6570\u636E\u5E93\uFF1A", "Database: ") + (S.doc.dbs[p.db].title || L("\u672A\u547D\u540D\u6570\u636E\u5E93", "Untitled database"));
    if (p.parent && S.doc.pages[p.parent]) return L("\u539F\u4F4D\u7F6E\uFF1A", "From: ") + title(S.doc.pages[p.parent]);
    return L("\u5DE5\u4F5C\u533A\u9876\u5C42", "Workspace root");
  }
  function dbOriginOf(db) {
    const host = S.doc.pages[db.page];
    return host ? L("\u6240\u5728\u9875\u9762\uFF1A", "In page: ") + title(host) : L("\u72EC\u7ACB\u6570\u636E\u5E93", "Database");
  }
  function render() {
    const term = searchBox.value.trim().toLowerCase();
    const allDbs = Object.values(S.doc.dbs).filter((db) => db.trash && db.removed).sort((a, b) => b.trash - a.trash);
    const allPages = Object.values(S.doc.pages).filter((p) => p.trash && !S.doc.dbs[p.db]?.trash).sort((a, b) => b.trash - a.trash);
    const totalAll = allDbs.length + allPages.length;
    const dbs = allDbs.filter((db) => (db.title || L("\u6570\u636E\u5E93", "Database")).toLowerCase().includes(term) || dbOriginOf(db).toLowerCase().includes(term));
    const found = allPages.filter((p) => title(p).toLowerCase().includes(term) || originOf(p).toLowerCase().includes(term));
    const showDbs = kind === "pages" ? [] : dbs;
    const showPages = kind === "dbs" ? [] : found;
    filters.replaceChildren(...[
      ["all", L("\u5168\u90E8", "All"), allDbs.length + allPages.length],
      ["pages", L("\u9875\u9762", "Pages"), allPages.length],
      ["dbs", L("\u6570\u636E\u5E93", "Databases"), allDbs.length]
    ].map(([id, txt, n]) => btn(null, txt + " (" + n + ")", () => {
      kind = id;
      render();
    }, "btn small trash-chip" + (kind === id ? " active" : ""))));
    const rows = [];
    for (const db of showDbs) {
      const host = S.doc.pages[db.page];
      const restorable = canRestore(host);
      const purgeable = canPurgeDb(db);
      rows.push(div(
        "trash-row",
        icon("table", 18),
        div(
          "grow",
          div("truncate", db.title || L("\u672A\u547D\u540D\u6570\u636E\u5E93", "Untitled database")),
          div("trash-meta", span("", dbOriginOf(db)), span("", "\xB7"), span("", prettyTime(db.trash, true)))
        ),
        restorable ? ib("undo", L("\u6062\u590D\u6570\u636E\u5E93", "Restore database"), () => {
          change(L("\u6062\u590D\u6570\u636E\u5E93", "Restore database"), () => restoreDatabase(S.doc, db), true, S.doc.pages[db.page]);
          render();
        }) : null,
        purgeable ? ib("trash", L("\u6C38\u4E45\u5220\u9664\u6570\u636E\u5E93", "Delete database permanently"), () => confirmAction(
          L("\u6C38\u4E45\u5220\u9664\u6570\u636E\u5E93\uFF1F", "Permanently delete database?"),
          (db.title || L("\u672A\u547D\u540D\u6570\u636E\u5E93", "Untitled database")) + L(" \u53CA\u5176\u5168\u90E8\u8BB0\u5F55\u5C06\u88AB\u5F7B\u5E95\u79FB\u9664\uFF0C\u65E0\u6CD5\u6062\u590D\u3002", " and all its records will be removed permanently."),
          () => {
            change(L("\u6C38\u4E45\u5220\u9664\u6570\u636E\u5E93", "Delete database permanently"), () => purgeDatabase(S.doc, db), true, null);
            trashView(searchBox.value, kind);
          },
          L("\u6C38\u4E45\u5220\u9664", "Delete permanently"),
          true,
          () => trashView(searchBox.value, kind)
        ), "danger") : null
      ));
    }
    for (const p of showPages) {
      const restorable = canRestore(p);
      const purgeable = canPurgePage(p);
      rows.push(div(
        "trash-row",
        pageIcon(p),
        div(
          "grow",
          div("truncate", title(p)),
          div("trash-meta", span("", originOf(p)), span("", "\xB7"), span("", prettyTime(p.trash, true)))
        ),
        restorable ? ib("undo", L("\u6062\u590D", "Restore"), () => {
          change(L("\u6062\u590D\u9875\u9762", "Restore page"), () => restorePage(S.doc, p), true, null);
          render();
          toast(L("\u5DF2\u6062\u590D\u300C" + title(p) + "\u300D", 'Restored "' + title(p) + '"'), L("\u6253\u5F00", "Open"), () => {
            closeModal();
            S.navigate(p);
          });
        }) : null,
        purgeable ? ib("trash", L("\u6C38\u4E45\u5220\u9664", "Delete permanently"), () => confirmAction(
          L("\u6C38\u4E45\u5220\u9664\u9875\u9762\uFF1F", "Permanently delete?"),
          title(p) + L(" \u53CA\u5176\u5B50\u9875\u9762\u5C06\u4ECE\u5DE5\u4F5C\u533A\u5F7B\u5E95\u79FB\u9664\u3002", " and its subpages will be removed permanently."),
          () => {
            change(L("\u6C38\u4E45\u5220\u9664", "Delete permanently"), () => purgePage(S.doc, p), true, null);
            trashView(searchBox.value, kind);
          },
          L("\u6C38\u4E45\u5220\u9664", "Delete permanently"),
          true,
          () => trashView(searchBox.value, kind)
        ), "danger") : null
      ));
    }
    if (!rows.length) {
      list.replaceChildren(div(
        "empty-state",
        icon("trash", 32),
        totalAll ? L("\u6CA1\u6709\u5339\u914D\u7684\u56DE\u6536\u7AD9\u9879\u76EE", "No matching items in trash") : L("\u56DE\u6536\u7AD9\u4E3A\u7A7A", "No pages in trash")
      ));
    } else list.replaceChildren(...rows);
    const restorableDbs = showDbs.filter((db) => canRestore(S.doc.pages[db.page]));
    const restorablePages = showPages.filter((p) => canRestore(p));
    const purgeableDbs = allDbs.filter((db) => canPurgeDb(db));
    const purgeablePages = allPages.filter((p) => canPurgePage(p));
    const purgeCount = purgeableDbs.length + purgeablePages.length;
    const shownCount = rows.length;
    const summaryText = totalAll === shownCount ? L("\u5171 " + totalAll + " \u9879", "Total " + totalAll) : L("\u663E\u793A " + shownCount + " / " + totalAll + " \u9879", "Showing " + shownCount + " / " + totalAll);
    const restoreBtn = btn("undo", L("\u5168\u90E8\u6062\u590D", "Restore all"), () => {
      change(L("\u6279\u91CF\u6062\u590D", "Restore all"), () => {
        for (const db of restorableDbs) restoreDatabase(S.doc, db);
        for (const p of restorablePages) restorePage(S.doc, p);
      }, true, null);
      toast(L("\u5DF2\u6062\u590D ", "Restored ") + (restorableDbs.length + restorablePages.length) + L(" \u9879", " items"));
      render();
    }, "btn border");
    restoreBtn.disabled = restorableDbs.length + restorablePages.length === 0;
    const skippedOthers = totalAll - purgeCount;
    const emptyBtn = btn("trash", L("\u6E05\u7A7A\u56DE\u6536\u7AD9", "Empty trash"), () => confirmAction(
      L("\u6E05\u7A7A\u56DE\u6536\u7AD9\uFF1F", "Empty trash?"),
      L("\u5C06\u6C38\u4E45\u5220\u9664\u56DE\u6536\u7AD9\u4E2D\u5C5E\u4E8E\u4F60\u7684 ", "Permanently delete your ") + purgeCount + L(" \u9879\u5185\u5BB9\uFF08\u542B\u5B50\u9875\u9762\u548C\u6570\u636E\u5E93\uFF09\uFF0C\u6B64\u64CD\u4F5C\u4E0D\u53EF\u64A4\u9500\u3002", " items (including subpages and databases). This cannot be undone.") + (skippedOthers > 0 ? L("\uFF08\u53E6\u6709 " + skippedOthers + " \u9879\u4ED6\u4EBA\u6240\u6709\u7684\u5171\u4EAB\u5185\u5BB9\u5C06\u88AB\u4FDD\u7559\uFF09", " (" + skippedOthers + " shared items owned by others will be kept.)") : ""),
      () => {
        change(L("\u6E05\u7A7A\u56DE\u6536\u7AD9", "Empty trash"), () => {
          for (const db of purgeableDbs) purgeDatabase(S.doc, db);
          for (const p of purgeablePages) if (S.doc.pages[p.id]) purgePage(S.doc, p);
        }, true, null);
        toast(L("\u5DF2\u6E05\u7A7A\u56DE\u6536\u7AD9", "Trash emptied"));
        trashView(searchBox.value, kind);
      },
      L("\u6E05\u7A7A\u56DE\u6536\u7AD9", "Empty trash"),
      true,
      () => trashView(searchBox.value, kind)
    ), "btn border danger");
    emptyBtn.disabled = purgeCount === 0;
    foot.replaceChildren(span("meta trash-summary", summaryText), grow(), restoreBtn, emptyBtn);
  }
  render();
  modal([modalHead(L("\u56DE\u6536\u7AD9", "Trash")), div("modal-body stack", div("trash-toolbar", searchBox, filters), list), foot], { width: 620 });
}
function contents(p) {
  return pageSearchText(S.doc, p);
}
function highlightText(source, q) {
  if (!q) return source;
  const text = String(source || "");
  const lower = text.toLowerCase(), term = q.toLowerCase();
  const idx = lower.indexOf(term);
  if (idx < 0) return text;
  const parts = [];
  let pos2 = 0, found = idx;
  while (found >= 0 && parts.length < 12) {
    if (found > pos2) parts.push(text.slice(pos2, found));
    parts.push(h("mark", "search-hit", text.slice(found, found + term.length)));
    pos2 = found + term.length;
    found = lower.indexOf(term, pos2);
  }
  if (pos2 < text.length) parts.push(text.slice(pos2));
  return parts;
}
function search(initial = "", opts = {}) {
  const headline = opts.title || (opts.library ? L("\u9875\u9762\u5E93", "Library") : L("\u641C\u7D22", "Search"));
  const all = pages(S.doc).filter((p) => opts.allow ? opts.allow(p) : true);
  const box = input(initial, opts.title || L("\u641C\u7D22\u9875\u9762\u3001\u5185\u5BB9\u6216\u5FEB\u6377\u64CD\u4F5C\u2026", "Search pages, content or actions\u2026"), draw, { class: "search-box", autocomplete: "off" });
  const results = div("search-results");
  const sort = select([["recent", L("\u6700\u8FD1\u8BBF\u95EE", "Recently visited"), { icon: "history", menuOnly: true }], ["edited", L("\u6700\u540E\u7F16\u8F91", "Last edited"), { icon: "clock", menuOnly: true }], ["title", L("\u6309\u540D\u79F0", "Name"), { icon: "type", menuOnly: true }]], opts.library ? "edited" : "recent", draw, "search-filter", { label: L("\u7ED3\u679C\u6392\u5E8F", "Sort results") });
  const kind = select([["all", L("\u5168\u90E8", "All")], ["notes", L("\u9875\u9762", "Pages")], ["db", L("\u542B\u6570\u636E\u5E93", "Databases")], ["row", L("\u6570\u636E\u5E93\u6761\u76EE", "Database pages")], ["fav", L("\u6536\u85CF", "Favorites")]].map(([id, name], i) => [id, name, { icon: ["grid", "page", "table", "list", "star"][i], menuOnly: true }]), opts.kind || "all", draw, "search-filter", { label: L("\u5185\u5BB9\u7C7B\u578B", "Content type") });
  const order = recent().map((p) => p.id);
  const textById = /* @__PURE__ */ new Map();
  const canCreate = !S.team || !!S.team.info?.canCreate;
  const quickActions = !opts.pick && !opts.library ? [
    canCreate ? { ic: "edit", name: L("\u65B0\u5EFA\u9875\u9762", "New page"), hint: "\u2318 N", keys: "\u65B0\u5EFA \u9875\u9762 new page create add", run: () => newNote() } : null,
    canCreate ? { ic: "table", name: L("\u65B0\u5EFA\u6570\u636E\u5E93", "New database"), hint: "", keys: "\u65B0\u5EFA \u6570\u636E\u5E93 \u8868\u683C new database table", run: () => newNote(null, true) } : null,
    { ic: "book", name: L("\u6253\u5F00\u6A21\u677F\u4E2D\u5FC3", "Open templates"), hint: "", keys: "\u6A21\u677F \u4E2D\u5FC3 templates gallery", run: () => S.templates?.() },
    S.team && !S.team.public ? { ic: "settings", name: L("\u6253\u5F00\u8BBE\u7F6E", "Open settings"), hint: "\u2318 ,", keys: "\u8BBE\u7F6E \u504F\u597D \u8D26\u53F7 \u6210\u5458 settings preferences", run: () => S.team.settings() } : null,
    S.team && !S.team.public ? { ic: "inbox", name: L("\u6253\u5F00\u6536\u4EF6\u7BB1", "Open inbox"), hint: "", keys: "\u6536\u4EF6\u7BB1 \u901A\u77E5 inbox notifications", run: () => S.team.openInbox?.() } : null,
    S.team && !S.team.public && canCreate ? { ic: "plus", name: L("\u65B0\u5EFA\u5DE5\u4F5C\u7A7A\u95F4", "New workspace"), hint: "", keys: "\u65B0\u5EFA \u5DE5\u4F5C\u7A7A\u95F4 workspace create", run: () => S.team.createWorkspace?.() } : null,
    S.team && !S.team.public ? { ic: "panel", name: L("\u81EA\u5B9A\u4E49\u4FA7\u8FB9\u680F", "Customize sidebar"), hint: "", keys: "\u81EA\u5B9A\u4E49 \u4FA7\u8FB9\u680F sidebar customize", run: () => S.team.customizeSidebar?.() } : null,
    { ic: pref.theme === "dark" ? "sun" : "moon", name: pref.theme === "dark" ? L("\u5207\u6362\u5230\u6D45\u8272\u5916\u89C2", "Switch to light mode") : L("\u5207\u6362\u5230\u6DF1\u8272\u5916\u89C2", "Switch to dark mode"), hint: "", keys: "\u4E3B\u9898 \u5916\u89C2 \u6DF1\u8272 \u6D45\u8272 \u6697\u9ED1 dark light theme appearance", run: () => {
      pref.theme = pref.theme === "dark" ? "light" : "dark";
      preferences();
    } },
    canCreate ? { ic: "upload", name: L("\u5BFC\u5165\u6587\u4EF6", "Import files"), hint: "", keys: "\u5BFC\u5165 import markdown csv zip ink", run: () => S.importFiles(page()) } : null,
    page() ? { ic: "download", name: L("\u5BFC\u51FA\u5F53\u524D\u9875\u9762", "Export current page"), hint: "", keys: "\u5BFC\u51FA export markdown html pdf", run: () => S.export(page()) } : null,
    canCreate ? { ic: "trash", name: L("\u6253\u5F00\u56DE\u6536\u7AD9", "Open trash"), hint: "", keys: "\u56DE\u6536\u7AD9 \u5220\u9664 trash deleted restore", run: () => trashView() } : null,
    { ic: "help", name: L("\u952E\u76D8\u5FEB\u6377\u952E", "Keyboard shortcuts"), hint: "\u2318 \u21E7 /", keys: "\u5FEB\u6377\u952E \u5E2E\u52A9 shortcuts help keyboard", run: () => shortcutHelp() }
  ].filter(Boolean) : [];
  function draw() {
    results.replaceChildren();
    const rawQ = box.value.trim(), q = rawQ.toLowerCase();
    if (opts.root && !q) results.append(item("home", workspaceName(S.doc), () => {
      closeModal();
      opts.pick(null);
    }));
    let matches = [];
    for (const p of all) {
      if (kind.value === "row" && !p.db || kind.value === "notes" && p.db || kind.value === "db" && !p.blocks.some((b) => b.type === "database") || kind.value === "fav" && !fav(p)) continue;
      const name = title(p).toLowerCase();
      let score = 0, detail = "";
      if (q && !name.includes(q)) {
        if (!textById.has(p.id)) textById.set(p.id, contents(p));
        const s = textById.get(p.id), at = s.toLowerCase().indexOf(q);
        if (at < 0) continue;
        score = 2;
        detail = (at > 20 ? "\u2026" : "") + s.slice(Math.max(0, at - 20), at + 80);
      } else if (q && !name.startsWith(q)) score = 1;
      const i = order.indexOf(p.id);
      matches.push({ p, score, detail, index: i < 0 ? 9999 : i });
    }
    matches.sort((a, b) => a.score - b.score || (sort.value === "title" ? title(a.p).localeCompare(title(b.p), "zh") : sort.value === "recent" ? a.index - b.index || b.p.updated - a.p.updated : b.p.updated - a.p.updated));
    const matchedActions = q && quickActions.length ? quickActions.filter((a) => (a.name + " " + a.keys).toLowerCase().includes(q)).slice(0, 5) : [];
    if (matches.length || !matchedActions.length) {
      results.append(label(q ? L("\u9875\u9762", "Pages") + " \xB7 " + matches.length : sort.options[sort.selectedIndex].text));
    }
    let count = 0;
    function more() {
      for (const { p, detail } of matches.slice(count, count + 80)) {
        const trail = ancestors(S.doc, p.id).slice(0, -1).map(title).join(" / ");
        const row = item(
          pageIcon(p, 20),
          div("grow", div("truncate result-name", highlightText(title(p), q)), div("truncate result-sub", detail ? highlightText(detail, q) : trail || workspaceName(S.doc))),
          () => {
            closeModal();
            if (opts.pick) opts.pick(p);
            else S.navigate(p);
          },
          prettyTime(p.updated),
          "search-item"
        );
        results.append(row);
      }
      count += 80;
      if (matches.length > count) results.append(btn(null, L("\u663E\u793A\u66F4\u591A", "Show more"), (e, b) => {
        b.remove();
        more();
      }, "btn subtle"));
    }
    more();
    if (matchedActions.length) {
      results.append(label(L("\u5FEB\u6377\u64CD\u4F5C", "Quick actions")));
      for (const a of matchedActions) {
        results.append(item(a.ic, span("truncate", highlightText(a.name, q)), () => {
          closeModal();
          a.run();
        }, a.hint || null, "search-action"));
      }
    }
    if (!opts.pick && q && canCreate && !matches.some((m) => title(m.p).toLowerCase() === q)) {
      results.append(item("plus", L("\u65B0\u5EFA\u9875\u9762\u300C" + rawQ + "\u300D", 'Create page "' + rawQ + '"'), () => {
        closeModal();
        newNote(null, false, "", rawQ);
      }, L("\u65B0\u9875\u9762", "New"), "search-create"));
    }
    if (!matches.length && !matchedActions.length && !opts.root && !(q && canCreate && !opts.pick)) results.append(div("empty-state", icon("search", 26), L("\u6CA1\u6709\u627E\u5230\u5339\u914D\u7684\u9875\u9762", "No matching pages")));
    $(".item", results)?.classList.add("current");
  }
  draw();
  modal([
    div("search-line", icon("search", 22), box, ib("x", L("\u5173\u95ED", "Close"), closeModal)),
    div("search-options", kind, sort, grow(), span("meta", headline)),
    S.team && !S.team.public && !opts.pick ? btn("bulb", "\u7528 AI \u67E5\u8BE2\u6240\u9009\u6765\u6E90", () => S.team.ai.chat(void 0, { prompt: box.value, search: true }), "item") : null,
    results,
    div("search-footer", span("", L("\u2191\u2193 \u9009\u62E9\u3000\u21B5 \u6253\u5F00\u3000Esc \u5173\u95ED", "\u2191\u2193 Select\u3000\u21B5 Open\u3000Esc Close")), grow(), icon("page", 15), workspaceName(S.doc))
  ], { cls: "search-modal", width: 680, arrows: true, focus: box, title: headline });
}
let toggledTree = null;
function sidePage(p, section2, depth = 0, tree = section2 === "tree", parentKey = "") {
  const isOpen = pref.open.includes(p.id);
  const sub = tree ? children(S.doc, p.id).filter((child) => !S.team || !S.team.info.areas[child.id] || S.team.info.areas[child.id] === S.team.info.areas[p.id]) : [];
  const viewList = p.database ? p.blocks[0]?.views || [] : [];
  const expandable = tree && depth <= 12 && (sub.length > 0 || viewList.length > 0);
  const go = () => S.navigate(p, { fromRecents: section2 === "recent" });
  const arrow = expandable ? btn(null, [span("normal-icon", pageIcon(p, 18)), span("hover-arrow", icon(isOpen ? "down" : "right", 14))], () => {
    toggledTree = { id: p.id, opened: !isOpen };
    pref.open = isOpen ? pref.open.filter((id) => id !== p.id) : [...pref.open, p.id];
    preferences();
    renderSidebar();
  }, "side-ico", L("\u5C55\u5F00\u6216\u6536\u8D77", "Toggle")) : h("span", { class: "side-ico", "aria-hidden": "true" }, pageIcon(p, 18));
  const row = h(
    "div",
    {
      class: "side-page" + (S.pageId === p.id && !S.expanded ? " active" : "") + (expandable ? " tree" : ""),
      style: { paddingLeft: "calc(var(--side-indent, 8px) + " + depth * 18 + "px)" },
      draggable: !p.db && !p.locked,
      "data-page": p.id,
      "data-parent-id": parentKey || null,
      "data-motion-id": section2 + ":" + p.id,
      oncontextmenu: (e) => {
        stop(e);
        pageMenu(p, e, true);
      },
      onclick: go,
      ondragstart: (e) => {
        S.drag = { type: "page", id: p.id };
        e.dataTransfer.setData("text/plain", pageURL(p));
        e.dataTransfer.effectAllowed = "move";
      },
      ondragend: () => {
        S.drag = null;
        $$(".side-page.drop-before,.side-page.drop-over").forEach((el) => el.classList.remove("drop-before", "drop-over"));
      },
      ondragover: (e) => {
        if (!S.drag || S.drag.type !== "page" || p.db || S.drag.id === p.id || ancestors(S.doc, p.id).some((a) => a.id === S.drag.id)) return;
        const r = pos(row), above = p.database || p.locked || S.team && !S.team.canEdit(p) || e.clientY - r.top < 8;
        const destParent = above ? p.parent ? S.doc.pages[p.parent] : null : p;
        if (destParent && (destParent.locked || destParent.database || S.team && !S.team.canEdit(destParent))) return;
        stop(e);
        row.classList.remove("drop-before", "drop-over");
        row.classList.add(above ? "drop-before" : "drop-over");
      },
      ondragleave: (e) => {
        if (!row.contains(e.relatedTarget)) row.classList.remove("drop-before", "drop-over");
      },
      ondrop: (e) => {
        const above = row.classList.contains("drop-before");
        row.classList.remove("drop-before", "drop-over");
        if (S.drag?.type !== "page" || p.db) return;
        stop(e);
        const source = S.doc.pages[S.drag.id];
        S.drag = null;
        if (!source || source.id === p.id || ancestors(S.doc, p.id).some((a) => a.id === source.id)) return;
        const destParent = above ? p.parent ? S.doc.pages[p.parent] : null : p;
        if (destParent && (destParent.locked || destParent.database || S.team && !S.team.canEdit(destParent))) return;
        change(L("\u79FB\u52A8\u9875\u9762", "Move page"), () => {
          if (!movePage(S.doc, source, above ? p.parent : p.id, above ? p.id : null)) return;
          if (!above && !pref.open.includes(p.id)) pref.open.push(p.id);
          preferences();
        }, true, source);
      }
    },
    arrow,
    btn(null, title(p), go, "page-open"),
    div(
      "side-actions",
      ib("more", L("\u66F4\u591A\u64CD\u4F5C", "Actions"), (e, b) => pageMenu(p, b, true), "tiny", 16),
      !p.locked && !p.database ? ib("plus", L("\u6DFB\u52A0\u5B50\u9875\u9762", "Add subpage"), () => newNote(p), "tiny", 16) : null
    )
  );
  if (!expandable || !isOpen) return row;
  return [
    row,
    sub.map((child) => sidePage(child, section2, depth + 1, true, p.id)),
    viewList.map((v) => h("button", { class: "nav-btn", "data-parent-id": p.id, style: { paddingLeft: "calc(var(--side-indent, 8px) + " + (22 + depth * 18) + "px)" }, onclick: () => {
      pref.views[p.blocks[0].id] = v.id;
      preferences();
      S.navigate(p);
    } }, icon("bullet", 15), v.name))
  ];
}
let toggledSection = null;
function markSectionToggle(kind, key, opened) {
  toggledSection = { kind, key, opened };
}
function section(id, text, items, actions = []) {
  const shut = pref.sections[id];
  return h("div", { class: "side-section", "data-section": id }, div("side-section-head", btn(null, [span("truncate", text), icon(shut ? "right" : "down", 12)], () => {
    markSectionToggle("section", id, !!shut);
    pref.sections[id] = !shut;
    preferences();
    renderSidebar();
  }, "section-text"), grow(), actions), shut ? null : items);
}
function sidebarClosed(value, instant = false) {
  clearTimeout(S.hoverTimer);
  slideSidebar(value, small(), instant);
  if (!small()) {
    pref.collapsed = value;
    preferences();
  }
  renderBar();
}
function renderSidebar() {
  const root = $("#sidebar"), previous = $(".side-list", root);
  if (S.team?.public) {
    root.replaceChildren();
    return;
  }
  const prevTab = previous?.dataset.tab, prevScroll = previous?.scrollTop || 0;
  const sectionEvent = toggledSection;
  toggledSection = null;
  const oldRows = sectionEvent ? null : positions(root, ".side-page", "motionId");
  const oldSections = sectionEvent ? positions(root, "[data-section]", "section") : null;
  const oldSpaces = sectionEvent?.kind === "space" ? positions(root, ".bl-space[data-space]", "space") : null;
  const size = div("sidebar-resize");
  size.onpointerdown = (e) => {
    const start = pref.sidebar;
    dragResize(e, (dx) => {
      pref.sidebar = Math.round(Math.min(480, Math.max(204, start + dx)));
      document.documentElement.style.setProperty("--sidebar", pref.sidebar + "px");
    }, preferences);
  };
  const favorites = S.doc.favorites.map((id) => S.doc.pages[id]).filter((p) => !trashed(S.doc, p));
  const recentPages = recent();
  const areas = S.team?.info.areas;
  const tree = areas ? Object.values(S.doc.pages).filter((p) => !p.db && !p.template && !p.trash && (!p.parent || areas[p.id] && areas[p.parent] && areas[p.id] !== areas[p.parent] && !trashed(S.doc, p))) : children(S.doc, null);
  const custom = S.team?.sidebar({ recent: recentPages, favorites, tree, sidePage, trashView });
  const list = custom?.list || div(
    "side-list",
    btn("edit", L("\u65B0\u5EFA\u9875\u9762", "New page"), () => newNote(), "nav-btn", "", 19),
    btn("table", L("\u65B0\u5EFA\u6570\u636E\u5E93", "New database"), () => newNote(null, true), "nav-btn", "", 19),
    btn("library", L("\u9875\u9762\u5E93", "Library"), () => search("", { library: true }), "nav-btn", "", 19),
    section("recent", L("\u6700\u8FD1\u8BBF\u95EE", "Recents"), [div("recent-pages", recentPages.slice(0, 9).map((p) => sidePage(p, "recent"))), btn("more", L("\u67E5\u770B\u5168\u90E8", "View all"), () => search(), "nav-btn dim-text")]),
    section("favorite", L("\u6536\u85CF", "Favorites"), favorites.length ? favorites.map((p) => sidePage(p, "favorite")) : div("side-empty", L("\u70B9\u51FB\u9875\u9762\u53F3\u4E0A\u89D2\u7684\u661F\u6807\u6536\u85CF", "Star a page to add it here"))),
    section("private", L("\u6211\u7684\u9875\u9762", "Private"), tree.map((p) => sidePage(p, "tree")), [ib("plus", L("\u65B0\u5EFA\u9875\u9762", "New page"), () => newNote(), "tiny")]),
    div("spacer"),
    btn("trash", L("\u56DE\u6536\u7AD9", "Trash"), trashView, "nav-btn")
  );
  root.replaceChildren(...[
    div("side-top", ib("panel", tip(L("\u6536\u8D77\u4FA7\u8FB9\u680F", "Close sidebar"), "\u2318 \\"), () => sidebarClosed(true), "", 19), S.team?.workspaceButton ? S.team.workspaceButton() : S.team?.profileButton(), grow(), custom?.inbox, ib("history", L("\u7248\u672C\u8BB0\u5F55", "Version history"), showHistory, "", 19), !S.team || S.team.info?.canCreate ? ib("edit", L("\u65B0\u5EFA\u9875\u9762", "New page"), () => newNote(), "", 19) : null),
    btn(null, [L("\u641C\u7D22", "Search"), grow(), h("kbd", "", "\u2318K")], () => search(), "side-search"),
    custom?.tabs || div(
      "side-mode",
      btn("home", L("\u4E3B\u9875", "Home"), () => S.navigate(S.doc.pages[S.doc.home] && !trashed(S.doc, S.doc.pages[S.doc.home]) ? S.doc.pages[S.doc.home] : pages(S.doc, false)[0]), "btn", "", 19),
      ib("library", L("\u9875\u9762\u5E93", "Library"), () => search("", { library: true })),
      ib("star", L("\u6536\u85CF", "Favorites"), () => search("", { kind: "fav" }))
    ),
    list,
    custom?.footer,
    div(
      "side-bottom",
      S.team && !S.team.public ? S.team.profileButton() : btn(null, [S.team?.workspaceLogo?.() || h("img", { class: "workspace-logo", src: $('link[rel="icon"][type="image/svg+xml"]')?.href || "/boundless.svg?v=2", alt: "", width: 20, height: 20 }), span("truncate", workspaceName(S.doc)), icon("down", 13)], (e, b) => workspaceMenu(b), "btn"),
      ib("help", L("\u5E2E\u52A9\u548C\u5FEB\u6377\u952E", "Help & shortcuts"), shortcutHelp),
      ib("grid", L("\u5DE5\u4F5C\u533A\u5DE5\u5177", "Workspace tools"), (e, b) => sidebarMore(b))
    ),
    size
  ].filter(Boolean));
  if (previous && prevTab === list.dataset.tab) list.scrollTop = prevScroll;
  if (previous && prevTab && list.dataset.tab && prevTab !== list.dataset.tab) {
    const tabs = [...root.querySelectorAll(".bl-nav-tab")];
    const activeTab = root.querySelector(".bl-nav-tab.active");
    const prevIdx = Number(previous.dataset.tabIdx ?? -1);
    const nextIdx = tabs.indexOf(activeTab);
    if (nextIdx >= 0) list.dataset.tabIdx = String(nextIdx);
    const dir = prevIdx >= 0 && nextIdx >= 0 && nextIdx !== prevIdx ? nextIdx > prevIdx ? 1 : -1 : 1;
    if (activeTab) {
      activeTab.style.transformOrigin = dir > 0 ? "left center" : "right center";
      animateUI(activeTab, [{ opacity: 0.72, transform: "scaleX(.84)" }, { opacity: 1, transform: "scaleX(1)" }], 185);
    }
    animateUI(list, [{ opacity: 0.62, translate: dir * 8 + "px 0" }, { opacity: 1, translate: "0 0" }], 185);
  } else if (list.dataset.tab) {
    const tabs = [...root.querySelectorAll(".bl-nav-tab")];
    const activeTab = root.querySelector(".bl-nav-tab.active");
    const idx = tabs.indexOf(activeTab);
    if (idx >= 0) list.dataset.tabIdx = String(idx);
  }
  if (sectionEvent) {
    reorder(oldSections, root, "[data-section]", "section", 215);
    if (oldSpaces) reorder(oldSpaces, root, ".bl-space[data-space]", "space", 215);
    const sel = sectionEvent.kind === "space" ? '.bl-space[data-space="' + CSS.escape(sectionEvent.key) + '"]' : '[data-section="' + CSS.escape(sectionEvent.key) + '"]';
    const box = root.querySelector(sel);
    const chevron = box?.querySelector(sectionEvent.kind === "space" ? ":scope > .bl-row > .nav-btn > svg:first-child" : ":scope > .side-section-head .section-text svg");
    if (chevron) animateUI(chevron, [{ rotate: sectionEvent.opened ? "-90deg" : "90deg" }, { rotate: "0deg" }], 170);
    if (sectionEvent.opened && box) {
      const revealTargets = sectionEvent.kind === "space" ? [...box.children].slice(1, 9) : [...box.querySelectorAll(":scope > .bl-section-rows, :scope > .recent-pages, :scope > .side-empty, :scope > .nav-btn")];
      revealTargets.forEach((node, idx) => animateUI(node, [
        { opacity: 0, translate: "0 -6px" },
        { opacity: 0, offset: 0.24, translate: "0 -4px" },
        { opacity: 1, translate: "0 0" }
      ], 205 + Math.min(idx, 4) * 14));
    }
  } else {
    reorder(oldRows, root, ".side-page", "motionId", 245);
  }
  const treeEvent = toggledTree;
  toggledTree = null;
  if (treeEvent) {
    const parentRow = root.querySelector('.side-page[data-page="' + CSS.escape(treeEvent.id) + '"]');
    const arrowSvg = parentRow?.querySelector(".hover-arrow svg");
    if (arrowSvg) animateUI(arrowSvg, [{ rotate: treeEvent.opened ? "-90deg" : "90deg" }, { rotate: "0deg" }], 170);
    if (treeEvent.opened) {
      const kids = [...root.querySelectorAll('[data-parent-id="' + CSS.escape(treeEvent.id) + '"]')].slice(0, 8);
      kids.forEach((child, idx) => animateUI(child, [{ opacity: 0.25, translate: "0 -5px" }, { opacity: 1, translate: "0 0" }], 165 + idx * 16));
    }
  }
}
function topActions(p) {
  if (!p) return [];
  if (S.team) return S.team.bar(p, (t) => pageMenu(p, t), () => favorite(p));
  return [
    p.locked ? ib("lock", L("\u89E3\u9501\u9875\u9762", "Unlock page"), () => change(title(p), () => p.locked = false, true, p)) : null,
    ib("comment", L("\u8BC4\u8BBA", "Comments"), () => S.comments(p), "desktop"),
    ib("link", L("\u590D\u5236\u94FE\u63A5", "Copy link"), (_e, t) => {
      copyText(pageURL(p));
      flashCopied(t);
    }),
    ib("star", fav(p) ? L("\u53D6\u6D88\u6536\u85CF", "Unfavorite") : L("\u6536\u85CF", "Favorite"), () => favorite(p), "favorite-action" + (fav(p) ? " fav" : ""), 19),
    ib("more", L("\u66F4\u591A\u64CD\u4F5C", "Actions"), (e, b) => pageMenu(p, b), "", 19)
  ];
}
function renderBar() {
  const p = page();
  const trail = ancestors(S.doc, p?.id);
  const crumbs = div("breadcrumb");
  trail.forEach((x, i) => {
    if (i > 0 && i < trail.length - 2) return;
    if (i) crumbs.append(span("sep", "/"));
    if (i === trail.length - 2 && i > 1) crumbs.append(ib("more", L("\u4E0A\u7EA7\u9875\u9762", "Ancestors"), (e, b) => pop(b, trail.slice(1, -2).map((a) => item(pageIcon(a), title(a), () => S.navigate(a)))))), crumbs.append(span("sep", "/"));
    crumbs.append(btn(pageIcon(x, 16), title(x), () => {
      if (i === trail.length - 1 && !x.locked && !S.expanded && (!S.team || S.team.canEdit(x))) rename(x);
      else S.navigate(x);
    }, "btn crumb"));
  });
  const db = S.doc.dbs[S.expanded?.db];
  if (db) crumbs.append(span("sep", "/"), btn("table", db.title || L("\u6570\u636E\u5E93", "Database"), () => S.navigate(p), "btn crumb"));
  const toggle2 = ib("panel", tip(L("\u6253\u5F00\u4FA7\u8FB9\u680F", "Open sidebar"), "\u2318 \\"), () => sidebarClosed(false), "", 19);
  toggle2.onpointerenter = () => {
    if (!small() && $("#workspace").classList.contains("closed")) S.hoverTimer = setTimeout(() => {
      if (toggle2.isConnected && !$("#workspace").classList.contains("side-moving")) $("#workspace").classList.add("float");
    }, 270);
  };
  toggle2.onpointerleave = () => clearTimeout(S.hoverTimer);
  const indicator = div("save-indicator");
  const back = history.state?.boundlessBack ? ib("left", L("\u8FD4\u56DE", "Back"), () => history.back(), "mobile-back") : null;
  $("#bar").replaceChildren(...[back, $("#workspace").classList.contains("closed") ? toggle2 : null, crumbs, S.team?.barScope?.(p), grow(), indicator, ...topActions(p)].filter(Boolean));
  updateStatus();
  S.team?.paint();
  document.title = (S.team?.ai.inChatPage() ? "\u65E0\u754C AI" : title(p)) + " \xB7 " + workspaceName(S.doc);
}
function updateStatus() {
  const root = $(".save-indicator");
  if (!root || !S.doc) return;
  const p = page();
  const warn = S.disconnected || ["offline", "conflict"].includes(S.status);
  const name = !warn && S.status === "saved" && p?.updated ? L("\u4E0A\u6B21\u7F16\u8F91 ", "Last edited ") + editedTime(p.updated) : statusText();
  const hadWarning = !!root.querySelector(".warn");
  const status = btn(null, name, (e, b) => pop(b, [
    label(statusText()),
    S.error ? note(S.error) : null,
    S.disconnected && S.store.config.authenticated ? note(L("\u8BF7\u68C0\u67E5\u7F51\u7EDC\u6216\u91CD\u65B0\u767B\u5F55\u3002", "Check the connection or sign in again.")) : S.disconnected ? note(L("\u8BF7\u68C0\u67E5 SSH \u8FDE\u63A5\u3002\u8FDE\u63A5\u6062\u590D\u540E\u4F1A\u81EA\u52A8\u91CD\u8BD5\u52A0\u8F7D\u9644\u4EF6\u3002", "Check the SSH tunnel. Attachments retry on reconnect.")) : note(S.store.private ? L("\u4EC5\u6B64\u79C1\u6709\u5165\u53E3\u8BBF\u95EE\u670D\u52A1\u5668\u6570\u636E\u3002", "Your workspace is saved through SSH.") : L("\u4EC5\u4FDD\u5B58\u5728\u5F53\u524D\u6D4F\u89C8\u5668\u3002\u8BF7\u5B9A\u671F\u5BFC\u51FA\u5907\u4EFD\u3002", "Stored in this browser. Back up regularly.")),
    line(),
    warn ? item("refresh", L("\u7ACB\u5373\u91CD\u8BD5", "Retry now"), () => {
      checkConnection();
      flush();
    }) : null,
    item("download", L("\u5BFC\u51FA\u5907\u4EFD", "Back up"), () => exportAll().catch(fail)),
    item("history", L("\u5386\u53F2\u7248\u672C", "Version history"), showHistory)
  ], { align: "right" }), "btn edit-state" + (warn ? " warn" : ""), [statusText(), prettyTime(p?.updated, true)].filter(Boolean).join("\n"));
  root.replaceChildren(status);
  if (hadWarning !== warn) reveal(status, 0, -3, 155);
}
function setupNav() {
  Object.assign(S, {
    search,
    newPage: newNote,
    trash,
    duplicate,
    pageMenu,
    rename,
    favorite,
    shortcuts: shortcutHelp,
    workspaceMenu,
    pickPage: (headline, pick, allow, root = false) => search("", { title: headline, pick, allow, root })
  });
  $("#workspace").classList.toggle("closed", pref.collapsed || small());
  setupSideMotion(() => sidebarClosed(true));
  $("#shade").onclick = () => sidebarClosed(true);
  $("#sidebar").onpointerleave = () => $("#workspace").classList.remove("float");
  document.addEventListener("ink:status", updateStatus);
  matchMedia("(max-width:760px)").addEventListener("change", () => sidebarClosed(small() || pref.collapsed, true));
}
export {markSectionToggle, recordVisit, renderBar, renderSidebar, search, setupNav, sidebarClosed, topActions, trash}
