// Auto-generated from web/storage.ts by ops/web-build.ts. Do not edit directly.
import {uid, clone, same, validateDoc, safeURL, has} from './model.js'
const prefix = () => globalThis.boundlessPath || "";
const headers = { "X-Boundless": "1" };
const databaseName = "inkstone-workspace-v1";
const request = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
const finished = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onabort = () => reject(tx.error || Error("\u65E0\u6CD5\u4FDD\u5B58"));
  tx.onerror = () => reject(tx.error || Error("\u65E0\u6CD5\u4FDD\u5B58"));
});
function localDatabase() {
  if (!globalThis.indexedDB) throw Error("\u8BF7\u5141\u8BB8\u6D4F\u89C8\u5668\u5B58\u50A8\u7F51\u7AD9\u6570\u636E");
  const req = indexedDB.open(databaseName, 2);
  req.onupgradeneeded = () => {
    const db = req.result;
    for (const name of ["workspace", "versions", "assets", "drafts", "pages", "dbs"]) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
  };
  return request(req);
}
async function api(path, options = {}) {
  const res = await fetch(prefix() + "/api/" + path, { cache: "no-store", ...options, headers: { ...headers, ...globalThis.boundlessActor ? { "X-Actor": globalThis.boundlessActor } : {}, ...options.headers } });
  if (res.status === 401) {
    document.dispatchEvent(new CustomEvent("ink:login-required"));
    throw Error("\u767B\u5F55\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55");
  }
  if (res.status === 409) return { conflict: true, ...await res.json() };
  if (res.status === 413) throw Error("\u6587\u4EF6\u6216\u5DE5\u4F5C\u533A\u8D85\u8FC7\u5927\u5C0F\u9650\u5236");
  if (!res.ok) throw Error("\u8BFB\u53D6\u6216\u4FDD\u5B58\u5931\u8D25 (" + res.status + ")");
  return res.json();
}
async function putLocal(db, store, key, value) {
  const tx = db.transaction(store, "readwrite");
  const end = finished(tx);
  if (value == null) tx.objectStore(store).delete(key);
  else tx.objectStore(store).put(value, key);
  return end;
}
function postBlob(file, progress, signal, part = null) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(part ? "PUT" : "POST", prefix() + (part ? "/api/uploads/" + part.key : "/api/assets"));
    if (part) xhr.setRequestHeader("Content-Range", "bytes " + part.start + "-" + (part.start + file.size - 1) + "/" + part.total);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.setRequestHeader("X-Boundless", "1");
    if (globalThis.boundlessActor) xhr.setRequestHeader("X-Actor", globalThis.boundlessActor);
    xhr.responseType = "json";
    xhr.upload.onprogress = (event) => progress?.(event.loaded / (event.total || file.size || 1));
    xhr.onerror = () => reject(Error(part ? "\u7F51\u7EDC\u4E2D\u65AD\uFF0C\u91CD\u65B0\u9009\u62E9\u540C\u4E00\u6587\u4EF6\u53EF\u4EE5\u7EED\u4F20" : "\u7F51\u7EDC\u4E2D\u65AD\uFF0C\u8BF7\u91CD\u65B0\u4E0A\u4F20"));
    xhr.onabort = () => reject(new DOMException("\u4E0A\u4F20\u5DF2\u53D6\u6D88", "AbortError"));
    xhr.onload = () => {
      if ([200, 201].includes(xhr.status) && xhr.response) return resolve(xhr.response);
      if (xhr.status === 507) return reject(Error("\u670D\u52A1\u5668\u78C1\u76D8\u5269\u4F59\u7A7A\u95F4\u4E0D\u8DB3\uFF0C\u65E0\u6CD5\u5B8C\u6210\u4E0A\u4F20\u3002"));
      reject(Error(xhr.response?.message || "\u4E0A\u4F20\u5931\u8D25 (" + xhr.status + ")"));
    };
    const cancel = () => xhr.abort();
    xhr.onloadend = () => signal?.removeEventListener("abort", cancel);
    if (signal?.aborted) return reject(new DOMException("\u4E0A\u4F20\u5DF2\u53D6\u6D88", "AbortError"));
    signal?.addEventListener("abort", cancel, { once: true });
    xhr.send(file);
  });
}
async function upload(file, progress, signal, step) {
  if (!step || file.size <= step || !crypto.subtle) return (await postBlob(file, progress, signal)).id;
  const size = file.size, hashes = new Uint8Array(Math.ceil(size / step) * 32);
  const check = () => {
    if (signal?.aborted) throw new DOMException("\u4E0A\u4F20\u5DF2\u53D6\u6D88", "AbortError");
  };
  for (let start2 = 0, i = 0; start2 < size; start2 += step, i++) {
    check();
    const digest = await crypto.subtle.digest("SHA-256", await file.slice(start2, start2 + step).arrayBuffer());
    hashes.set(new Uint8Array(digest), i * 32);
    progress?.(Math.min(1, (start2 + step) / size) * 0.08);
  }
  const key = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", hashes)), (b) => b.toString(16).padStart(2, "0")).join("");
  let state = await api("uploads/" + key, { signal });
  if (state.id) {
    progress?.(1);
    return state.id;
  }
  let start = Math.floor(Math.min(state.offset, size - 1) / step) * step;
  while (start < size) {
    check();
    const slice = file.slice(start, start + step, file.type);
    state = await postBlob(slice, (k) => progress?.(0.08 + 0.92 * (start + k * slice.size) / size), signal, { key, start, total: size });
    if (state.id) {
      progress?.(1);
      return state.id;
    }
    if (state.offset <= start || !Number.isSafeInteger(state.offset)) throw Error("\u4E0A\u4F20\u8FDB\u5EA6\u65E0\u6548\uFF0C\u8BF7\u91CD\u8BD5");
    start = state.offset;
  }
  throw Error("\u6587\u4EF6\u672A\u4FDD\u5B58\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9\u4EE5\u7EED\u4F20\u3002");
}
class NotebookStore {
  urls = /* @__PURE__ */ new Map();
  config;
  private = false;
  local;
  tab = "";
  static async open() {
    const config=await fetch('/mode.json',{cache:'no-store'}).then(r=>r.json())
    if (!["boundless-notes", "inkstone-notes"].includes(config.app) || !["private", "browser"].includes(config.mode)) throw Error("\u5DE5\u4F5C\u533A\u5165\u53E3\u4E0D\u53EF\u7528");
    const s = new NotebookStore();
    s.config = config;
    s.private = config.mode === "private";
    try {
      s.local = await localDatabase();
    } catch (e) {
      if (!s.private) throw e;
    }
    s.tab = uid();
    return s;
  }
  readStore(name, key) {
    return request(this.local.transaction(name).objectStore(name).get(key));
  }
  async loadShardedHead() {
    const tx = this.local.transaction(["workspace", "pages", "dbs"], "readonly");
    const [meta, pageList, dbList] = await Promise.all([
      request(tx.objectStore("workspace").get("head-meta")),
      request(tx.objectStore("pages").getAll()),
      request(tx.objectStore("dbs").getAll())
    ]);
    if (!meta || !meta.sharded) return null;
    const byId = /* @__PURE__ */ new Map();
    for (let i = 0; i < pageList.length; i++) {
      const item = pageList[i];
      if (item && item.id) byId.set(item.id, item);
    }
    const pages = {};
    for (const id of meta.pageOrder || []) {
      const p = byId.get(id);
      if (p) {
        pages[id] = p;
        byId.delete(id);
      }
    }
    for (const [id, p] of byId) pages[id] = p;
    const dbs = {};
    for (let i = 0; i < dbList.length; i++) {
      const d = dbList[i];
      if (d && d.id) dbs[d.id] = d;
    }
    const doc = { schema: meta.schema || 1, name: meta.name || "\u65E0\u754C\u7B14\u8BB0", home: meta.home ?? null, favorites: Array.isArray(meta.favorites) ? meta.favorites : [], pages, dbs };
    return { rev: meta.rev, edited: meta.edited, label: meta.label || "", doc };
  }
  async load(rev) {
    if (this.private) return api(rev ? "history/" + rev : "state");
    if (!rev) {
      const sharded = await this.loadShardedHead();
      if (sharded) return sharded;
      return await this.readStore("workspace", "head") || { rev: 0, doc: null };
    }
    const entry = await this.readStore("versions", rev);
    if (entry?.doc) return entry;
    const head = await this.loadShardedHead();
    if (!head) return entry || { rev: 0, doc: null };
    if (rev === head.rev) return head;
    if (rev > head.rev || !entry) return { rev: 0, doc: null };
    const doc = head.doc;
    const tx = this.local.transaction("versions", "readonly");
    const store = tx.objectStore("versions");
    for (let r = head.rev; r > rev; r--) {
      const step = await request(store.get(r));
      const delta = step?.undoDelta;
      if (!delta) return { rev: 0, doc: null };
      for (const [id, prev] of Object.entries(delta.prevPages || {})) {
        if (prev === null) delete doc.pages[id];
        else doc.pages[id] = prev;
      }
      for (const [id, prev] of Object.entries(delta.prevDbs || {})) {
        if (prev === null) delete doc.dbs[id];
        else doc.dbs[id] = prev;
      }
      if (delta.prevMeta) {
        doc.name = delta.prevMeta.name;
        doc.home = delta.prevMeta.home;
        doc.favorites = delta.prevMeta.favorites || [];
        if (delta.prevMeta.pageOrder) {
          const ordered = {};
          for (const id of delta.prevMeta.pageOrder) if (has(doc.pages, id)) ordered[id] = doc.pages[id];
          for (const id of Object.keys(doc.pages)) if (!has(ordered, id)) ordered[id] = doc.pages[id];
          doc.pages = ordered;
        }
      }
    }
    return { rev, edited: entry.edited || head.edited, label: entry.label || "", doc };
  }
  async revision(signal) {
    if (this.private) return (await api("revision", { signal })).rev;
    return await this.readStore("workspace", "rev") || 0;
  }
  async history() {
    if (this.private) return api("history");
    return await this.readStore("workspace", "history") || [];
  }
  async commit(base, doc, label = "", previous, dirtyHint) {
    if (this.private) {
      const data = previous && base && this.config.delta ? { base, delta: workspaceDelta(previous, doc), label } : { base, doc, label };
      return api("state", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    }
    const tx = this.local.transaction(["workspace", "versions", "pages", "dbs"], "readwrite"), end = finished(tx);
    const state = tx.objectStore("workspace"), versions = tx.objectStore("versions");
    const pagesStore = tx.objectStore("pages"), dbsStore = tx.objectStore("dbs");
    const op = new Promise((resolve, reject) => {
      const r = state.get("rev");
      r.onsuccess = () => {
        const rev = r.result || 0;
        if (rev !== base) return resolve({ conflict: true, rev });
        const hReq = state.get("history");
        const mReq = state.get("head-meta");
        let historyVal = null, headMeta = null, doneCount = 0;
        const onBoth = () => {
          if (++doneCount < 2) return;
          const meta = { rev: rev + 1, edited: Date.now(), label };
          const pageIds = Object.keys(doc.pages);
          const dbIds = Object.keys(doc.dbs);
          const nextHeadMeta = {
            ...meta,
            sharded: true,
            schema: doc.schema || 1,
            name: doc.name,
            home: doc.home ?? null,
            favorites: doc.favorites || [],
            pageOrder: pageIds,
            dbIds
          };
          const history = [meta, ...historyVal || []];
          const limit = 48;
          for (const old of history.splice(limit)) versions.delete(old.rev);
          const incremental = Boolean(headMeta?.sharded && (dirtyHint || previous));
          if (incremental) {
            const prevPages = {};
            const prevDbs = {};
            let orderChanged = false;
            if (dirtyHint) {
              for (const [id, val] of Object.entries(dirtyHint.changedPages || {})) {
                if (val === null) {
                  pagesStore.delete(id);
                  orderChanged = true;
                } else {
                  pagesStore.put(val, id);
                  if (!dirtyHint.prevPages || dirtyHint.prevPages[id] === null) orderChanged = true;
                }
              }
              for (const [id, val] of Object.entries(dirtyHint.changedDbs || {})) {
                if (val === null) dbsStore.delete(id);
                else dbsStore.put(val, id);
              }
              Object.assign(prevPages, dirtyHint.prevPages || {});
              Object.assign(prevDbs, dirtyHint.prevDbs || {});
            } else if (previous) {
              orderChanged = true;
              for (const id of Object.keys(previous.pages || {})) {
                if (!has(doc.pages, id)) {
                  pagesStore.delete(id);
                  prevPages[id] = previous.pages[id];
                }
              }
              for (const id of pageIds) {
                const prev = previous.pages?.[id];
                const next = doc.pages[id];
                if (prev !== next && !same(prev, next)) {
                  pagesStore.put(next, id);
                  prevPages[id] = prev === void 0 ? null : prev;
                }
              }
              for (const id of Object.keys(previous.dbs || {})) {
                if (!has(doc.dbs, id)) {
                  dbsStore.delete(id);
                  prevDbs[id] = previous.dbs[id];
                }
              }
              for (const id of dbIds) {
                const prev = previous.dbs?.[id];
                const next = doc.dbs[id];
                if (prev !== next && !same(prev, next)) {
                  dbsStore.put(next, id);
                  prevDbs[id] = prev === void 0 ? null : prev;
                }
              }
            }
            const prevMeta = { name: headMeta.name, home: headMeta.home, favorites: headMeta.favorites || [] };
            if (orderChanged) prevMeta.pageOrder = headMeta.pageOrder;
            versions.put({ ...meta, undoDelta: { prevMeta, prevPages, prevDbs } }, meta.rev);
          } else {
            pagesStore.clear();
            dbsStore.clear();
            for (let i = 0; i < pageIds.length; i++) pagesStore.put(doc.pages[pageIds[i]], pageIds[i]);
            for (let i = 0; i < dbIds.length; i++) dbsStore.put(doc.dbs[dbIds[i]], dbIds[i]);
            state.delete("head");
            if (pageIds.length <= 400) versions.put({ ...meta, doc }, meta.rev);
            else versions.put({ ...meta, sharded: true }, meta.rev);
          }
          state.put(history, "history");
          state.put(meta.rev, "rev");
          state.put(nextHeadMeta, "head-meta");
          resolve({ rev: meta.rev });
        };
        hReq.onsuccess = () => {
          historyVal = hReq.result;
          onBoth();
        };
        mReq.onsuccess = () => {
          headMeta = mReq.result;
          onBoth();
        };
        hReq.onerror = () => reject(hReq.error);
        mReq.onerror = () => reject(mReq.error);
      };
      r.onerror = () => reject(r.error);
    });
    return (await Promise.all([op, end]))[0];
  }
  async draft(value, tab = this.tab) {
    if (!this.local) return;
    return putLocal(this.local, "drafts", tab, value ? { ...value, tab, time: Date.now(), private: this.private } : null);
  }
  async drafts() {
    if (!this.local) return [];
    const all = await request(this.local.transaction("drafts").objectStore("drafts").getAll());
    return all.filter((x) => x.private === this.private && x.tab !== this.tab).sort((a, b) => b.time - a.time);
  }
  async upload(file, progress, signal) {
    if (this.config.team && !this.config.upload) throw Error("\u6B64\u9875\u9762\u672A\u5F00\u653E\u9644\u4EF6\u4E0A\u4F20");
    if (this.config.maxFile && file.size > this.config.maxFile) throw Error("\u90E8\u7F72\u8005\u8BBE\u7F6E\u7684\u6587\u4EF6\u4E0A\u9650\u4E3A " + Math.round(this.config.maxFile / 1048576) + " MB");
    if (!file.size) throw Error("\u6587\u4EF6\u4E3A\u7A7A");
    if ((!file.type || file.type === "application/octet-stream") && file.name) {
      const extension = file.name.split(".").at(-1).toLowerCase();
      const type = (/* @__PURE__ */ new Map([
        ["png", "image/png"],
        ["jpg", "image/jpeg"],
        ["jpeg", "image/jpeg"],
        ["avif", "image/avif"],
        ["webp", "image/webp"],
        ["gif", "image/gif"],
        ["mp4", "video/mp4"],
        ["m4v", "video/mp4"],
        ["mov", "video/quicktime"],
        ["webm", "video/webm"],
        ["ogv", "video/ogg"],
        ["mp3", "audio/mpeg"],
        ["m4a", "audio/mp4"],
        ["aac", "audio/aac"],
        ["wav", "audio/wav"],
        ["ogg", "audio/ogg"],
        ["flac", "audio/flac"]
      ])).get(extension);
      if (type) file = new File([file], file.name, { type, lastModified: file.lastModified });
    }
    let asset;
    if (this.private) asset = await upload(file, progress, signal, this.config.partBytes);
    else {
      asset = uid();
      await putLocal(this.local, "assets", asset, file);
      progress?.(1);
    }
    return { asset, name: file.name || "\u6587\u4EF6", mime: file.type || "application/octet-stream", size: file.size };
  }
  async blob(key) {
    if (!/^[a-z0-9]{10,80}$/i.test(key)) throw Error("\u9644\u4EF6\u7F16\u53F7\u65E0\u6548");
    let blob;
    if (this.private) {
      const r = await fetch(prefix() + "/api/assets/" + key, { headers });
      if (r.ok) blob = await r.blob();
    } else blob = await this.readStore("assets", key);
    if (!blob) throw Error("\u627E\u4E0D\u5230\u9644\u4EF6");
    return blob;
  }
  async url(media) {
    if (!media) return "";
    if (media.url) return safeURL(media.url);
    const key = media.asset;
    if (!/^[a-z0-9]{10,80}$/i.test(key)) return "";
    if (this.private) return prefix() + "/api/assets/" + key;
    if (!this.urls.has(key)) {
      this.urls.set(key, this.blob(key).then((blob) => URL.createObjectURL(blob)).catch((e) => {
        this.urls.delete(key);
        throw e;
      }));
    }
    return this.urls.get(key);
  }
  release() {
    for (const promise of this.urls.values()) promise.then((x) => URL.revokeObjectURL(x)).catch(() => {
    });
    this.urls.clear();
  }
  async backup(doc, progress) {
    const refs = collectMedia(doc), parts = [], media = [];
    for (const [key, items] of refs) {
      progress?.(parts.length, refs.size);
      const blob = await this.blob(key);
      parts.push(blob);
      media.push({ key, size: blob.size, name: items[0].name, mime: items[0].mime });
    }
    const meta = new Blob([JSON.stringify({ format: "inkstone-v1", doc, media })]);
    const header = "INKSTONE1\n" + String(meta.size).padStart(10, "0") + "\n";
    return new Blob([header, meta, ...parts], { type: "application/octet-stream" });
  }
  async importBackup(file, progress) {
    const header = await file.slice(0, 21).text();
    if (!/^INKSTONE1\n\d{10}\n$/.test(header)) throw Error("\u8BF7\u4F7F\u7528\u65E0\u754C\u7B14\u8BB0\u5BFC\u51FA\u7684 .ink \u5907\u4EFD");
    const len = Number(header.slice(10, 20));
    if (this.config.maxDocument && len > this.config.maxDocument + 2097152 || len > file.size - 21) throw Error("\u5907\u4EFD\u6587\u4EF6\u65E0\u6548\u6216\u8FC7\u5927");
    const { format, doc, media } = JSON.parse(await file.slice(21, 21 + len).text());
    if (format !== "inkstone-v1" || !Array.isArray(media)) throw Error("\u5907\u4EFD\u683C\u5F0F\u65E0\u6548");
    validateDoc(doc);
    const refs = collectMedia(doc);
    let offset = len + 21;
    if (new Set(media.map((x) => x.key)).size !== refs.size || media.some((x) => !refs.has(x.key) || !Number.isSafeInteger(x.size) || x.size < 1 || this.config.maxFile && x.size > this.config.maxFile) || offset + media.reduce((s, x) => s + x.size, 0) !== file.size) throw Error("\u9644\u4EF6\u5217\u8868\u4E0D\u5B8C\u6574");
    for (let i = 0; i < media.length; i++) {
      const item = media[i];
      progress?.(i, media.length);
      const data = new File([file.slice(offset, offset + item.size)], item.name || "\u9644\u4EF6", { type: item.mime });
      const result = await this.upload(data);
      for (const ref of refs.get(item.key)) ref.asset = result.asset;
      offset += item.size;
    }
    return doc;
  }
}
function workspaceDelta(previous, doc) {
  const delta = {};
  for (const k of ["home", "name", "favorites"]) if (!same(previous[k], doc[k])) delta[k] = doc[k];
  for (const k of ["pages", "dbs"]) {
    const changes = {};
    for (const id of Object.keys(previous[k])) if (!has(doc[k], id)) changes[id] = null;
    for (const [id, next] of Object.entries(doc[k])) if (!same(previous[k][id], next)) changes[id] = next;
    if (Object.keys(changes).length) delta[k] = changes;
    if (k === "pages" && !same(Object.keys(previous[k]), Object.keys(doc[k]))) delta.page_order = Object.keys(doc[k]);
  }
  return delta;
}
function collectMedia(doc) {
  const refs = /* @__PURE__ */ new Map();
  function walk(obj) {
    if (!obj || typeof obj !== "object") return;
    if (obj.asset && typeof obj.asset === "string") {
      const a = refs.get(obj.asset) || [];
      a.push(obj);
      refs.set(obj.asset, a);
    }
    Object.values(obj).forEach(walk);
  }
  walk(doc);
  return refs;
}
function mergeChanges(base, mine, theirs) {
  const conflicts = [];
  function merge(a, b, c, path) {
    if (same(b, c) || same(a, c)) return clone(b);
    if (same(a, b)) return clone(c);
    if (["updated", "seq"].includes(path.at(-1)) && typeof b === "number" && typeof c === "number") return Math.max(b, c);
    if (["order", "templates", "favorites", "hidden", "columnOrder"].includes(path.at(-1)) && [a, b, c].every((x) => Array.isArray(x) && x.every((id) => typeof id === "string"))) {
      const baseSet = new Set(a), localSet = new Set(b), remoteSet = new Set(c);
      const kept = (id) => !baseSet.has(id) || localSet.has(id) && remoteSet.has(id);
      const shared = (x) => x.filter((id) => baseSet.has(id) && kept(id));
      const localMoved = !same(shared(a), shared(b)), remoteMoved = !same(shared(a), shared(c));
      if (localMoved && remoteMoved && !same(shared(b), shared(c))) conflicts.push(path.join("."));
      const order = (localMoved ? b : c).filter(kept);
      const extra = localMoved ? c : b;
      for (let i = 0; i < extra.length; i++) {
        const id = extra[i];
        if (!kept(id) || order.includes(id)) continue;
        const previous = order.indexOf(extra[i - 1]);
        order.splice(previous + 1, 0, id);
      }
      return order;
    }
    if ([a, b, c].every((x) => x && typeof x === "object" && !Array.isArray(x))) {
      const out = /* @__PURE__ */ Object.create(null);
      for (const k of /* @__PURE__ */ new Set([...Object.keys(a), ...Object.keys(b), ...Object.keys(c)])) {
        const v = merge(has(a, k) ? a[k] : void 0, has(b, k) ? b[k] : void 0, has(c, k) ? c[k] : void 0, [...path, k]);
        if (v !== void 0) out[k] = v;
      }
      return out;
    }
    if ([a, b, c].every((x) => Array.isArray(x) && x.every((y) => y && typeof y.id === "string"))) {
      const index = (x) => Object.fromEntries(x.map((y) => [y.id, y]));
      const byId = merge(index(a), index(b), index(c), [...path, "items"]);
      const ids = (x) => x.map((y) => y.id).filter((id) => has(byId, id));
      const orig = ids(a), local = ids(b), remote = ids(c);
      const sharedLocal = local.filter((id) => orig.includes(id));
      const sharedRemote = remote.filter((id) => orig.includes(id));
      const localMoved = !same(orig, sharedLocal), remoteMoved = !same(orig, sharedRemote);
      if (localMoved && remoteMoved && !same(sharedLocal, sharedRemote)) conflicts.push(path.join("."));
      const arr = [...localMoved ? local : remote];
      for (const order of localMoved ? [remote] : [local]) for (let i = 0; i < order.length; i++) {
        if (arr.includes(order[i])) continue;
        const prev = arr.indexOf(order[i - 1]);
        arr.splice(prev + 1, 0, order[i]);
      }
      return arr.map((id) => byId[id]);
    }
    conflicts.push(path.join("."));
    return clone(b);
  }
  const doc = merge(base, mine, theirs, []);
  for (const db of Object.values(doc.dbs || {})) {
    const remote = new Set(theirs.dbs?.[db.id]?.order || []), used = /* @__PURE__ */ new Set();
    for (const id of [...db.order.filter((x) => remote.has(x)), ...db.order.filter((x) => !remote.has(x))]) {
      const p = doc.pages[id];
      if (!p) continue;
      if (used.has(p.num)) p.num = ++db.seq;
      used.add(p.num);
    }
  }
  return { doc, conflicts };
}
export {NotebookStore, collectMedia, mergeChanges, workspaceDelta}
