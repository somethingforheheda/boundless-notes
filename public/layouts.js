// Auto-generated from web/layouts.ts by ops/web-build.ts. Do not edit directly.
import {S, title} from './state.js'
import {cell, column, empty, groupBy, dayKey, dayRange, plusDays, clamp, tagTypes, col, newView, readOnly, row, setCell, parseCell, calculateColumn, colors, matches, moveTo, recordTree, safeURL, invalidateDB} from './model.js'
import {$, h, div, span, grow, append, btn, ib, icon, item, checkbox, pageIcon, label, input, select, line, note, pop, pos, toast, L, pref, preferences, stop} from './ui.js'
import {viewChange, cellContent, editCell, calendarGrid, weekLabels, monthText, labelFor, typeIcon, fileDrop, dateLabel, formatNumber} from './properties.js'
import {mediaKind, previewNode, mediaPicker, fileList} from './media.js'
import {plain} from './rich.js'
import {touchMove, markEdge, animateUI} from './motion.js'
import {AdaptiveVirtualizer, toVisualTop, computeGridMetrics} from './db-virtual.js'
const VIRTUAL_LIST_THRESHOLD = 40;
const VIRTUAL_BOARD_THRESHOLD = 30;
const VIRTUAL_GALLERY_THRESHOLD = 36;
const VIRTUAL_TIMELINE_THRESHOLD = 35;
const FORM_RELATION_CAP = 120;
const timelineScales = { day: { days: 21, minCol: 42, label: ["\u65E5", "Day"] }, week: { days: 28, minCol: 36, label: ["\u5468", "Week"] }, month: { days: 0, minCol: 33, label: ["\u6708", "Month"] }, quarter: { days: 90, minCol: 18, label: ["\u5B63", "Quarter"] } };
const scaleState = /* @__PURE__ */ new Map();
const layoutControllers = /* @__PURE__ */ new Map();
const layoutScrollMemory = /* @__PURE__ */ new Map();
function registerLayoutController(blockId, ctrl) {
  let list = layoutControllers.get(blockId);
  if (!list) {
    list = [];
    layoutControllers.set(blockId, list);
  }
  list.push(ctrl);
}
function destroyLayout(blockId) {
  if (blockId !== void 0) {
    const list = layoutControllers.get(blockId);
    if (list) {
      for (const ctrl of list) ctrl.destroy();
      layoutControllers.delete(blockId);
    }
    return;
  }
  for (const list of layoutControllers.values()) {
    for (const ctrl of list) ctrl.destroy();
  }
  layoutControllers.clear();
}
class VirtualLayoutHost {
  scroller;
  body;
  virtualizer;
  mounted;
  count;
  renderOne;
  gap;
  measureDynamic;
  fallbackHeight;
  scrollKey;
  scrollFrame = 0;
  measureFrame = 0;
  lastAnchor = 0;
  destroyed = false;
  pendingMeasure;
  elToIndex;
  resizeObs;
  viewportObs;
  onScrollBound;
  constructor(opts) {
    this.scroller = opts.scroller;
    this.body = opts.body;
    this.virtualizer = new AdaptiveVirtualizer(opts.baseOverscan ?? 4, opts.maxOverscan ?? 12);
    this.mounted = /* @__PURE__ */ new Map();
    this.pendingMeasure = /* @__PURE__ */ new Map();
    this.elToIndex = /* @__PURE__ */ new WeakMap();
    this.count = opts.heights.length;
    this.renderOne = opts.renderOne;
    this.gap = opts.gap || 0;
    this.measureDynamic = !!opts.measureDynamic;
    this.fallbackHeight = opts.fallbackHeight || 520;
    this.scrollKey = opts.scrollKey || "";
    this.virtualizer.resetHeights(opts.heights);
    this.resizeObs = this.measureDynamic && typeof ResizeObserver === "function" ? new ResizeObserver((entries) => {
      if (this.destroyed) return;
      for (const rec of entries) {
        const idx = this.elToIndex.get(rec.target);
        if (idx !== void 0 && this.mounted.get(idx)?.el === rec.target) {
          this.pendingMeasure.set(idx, rec.target);
        }
      }
      this.scheduleMeasure();
    }) : null;
    this.onScrollBound = () => {
      if (this.destroyed) return;
      if (this.scrollKey) layoutScrollMemory.set(this.scrollKey, this.scroller.scrollTop);
      if (!this.scrollFrame) {
        this.scrollFrame = requestAnimationFrame(() => {
          this.scrollFrame = 0;
          if (!this.destroyed && this.scroller.isConnected) this.renderWindow();
        });
      }
    };
    this.scroller.addEventListener("scroll", this.onScrollBound, { passive: true });
    this.viewportObs = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
      if (this.destroyed || !this.scroller.isConnected) return;
      opts.onViewportResize?.();
      this.renderWindow();
    }) : null;
    this.viewportObs?.observe(this.scroller);
    registerLayoutController(opts.blockId, this);
    if (this.scrollKey) {
      const saved = layoutScrollMemory.get(this.scrollKey);
      if (saved && saved > 0) {
        requestAnimationFrame(() => {
          if (!this.destroyed && this.scroller.isConnected) {
            this.scroller.scrollTop = saved;
            this.renderWindow();
          }
        });
      }
    }
    this.renderWindow();
  }
  reset(heights, renderOne) {
    if (this.destroyed) return;
    if (renderOne) this.renderOne = renderOne;
    this.clearMounted();
    this.count = heights.length;
    this.virtualizer.resetHeights(heights);
    this.renderWindow();
  }
  clearMounted() {
    for (const entry of this.mounted.values()) {
      this.resizeObs?.unobserve(entry.el);
      entry.el.remove();
    }
    this.mounted.clear();
    this.pendingMeasure.clear();
  }
  scheduleMeasure() {
    if (this.destroyed || this.measureFrame || !this.pendingMeasure.size) return;
    this.measureFrame = requestAnimationFrame(() => {
      this.measureFrame = 0;
      this.flushMeasures();
    });
  }
  flushMeasures() {
    if (this.destroyed || !this.scroller.isConnected || !this.pendingMeasure.size) return;
    let changed = false, totalAdjust = 0;
    for (const [idx, el] of this.pendingMeasure) {
      const cur = this.mounted.get(idx);
      if (!cur || cur.el !== el || !el.isConnected) continue;
      const hVal = Math.ceil(el.getBoundingClientRect().height);
      if (hVal <= 0) continue;
      const target = hVal + this.gap;
      if (Math.abs(target - cur.height) >= 2) {
        cur.height = target;
        const { delta, scrollAdjust } = this.virtualizer.updateHeight(idx, target, this.lastAnchor);
        if (delta !== 0) {
          changed = true;
          totalAdjust += scrollAdjust;
        }
      }
    }
    this.pendingMeasure.clear();
    if (changed) {
      if (totalAdjust !== 0) this.scroller.scrollTop += totalAdjust;
      this.renderWindow();
    }
  }
  renderWindow() {
    if (this.destroyed) return;
    const vh = this.scroller.clientHeight || this.fallbackHeight;
    const scrollTop = this.scroller.scrollTop;
    const win = this.virtualizer.computeWindow(scrollTop, vh, performance.now());
    this.lastAnchor = win.anchorIndex;
    this.body.style.height = Math.max(0, win.mapping.virtualHeight) + "px";
    const wanted = new Set(win.mountedIndices);
    for (const [idx, entry] of this.mounted) {
      if (!wanted.has(idx)) {
        this.resizeObs?.unobserve(entry.el);
        this.pendingMeasure.delete(idx);
        entry.el.remove();
        this.mounted.delete(idx);
      }
    }
    const frag = document.createDocumentFragment();
    for (const idx of win.mountedIndices) {
      if (idx < 0 || idx >= this.count) continue;
      let entry = this.mounted.get(idx);
      if (!entry) {
        const el = this.renderOne(idx);
        el.classList.add("vlayout-item");
        const estH = this.virtualizer.tree.get(idx);
        entry = { el, height: estH };
        this.mounted.set(idx, entry);
        this.elToIndex.set(el, idx);
        frag.append(el);
        if (this.measureDynamic) {
          this.resizeObs?.observe(el);
          this.pendingMeasure.set(idx, el);
        }
      }
      const logicalY = this.virtualizer.tree.offsetOf(idx);
      const visualY = toVisualTop(logicalY, scrollTop, win.mapping);
      entry.el.style.transform = "translate3d(0," + Math.round(visualY) + "px,0)";
    }
    if (frag.childNodes.length) this.body.append(frag);
    if (this.measureDynamic && this.pendingMeasure.size) this.scheduleMeasure();
  }
  destroy() {
    this.destroyed = true;
    if (this.scrollFrame) cancelAnimationFrame(this.scrollFrame);
    if (this.measureFrame) cancelAnimationFrame(this.measureFrame);
    this.scroller.removeEventListener("scroll", this.onScrollBound);
    this.resizeObs?.disconnect();
    this.viewportObs?.disconnect();
    this.clearMounted();
  }
}
function groupLabel(ctx, c, key) {
  if (!c) return span("muted", L("\u672A\u5206\u7EC4", "Ungrouped"));
  if (!key) return span("muted", L("\u65E0", "No ") + c.name);
  if (tagTypes.includes(c.type)) return labelFor(c, key);
  if (c.type === "check") return span("row", icon(key === "true" ? "checkSquare" : "square", 16), key === "true" ? L("\u5DF2\u52FE\u9009", "Checked") : L("\u672A\u52FE\u9009", "Unchecked"));
  if (c.type === "person") return span("row", icon("person", 15), span("truncate", S.team?.info?.people?.find((u) => u.id === key)?.name || globalThis.boundlessName?.(key) || String(key)));
  if (c.type === "relation") return span("truncate", title(S.doc.pages[key]));
  if (["date", "created", "updated"].includes(c.type)) return span("truncate", dateLabel(key, { dateFormat: "short" }));
  return span("truncate", String(key));
}
function groupHeader(ctx, c, key, rows, extraAddProps) {
  const uid = ctx.v.id + ":" + key, closed = S.collapsed.has(uid);
  const toggle = () => {
    const opened = closed;
    closed ? S.collapsed.delete(uid) : S.collapsed.add(uid);
    S.render("db:" + ctx.db.id);
    const svg = ctx.root?.querySelector('.group-label[data-group-key="' + CSS.escape(uid) + '"] > svg:first-child');
    if (svg) animateUI(svg, [{ rotate: opened ? "-90deg" : "90deg" }, { rotate: "0deg" }], 170);
  };
  const lbl = btn(closed ? "right" : "down", [groupLabel(ctx, c, key), span("group-count", String(rows.length))], toggle, "btn group-label", "", 15);
  lbl.dataset.groupKey = uid;
  lbl.setAttribute("aria-expanded", String(!closed));
  return div(
    "group-heading",
    lbl,
    grow(),
    !ctx.locked ? ib("plus", L("\u65B0\u5EFA\u9875\u9762", "New page"), () => ctx.add({ group: key, ...extraAddProps ? { props: extraAddProps } : {} }), "tiny", 17) : null
  );
}
function preview(ctx, p) {
  const v = ctx.v, mode = v.preview ?? (v.layout === "gallery" ? "content" : "none");
  if (mode === "none") return null;
  const area = div("card-preview" + (v.fit ? " fit" : ""));
  if (mode === "cover") {
    append(area, S.coverView(p, true));
    return area;
  }
  const file = mode === "content" ? p.blocks.find((b) => b.type === "image" && b.media)?.media : p.props[mode]?.find?.((m) => ["image", "video"].includes(mediaKind(m)));
  if (file) {
    const node = previewNode(file, mediaKind(file), { thumb: true });
    const img = node.tagName === "IMG" ? node : $("img", node);
    if (img) {
      img.loading = "lazy";
      img.decoding = "async";
    }
    area.append(node);
  } else if (mode === "content") {
    const data = p.blocks.filter((b) => b.html).slice(0, 5);
    area.append(div("card-excerpt", data.map((b) => h("div", { class: "excerpt-" + b.type }, b.type === "todo" ? [icon(b.checked ? "checkSquare" : "square", 13), " "] : "", plain(b.html)))));
  } else if (p.cover) append(area, S.coverView(p, true));
  return area;
}
function card(ctx, p, kind = "card", extraCls = "") {
  const list = kind === "list", banner = kind === "calendar";
  const color = ctx.v.colors?.find((f) => matches(S.doc, p, column(ctx.db, f.col), f));
  const node = h("div", {
    class: "record-" + kind + (extraCls ? " " + extraCls : "") + (color ? " tinted color-" + color.color : ""),
    role: "button",
    tabindex: 0,
    "data-row": p.id,
    "aria-label": title(p),
    onclick: (e) => {
      if (!e.target.closest("a,button,input,.row-tools")) {
        e.stopPropagation();
        if (list && ctx.root.classList.contains("selecting-rows")) ctx.select(p);
        else ctx.open(p);
      }
    },
    onkeydown: (e) => {
      if (e.key === "Enter" && e.target === node) {
        stop(e);
        ctx.open(p);
      }
    },
    oncontextmenu: (e) => {
      stop(e);
      ctx.menu(p, e);
    }
  });
  const props = div("card-fields");
  if (!banner) for (const c of ctx.cols) {
    if (c.type === "title") continue;
    const raw = cell(S.doc, p, c);
    if (empty(raw)) continue;
    const val = h("div", { class: "card-prop", "data-tip": c.name, onclick: (e) => {
      stop(e);
      editCell(ctx, p, c, val);
    } }, cellContent(ctx, p, c, { plain: true, hasVal: true, val: raw }));
    props.append(val);
  }
  const name = div("card-name", ctx.v.showPageIcon === false ? null : pageIcon(p, banner ? 14 : 17), span(list || banner ? "truncate" : "card-heading", title(p)));
  const tools = div("card-actions", ib("more", L("\u66F4\u591A", "More"), (e, t) => ctx.menu(p, t), "tiny", 16));
  if (banner) node.append(name);
  else if (list) append(node, name, grow(), props, tools);
  else append(node, preview(ctx, p), div("card-content", name, props), tools);
  if (!ctx.locked && !p.locked) {
    ctx.drag(p, node);
    if (ctx.v.layout === "board") {
      const grip = ib("grip", L("\u62D6\u52A8\u5361\u7247", "Drag card"), null, "tiny card-grip", 16);
      tools.prepend(grip);
      touchMove(grip, node, "card", () => S.drag = { type: "dbrow", db: ctx.db.id, row: p.id }, () => S.drag = null, ".card-section", (t) => ctx.menu(p, t));
      node.addEventListener("dragover", (e) => {
        if (S.drag?.type !== "dbrow" || S.drag.db !== ctx.db.id || S.drag.row === p.id) return;
        stop(e);
        const r = pos(node);
        markEdge(node, e.clientY < r.top + r.height / 2 ? "before" : "after");
      });
      node.addEventListener("dragleave", (e) => {
        if (!node.contains(e.relatedTarget)) markEdge(node);
      });
    }
    const file = ctx.db.columns.find((c) => c.type === "file" && c.id === ctx.v.preview) || ctx.db.columns.find((c) => c.type === "file");
    if (file) fileDrop(node, ctx, p, file);
  }
  return node;
}
function dropTarget(ctx, el, move) {
  if (ctx.locked) return;
  el.addEventListener("dragover", (e) => {
    if (S.drag?.type === "dbrow" && S.drag.db === ctx.db.id) {
      stop(e);
      el.classList.add("drop-over");
    }
  });
  el.addEventListener("dragleave", (e) => {
    if (!el.contains(e.relatedTarget)) el.classList.remove("drop-over");
  });
  el.addEventListener("drop", (e) => {
    if (S.drag?.type !== "dbrow" || S.drag.db !== ctx.db.id) return;
    stop(e);
    el.classList.remove("drop-over");
    const source = S.doc.pages[S.drag.row];
    S.drag = null;
    if (!source || source.locked) return;
    viewChange(ctx, () => move(source, e));
  });
}
function estimateCardHeight(ctx, isGallery) {
  const v = ctx.v;
  const mode = v.preview ?? (isGallery ? "content" : "none");
  const previewH = mode === "none" ? 0 : v.cardSize === "small" ? 106 : v.cardSize === "large" ? 196 : 144;
  const visibleProps = Math.min(5, Math.max(0, ctx.cols.length - 1));
  return previewH + 52 + visibleProps * 22;
}
function renderListItemNode(ctx, entry, nested, keyFor, groupKey) {
  const p = nested ? entry.p : entry;
  const node = card(ctx, p, "list");
  if (nested) {
    const arrow = entry.count ? ib(entry.closed ? "right" : "down", L("\u5C55\u5F00\u6216\u6536\u8D77\u5B50\u9879\u76EE", "Toggle sub-items"), () => {
      if (entry.closed) S.collapsed.delete(keyFor(p));
      else S.collapsed.add(keyFor(p));
      S.render("db:" + ctx.db.id);
    }, "tiny", 15) : span("");
    arrow.style.flex = "0 0 18px";
    arrow.style.marginLeft = Math.min(entry.depth * 18, 120) + "px";
    node.prepend(arrow);
  }
  if (!ctx.locked) node.prepend(ctx.rowTools(p, node, groupKey));
  return node;
}
function renderListView(ctx) {
  const { db, v, rows } = ctx;
  const c = column(db, v.group);
  const groups = groupBy(S.doc, rows, c, !(v.hideEmpty ?? true));
  if (!groups.length) groups.push(["", []]);
  const nested = db.subitems && (!v.subitems || v.subitems === "nested");
  const keyFor = (p) => "item:" + v.id + ":" + p.id;
  const flat = [];
  for (const [key, items] of groups) {
    const closed = c && S.collapsed.has(v.id + ":" + key);
    if (c) flat.push({ kind: "group", key, items, closed });
    if (!closed) {
      const visible = nested ? recordTree(items, (p) => S.collapsed.has(keyFor(p))) : items;
      for (let i = 0; i < visible.length; i++) flat.push({ kind: "row", entry: visible[i], groupKey: key });
      if (!ctx.locked) flat.push({ kind: "add", groupKey: key });
    }
  }
  const fullPage = !!(ctx.p.database || ctx.expanded);
  if (flat.length <= VIRTUAL_LIST_THRESHOLD && !fullPage) {
    const root = div("cards-view list size-" + (v.cardSize || "medium"));
    for (const [key, items] of groups) {
      const closed = c && S.collapsed.has(v.id + ":" + key);
      const section = div("card-section" + (closed ? " folded" : ""));
      if (c) section.append(groupHeader(ctx, c, key, items));
      if (!closed) {
        const contents = div("cards");
        const visible = nested ? recordTree(items, (p) => S.collapsed.has(keyFor(p))) : items;
        for (const entry of visible) contents.append(renderListItemNode(ctx, entry, nested, keyFor, key));
        if (!ctx.locked) contents.append(btn("plus", L("\u65B0\u5EFA\u9875\u9762", "New page"), () => ctx.add({ group: c ? key : void 0 }), "card-add"));
        section.append(contents);
        if (c && !readOnly.includes(c.type)) dropTarget(ctx, section, (p, e) => {
          const target = e.target.closest(".record-list");
          ctx.move(p, key);
          if (target) {
            moveTo(db.order, p.id, target.dataset.row, e.clientY > pos(target).top + pos(target).height / 2);
            invalidateDB(db);
          }
        });
      }
      root.append(section);
    }
    return root;
  }
  const scroller = div("vlayout-scroll list-vscroll" + (fullPage ? " full-vscroll" : " inline-vscroll"));
  const body = div("vlayout-body cards-view list size-" + (v.cardSize || "medium"));
  scroller.append(body);
  const heights = new Int32Array(flat.length);
  for (let i = 0; i < flat.length; i++) {
    const it = flat[i];
    heights[i] = it.kind === "group" ? 44 : it.kind === "add" ? 36 : 39;
  }
  new VirtualLayoutHost({
    blockId: ctx.b.id,
    scroller,
    body,
    heights,
    measureDynamic: false,
    fallbackHeight: fullPage ? Math.max(480, (window.innerHeight || 900) - 180) : 560,
    scrollKey: "list:" + ctx.b.id + ":" + v.id,
    renderOne: (idx) => {
      const it = flat[idx];
      if (it.kind === "group") {
        const hdr = groupHeader(ctx, c, it.key, it.items);
        if (c && !readOnly.includes(c.type)) dropTarget(ctx, hdr, (p) => ctx.move(p, it.key));
        return hdr;
      }
      if (it.kind === "add") {
        return btn("plus", L("\u65B0\u5EFA\u9875\u9762", "New page"), () => ctx.add({ group: c ? it.groupKey : void 0 }), "card-add");
      }
      return renderListItemNode(ctx, it.entry, nested, keyFor, it.groupKey);
    }
  });
  return scroller;
}
function renderGalleryView(ctx) {
  const { db, v, rows } = ctx;
  const c = column(db, v.group);
  const groups = groupBy(S.doc, rows, c, !(v.hideEmpty ?? true));
  if (!groups.length) groups.push(["", []]);
  const totalCount = groups.reduce((s, [, items]) => s + items.length, 0);
  const fullPage = !!(ctx.p.database || ctx.expanded);
  if (totalCount <= VIRTUAL_GALLERY_THRESHOLD && !fullPage) {
    const root = div("cards-view gallery size-" + (v.cardSize || "medium"));
    for (const [key, items] of groups) {
      const closed = c && S.collapsed.has(v.id + ":" + key);
      const section = div("card-section" + (closed ? " folded" : ""));
      if (c) section.append(groupHeader(ctx, c, key, items));
      if (!closed) {
        const contents = div("cards");
        for (const p of items) contents.append(card(ctx, p, "card"));
        if (!ctx.locked) contents.append(btn("plus", L("\u65B0\u5EFA\u9875\u9762", "New page"), () => ctx.add({ group: c ? key : void 0 }), "card-add"));
        section.append(contents);
        if (c && !readOnly.includes(c.type)) dropTarget(ctx, section, (p, e) => {
          const target = e.target.closest(".record-card");
          ctx.move(p, key);
          if (target) {
            moveTo(db.order, p.id, target.dataset.row, e.clientY > pos(target).top + pos(target).height / 2);
            invalidateDB(db);
          }
        });
      }
      root.append(section);
    }
    return root;
  }
  const minCardW = v.cardSize === "small" ? 180 : v.cardSize === "large" ? 315 : 236;
  const gap = 12;
  const estRowH = estimateCardHeight(ctx, true) + gap;
  const scroller = div("vlayout-scroll gallery-vscroll" + (fullPage ? " full-vscroll" : " inline-vscroll"));
  const body = div("vlayout-body cards-view gallery size-" + (v.cardSize || "medium"));
  scroller.append(body);
  const initialWidth = ctx.root?.clientWidth || Math.min(1160, (window.innerWidth || 1200) - 280);
  let colsPerRow = computeGridMetrics(initialWidth, minCardW, Math.max(1, totalCount), gap).colsPerRow;
  let flat = [];
  const buildChunks = (cols) => {
    const out = [];
    for (const [key, items] of groups) {
      const closed = c && S.collapsed.has(v.id + ":" + key);
      if (c) out.push({ kind: "group", key, items, closed });
      if (!closed) {
        for (let i = 0; i < items.length; i += cols) {
          out.push({ kind: "gridRow", items: items.slice(i, i + cols), cols, groupKey: key });
        }
        if (!ctx.locked) out.push({ kind: "add", groupKey: key });
      }
    }
    return out;
  };
  const buildHeights = (list) => {
    const hArr = new Int32Array(list.length);
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      hArr[i] = it.kind === "group" ? 46 : it.kind === "add" ? 46 : estRowH;
    }
    return hArr;
  };
  flat = buildChunks(colsPerRow);
  const renderChunk = (idx) => {
    const it = flat[idx];
    if (it.kind === "group") {
      const hdr = groupHeader(ctx, c, it.key, it.items);
      if (c && !readOnly.includes(c.type)) dropTarget(ctx, hdr, (p) => ctx.move(p, it.key));
      return hdr;
    }
    if (it.kind === "add") {
      return btn("plus", L("\u65B0\u5EFA\u9875\u9762", "New page"), () => ctx.add({ group: c ? it.groupKey : void 0 }), "card-add");
    }
    const rowEl = div("vgallery-row");
    rowEl.style.gridTemplateColumns = "repeat(" + it.cols + ",minmax(0,1fr))";
    for (let j = 0; j < it.items.length; j++) rowEl.append(card(ctx, it.items[j], "card"));
    if (c && !readOnly.includes(c.type)) dropTarget(ctx, rowEl, (p, e) => {
      const target = e.target.closest(".record-card");
      ctx.move(p, it.groupKey);
      if (target) {
        moveTo(db.order, p.id, target.dataset.row, e.clientY > pos(target).top + pos(target).height / 2);
        invalidateDB(db);
      }
    });
    return rowEl;
  };
  const host = new VirtualLayoutHost({
    blockId: ctx.b.id,
    scroller,
    body,
    heights: buildHeights(flat),
    gap,
    measureDynamic: true,
    fallbackHeight: fullPage ? Math.max(480, (window.innerHeight || 900) - 180) : 560,
    scrollKey: "gallery:" + ctx.b.id + ":" + v.id,
    baseOverscan: 2,
    maxOverscan: 5,
    renderOne: renderChunk,
    onViewportResize: () => {
      const w = scroller.clientWidth;
      if (!w) return;
      const nextCols = computeGridMetrics(w, minCardW, Math.max(1, totalCount), gap).colsPerRow;
      if (nextCols !== colsPerRow) {
        colsPerRow = nextCols;
        flat = buildChunks(colsPerRow);
        host.reset(buildHeights(flat), renderChunk);
      }
    }
  });
  return scroller;
}
function setBoardSubValue(ctx, p, subCol, subKey) {
  if (!subCol || readOnly.includes(subCol.type) || subCol.type === "title" || p.locked || S.team?.columnLocked(ctx, subCol)) return;
  const val = subCol.type === "person" ? subKey ? [String(subKey)] : [] : parseCell(S.doc, subCol, subKey);
  setCell(S.doc, p, subCol, val);
}
function renderBoardColumn(ctx, c, key, items, subCol, subKey) {
  const { db, v } = ctx;
  const closed = !subCol && c && S.collapsed.has(v.id + ":" + key);
  const section = div("card-section" + (closed ? " folded" : ""));
  const extraProps = subCol && subKey !== void 0 && !readOnly.includes(subCol.type) && subCol.type !== "title" ? { [subCol.id]: subCol.type === "person" ? subKey ? [String(subKey)] : [] : parseCell(S.doc, subCol, subKey) } : void 0;
  if (c && !subCol) section.append(groupHeader(ctx, c, key, items));
  if (!closed) {
    const contents = div("cards board-cards-scroll");
    if (items.length <= VIRTUAL_BOARD_THRESHOLD) {
      for (let i = 0; i < items.length; i++) contents.append(card(ctx, items[i], "card"));
    } else {
      const gap = 7;
      const estH = estimateCardHeight(ctx, false) + gap;
      const body = div("vlayout-body board-vbody");
      contents.classList.add("board-vscroll");
      contents.append(body);
      const heights = new Int32Array(items.length);
      heights.fill(estH);
      new VirtualLayoutHost({
        blockId: ctx.b.id,
        scroller: contents,
        body,
        heights,
        gap,
        measureDynamic: true,
        fallbackHeight: Math.max(360, (window.innerHeight || 900) - 260),
        scrollKey: "board:" + ctx.b.id + ":" + v.id + ":" + key + ":" + (subKey || ""),
        renderOne: (idx) => card(ctx, items[idx], "card")
      });
    }
    section.append(contents);
    if (!ctx.locked) {
      section.append(btn("plus", L("\u65B0\u5EFA\u9875\u9762", "New page"), () => ctx.add({ group: c ? key : void 0, ...extraProps ? { props: extraProps } : {} }), "card-add"));
    }
    const canMovePrimary = c && !readOnly.includes(c.type) && !S.team?.columnLocked(ctx, c);
    const canMoveSub = subCol && !readOnly.includes(subCol.type) && subCol.type !== "title" && !S.team?.columnLocked(ctx, subCol);
    if (canMovePrimary || canMoveSub) dropTarget(ctx, section, (p, e) => {
      const target = e.target.closest(".record-card");
      if (canMovePrimary) ctx.move(p, key);
      if (canMoveSub) setBoardSubValue(ctx, p, subCol, subKey || "");
      if (target) {
        moveTo(db.order, p.id, target.dataset.row, e.clientY > pos(target).top + pos(target).height / 2);
        invalidateDB(db);
      }
    });
  }
  return section;
}
function renderBoardView(ctx) {
  const { db, v, rows } = ctx;
  const c = column(db, v.group);
  const subCol = v.subGroup && v.subGroup !== v.group ? column(db, v.subGroup) : null;
  const groups = groupBy(S.doc, rows, c, !(v.hideEmpty ?? false));
  if (!groups.length) groups.push(["", []]);
  if (subCol) {
    const subGroups = groupBy(S.doc, rows, subCol, false);
    if (!subGroups.length) subGroups.push(["", []]);
    const wrap = div("board-swimlanes size-" + (v.cardSize || "medium"));
    const colHead = div("cards-view board board-lane-headers");
    for (const [key, items] of groups) {
      const colBox = div("card-section board-head-col", groupHeader(ctx, c, key, items));
      colHead.append(colBox);
    }
    wrap.append(colHead);
    for (const [subKey, subRows] of subGroups) {
      const laneUid = "sub:" + v.id + ":" + subKey;
      const laneClosed = S.collapsed.has(laneUid);
      const laneToggle = btn(laneClosed ? "right" : "down", [groupLabel(ctx, subCol, subKey), span("group-count", String(subRows.length))], () => {
        laneClosed ? S.collapsed.delete(laneUid) : S.collapsed.add(laneUid);
        S.render("db:" + db.id);
      }, "btn group-label lane-label", "", 14);
      laneToggle.dataset.groupKey = laneUid;
      laneToggle.setAttribute("aria-expanded", String(!laneClosed));
      const lane = div("board-lane" + (laneClosed ? " folded" : ""), div("board-lane-head", laneToggle));
      if (!laneClosed) {
        const byPrimary = new Map(groupBy(S.doc, subRows, c, true));
        const colsRow = div("cards-view board size-" + (v.cardSize || "medium"));
        for (const [key] of groups) {
          colsRow.append(renderBoardColumn(ctx, c, key, byPrimary.get(key) || [], subCol, subKey));
        }
        lane.append(colsRow);
      }
      wrap.append(lane);
    }
    return wrap;
  }
  const root = div("cards-view board size-" + (v.cardSize || "medium"));
  for (const [key, items] of groups) {
    root.append(renderBoardColumn(ctx, c, key, items));
  }
  if (c && tagTypes.includes(c.type) && !ctx.configLocked) {
    const add = btn("plus", L("\u65B0\u5EFA\u5206\u7EC4", "New group"), () => {
      const newGroup = input("", L("\u5206\u7EC4\u540D\u79F0", "Group name"), null, { onkeydown: (e) => {
        if (e.key === "Enter" && newGroup.value.trim()) {
          const name = newGroup.value.trim();
          if (c.options.some((o) => o.name === name)) return toast(L("\u540D\u79F0\u5DF2\u5B58\u5728", "Name already exists"));
          viewChange(ctx, () => {
            c.options.push({ name, color: colors[(c.options.length + 4) % colors.length] });
            v.hideEmpty = false;
          });
        }
        if (e.key === "Escape") {
          stop(e);
          newGroup.blur();
        }
      } });
      newGroup.onblur = () => newGroup.replaceWith(add);
      add.replaceWith(newGroup);
      newGroup.focus();
    }, "btn subtle new-group");
    root.append(add);
  }
  return root;
}
function cards(ctx) {
  if (ctx.v.layout === "list") return renderListView(ctx);
  if (ctx.v.layout === "gallery") return renderGalleryView(ctx);
  return renderBoardView(ctx);
}
function dayDiff(a, b) {
  return Math.round((Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / 864e5);
}
function dateShift(v, next) {
  const [a, b] = dayRange(v);
  if (!a) return next;
  const days = dayDiff(next, a), start = next + a.slice(10);
  return b ? { start, end: plusDays(days, b.slice(0, 10) + "T12:00") + b.slice(10) } : start;
}
function resizeTimelineBar(ctx, p, c, edge, origStart, origEnd, dayKeys, dayWidth, e) {
  stop(e);
  const startX = e.clientX;
  let curStart = origStart, curEnd = origEnd || origStart;
  const bar = e.target.closest(".time-entry");
  const tipEl = span("timeline-resize-tip", curStart + " \u2192 " + curEnd);
  bar?.append(tipEl);
  const onMove = (ev) => {
    const deltaDays = Math.round((ev.clientX - startX) / Math.max(18, dayWidth));
    if (edge === "left") {
      const candidate = plusDays(deltaDays, origStart.slice(0, 10) + "T12:00");
      curStart = candidate <= curEnd.slice(0, 10) ? candidate + origStart.slice(10) : curEnd;
    } else {
      const baseEnd = origEnd || origStart;
      const candidate = plusDays(deltaDays, baseEnd.slice(0, 10) + "T12:00");
      curEnd = candidate >= curStart.slice(0, 10) ? candidate + baseEnd.slice(10) : curStart;
    }
    const first = dayKeys[0], total = dayKeys.length;
    const sIdx = clamp(dayDiff(curStart, first), 0, total - 1);
    const eIdx = clamp(dayDiff(curEnd, first), 0, total - 1);
    if (bar) bar.style.gridColumn = sIdx + 2 + " / " + (Math.max(sIdx, eIdx) + 3);
    tipEl.textContent = curStart.slice(0, 10) + " \u2192 " + curEnd.slice(0, 10);
  };
  const cleanup = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    tipEl.remove();
  };
  const onCancel = () => {
    cleanup();
    S.render("db:" + ctx.db.id);
  };
  const onUp = () => {
    cleanup();
    const next = curStart.slice(0, 10) === curEnd.slice(0, 10) ? curStart : { start: curStart, end: curEnd };
    if (JSON.stringify(next) !== JSON.stringify(cell(S.doc, p, c))) {
      viewChange(ctx, () => setCell(S.doc, p, c, next), L("\u8C03\u6574\u65E5\u671F\u8303\u56F4", "Resize date range"));
    }
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
}
function calendar(ctx, timeline = false) {
  const { db, v, rows } = ctx;
  const c = column(db, v.date) || db.columns.find((colItem) => colItem.type === "date");
  if (!c) return div("empty-state", icon("calendar", 26), L("\u8BF7\u5148\u6DFB\u52A0\u65E5\u671F\u5C5E\u6027", "Add a Date property first"));
  const date = S.month[v.id] || /* @__PURE__ */ new Date();
  const scaleKey = scaleState.get(v.id) || "month";
  const move = (n) => {
    const step = timeline && scaleKey === "quarter" ? n * 3 : n;
    S.month[v.id] = step ? new Date(date.getFullYear(), date.getMonth() + step, 1) : /* @__PURE__ */ new Date();
    S.render("db:" + db.id);
  };
  const missing = [];
  for (let i = 0; i < rows.length; i++) {
    if (empty(cell(S.doc, rows[i], c))) missing.push(rows[i]);
  }
  const root = div("calendar-layout" + (timeline ? " timeline-view scale-" + scaleKey : ""));
  const scalePicker = timeline ? div("timeline-scales", Object.entries(timelineScales).map(([k, meta]) => btn(null, L(...meta.label), () => {
    scaleState.set(v.id, k);
    S.render("db:" + db.id);
  }, "btn small" + (scaleKey === k ? " active" : "")))) : null;
  const controls = div(
    "calendar-controls",
    span("month-title", monthText(date)),
    scalePicker,
    grow(),
    missing.length ? btn("calendar", L("\u65E0\u65E5\u671F ", "No date ") + missing.length, (e, t) => pop(t, [label(c.name), missing.slice(0, 100).map((p) => item(pageIcon(p), title(p), () => ctx.open(p)))], { align: "right" }), "btn small subtle") : null,
    ib("left", L("\u4E0A\u4E00\u5468\u671F", "Previous"), () => move(-1), "tiny", 15),
    btn(null, L("\u4ECA\u5929", "Today"), () => move(0), "btn small"),
    ib("right", L("\u4E0B\u4E00\u5468\u671F", "Next"), () => move(1), "tiny", 15)
  );
  root.append(controls);
  const weekStart = v.sunday != null ? v.sunday ? 0 : 1 : pref.weekStart === 0 ? 0 : 1;
  if (timeline) {
    const cfg = timelineScales[scaleKey] || timelineScales.month;
    const firstDate = new Date(date.getFullYear(), date.getMonth(), 1, 12);
    const days = cfg.days || new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    const dayKeys = Array.from({ length: days }, (_, idx) => plusDays(idx, firstDate));
    const first = dayKeys[0], lastDayKey = dayKeys[days - 1], todayStr2 = dayKey();
    const todayIdx = dayKeys.indexOf(todayStr2);
    const fullPage = !!(ctx.p.database || ctx.expanded);
    const visibleRows = [];
    for (let i = 0; i < rows.length; i++) {
      const p = rows[i];
      const [s, end] = dayRange(cell(S.doc, p, c));
      if (!s) {
        visibleRows.push(p);
        continue;
      }
      const s10 = s.slice(0, 10), e10 = (end || s).slice(0, 10);
      if (s10 <= lastDayKey && e10 >= first) visibleRows.push(p);
    }
    const renderTimelineRow = (p) => {
      const [s, end] = dayRange(cell(S.doc, p, c)), e = end || s;
      const lineRow = div("time-row", btn(pageIcon(p, 16), title(p), () => ctx.open(p), "time-name"));
      lineRow.dataset.row = p.id;
      const track = div("time-track");
      track.style.gridColumn = "2 / " + (days + 2);
      const dayAtEvent = (ev) => {
        const r = track.getBoundingClientRect();
        if (!r.width) return first;
        const idx = clamp(Math.floor((ev.clientX - r.left) / r.width * days), 0, days - 1);
        return dayKeys[idx];
      };
      track.onclick = (ev) => {
        if (ev.target !== track) return;
        if (!ctx.locked && !p.locked) viewChange(ctx, () => setCell(S.doc, p, c, dateShift(cell(S.doc, p, c), dayAtEvent(ev))));
      };
      dropTarget(ctx, track, (source, ev) => setCell(S.doc, source, c, dateShift(cell(S.doc, source, c), dayAtEvent(ev))));
      if (todayIdx >= 0) {
        const todayLine = div("time-today-line");
        todayLine.style.left = todayIdx / days * 100 + "%";
        track.append(todayLine);
      }
      lineRow.append(track);
      if (s) {
        const start = clamp(dayDiff(s, first), 0, days - 1), last = clamp(dayDiff(e, first), 0, days - 1);
        const bar = h("div", { class: "time-entry", role: "button", tabindex: 0, "data-tip": dateLabel(cell(S.doc, p, c), c), onclick: (ev) => {
          if (!ev.target.closest(".time-handle")) ctx.open(p);
        } }, span("truncate", title(p)));
        bar.style.gridColumn = start + 2 + " / " + (Math.max(start, last) + 3);
        if (!p.locked && !ctx.locked) {
          ctx.drag(p, bar);
          const leftH = h("span", { class: "time-handle left", onpointerdown: (ev) => resizeTimelineBar(ctx, p, c, "left", s, end, dayKeys, cfg.minCol, ev) });
          const rightH = h("span", { class: "time-handle right", onpointerdown: (ev) => resizeTimelineBar(ctx, p, c, "right", s, end, dayKeys, cfg.minCol, ev) });
          bar.prepend(leftH);
          bar.append(rightH);
        }
        lineRow.append(bar);
      }
      return lineRow;
    };
    const axis = div("time-row time-top", div("time-name", column(db, "title").name));
    for (let i = 0; i < days; i++) {
      const key = dayKeys[i];
      const dayNum = key.slice(8);
      const labelText = dayNum === "01" || i === 0 ? key.slice(5) : String(Number(dayNum));
      axis.append(btn(null, labelText, () => !ctx.locked && ctx.add({ day: key }), "time-day" + (key === todayStr2 ? " current-day" : ""), key));
    }
    if (visibleRows.length <= VIRTUAL_TIMELINE_THRESHOLD && !fullPage) {
      const grid2 = div("timeline-grid");
      grid2.style.setProperty("--days", String(days));
      grid2.style.setProperty("--day-col", cfg.minCol + "px");
      grid2.append(axis);
      for (let i = 0; i < visibleRows.length; i++) grid2.append(renderTimelineRow(visibleRows[i]));
      root.append(grid2);
    } else {
      const scroller = div("vlayout-scroll timeline-vscroll" + (fullPage ? " full-vscroll" : " inline-vscroll"));
      const grid2 = div("timeline-grid timeline-vgrid");
      grid2.style.setProperty("--days", String(days));
      grid2.style.setProperty("--day-col", cfg.minCol + "px");
      const body = div("vlayout-body timeline-vbody");
      grid2.append(axis, body);
      scroller.append(grid2);
      const heights = new Int32Array(visibleRows.length);
      heights.fill(38);
      new VirtualLayoutHost({
        blockId: ctx.b.id,
        scroller,
        body,
        heights,
        measureDynamic: false,
        fallbackHeight: fullPage ? Math.max(460, (window.innerHeight || 900) - 220) : 520,
        scrollKey: "timeline:" + ctx.b.id + ":" + v.id + ":" + first,
        renderOne: (idx) => renderTimelineRow(visibleRows[idx])
      });
      root.append(scroller);
    }
    if (!ctx.locked) root.append(btn("plus", L("\u65B0\u5EFA\u9875\u9762", "New page"), () => ctx.add({ day: first }), "btn subtle"));
    return root;
  }
  const grid = div("calendar-grid", weekLabels(weekStart).map((l) => div("calendar-week", l)));
  const daySpecs = calendarGrid(date, (d, key, other) => ({ d, key, other }), weekStart);
  const firstKey = daySpecs[0].key;
  const lastKey = daySpecs[daySpecs.length - 1].key;
  const buckets = Array.from({ length: daySpecs.length }, () => []);
  const keyToIdx = /* @__PURE__ */ new Map();
  for (let i = 0; i < daySpecs.length; i++) keyToIdx.set(daySpecs[i].key, i);
  for (let i = 0; i < rows.length; i++) {
    const p = rows[i];
    const [startRaw, endRaw] = dayRange(cell(S.doc, p, c));
    if (!startRaw) continue;
    const start = startRaw.slice(0, 10), end = (endRaw || startRaw).slice(0, 10);
    if (end < firstKey || start > lastKey) continue;
    const sIdx = start <= firstKey ? 0 : keyToIdx.get(start) ?? 0;
    const eIdx = end >= lastKey ? daySpecs.length - 1 : keyToIdx.get(end) ?? daySpecs.length - 1;
    const entry = { p, start, end };
    for (let d = sIdx; d <= eIdx; d++) buckets[d].push(entry);
  }
  const todayStr = dayKey();
  const cells = daySpecs.map(({ d, key, other }, idx) => {
    const here = buckets[idx];
    const cellDiv = div(
      "month-cell" + (other ? " adjacent" : "") + (todayStr === key ? " current-day" : ""),
      div("date-number", !ctx.locked ? ib("plus", L("\u5728\u6B64\u65E5\u671F\u65B0\u5EFA", "New on this date"), () => ctx.add({ day: key }), "tiny", 15) : null, grow(), span("", d.getDate() === 1 ? L(d.getMonth() + 1 + "\u67081\u65E5", d.toLocaleDateString("en", { month: "short", day: "numeric" })) : d.getDate()))
    );
    cellDiv.dataset.day = key;
    for (const entry of here.slice(0, 4)) {
      const multi = entry.start !== entry.end;
      const spanCls = multi ? key === entry.start ? "span-start" : key === entry.end ? "span-end" : "span-mid" : "";
      const el = card(ctx, entry.p, "calendar", spanCls);
      if (multi) el.dataset.tip = dateLabel(cell(S.doc, entry.p, c), c);
      cellDiv.append(el);
    }
    if (here.length > 4) cellDiv.append(btn(null, "+" + (here.length - 4) + L(" \u6761", " more"), (e, t) => pop(t, here.slice(0, 100).map((x) => item(pageIcon(x.p), title(x.p), () => ctx.open(x.p)))), "btn small subtle"));
    if (!ctx.locked) cellDiv.ondblclick = (e) => {
      if (e.target === cellDiv) ctx.add({ day: key });
    };
    dropTarget(ctx, cellDiv, (p) => setCell(S.doc, p, c, dateShift(cell(S.doc, p, c), key)));
    return cellDiv;
  });
  grid.append(...cells);
  root.append(grid);
  return root;
}
const chartTypes = [["column", "\u67F1\u72B6\u56FE", "Vertical bar"], ["bar", "\u6761\u5F62\u56FE", "Horizontal bar"], ["line", "\u6298\u7EBF\u56FE", "Line"], ["donut", "\u73AF\u5F62\u56FE", "Donut"]];
const chartAggs = [["sum", "\u6C42\u548C", "Sum"], ["avg", "\u5E73\u5747\u503C", "Average"], ["median", "\u4E2D\u4F4D\u6570", "Median"], ["min", "\u6700\u5C0F\u503C", "Min"], ["max", "\u6700\u5927\u503C", "Max"]];
const chartSorts = [["default", "\u9ED8\u8BA4\u987A\u5E8F", "Default order"], ["value_desc", "\u6309\u6570\u503C\u964D\u5E8F", "Value descending"], ["value_asc", "\u6309\u6570\u503C\u5347\u5E8F", "Value ascending"], ["label_asc", "\u6309\u5206\u7EC4\u540D\u79F0", "Label A\u2013Z"]];
function chartTypeLabel(kind) {
  const found = chartTypes.find(([id]) => id === (kind || "bar"));
  return found ? L(found[1], found[2]) : L("\u6761\u5F62\u56FE", "Horizontal bar");
}
function chartAggLabel(agg) {
  const found = chartAggs.find(([id]) => id === (agg || "sum"));
  return found ? L(found[1], found[2]) : L("\u6C42\u548C", "Sum");
}
function chartControl(ic, text, tooltip, role, fn) {
  const b = btn(ic, text, fn, "btn small border chart-ctl", tooltip, 14);
  b.append(icon("down", 13));
  b.dataset.chartControl = role;
  b.setAttribute("aria-haspopup", "menu");
  return b;
}
function openChartTypeMenu(ctx, target) {
  const cur = ctx.v.chart || "bar";
  const curSort = ctx.v.chartSort || "default";
  pop(target, [
    label(L("\u56FE\u8868\u7C7B\u578B", "Chart type")),
    ...chartTypes.map(([id, zh, en]) => item("chart", L(zh, en), () => viewChange(ctx, () => {
      ctx.v.chart = id;
    }), cur === id ? icon("check", 15) : null)),
    line(),
    label(L("\u6392\u5E8F\u65B9\u5F0F", "Sort bars")),
    ...chartSorts.map(([id, zh, en]) => item("sort", L(zh, en), () => viewChange(ctx, () => {
      if (id === "default") delete ctx.v.chartSort;
      else ctx.v.chartSort = id;
    }), curSort === id ? icon("check", 15) : null))
  ], { width: 210, align: "right" });
}
function openChartMeasureMenu(ctx, target) {
  const { db, v } = ctx;
  const numeric = db.columns.filter((c) => ["number", "formula", "rollup"].includes(c.type));
  const curAgg = v.chartAgg || "sum";
  pop(target, [
    label(L("\u7EDF\u8BA1\u503C", "Measure")),
    item("hash", L("\u8BB0\u5F55\u6570", "Count"), () => viewChange(ctx, () => {
      v.chartValue = "";
      delete v.chartAgg;
    }), !v.chartValue ? icon("check", 15) : null),
    ...numeric.map((c) => item("hash", chartAggLabel(curAgg) + " \xB7 " + c.name, () => viewChange(ctx, () => {
      v.chartValue = c.id;
      if (!v.chartAgg) v.chartAgg = "sum";
    }), v.chartValue === c.id ? icon("check", 15) : null)),
    ...v.chartValue ? [
      line(),
      label(L("\u805A\u5408\u65B9\u5F0F", "Aggregation")),
      ...chartAggs.map(([id, zh, en]) => item("sigma", L(zh, en), () => viewChange(ctx, () => {
        v.chartAgg = id;
      }), curAgg === id ? icon("check", 15) : null))
    ] : [],
    line(),
    item("plus", L("\u65B0\u5EFA\u6570\u503C\u5217", "New number property"), () => {
      let name = L("\u6570\u503C", "Value");
      for (let i = 2; db.columns.some((c) => c.name === name); i++) name = L("\u6570\u503C ", "Value ") + i;
      viewChange(ctx, () => {
        const created = col("number", name);
        db.columns.push(created);
        v.chartValue = created.id;
        v.chartAgg = "sum";
      });
      toast(L("\u5DF2\u65B0\u5EFA\u6570\u503C\u5217\u5E76\u8BBE\u4E3A\u7EDF\u8BA1\u503C", "Added number property for chart"));
    })
  ], { width: 242, align: "right" });
}
function openChartTable(ctx) {
  const existing = ctx.b.views.find((x) => x.layout === "table");
  if (existing) {
    pref.views[ctx.b.id] = existing.id;
    preferences();
    S.cell = null;
    S.rows.delete(ctx.b.id);
    S.render("db:" + ctx.db.id);
    return;
  }
  if (ctx.configLocked) return;
  viewChange(ctx, () => {
    const next = newView("table", L("\u6570\u636E\u8868", "Table"));
    ctx.b.views.push(next);
    pref.views[ctx.b.id] = next.id;
    preferences();
  });
}
function seedChartSample(ctx) {
  const { db, v } = ctx;
  if (ctx.locked || db.order.length) return;
  viewChange(ctx, () => {
    const prop = column(db, v.group);
    const data = column(db, v.chartValue);
    let keys = [L("\u5206\u7C7B A", "Category A"), L("\u5206\u7C7B B", "Category B"), L("\u5206\u7C7B C", "Category C")];
    if (prop && ["select", "multi", "status"].includes(prop.type)) {
      if (!prop.options.length && !ctx.configLocked) {
        prop.options.push({ name: keys[0], color: "blue" }, { name: keys[1], color: "green" }, { name: keys[2], color: "orange" });
      }
      if (prop.options.length) keys = [0, 1, 2].map((i) => prop.options[i % prop.options.length].name);
    } else if (prop?.type === "check") {
      keys = [true, false, true];
    } else if (prop?.type === "date") {
      keys = [plusDays(0), plusDays(1), plusDays(2)];
    } else if (prop?.type === "number") {
      keys = [1, 2, 3];
    }
    const nums = [120, 185, 95];
    for (let i = 0; i < 3; i++) {
      const props = {};
      if (prop && prop.id !== "title" && !readOnly.includes(prop.type)) {
        props[prop.id] = prop.type === "multi" ? [keys[i]] : keys[i];
      }
      if (data && data.type === "number" && data.id !== prop?.id) props[data.id] = nums[i];
      row(S.doc, db, prop?.id === "title" ? String(keys[i]) : L("\u793A\u4F8B ", "Sample ") + (i + 1), props);
    }
  });
  toast(L("\u5DF2\u586B\u5165 3 \u6761\u793A\u4F8B\u6570\u636E\uFF0C\u53EF\u5207\u5230\u6570\u636E\u8868\u4FEE\u6539", "Added 3 sample rows \u2014 edit them in the table view"));
}
function chart(ctx) {
  const { rows, v, db } = ctx;
  const prop = column(db, v.group);
  const data = column(db, v.chartValue);
  const aggMode = data ? v.chartAgg || "sum" : "count";
  const rawGroups = groupBy(S.doc, rows, prop, v.hideEmpty === false);
  const stringifyLabel = (k) => {
    if (!k) return L("\u65E0", "None");
    if (prop?.type === "person") return S.team?.info?.people?.find((u) => u.id === k)?.name || globalThis.boundlessName?.(k) || String(k);
    if (prop?.type === "relation") return title(S.doc.pages[k]);
    if (prop?.type === "check") return k === "true" ? L("\u5DF2\u52FE\u9009", "Checked") : L("\u672A\u52FE\u9009", "Unchecked");
    return String(k);
  };
  const entries = rawGroups.map(([key, items], origIdx) => ({
    key,
    items,
    value: data ? calculateColumn(S.doc, db, items, data, aggMode) : items.length,
    origIdx
  }));
  if (v.chartSort === "value_desc" || v.chartSort === "value_asc") {
    const desc = v.chartSort === "value_desc";
    entries.sort((a, b) => {
      const ea = a.value === "" || a.value == null || !Number.isFinite(Number(a.value));
      const eb = b.value === "" || b.value == null || !Number.isFinite(Number(b.value));
      if (ea !== eb) return ea ? 1 : -1;
      if (ea && eb) return a.origIdx - b.origIdx;
      const d = Number(a.value) - Number(b.value);
      return (desc ? -d : d) || a.origIdx - b.origIdx;
    });
  } else if (v.chartSort === "label_asc") entries.sort((a, b) => stringifyLabel(a.key).localeCompare(stringifyLabel(b.key), "zh-Hans-CN", { numeric: true }));
  const groups = entries.map((e) => [e.key, e.items]);
  const values = entries.map((e) => e.value);
  const fmtVal = (val) => val === "" || val == null ? "\u2014" : formatNumber(val, data);
  const max = Math.max(1, ...values.map((x) => Math.abs(Number(x) || 0)));
  const total = values.reduce((s, x) => s + Math.abs(Number(x) || 0), 0);
  const palette = groups.map(([key], i) => "var(--t-" + (prop?.options.find((o) => o.name === key)?.color || ["blue", "green", "orange", "purple", "yellow", "pink", "red", "brown", "gray"][i % 9]) + ")");
  const panel = div("chart-panel");
  const measureTitle = data ? chartAggLabel(aggMode) + " \xB7 " + data.name : L("\u8BB0\u5F55\u6570", "Count");
  const heading = div("chart-title", measureTitle, prop ? " \xB7 " + prop.name : "", span("meta chart-total", " \xB7 " + rows.length + L(" \u6761", " records")));
  const controls = !ctx.configLocked ? div(
    "chart-controls",
    chartControl("chart", chartTypeLabel(v.chart), L("\u5207\u6362\u56FE\u8868\u7C7B\u578B\u4E0E\u6392\u5E8F", "Change chart type & sort"), "type", (e, t) => openChartTypeMenu(ctx, t)),
    chartControl("group", L("\u5206\u7EC4: ", "Group: ") + (prop ? prop.name : L("\u672A\u8BBE\u7F6E", "None")), L("\u9009\u62E9\u5206\u7EC4\u4F9D\u636E", "Group by"), "group", (e, t) => S.groups(ctx, t)),
    chartControl("hash", L("\u7EDF\u8BA1: ", "Value: ") + (data ? chartAggLabel(aggMode) + "\xB7" + data.name : L("\u8BB0\u5F55\u6570", "Count")), L("\u9009\u62E9\u7EDF\u8BA1\u503C\u4E0E\u805A\u5408\u65B9\u5F0F", "Choose measure & aggregation"), "measure", (e, t) => openChartMeasureMenu(ctx, t))
  ) : null;
  panel.append(div("chart-head", heading, controls));
  if (!rows.length) {
    const hasAny = db.order.length > 0;
    const canTable = ctx.b.views.some((x) => x.layout === "table") || !ctx.configLocked;
    const actions = !hasAny && !ctx.locked ? div(
      "chart-empty-actions",
      canTable ? btn("table", L("\u5207\u5230\u6570\u636E\u8868\u5F55\u5165", "Edit in table"), () => openChartTable(ctx), "btn primary small") : null,
      btn("plus", L("\u65B0\u5EFA\u8BB0\u5F55", "New record"), () => ctx.add(), "btn border small"),
      btn("chart", L("\u586B\u5165\u793A\u4F8B\u6570\u636E", "Fill sample data"), () => seedChartSample(ctx), "btn subtle small")
    ) : null;
    panel.append(div(
      "empty-state chart-empty",
      span("", hasAny ? L("\u6CA1\u6709\u7B26\u5408\u6761\u4EF6\u7684\u8BB0\u5F55", "No matching records") : L("\u6682\u65E0\u6570\u636E\uFF0C\u5F55\u5165\u8BB0\u5F55\u540E\u56FE\u8868\u4F1A\u81EA\u52A8\u751F\u6210", "No data yet \u2014 add records to populate this chart")),
      actions
    ));
    return panel;
  }
  const show = (idx, t) => pop(t, [label(stringifyLabel(groups[idx][0])), ...groups[idx][1].slice(0, 100).map((p) => item(pageIcon(p), title(p), () => ctx.open(p)))], { width: 280 });
  const legend = div("chart-legend", groups.map(([key], i) => {
    const it = btn(null, [h("span", { class: "dot", style: { background: palette[i] } }), groupLabel(ctx, prop, key), grow(), span("val", fmtVal(values[i]))], (e, t) => show(i, t), "legend-item");
    it.style.setProperty("--i", String(Math.min(i, 10)));
    return it;
  }));
  if (v.chart === "donut") {
    const disk = div("donut", div("donut-core", span("donut-num", formatNumber(values.reduce((a, b) => a + (Number(b) || 0), 0), data)), span("muted", L("\u5408\u8BA1", "Total"))));
    let offset = 0;
    const stops = values.map((n, i) => {
      const previous = offset;
      offset += Math.abs(Number(n) || 0) / (total || 1) * 100;
      return palette[i] + " " + previous + "% " + offset + "%";
    });
    disk.style.background = total ? "conic-gradient(" + stops.join(",") + ")" : "var(--hover)";
    panel.append(div("donut-view", disk, legend));
  } else if (v.chart === "line") {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "line-chart");
    svg.setAttribute("viewBox", "0 0 620 216");
    const make = (name, attrs) => {
      const node = document.createElementNS(svg.namespaceURI, name);
      for (const [k, val] of Object.entries(attrs)) node.setAttribute(k, String(val));
      svg.append(node);
      return node;
    };
    const nums = values.map((x) => Number(x) || 0);
    const lo = Math.min(...nums, 0), hi = Math.max(...nums, 1);
    for (let i = 0; i < 5; i++) {
      const val = hi - (hi - lo) * i / 4;
      make("line", { x1: 46, x2: 606, y1: 12 + 46 * i, y2: 12 + 46 * i, stroke: "var(--border2)" });
      make("text", { x: 36, y: 16 + 46 * i, "text-anchor": "end", fill: "currentColor", "font-size": 11 }).textContent = String(Math.round(val * 100) / 100);
    }
    const points = nums.map((n, i) => [50 + 548 * i / Math.max(nums.length - 1, 1), 12 + (hi - n) / (hi - lo) * 184]);
    make("polyline", { class: "line-path", pathLength: "100", points: points.map((p) => p.join(",")).join(" "), fill: "none", stroke: "var(--blue-txt)", "stroke-width": "2.3" });
    points.forEach(([cx, cy], i) => {
      const dot = make("circle", { class: "line-dot", style: "--i:" + Math.min(i, 12), cx, cy, r: 5, fill: palette[i], stroke: "var(--bg)", "stroke-width": 1.5, cursor: "pointer" });
      dot.onclick = () => show(i, dot);
      const tipEl = document.createElementNS(svg.namespaceURI, "title");
      tipEl.textContent = stringifyLabel(groups[i][0]) + " \xB7 " + values[i];
      dot.append(tipEl);
    });
    panel.append(svg, legend);
  } else if (v.chart === "column") {
    panel.append(div("column-chart", groups.map(([key], i) => {
      const it = btn(null, [
        span("col-val", fmtVal(values[i])),
        div("col-space", h("div", { class: "col-fill", style: { height: Math.max(2, Math.abs(Number(values[i]) || 0) / max * 100) + "%", background: palette[i] } })),
        div("col-name", groupLabel(ctx, prop, key))
      ], (e, t) => show(i, t), "col-item");
      it.style.setProperty("--i", String(Math.min(i, 10)));
      return it;
    })));
  } else {
    panel.append(div("bar-chart", groups.map(([key], i) => {
      const it = btn(null, [div("bar-name", groupLabel(ctx, prop, key)), div("bar-space", h("div", { class: "bar-fill", style: { width: Math.abs(Number(values[i]) || 0) / max * 100 + "%", background: palette[i] } })), span("bar-value", fmtVal(values[i]))], (e, t) => show(i, t), "bar-item");
      it.style.setProperty("--i", String(Math.min(i, 10)));
      return it;
    })));
  }
  return panel;
}
function validateFormField(c, raw) {
  const s = String(raw ?? "").trim();
  if (c.type === "title" && !s) return L("\u8BF7\u8F93\u5165\u6807\u9898", "Title is required");
  if (!s) return "";
  if (c.type === "number" && !Number.isFinite(Number(s.replace(/[,，¥￥$%]/g, "")))) return L("\u8BF7\u8F93\u5165\u6709\u6548\u6570\u5B57", "Enter a valid number");
  if (c.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return L("\u8BF7\u8F93\u5165\u6709\u6548\u7684\u7535\u5B50\u90AE\u7BB1", "Enter a valid email address");
  if (c.type === "url" && !safeURL(s)) return L("\u8BF7\u8F93\u5165\u6709\u6548\u7684\u7F51\u5740\uFF08\u5982 https://\u2026\uFF09", "Enter a valid URL");
  return "";
}
function form(ctx) {
  const { cols } = ctx;
  const root = h("form", { class: "data-form", novalidate: "" });
  const formCols = cols.filter((c) => !readOnly.includes(c.type));
  const props = {}, rawInputs = {}, errors = {}, resetters = [];
  const banner = div("form-feedback");
  banner.hidden = true;
  const controls = div("stack form-fields");
  for (const c of formCols) {
    let fieldNode;
    const errEl = div("form-error");
    errEl.hidden = true;
    errors[c.id] = errEl;
    const check = (val) => {
      rawInputs[c.id] = val;
      const msg = validateFormField(c, val);
      errEl.textContent = msg;
      errEl.hidden = !msg;
      return !msg;
    };
    const write = (x) => {
      props[c.id] = x;
    };
    if (c.type === "file") {
      fieldNode = div("file-input");
      const draw = () => {
        fieldNode.replaceChildren(
          fileList(props[c.id], (values) => {
            write(values);
            draw();
          }),
          btn("clip", L("\u6DFB\u52A0\u6587\u4EF6", "Add file"), (e, t) => mediaPicker(t, "file", (files) => {
            write([...props[c.id] || [], ...files]);
            draw();
          }, { multiple: true }), "btn border")
        );
      };
      draw();
      resetters.push(draw);
    } else if (c.type === "check") fieldNode = checkbox(false, write, c.name);
    else if (c.type === "multi" || c.type === "relation" || c.type === "person" && S.team?.info?.people) {
      const allRel = c.type === "relation" ? S.doc.dbs[c.target]?.order || [] : [];
      const items = c.type === "multi" ? c.options.map((o) => [o.name, o.name]) : c.type === "person" ? (S.team.info.people || []).filter((u) => !u.disabled && u.kind !== "anonymous").map((u) => [u.id, u.name]) : allRel.slice(0, FORM_RELATION_CAP).map((id) => S.doc.pages[id]).filter((p) => p && !p.trash).map((p) => [p.id, title(p)]);
      fieldNode = div("form-multi", items.map(([k, text]) => h("label", "row", checkbox(false, (on) => {
        const arr = props[c.id] || [];
        write(on ? [...arr, k] : arr.filter((x) => x !== k));
      }, text), c.type === "multi" ? labelFor(c, k) : c.type === "person" ? span("row", icon("person", 14), text) : text)));
      if (c.type === "relation" && allRel.length > FORM_RELATION_CAP) {
        fieldNode.append(note(L("\u5DF2\u663E\u793A\u524D " + FORM_RELATION_CAP + " \u6761\uFF0C\u5171 " + allRel.length + " \u6761\u8BB0\u5F55", "Showing first " + FORM_RELATION_CAP + " of " + allRel.length + " records")));
      }
    } else if (tagTypes.includes(c.type)) {
      fieldNode = select([["", L("\u9009\u62E9\u9009\u9879\u2026", "Select\u2026"), { placeholder: true }], ...c.options.map((o) => [o.name, o.name, { color: o.color }])], "", write, "input", { label: c.name });
      resetters.push(() => {
        fieldNode.value = "";
      });
    } else if (c.type === "text") fieldNode = h("textarea", { class: "input", rows: 3, oninput: (e) => {
      write(e.target.value);
      check(e.target.value);
    } });
    else fieldNode = input("", c.type === "date" ? "" : c.name, (val) => {
      check(val);
      write(parseCell(S.doc, c, val));
    }, { type: ["number", "date", "email", "url"].includes(c.type) ? c.type : "text", step: c.type === "number" ? "any" : null, required: c.type === "title" ? "" : null });
    controls.append(div("form-field", div("form-title", typeIcon(c), c.name, c.type === "title" ? span("danger", "*") : null), fieldNode, errEl));
  }
  const submit = h("button", { type: "submit", class: "btn primary", disabled: ctx.locked }, L("\u63D0\u4EA4", "Submit"));
  root.append(banner, controls, submit);
  root.onsubmit = (e) => {
    stop(e);
    if (ctx.locked) return;
    let valid = true;
    for (const c of formCols) {
      if (["title", "number", "email", "url"].includes(c.type)) {
        const msg = validateFormField(c, rawInputs[c.id] ?? props[c.id] ?? "");
        errors[c.id].textContent = msg;
        errors[c.id].hidden = !msg;
        if (msg) valid = false;
      }
    }
    if (!valid) {
      banner.hidden = false;
      banner.className = "form-feedback error";
      banner.replaceChildren(icon("alert", 15), span("", L("\u8BF7\u5148\u4FEE\u6B63\u6807\u7EA2\u5B57\u6BB5\u540E\u518D\u63D0\u4EA4", "Please fix the highlighted fields before submitting")));
      return;
    }
    const name = String(props.title || "").trim();
    const payload = { ...props };
    delete payload.title;
    const p = ctx.add({ title: name, props: payload, template: null, silent: true });
    root.reset();
    for (const k of Object.keys(props)) delete props[k];
    for (const k of Object.keys(rawInputs)) delete rawInputs[k];
    for (const el of Object.values(errors)) {
      el.textContent = "";
      el.hidden = true;
    }
    for (const reset of resetters) reset();
    banner.hidden = false;
    banner.className = "form-feedback success";
    banner.replaceChildren(icon("check", 15), span("", L("\u8BB0\u5F55\u5DF2\u63D0\u4EA4\uFF1A", "Submitted: ") + name), grow(), btn(null, L("\u6253\u5F00\u8BB0\u5F55", "Open"), () => ctx.open(p), "btn small"));
    toast(L("\u8BB0\u5F55\u5DF2\u6DFB\u52A0", "Page added"), L("\u6253\u5F00", "Open"), () => ctx.open(p));
  };
  if (ctx.locked) root.querySelectorAll("input,button,textarea,select").forEach((t) => t.disabled = true);
  return root;
}
function renderLayout(ctx) {
  destroyLayout(ctx.b.id);
  switch (ctx.v.layout) {
    case "calendar":
      return calendar(ctx);
    case "timeline":
      return calendar(ctx, true);
    case "chart":
      return chart(ctx);
    case "form":
      return form(ctx);
    default:
      return cards(ctx);
  }
}
export {destroyLayout, groupLabel, renderLayout}
