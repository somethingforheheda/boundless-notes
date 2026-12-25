// Auto-generated from web/state.ts by ops/web-build.ts. Do not edit directly.
import {workspaceName, clone, same, validateDoc, trashed, pages, invalidateDB} from './model.js'
import {NotebookStore, mergeChanges} from './storage.js'
import {exampleWorkspace} from './seed.js'
import {applyUploads} from './uploads.js'
import {L, toast, modal, closeModal, isModal, hasPop, dismiss, btn, div, label, item, fail, modalHead, download, prettyTime, $, h} from './ui.js'
const S = {
  doc: null,
  store: null,
  editSerial: 0,
  rev: 0,
  base: null,
  pageId: null,
  peekId: null,
  peekMode: "side",
  peekFrom: null,
  expanded: null,
  render: () => {
  },
  navigate: () => {
  },
  openRow: () => {
  },
  newPage: () => {
  },
  search: () => {
  },
  emoji: () => {
  },
  media: () => {
  },
  export: () => {
  },
  status: "opening",
  query: {},
  rows: /* @__PURE__ */ new Map(),
  cell: null,
  drag: null,
  month: {},
  limits: {},
  showFilters: /* @__PURE__ */ new Map(),
  collapsed: /* @__PURE__ */ new Set(),
  pageLocked: false
};
const page = () => S.doc.pages[S.pageId];
const editing = () => S.doc.pages[S.peekId] || page();
const title = (p) => p?.title || L("\u672A\u547D\u540D", "Untitled");
const locked = (p) => !!p?.locked;
const locationFor = (p, params = {}) => "#/" + p.id + (Object.keys(params).length ? "?" + new URLSearchParams(params) : "");
const pageURL = (p, params = {}) => (location.protocol === "file:" ? "" : location.origin + location.pathname) + locationFor(p, params);
let undoStack = [], redoStack = [], groupKey = "", groupTime = 0;
const finishedUploads = /* @__PURE__ */ new Map();
let serial = 0, storedSerial = 0, saving = null, saveTimer, backupTimer, checking = false, paused = false, reason = "", retryDelay = 1600;
let baseShallow = false, dirtyFull = false;
const dirtyPrevPages = /* @__PURE__ */ new Map();
const dirtyPrevDbs = /* @__PURE__ */ new Map();
function shallowDoc(doc) {
  return { schema: doc.schema || 1, name: doc.name, home: doc.home ?? null, favorites: [...doc.favorites || []], pages: { ...doc.pages }, dbs: { ...doc.dbs } };
}
function setBaseDoc(doc) {
  const large = Object.keys(doc?.pages || {}).length > 400;
  baseShallow = large;
  dirtyFull = false;
  dirtyPrevPages.clear();
  dirtyPrevDbs.clear();
  S.base = large ? shallowDoc(doc) : clone(doc);
}
function ensureMaterializedBase() {
  if (baseShallow && S.base) {
    S.base = clone(S.base);
    baseShallow = false;
  }
}
const changed = () => serial !== storedSerial;
const setStatus = (status, error = "") => {
  S.status = status;
  S.error = error;
  document.dispatchEvent(new CustomEvent("ink:status"));
};
function connectionStatus(connected) {
  if (!S.store?.private || Boolean(S.disconnected) === !connected) return;
  S.disconnected = !connected;
  document.dispatchEvent(new CustomEvent("ink:status"));
  if (connected) document.dispatchEvent(new CustomEvent("ink:reconnected"));
}
let probe;
function checkConnection() {
  if (S.team) return S.team.connected();
  if (!S.store?.private) return Promise.resolve(true);
  if (!probe) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8e3);
    probe = S.store.revision(controller.signal).then((rev) => {
      if (!Number.isInteger(rev)) throw Error("Invalid revision");
      connectionStatus(true);
      return true;
    }).catch(() => {
      connectionStatus(false);
      return false;
    }).finally(() => {
      clearTimeout(timer);
      probe = null;
    });
  }
  return probe;
}
function statusText() {
  if (S.disconnected && S.status === "saved") return L("\u79C1\u6709\u8FDE\u63A5\u5DF2\u65AD\u5F00", "Private connection lost");
  return {
    opening: L("\u6253\u5F00\u4E2D\u2026", "Opening\u2026"),
    saving: L("\u6B63\u5728\u4FDD\u5B58\u2026", "Saving\u2026"),
    saved: S.store?.private ? L("\u5DF2\u4FDD\u5B58\u5230\u670D\u52A1\u5668", "Saved to server") : L("\u5DF2\u4FDD\u5B58\u5230\u6B64\u6D4F\u89C8\u5668", "Saved in this browser"),
    offline: L("\u5C1A\u672A\u540C\u6B65\uFF0C\u6B63\u5728\u91CD\u8BD5", "Waiting to sync, retrying"),
    conflict: L("\u9700\u8981\u5408\u5E76\u66F4\u6539", "Resolve changes")
  }[S.status] || "";
}
function captureDelta(pageList, dbId) {
  const pages2 = {}, dbs = {};
  for (const p of pageList || []) {
    if (p && S.doc.pages[p.id]) pages2[p.id] = clone(S.doc.pages[p.id]);
  }
  if (dbId && S.doc.dbs[dbId]) dbs[dbId] = clone(S.doc.dbs[dbId]);
  return { delta: true, pages: pages2, dbs, page: S.pageId, peek: S.peekId };
}
function applyDeltaEntry(entry) {
  const reverse = { delta: true, pages: {}, dbs: {}, page: S.pageId, peek: S.peekId };
  const touchedDbs = /* @__PURE__ */ new Set();
  for (const [id, val] of Object.entries(entry.pages || {})) {
    const cur = S.doc.pages[id];
    if (!dirtyPrevPages.has(id)) {
      const orig = cur ? clone(cur) : null;
      dirtyPrevPages.set(id, orig);
      if (S.base && S.base.pages !== S.doc.pages && S.base.pages[id] === cur) S.base.pages[id] = orig;
    }
    if (cur?.db) touchedDbs.add(cur.db);
    if (val?.db) touchedDbs.add(val.db);
    reverse.pages[id] = cur ? clone(cur) : null;
    if (val === null) delete S.doc.pages[id];
    else S.doc.pages[id] = clone(val);
  }
  for (const [id, val] of Object.entries(entry.dbs || {})) {
    const cur = S.doc.dbs[id];
    if (!dirtyPrevDbs.has(id)) {
      const orig = cur ? clone(cur) : null;
      dirtyPrevDbs.set(id, orig);
      if (S.base && S.base.dbs !== S.doc.dbs && S.base.dbs[id] === cur) S.base.dbs[id] = orig;
    }
    touchedDbs.add(id);
    reverse.dbs[id] = cur ? clone(cur) : null;
    if (val === null) delete S.doc.dbs[id];
    else S.doc.dbs[id] = clone(val);
  }
  for (const dbId of touchedDbs) {
    const db = S.doc.dbs[dbId];
    if (db) invalidateDB(db, S.doc);
  }
  return reverse;
}
function checkpoint(group, deltaHint = null) {
  const now = Date.now();
  if (!group || group !== groupKey || now - groupTime > 1e3) {
    const pageCount = Object.keys(S.doc.pages).length;
    if (deltaHint && pageCount > 400) {
      undoStack.push(captureDelta(deltaHint.pages, deltaHint.db));
      if (undoStack.length > 60) undoStack.splice(0, undoStack.length - 60);
    } else {
      const snapshot = JSON.stringify(S.doc);
      undoStack.push({ snapshot, page: S.pageId, peek: S.peekId });
      const max = Math.max(3, Math.min(80, Math.floor(36e6 / snapshot.length)));
      if (undoStack.length > max) undoStack.splice(0, undoStack.length - max);
    }
  }
  groupKey = group;
  groupTime = now;
  redoStack = [];
}
function schedule(label2) {
  serial++;
  S.editSerial = serial;
  reason = label2 || title(editing());
  if (paused) return;
  setStatus("saving");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 440);
  clearTimeout(backupTimer);
  if (Object.keys(S.doc?.pages || {}).length <= 1e3) backupTimer = setTimeout(keepDraft, 100);
}
function keepDraft() {
  if (!changed()) return;
  if (Object.keys(S.doc?.pages || {}).length > 1e3) return;
  S.store.draft({ base: S.rev, doc: S.doc, label: reason }).catch(() => {
  });
}
function change(label2, fn, refresh = true, p = editing(), group = "", scope = "workspace") {
  if (p?.db && refresh?.kind !== "cell") {
    const apply = fn, priorTitle = p.title;
    fn = () => {
      apply();
      if (p.title !== priorTitle) invalidateDB(S.doc.dbs[p.db], S.doc);
    };
  }
  if (S.team) return S.team.change(label2, fn, refresh, p, group, scope);
  if (!S.doc || paused) return;
  const isCellDelta = Boolean(refresh && typeof refresh === "object" && (refresh.delta || refresh.multiDelta) && Array.isArray(refresh.rows) && refresh.rows.length > 0 && refresh.rows.length <= 200);
  const isColWidth = Boolean(refresh && typeof refresh === "object" && refresh.type === "db" && refresh.kind === "col-width");
  const deltaHint = isCellDelta ? { pages: refresh.rows, db: null } : isColWidth ? { pages: p ? [p] : [], db: refresh.db } : null;
  if (deltaHint) {
    for (const rec of deltaHint.pages) {
      if (rec && S.doc.pages[rec.id] && !dirtyPrevPages.has(rec.id)) {
        const orig = clone(rec);
        dirtyPrevPages.set(rec.id, orig);
        if (S.base && S.base.pages !== S.doc.pages && S.base.pages[rec.id] === rec) S.base.pages[rec.id] = orig;
      }
    }
    if (deltaHint.db && S.doc.dbs[deltaHint.db] && !dirtyPrevDbs.has(deltaHint.db)) {
      const dbObj = S.doc.dbs[deltaHint.db];
      const orig = clone(dbObj);
      dirtyPrevDbs.set(deltaHint.db, orig);
      if (S.base && S.base.dbs !== S.doc.dbs && S.base.dbs[deltaHint.db] === dbObj) S.base.dbs[deltaHint.db] = orig;
    }
  } else {
    dirtyFull = true;
    ensureMaterializedBase();
  }
  checkpoint(group, deltaHint);
  try {
    fn();
  } catch (err) {
    const prior = undoStack.pop();
    if (prior) {
      if (prior.delta) applyDeltaEntry(prior);
      else S.doc = JSON.parse(prior.snapshot);
    }
    S.render();
    fail(err);
    console.error(err);
    return;
  }
  if (p && S.doc.pages[p.id] === p) p.updated = Date.now();
  schedule(label2);
  if (refresh) S.render(refresh);
}
function typing(p, key, fn, scope = "page") {
  change(title(p), fn, false, p, key, scope);
}
function finishUpload(id, result) {
  finishedUploads.set(id, result);
  if (paused) return [];
  const updated = applyUploads(S.doc, /* @__PURE__ */ new Map([[id, result]]));
  if (updated.length) {
    for (const { p } of updated) p.updated = Date.now();
    if (S.team) S.team.uploaded(id, result);
    else schedule(L("\u4E0A\u4F20\u9644\u4EF6", "Upload attachment"));
  }
  return updated;
}
const canUndo = () => S.team ? S.team.canUndo(false) : undoStack.length > 0;
const canRedo = () => S.team ? S.team.canUndo(true) : redoStack.length > 0;
function undo(redo = false) {
  if (S.team) return S.team.undo(redo);
  if (paused) return;
  dismiss();
  const from = redo ? redoStack : undoStack, to = redo ? undoStack : redoStack;
  if (!from.length) return;
  const saved = from.pop();
  if (saved.delta) {
    to.push(applyDeltaEntry(saved));
  } else {
    dirtyFull = true;
    ensureMaterializedBase();
    to.push({ snapshot: JSON.stringify(S.doc), page: S.pageId, peek: S.peekId });
    S.doc = JSON.parse(saved.snapshot);
  }
  applyUploads(S.doc, finishedUploads);
  if (!trashed(S.doc, S.doc.pages[saved.page])) S.pageId = saved.page;
  S.peekId = !trashed(S.doc, S.doc.pages[saved.peek]) ? saved.peek : null;
  S.rows.clear();
  S.cell = null;
  groupKey = "";
  if (page()) history.replaceState(null, "", locationFor(page()));
  schedule(redo ? L("\u91CD\u505A", "Redo") : L("\u64A4\u9500", "Undo"));
  S.render();
}
async function conflict() {
  const head = await S.store.load();
  if (!head.doc) throw Error("\u65E0\u6CD5\u8BFB\u53D6\u6700\u65B0\u7248\u672C");
  const mine = clone(S.doc);
  const merged = mergeChanges(S.base, mine, head.doc);
  if (!merged.conflicts.length) {
    setBaseDoc(head.doc);
    S.rev = head.rev;
    S.doc = merged.doc;
    clearHistory();
    S.render();
    schedule(L("\u5408\u5E76\u6539\u52A8", "Merged changes"));
    return;
  }
  paused = true;
  setStatus("conflict");
  await S.store.draft({ base: S.rev, doc: mine, label: reason }).catch(() => {
  });
  const choose = async (action) => {
    if (action === "export") {
      await exportAll(mine);
      return;
    }
    if (action === "mine") {
      S.doc = merged.doc;
      setBaseDoc(head.doc);
      dirtyFull = true;
      S.rev = head.rev;
      paused = false;
      schedule(L("\u5904\u7406\u7248\u672C\u51B2\u7A81", "Resolved conflict"));
    } else {
      setBaseDoc(head.doc);
      S.rev = head.rev;
      S.doc = clone(head.doc);
      storedSerial = serial;
      paused = false;
      setStatus("saved");
      await S.store.draft(null);
    }
    if (applyUploads(S.doc, finishedUploads).length) schedule(L("\u4E0A\u4F20\u9644\u4EF6", "Upload attachment"));
    clearHistory();
    closeModal();
    S.render();
  };
  modal(
    [
      div("modal-head", h("h2", "", L("\u540C\u4E00\u5904\u5185\u5BB9\u5728\u522B\u5904\u88AB\u4FEE\u6539", "This content also changed elsewhere"))),
      div(
        "modal-body",
        L("\u8BF7\u9009\u62E9\u4FDD\u7559\u54EA\u4E2A\u7248\u672C\u3002\u53EF\u4EE5\u5148\u4E0B\u8F7D\u5F53\u524D\u8349\u7A3F\uFF0C\u53E6\u4E00\u4E2A\u7248\u672C\u4ECD\u53EF\u5728\u5386\u53F2\u8BB0\u5F55\u4E2D\u627E\u5230\u3002", "Choose a version to keep. Download a draft first if needed."),
        div("spacer"),
        item("download", L("\u5BFC\u51FA\u6211\u7684\u8349\u7A3F", "Export my draft"), () => choose("export").catch(fail)),
        item("history", L("\u4F7F\u7528\u6700\u65B0\u4FDD\u5B58\u7684\u7248\u672C", "Use latest saved version"), () => choose("theirs")),
        item("edit", L("\u51B2\u7A81\u5904\u4FDD\u7559\u6211\u7684\u4FEE\u6539", "Keep my edits for conflicting fields"), () => choose("mine"))
      )
    ],
    { width: 470, strict: true, cls: "strict" }
  );
}
async function flush() {
  if (S.team) return S.team.flush();
  clearTimeout(saveTimer);
  if (!changed() || paused) return;
  if (saving) {
    await saving;
    if (changed() && !paused && S.status !== "offline") return flush();
    return;
  }
  const target = serial, base = S.rev, label2 = reason;
  const useDeltaFlush = !dirtyFull && !S.store?.private && (dirtyPrevPages.size > 0 || dirtyPrevDbs.size > 0);
  if (useDeltaFlush) {
    const batchPrevPages = {};
    const batchChangedPages = {};
    for (const [id, orig] of dirtyPrevPages) {
      batchPrevPages[id] = orig;
      batchChangedPages[id] = S.doc.pages[id] ? clone(S.doc.pages[id]) : null;
    }
    const batchPrevDbs = {};
    const batchChangedDbs = {};
    for (const [id, orig] of dirtyPrevDbs) {
      batchPrevDbs[id] = orig;
      batchChangedDbs[id] = S.doc.dbs[id] ? clone(S.doc.dbs[id]) : null;
    }
    dirtyPrevPages.clear();
    dirtyPrevDbs.clear();
    saving = (async () => {
      try {
        const result = await S.store.commit(base, S.doc, label2, S.base, { changedPages: batchChangedPages, changedDbs: batchChangedDbs, prevPages: batchPrevPages, prevDbs: batchPrevDbs });
        if (result.conflict) {
          for (const [id, orig] of Object.entries(batchPrevPages)) if (!dirtyPrevPages.has(id)) dirtyPrevPages.set(id, orig);
          for (const [id, orig] of Object.entries(batchPrevDbs)) if (!dirtyPrevDbs.has(id)) dirtyPrevDbs.set(id, orig);
          await conflict();
          return;
        }
        connectionStatus(true);
        S.rev = result.rev;
        storedSerial = target;
        retryDelay = 1600;
        if (S.base && S.base.pages !== S.doc.pages) {
          for (const [id, val] of Object.entries(batchChangedPages)) {
            if (val === null) delete S.base.pages[id];
            else S.base.pages[id] = val;
          }
          for (const [id, val] of Object.entries(batchChangedDbs)) {
            if (val === null) delete S.base.dbs[id];
            else S.base.dbs[id] = val;
          }
        }
        if (!changed()) {
          setStatus("saved");
          S.store.draft(null).catch(() => {
          });
        }
      } catch (err) {
        for (const [id, orig] of Object.entries(batchPrevPages)) if (!dirtyPrevPages.has(id)) dirtyPrevPages.set(id, orig);
        for (const [id, orig] of Object.entries(batchPrevDbs)) if (!dirtyPrevDbs.has(id)) dirtyPrevDbs.set(id, orig);
        setStatus("offline", err.message);
        keepDraft();
        clearTimeout(saveTimer);
        saveTimer = setTimeout(flush, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 22e3);
      }
    })();
    try {
      await saving;
    } finally {
      saving = null;
      if (changed() && S.status === "saving") {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(flush, 180);
      }
    }
    return;
  }
  const snapshot = clone(S.doc);
  saving = (async () => {
    try {
      const result = await S.store.commit(base, snapshot, label2, S.base);
      if (result.conflict) {
        await conflict();
        return;
      }
      connectionStatus(true);
      S.rev = result.rev;
      setBaseDoc(snapshot);
      storedSerial = target;
      retryDelay = 1600;
      if (!changed()) {
        setStatus("saved");
        S.store.draft(null).catch(() => {
        });
      }
    } catch (err) {
      setStatus("offline", err.message);
      keepDraft();
      clearTimeout(saveTimer);
      saveTimer = setTimeout(flush, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 22e3);
    }
  })();
  try {
    await saving;
  } finally {
    saving = null;
    if (changed() && S.status === "saving") {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(flush, 180);
    }
  }
}
function clearHistory() {
  undoStack = [];
  redoStack = [];
  groupKey = "";
  S.cell = null;
  S.rows.clear();
  if (!paused) finishedUploads.clear();
}
async function checkOtherTab() {
  if (S.disconnected && !document.hidden && !await checkConnection()) return;
  if (!S.store || !S.doc || document.hidden || changed() || saving || paused || checking || S.uploads || isModal() || hasPop()) return;
  if (document.activeElement?.matches("input,textarea,[contenteditable=true],[contenteditable=plaintext-only]") || [...document.querySelectorAll("video,audio")].some((e) => !e.paused)) return;
  checking = true;
  try {
    const rev = await S.store.revision();
    connectionStatus(true);
    if (rev !== S.rev) {
      const head = await S.store.load();
      if (!changed() && !saving && !paused && head.doc) {
        S.doc = validateDoc(head.doc);
        S.rev = head.rev;
        setBaseDoc(S.doc);
        clearHistory();
        S.render();
        toast(L("\u5DF2\u8F7D\u5165\u5176\u4ED6\u7A97\u53E3\u7684\u4FEE\u6539", "Loaded changes from another window"));
      }
    }
  } catch {
    connectionStatus(false);
  } finally {
    checking = false;
  }
}
async function initialize() {
  if (S.team) return S.team.initialize();
  S.store = await NotebookStore.open();
  if (S.store.config.authenticated) {
    if ("BroadcastChannel" in window) {
      const channel = new BroadcastChannel("inkstone-logout");
      channel.onmessage = () => {
        if (!changed() && !S.uploads) location.replace("/");
      };
    }
    window.addEventListener("pageshow", (e) => {
      if (e.persisted) location.reload();
    });
    document.addEventListener("ink:login-required", () => {
      if (!changed() && !S.uploads) location.reload();
      else toast(L("\u767B\u5F55\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u5728\u65B0\u6807\u7B7E\u9875\u91CD\u65B0\u767B\u5F55", "Sign in again in another tab"), L("\u767B\u5F55", "Sign in"), () => window.open("/", "_blank", "noopener"), 1e4);
    });
  }
  let head = await S.store.load();
  if (!head.doc) {
    const sample = exampleWorkspace();
    const saved = await S.store.commit(0, sample, L("\u521D\u59CB\u5DE5\u4F5C\u533A", "Initial workspace"));
    head = saved.conflict ? await S.store.load() : { doc: sample, rev: saved.rev };
  }
  S.doc = validateDoc(head.doc);
  setBaseDoc(S.doc);
  S.rev = head.rev;
  setStatus("saved");
  window.addEventListener("beforeunload", (e) => {
    if ($("#pop .cell-input") || $("#pop .date-pop")) dismiss();
    if (changed() || S.uploads > 0) {
      keepDraft();
      flush();
      e.preventDefault();
      e.returnValue = "";
    }
  });
  window.addEventListener("pagehide", () => {
    keepDraft();
    flush();
  });
  window.addEventListener("online", () => {
    checkConnection();
    flush();
  });
  document.addEventListener("visibilitychange", () => document.hidden ? flush() : checkOtherTab());
  window.addEventListener("focus", checkOtherTab);
  setInterval(checkOtherTab, 12e3);
  const drafts = (await S.store.drafts().catch(() => [])).filter((x) => !same(x.doc, S.doc));
  if (drafts.length) setTimeout(() => toast(L("\u53D1\u73B0\u5C1A\u672A\u540C\u6B65\u7684\u8349\u7A3F", "Unsynced drafts found"), L("\u67E5\u770B", "Review"), showHistory, 9e3), 700);
}
async function exportAll(doc = S.doc) {
  const result = await S.store.backup(clone(doc), (n, total) => toast(L("\u6B63\u5728\u6253\u5305\u9644\u4EF6 ", "Packing files ") + (n + 1) + " / " + total));
  download(result, workspaceName(doc) + "-" + (/* @__PURE__ */ new Date()).toISOString().slice(0, 10) + ".ink");
  toast(L("\u5907\u4EFD\u5DF2\u5BFC\u51FA\uFF0C\u5305\u542B\u9875\u9762\u548C\u9644\u4EF6", "Exported pages and media"));
}
function replaceWorkspace(doc, label2) {
  validateDoc(doc);
  if (S.team) return S.team.importCopy(doc);
  dismiss();
  closeModal();
  change(label2, () => {
    S.doc = clone(doc);
    S.peekId = null;
    S.expanded = null;
    S.rows.clear();
    S.cell = null;
    S.pageId = (!trashed(doc, doc.pages[S.pageId]) ? S.pageId : null) || doc.home || pages(doc, false)[0]?.id || null;
  }, true, null);
  if (page()) history.replaceState(null, "", locationFor(page()));
  flush();
}
async function showHistory() {
  if (S.team) return S.team.history(editing());
  try {
    await flush();
    const list = await S.store.history();
    const drafts = (await S.store.drafts()).filter((d) => !same(d.doc, S.doc));
    async function preview(m, draft) {
      const doc = draft ? m.doc : (await S.store.load(m.rev)).doc;
      const items = pages(doc, false);
      const run = () => {
        replaceWorkspace(doc, L("\u6062\u590D\u7248\u672C", "Restored version"));
        if (draft) S.store.draft(null, m.tab);
      };
      modal([
        modalHead(L("\u6062\u590D\u6574\u4E2A\u5DE5\u4F5C\u533A", "Restore entire workspace")),
        div(
          "modal-body",
          prettyTime(m.edited || m.time, true) + " \xB7 " + items.length + L(" \u4E2A\u9875\u9762", " pages"),
          div("preview-history", items.slice(0, 12).map((p) => div("preview-item", p.icon || "\u3000", title(p)))),
          L("\u6B64\u64CD\u4F5C\u4F1A\u66FF\u6362\u5F53\u524D\u5DE5\u4F5C\u533A\u3002\u8FD8\u539F\u524D\u7684\u5185\u5BB9\u4ECD\u53EF\u5728\u5386\u53F2\u7248\u672C\u4E2D\u627E\u5230\u3002", "This replaces the workspace. The prior version remains in history.")
        ),
        div("modal-foot", btn("back", L("\u8FD4\u56DE", "Back"), showHistory), btn("download", L("\u5BFC\u51FA", "Export"), () => exportAll(doc).catch(fail), "btn border"), btn(null, L("\u6062\u590D", "Restore"), run, "btn primary"))
      ], { width: 510 });
    }
    modal([modalHead(L("\u5DE5\u4F5C\u533A\u5386\u53F2\u7248\u672C", "Version history")), div(
      "modal-body stack",
      drafts.length ? label(L("\u672A\u540C\u6B65\u7684\u8349\u7A3F", "Unsynced drafts")) : null,
      drafts.map((d) => item("edit", d.label || L("\u8349\u7A3F", "Draft"), () => preview(d, true).catch(fail), prettyTime(d.time, true))),
      label(L("\u81EA\u52A8\u4FDD\u5B58\u7684\u7248\u672C", "Saved versions")),
      list.map((m) => item(m.rev === S.rev ? "check" : "history", m.label || "#" + m.rev, () => preview(m, false).catch(fail), prettyTime(m.edited, true) + " \xB7 v" + m.rev))
    )], { width: 520 });
  } catch (err) {
    fail(err);
  }
}
export {S, canRedo, canUndo, change, checkConnection, editing, exportAll, finishUpload, flush, initialize, locationFor, locked, page, pageURL, replaceWorkspace, showHistory, statusText, title, typing, undo}
