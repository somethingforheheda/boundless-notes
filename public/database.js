// Auto-generated from web/database.ts by ops/web-build.ts. Do not edit directly.
import {S, change, typing, title, undo, pageURL} from './state.js'
import {query, visibleCols, groupBy, groupByNested, column, cell, display, calculate, calculateColumn, getCachedColumnAggregate, setCachedColumnAggregate, tagTypes, col, clamp, parseCell, setCell, parseDelimited, delimited, row, moveTo, copyPage, clone, trashPage, seedForView, readOnly, matches, trashed, recordTree, setRecordParent, ancestors, invalidateDB, consumeCellEdits, needsTableRefresh} from './model.js'
import {getFormulaGraph} from './formula.js'
import {$, $$, h, div, span, append, icon, btn, ib, item, label, line, note, pop, pos, dismiss, hasPop, checkbox, pref, L, toast, copyText, stop, dragResize, fail, rebindMenu, input} from './ui.js'
import {cellContent, editCell, columnMenu, chooseColumnType, viewChange, typeIcon, calcMenu, aggLabel, formatNumber, rowProperties, fileDrop, uniqueName} from './properties.js'
import {toolbar, settings, setupViews, openSource} from './views.js'
import {renderLayout, groupLabel, destroyLayout} from './layouts.js'
import {sendFiles} from './media.js'
import {viewBefore, viewAfter, touchMove, markEdge, animateUI, moving} from './motion.js'
import {attachFilters, filteredView} from './view-filters.js'
import {AdaptiveVirtualizer, computeColumnMetrics, computeVisibleColumns, toScrollTopForLogical, toVisualTop} from './db-virtual.js'
import {SelectionModel, computeFillSeries, EdgeAutoScroller} from './db-interact.js'
const contexts = /* @__PURE__ */ new Map();
const controllers = /* @__PURE__ */ new Map();
const selections = /* @__PURE__ */ new Map();
const scrollMemory = /* @__PURE__ */ new Map();
const autoScroller = new EdgeAutoScroller();
let editingCell = null;
let rangeDrag = null, fillDrag = null, ignoreNextClick = false;
function selectionFor(blockId) {
  let m = selections.get(blockId);
  if (!m) {
    m = new SelectionModel();
    selections.set(blockId, m);
  }
  return m;
}
function baseRowHeight(ctx) {
  if (ctx.v.compact) return 29;
  if (typeof matchMedia === "function" && matchMedia("(max-width:680px)").matches) return 45;
  return 37;
}
function width(ctx, c) {
  return ctx.v.widths[c.id] || c.width || 160;
}
function frozenCountFor(ctx) {
  if (!ctx.v.freeze) return 0;
  const idx = ctx.cols.findIndex((c) => c.id === ctx.v.freeze);
  if (idx < 0) return 0;
  const vw = typeof window !== "undefined" ? window.innerWidth || 1200 : 1200;
  if (vw <= 680) {
    let sum = gutterWidthFor(ctx), allowed = 0;
    const cap = Math.max(150, Math.floor(vw * 0.52));
    for (let i = 0; i <= idx; i++) {
      const w = width(ctx, ctx.cols[i]);
      if (allowed > 0 && sum + w > cap) break;
      sum += w;
      allowed++;
    }
    return Math.min(allowed, 1);
  }
  return idx + 1;
}
function gutterWidthFor(ctx) {
  const mobile = typeof matchMedia === "function" && matchMedia("(max-width:680px)").matches;
  const compact = mobile && matchMedia("(hover:hover) and (pointer:fine)").matches;
  const toolsW = ctx.locked ? 0 : mobile ? compact || selected(ctx).size ? 28 : 0 : 70;
  return toolsW + (ctx.v.rowNumbers ? mobile ? 32 : 42 : 0);
}
function selected(ctx) {
  if (!S.rows.has(ctx.b.id)) S.rows.set(ctx.b.id, /* @__PURE__ */ new Set());
  return S.rows.get(ctx.b.id);
}
function selectedRows(ctx) {
  const set = selected(ctx);
  if (!set.size) return [];
  return ctx.rows.filter((p) => set.has(p.id));
}
function selectRow(ctx, p, yes, shift = false) {
  const set = selected(ctx);
  const list = ctx.drawn?.length ? ctx.drawn : ctx.rows;
  if (shift && ctx.last) {
    const a = list.indexOf(ctx.last), b = list.indexOf(p);
    if (a >= 0 && b >= 0) for (const x of list.slice(Math.min(a, b), Math.max(a, b) + 1)) yes ? set.add(x.id) : set.delete(x.id);
  } else if (yes) set.add(p.id);
  else set.delete(p.id);
  ctx.last = p;
  updateSelected(ctx);
}
function updateSelected(ctx) {
  const set = selected(ctx), root = ctx.root;
  for (const el of $$(".db-row,.record-list", root)) {
    const active = set.has(el.dataset.row);
    el.classList.toggle("selected-row", active);
    const box = $(".row-selector input", el);
    if (box) box.checked = active;
  }
  const picked = selectedRows(ctx);
  const wasSelecting = root.classList.contains("selecting-rows");
  root.classList.toggle("selecting-rows", picked.length > 0);
  if (wasSelecting !== picked.length > 0 && typeof matchMedia === "function" && matchMedia("(max-width:680px)").matches) {
    const ctrl = controllers.get(ctx.b.id);
    if (ctrl && !ctrl.destroyed) ctrl.onWindowResizeBound();
  }
  const bar = $(".bulk-holder", root);
  for (const all of $$(".check-all", root)) {
    const tick = $("input", all);
    if (!tick) continue;
    tick.checked = picked.length === ctx.rows.length && ctx.rows.length > 0;
    tick.indeterminate = picked.length > 0 && picked.length < ctx.rows.length;
  }
  if (!bar) return;
  bar.replaceChildren();
  if (!picked.length) return;
  const available = picked.filter((x) => !x.locked);
  const editPropBtn = btn("pen", L("\u7F16\u8F91\u5C5E\u6027", "Edit property"), (e, t) => {
    const r = pos(t);
    if (!available.length) return toast(L("\u6240\u9009\u8BB0\u5F55\u5DF2\u9501\u5B9A", "Selected records are locked"));
    pop(r, [label(L("\u4E3A\u9009\u4E2D\u7684\u884C\u8BBE\u7F6E\u5C5E\u6027", "Set a property for selected rows")), ctx.db.columns.filter((c) => !readOnly.includes(c.type) && c.type !== "title" && !S.team?.columnLocked(ctx, c)).map((c) => item(typeIcon(c), c.name, () => editCell(ctx, available, c, r)))]);
  }, "btn small");
  editPropBtn.disabled = !available.length;
  const copyBtn = ib("code", L("\u590D\u5236\u8868\u683C\u5185\u5BB9", "Copy cells"), () => copyText(delimited(picked.map((rec) => ctx.cols.map((c) => display(S.doc, rec, c))), "	")), "", 16);
  const trashBtn = !S.team?.public ? ib("trash", L("\u79FB\u5230\u56DE\u6536\u7AD9", "Move to trash"), () => removeRows(ctx, available), "", 16) : null;
  if (trashBtn) trashBtn.disabled = !available.length;
  bar.append(div(
    "bulk-bar",
    span("bulk-count", L("\u5DF2\u9009 ", "") + picked.length + L(" \u6761", " selected")),
    editPropBtn,
    copyBtn,
    ib("duplicate", L("\u590D\u5236\u6240\u9009\u884C", "Duplicate selected"), () => duplicateRows(ctx, picked), "", 16),
    trashBtn,
    ib("x", L("\u53D6\u6D88\u9009\u62E9", "Deselect"), () => {
      set.clear();
      updateSelected(ctx);
    }, "", 16)
  ));
}
function duplicateRows(ctx, rows) {
  if (ctx.locked) return;
  viewChange(ctx, () => {
    const picked = new Set(rows.map((p) => p.id));
    for (const p of rows) {
      if (ancestors(S.doc, p.parent).some((a) => picked.has(a.id))) continue;
      const next = copyPage(S.doc, p, { title: title(p) + L(" \u526F\u672C", " copy"), locked: false });
      moveTo(ctx.db.order, next.id, p.id, true);
    }
    invalidateDB(ctx.db);
    selected(ctx).clear();
  });
}
function removeRows(ctx, rows) {
  if (ctx.locked || S.team?.public) return;
  rows = rows.filter((p) => !p.locked);
  if (!rows.length) return;
  viewChange(ctx, () => {
    for (const p of rows) trashPage(S.doc, p);
    selected(ctx).clear();
    S.cell = null;
  });
  toast(rows.length + L(" \u6761\u8BB0\u5F55\u5DF2\u79FB\u5230\u56DE\u6536\u7AD9", " pages moved to trash"), L("\u64A4\u9500", "Undo"), () => undo());
}
const foldedKey = (ctx, p) => "item:" + ctx.v.id + ":" + p.id;
function parentPicker(ctx, p, r) {
  if (ctx.configLocked || p.locked) return;
  const choose = (next) => {
    dismiss();
    viewChange(ctx, () => {
      if (!setRecordParent(S.doc, p, next)) throw Error(L("\u65E0\u6CD5\u66F4\u6539\u7236\u9879\u76EE", "Unable to change the parent item"));
      if (next) S.collapsed.delete(foldedKey(ctx, next));
    });
    if (S.peekId) S.render();
  };
  const choices = div("menu-scroll");
  const find = input("", L("\u67E5\u627E\u7236\u9879\u76EE\u2026", "Find parent item\u2026"), draw);
  function draw() {
    const q = find.value.toLowerCase();
    const results = ctx.db.order.map((id) => S.doc.pages[id]).filter((x) => x && !x.locked && !trashed(S.doc, x) && title(x).toLowerCase().includes(q) && !ancestors(S.doc, x.id).some((a) => a.id === p.id)).slice(0, 80);
    choices.replaceChildren(...results.map((x) => item("page", title(x), () => choose(x), p.parent === x.id ? icon("check", 15) : null)));
    if (!results.length) choices.append(note(L("\u6CA1\u6709\u53EF\u9009\u7684\u7236\u9879\u76EE", "No parent items available")));
  }
  draw();
  pop(
    r,
    [
      label(L("\u66F4\u6539\u7236\u9879\u76EE", "Change parent item")),
      div("pad", find),
      item("arrowUpRight", L("\u79FB\u5230\u9876\u5C42", "Move to top level"), () => choose(null), p.parent === ctx.db.page ? icon("check", 15) : null),
      line(),
      choices
    ],
    { width: 300, focus: find }
  );
}
function subitemTools(ctx, p, r) {
  if (ctx.configLocked || p.locked) return null;
  return [
    item("plus", L("\u6DFB\u52A0\u5B50\u9879\u76EE", "Add sub-item"), () => ctx.add({ parent: p, inline: true })),
    item("arrowUpRight", L("\u66F4\u6539\u7236\u9879\u76EE", "Change parent item"), () => parentPicker(ctx, p, r))
  ];
}
function rowMenu(ctx, p, r) {
  const selection = selected(ctx).has(p.id) ? selectedRows(ctx) : [p];
  pop(r, [
    item("panelRight", L("\u4FA7\u8FB9\u6253\u5F00", "Open in side peek"), () => ctx.open(p, { mode: "side" })),
    item("maximize", L("\u6574\u9875\u6253\u5F00", "Open as page"), () => S.navigate(p)),
    item("link", L("\u590D\u5236\u94FE\u63A5", "Copy link"), () => copyText(pageURL(p))),
    item("duplicate", L("\u590D\u5236\u8868\u683C\u5185\u5BB9", "Copy cells"), () => copyText(delimited(selection.map((rec) => ctx.cols.map((c) => display(S.doc, rec, c))), "	"))),
    !ctx.locked && !p.locked ? item("pen", L("\u7F16\u8F91\u6807\u9898", "Edit title"), () => editCell(ctx, p, ctx.db.columns.find((c) => c.type === "title"), r)) : null,
    !ctx.locked ? [
      line(),
      item("checkSquare", selected(ctx).has(p.id) ? L("\u53D6\u6D88\u9009\u62E9\u6B64\u884C", "Deselect row") : L("\u9009\u62E9\u8BB0\u5F55", "Select row"), () => ctx.select(p)),
      item("plus", L("\u5728\u4E0B\u65B9\u63D2\u5165", "Insert below"), () => ctx.add({ after: p, inline: true })),
      subitemTools(ctx, p, r),
      item("duplicate", L("\u521B\u5EFA\u526F\u672C", "Duplicate"), () => duplicateRows(ctx, selection)),
      !p.locked && !S.team?.public ? item("trash", L("\u79FB\u5230\u56DE\u6536\u7AD9", "Move to trash"), () => removeRows(ctx, selection), null, "danger") : null
    ] : null
  ], { width: 230, sheet: true });
}
function addRow(ctx, options = {}) {
  if (!ctx?.db || ctx.locked) return;
  const { db, v } = ctx;
  const template = options.template === null ? null : options.template || S.doc.pages[db.default];
  const seed = seedForView(S.doc, db, filteredView(ctx), options.group, options.day);
  let p;
  viewChange(ctx, () => {
    if (template && !template.trash) {
      p = copyPage(S.doc, template, { title: "", template: false, locked: false, props: { ...clone(template.props), ...seed, ...options.props } });
    } else p = row(S.doc, db, options.title || "", { ...seed, ...options.props });
    const parent = options.parent || (options.after && S.doc.pages[options.after.parent]?.db === db.id ? S.doc.pages[options.after.parent] : null);
    if (parent && !ctx.configLocked) {
      if (!setRecordParent(S.doc, p, parent)) throw Error(L("\u65E0\u6CD5\u66F4\u6539\u7236\u9879\u76EE", "Unable to change the parent item"));
      S.collapsed.delete(foldedKey(ctx, parent));
    }
    for (const c of db.columns.filter((x) => x.type === "relation" && x.mirror)) if (p.props[c.id]) setCell(S.doc, p, c, p.props[c.id]);
    if (options.after) {
      moveTo(db.order, p.id, options.after.id, true);
      invalidateDB(db);
    }
    if (!options.keepSearch) delete S.query[ctx.b.id];
    selected(ctx).clear();
  });
  if (options.silent) return p;
  if (options.inline && v.layout === "table") {
    const ctrl = controllers.get(ctx.b.id);
    if (ctrl) ctrl.scrollToCell(p.id, "title");
    const target = findCell(ctx.b.id, p.id, "title");
    if (target) {
      activateCell(target, false);
      editCell(contexts.get(ctx.b.id) || ctx, p, column(db, "title"), target);
      return p;
    }
  }
  ctx.open(p, { focus: true });
  return p;
}
function mounted(id) {
  return $('.database[data-block="' + id + '"]');
}
function findCell(id, r, c) {
  return mounted(id)?.querySelector('.db-row[data-row="' + r + '"] .db-cell[data-col="' + c + '"]');
}
function getDrawnIndex(ctx, rowId) {
  if (ctx.drawnIndex?.has(rowId)) return ctx.drawnIndex.get(rowId);
  return ctx.drawn.findIndex((p) => p.id === rowId);
}
function bounds(ctx) {
  const sel = selectionFor(ctx.b.id);
  const rect = sel.primaryRange();
  if (rect) return [rect.left, rect.right, rect.top, rect.bottom];
  if (!S.cell || S.cell.block !== ctx.b.id) return [-1, -1, -1, -1];
  const a = S.cell.anchor || S.cell;
  const colIdx = (id) => ctx.cols.findIndex((x2) => x2.id === id);
  const x = colIdx(S.cell.c), xx = colIdx(a.c);
  const y = getDrawnIndex(ctx, S.cell.p), yy = getDrawnIndex(ctx, a.p);
  return [Math.min(x, xx), Math.max(x, xx), Math.min(y, yy), Math.max(y, yy)];
}
function isCellInRange(ctx, rowIdx, colIdx) {
  const sel = selectionFor(ctx.b.id);
  if (sel.ranges.length > 1 || sel.ranges.length === 1 && (sel.ranges[0].top !== sel.ranges[0].bottom || sel.ranges[0].left !== sel.ranges[0].right)) {
    return sel.contains(rowIdx, colIdx);
  }
  if (!S.cell || S.cell.block !== ctx.b.id || !S.cell.anchor) return false;
  const [x1, x2, y1, y2] = bounds(ctx);
  return x1 >= 0 && y1 >= 0 && colIdx >= x1 && colIdx <= x2 && rowIdx >= y1 && rowIdx <= y2;
}
function isFillHandleCell(ctx, rowIdx, colIdx) {
  if (ctx.locked) return false;
  const rect = selectionFor(ctx.b.id).primaryRange();
  if (!rect) return false;
  return rowIdx === rect.bottom && colIdx === rect.right;
}
function attachFillHandle(el, ctx) {
  el.querySelector(".fill-handle")?.remove();
  if (ctx.locked) return;
  const handle = h("span", { class: "fill-handle", "aria-label": L("\u62D6\u52A8\u586B\u5145\u5E8F\u5217", "Drag to fill series"), "data-tip": L("\u62D6\u52A8\u586B\u5145\uFF08\u6309\u4F4F Alt \u9012\u589E\u6B65\u957F\uFF09", "Drag to fill (hold Alt to increment)") });
  handle.onpointerdown = (e) => {
    stop(e);
    const rect = selectionFor(ctx.b.id).primaryRange();
    if (!rect) return;
    fillDrag = { block: ctx.b.id, source: { ...rect }, target: { ...rect }, axis: null, alt: e.altKey };
  };
  el.append(handle);
}
function syncSelectionDOM(ctx) {
  if (!ctx) return;
  const sel = selectionFor(ctx.b.id);
  const hasMulti = sel.ranges.length > 1 || sel.ranges.length === 1 && (sel.ranges[0].top !== sel.ranges[0].bottom || sel.ranges[0].left !== sel.ranges[0].right);
  const primary = sel.primaryRange();
  for (const rowEl of $$(".db-row", ctx.root)) {
    const y = getDrawnIndex(ctx, rowEl.dataset.row);
    for (const el of $$(".db-cell", rowEl)) {
      const x = Number(el.dataset.colIdx);
      const isAct = sel.isActive(y, x);
      el.classList.toggle("focused", isAct);
      el.classList.toggle("in-range", hasMulti && sel.contains(y, x));
      if (primary && !ctx.locked && y === primary.bottom && x === primary.right) attachFillHandle(el, ctx);
      else el.querySelector(".fill-handle")?.remove();
    }
  }
}
function paintRange(ctx) {
  syncSelectionDOM(ctx);
}
function activateCell(el, focus = true, extend = false, addNewRange = false) {
  if (!el) return;
  const block = el.closest(".database")?.dataset.block;
  const p = el.closest(".db-row")?.dataset.row, c = el.dataset.col;
  if (!block || !p || !c) return;
  const ctx = contexts.get(block);
  if (!ctx) return;
  const y = getDrawnIndex(ctx, p), x = Number(el.dataset.colIdx);
  if (y < 0 || x < 0) return;
  const sel = selectionFor(block);
  for (const [id, otherSel] of selections) if (id !== block && otherSel.ranges.length) {
    otherSel.clear();
    syncSelectionDOM(contexts.get(id));
  }
  if (addNewRange) sel.addRange(y, x);
  else if (extend) sel.extendTo(y, x);
  else sel.selectSingle(y, x);
  const prev = S.cell;
  S.cell = { block, p, c };
  if (extend && prev?.block === block) S.cell.anchor = prev.anchor || { p: prev.p, c: prev.c };
  syncSelectionDOM(ctx);
  if (focus) el.focus({ preventScroll: true });
}
function applyFillDrag(drag, altKey) {
  const ctx = contexts.get(drag.block);
  if (!ctx || ctx.locked) return;
  const s = drag.source, t = drag.target;
  const sameRect = s.top === t.top && s.bottom === t.bottom && s.left === t.left && s.right === t.right;
  if (sameRect) return;
  viewChange(ctx, () => {
    if (drag.axis === "vertical") {
      const reverse = t.top < s.top;
      const startRow = reverse ? t.top : s.bottom + 1;
      const endRow = reverse ? s.top - 1 : t.bottom;
      const count = endRow - startRow + 1;
      if (count <= 0) return;
      for (let x = s.left; x <= s.right; x++) {
        const c = ctx.cols[x];
        if (!c || readOnly.includes(c.type) || c.type === "file" || S.team?.columnLocked(ctx, c)) continue;
        const srcVals = [];
        for (let y = s.top; y <= s.bottom; y++) srcVals.push(cell(S.doc, ctx.drawn[y], c));
        const filled = computeFillSeries(srcVals, count, c.type, { reverse, forceStep: altKey });
        for (let i = 0; i < count; i++) {
          const targetRow = ctx.drawn[reverse ? endRow - i : startRow + i];
          if (targetRow && !targetRow.locked) setCell(S.doc, targetRow, c, clone(filled[i]));
        }
      }
    } else if (drag.axis === "horizontal") {
      const reverse = t.left < s.left;
      const startCol = reverse ? t.left : s.right + 1;
      const endCol = reverse ? s.left - 1 : t.right;
      const count = endCol - startCol + 1;
      if (count <= 0) return;
      for (let y = s.top; y <= s.bottom; y++) {
        const rec = ctx.drawn[y];
        if (!rec || rec.locked) continue;
        const srcVals = [];
        for (let x = s.left; x <= s.right; x++) srcVals.push(cell(S.doc, rec, ctx.cols[x]));
        const refCol = ctx.cols[s.left];
        const filled = computeFillSeries(srcVals, count, refCol?.type || "text", { reverse, forceStep: altKey });
        for (let i = 0; i < count; i++) {
          const destCol = ctx.cols[reverse ? endCol - i : startCol + i];
          if (!destCol || readOnly.includes(destCol.type) || destCol.type === "file" || S.team?.columnLocked(ctx, destCol)) continue;
          const raw = filled[i];
          const val = destCol.type === refCol?.type ? clone(raw) : parseCell(S.doc, destCol, raw, { add: !ctx.configLocked, people: S.team?.info?.people || [] });
          setCell(S.doc, rec, destCol, val);
        }
      }
    }
  }, L("\u586B\u5145\u5355\u5143\u683C", "Fill cells"));
  const sel = selectionFor(ctx.b.id);
  sel.ranges = [{ ...t }];
  sel.anchor = { row: t.top, col: t.left };
  sel.active = { row: t.bottom, col: t.right };
  syncSelectionDOM(ctx);
  toast(L("\u5DF2\u586B\u5145\u5E8F\u5217", "Filled series"), L("\u64A4\u9500", "Undo"), () => undo());
}
function stepCell(ctx, p, c, dy, dx, extend = false) {
  const active = contexts.get(ctx.b.id) || ctx;
  const curRow = typeof p === "string" ? getDrawnIndex(active, p) : getDrawnIndex(active, p.id);
  const curCol = typeof c === "string" ? active.cols.findIndex((colItem) => colItem.id === c) : active.cols.indexOf(c);
  let i = curRow + dy, j = curCol + dx;
  if (j >= active.cols.length) {
    i++;
    j = 0;
  }
  if (j < 0) {
    i--;
    j = active.cols.length - 1;
  }
  if (i < 0 || i >= active.drawn.length || j < 0 || j >= active.cols.length) return;
  const targetRow = active.drawn[i], targetCol = active.cols[j];
  const ctrl = controllers.get(active.b.id);
  if (ctrl) ctrl.scrollToCell(targetRow.id, targetCol.id);
  const el = findCell(active.b.id, targetRow.id, targetCol.id);
  if (el) {
    if (!ctrl) el.scrollIntoView({ block: "nearest", inline: "nearest" });
    activateCell(el, true, extend);
  }
}
function pasteGrid(ctx, p, c, text) {
  if (ctx.locked || p.locked) return;
  let data;
  try {
    data = parseDelimited(text, "	");
  } catch (e) {
    fail(e);
    return;
  }
  if (!data.length) return;
  const records = ctx.v.group || ctx.db.subitems ? ctx.drawn : ctx.rows;
  const start = records.indexOf(p), left = ctx.cols.indexOf(c);
  if (start < 0 || left < 0) return;
  let cols = [...ctx.cols];
  const required = Math.max(...data.map((a) => a.length)) + left;
  const area = S.cell?.anchor && S.cell.block === ctx.b.id ? bounds(ctx) : null;
  viewChange(ctx, () => {
    const write = (record, prop, txt) => {
      if (!record || !prop || readOnly.includes(prop.type) || prop.type === "file" || record.locked || S.team?.columnLocked(ctx, prop)) return;
      const v = parseCell(S.doc, prop, txt, { add: !ctx.configLocked, people: S.team?.info?.people || [] });
      if (prop.type === "number" && txt.trim() && v === "") return;
      setCell(S.doc, record, prop, v);
    };
    const selCoords = selectionFor(ctx.b.id).allSelectedCells();
    if (data.length === 1 && data[0].length === 1 && (selCoords.length > 1 || area)) {
      if (selCoords.length > 1) {
        for (const { row: y, col: x } of selCoords) write(ctx.drawn[y], cols[x], data[0][0]);
      } else if (area) {
        for (let y = area[2]; y <= area[3]; y++) for (let x = area[0]; x <= area[1]; x++) write(ctx.drawn[y], cols[x], data[0][0]);
      }
      return;
    }
    while (!ctx.configLocked && cols.length < required) {
      const added = col("text", uniqueName(ctx.db, L("\u6587\u672C", "Text")));
      ctx.db.columns.push(added);
      cols.push(added);
    }
    const seed = seedForView(S.doc, ctx.db, filteredView(ctx));
    data.forEach((lineItems, i) => {
      const record = records[start + i] || row(S.doc, ctx.db, "", clone(seed));
      lineItems.forEach((value, j) => write(record, cols[left + j], value));
    });
  }, L("\u7C98\u8D34\u8868\u683C", "Paste cells"));
  toast(L("\u5DF2\u7C98\u8D34 ", "Pasted ") + data.length + L(" \u884C", " rows"), L("\u64A4\u9500", "Undo"), () => undo());
}
function clearCells(ctx) {
  if (!S.cell || ctx.locked) return;
  const sel = selectionFor(ctx.b.id);
  const coords = sel.ranges.length ? sel.allSelectedCells() : [];
  if (!coords.length) {
    const [left, right, top, bottom] = bounds(ctx);
    if (left < 0 || top < 0) return;
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) coords.push({ row: y, col: x });
  }
  viewChange(ctx, () => {
    for (const { row: y, col: x } of coords) {
      const p = ctx.drawn[y], c = ctx.cols[x];
      if (!p || p.locked || !c || readOnly.includes(c.type) || S.team?.columnLocked(ctx, c)) continue;
      setCell(S.doc, p, c, ["person", "relation", "multi", "file"].includes(c.type) ? [] : c.type === "check" ? false : "");
    }
  }, L("\u6E05\u7A7A\u5355\u5143\u683C", "Clear cells"));
}
function keydown(e, ctx, p, c, el) {
  if (e.isComposing || e.target !== el) return;
  const arrows = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
  if (arrows[e.key]) {
    stop(e);
    stepCell(ctx, p, c, arrows[e.key][0], arrows[e.key][1], e.shiftKey);
    return;
  }
  if (e.key === "Tab") {
    stop(e);
    stepCell(ctx, p, c, 0, e.shiftKey ? -1 : 1);
    return;
  }
  if (e.key === "Home" && (e.metaKey || e.ctrlKey)) {
    stop(e);
    const first = ctx.drawn[0], col0 = ctx.cols[0];
    if (first && col0) {
      controllers.get(ctx.b.id)?.scrollToCell(first.id, col0.id);
      activateCell(findCell(ctx.b.id, first.id, col0.id), true, e.shiftKey);
    }
    return;
  }
  if (e.key === "End" && (e.metaKey || e.ctrlKey)) {
    stop(e);
    const last = ctx.drawn[ctx.drawn.length - 1], colLast = ctx.cols[ctx.cols.length - 1];
    if (last && colLast) {
      controllers.get(ctx.b.id)?.scrollToCell(last.id, colLast.id);
      activateCell(findCell(ctx.b.id, last.id, colLast.id), true, e.shiftKey);
    }
    return;
  }
  if (e.key === "PageDown" || e.key === "PageUp") {
    stop(e);
    const step = e.key === "PageDown" ? 15 : -15;
    const idx = clamp(getDrawnIndex(ctx, p.id) + step, 0, Math.max(0, ctx.drawn.length - 1));
    const target = ctx.drawn[idx];
    if (target) {
      controllers.get(ctx.b.id)?.scrollToCell(target.id, c.id);
      activateCell(findCell(ctx.b.id, target.id, c.id), true, e.shiftKey);
    }
    return;
  }
  if (e.key.toLowerCase() === "a" && (e.metaKey || e.ctrlKey) && !e.altKey && ctx.drawn.length && ctx.cols.length) {
    stop(e);
    selectionFor(ctx.b.id).selectAll(ctx.drawn.length, ctx.cols.length);
    S.cell = { block: ctx.b.id, p: p.id, c: c.id, anchor: { p: ctx.drawn[0].id, c: ctx.cols[0].id } };
    syncSelectionDOM(ctx);
    return;
  }
  if (e.key === "Escape") {
    stop(e);
    S.cell = null;
    selectionFor(ctx.b.id).clear();
    el.blur();
    syncSelectionDOM(ctx);
    return;
  }
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
    stop(e);
    ctx.open(p);
    return;
  }
  if (e.key === " " && e.shiftKey) {
    stop(e);
    selectRow(ctx, p, !selected(ctx).has(p.id));
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey || ctx.locked || p.locked) return;
  if (["Backspace", "Delete"].includes(e.key)) {
    stop(e);
    clearCells(ctx);
    return;
  }
  if (["Enter", "F2", " "].includes(e.key)) {
    stop(e);
    editCell(ctx, p, c, el, { select: e.key === "Enter" });
    return;
  }
  if (e.key.length === 1 && c.type !== "check") {
    stop(e);
    editCell(ctx, p, c, el, { initial: e.key });
  }
}
function positionColumnElement(el, metrics, x) {
  const isFrozen = x < metrics.frozenCount;
  el.style.width = metrics.widths[x] + "px";
  el.style.left = metrics.lefts[x] + "px";
  el.classList.toggle("frozen", isFrozen);
  el.classList.toggle("freeze-last", isFrozen && x === metrics.frozenCount - 1);
}
function fillCellNode(el, ctx, p, c, x, tree, metrics, drawnIdx) {
  const { v } = ctx;
  const wrap = v.wrap[c.id] ?? v.wrapAll;
  const fixed = ctx.locked || p.locked || readOnly.includes(c.type) || !!S.team?.columnLocked(ctx, c);
  const focused = S.cell?.block === ctx.b.id && S.cell.p === p.id && S.cell.c === c.id;
  const inRange = isCellInRange(ctx, drawnIdx, x);
  el.className = "db-cell db-vcell type-" + c.type + (wrap ? " wrap" : "") + (fixed ? " readonly" : "") + (focused ? " focused" : "") + (inRange ? " in-range" : "");
  el.setAttribute("aria-readonly", String(fixed));
  el.dataset.col = c.id;
  el.dataset.colIdx = String(x);
  const rawVal = cell(S.doc, p, c);
  const ariaVal = c.type === "person" ? (rawVal || []).map((id) => globalThis.boundlessName?.(id) || id).join(", ") : c.type === "relation" ? (rawVal || []).map((id) => S.doc.pages[id]?.title || "").join(", ") : rawVal == null ? "" : Array.isArray(rawVal) ? rawVal.join(", ") : typeof rawVal === "object" ? rawVal.start ? [rawVal.start, rawVal.end].filter(Boolean).join(" \u2192 ") : rawVal.name || "" : String(rawVal);
  el.setAttribute("aria-label", c.name + " " + ariaVal);
  positionColumnElement(el, metrics, x);
  el.replaceChildren();
  append(el, cellContent(ctx, p, c, { hasVal: true, val: rawVal }));
  if (c.type === "title" && tree) {
    const control = tree.count ? ib(
      tree.closed ? "right" : "down",
      (tree.closed ? L("\u5C55\u5F00\u5B50\u9879\u76EE", "Expand sub-items") : L("\u6536\u8D77\u5B50\u9879\u76EE", "Collapse sub-items")) + " \xB7 " + tree.count,
      () => {
        const key = foldedKey(ctx, p);
        if (tree.closed) S.collapsed.delete(key);
        else S.collapsed.add(key);
        S.render("db:" + ctx.db.id);
      },
      "sub-toggle tiny",
      15
    ) : !ctx.configLocked && !p.locked ? ib("plus", L("\u6DFB\u52A0\u5B50\u9879\u76EE", "Add sub-item"), () => ctx.add({ parent: p, inline: true }), "sub-toggle sub-leaf tiny", 14) : span("sub-toggle");
    if (tree.count) control.setAttribute("aria-expanded", String(!tree.closed));
    control.style.marginLeft = Math.min(tree.depth * 19, Math.max(0, metrics.widths[x] - 114)) + "px";
    el.prepend(control);
    if (tree.closed) el.append(span("meta", tree.count));
  }
  if (isFillHandleCell(ctx, drawnIdx, x)) attachFillHandle(el, ctx);
}
function makeCellNode(ctx, p, c, x, tree, metrics, drawnIdx) {
  const el = h("div", { tabindex: 0, role: "gridcell" });
  fillCellNode(el, ctx, p, c, x, tree, metrics, drawnIdx);
  el.onclick = (e) => {
    if (ignoreNextClick) {
      stop(e);
      return;
    }
    if (e.target.closest("button,input,a,.fill-handle")) return;
    const live = contexts.get(ctx.b.id) || ctx;
    const curRow = S.doc.pages[el.closest(".db-row")?.dataset.row] || p;
    const curCol = column(live.db, el.dataset.col) || c;
    if (curCol.type === "title" && matchMedia("(max-width:680px), (pointer:coarse)").matches && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (selected(live).size) live.select(curRow);
      else live.open(curRow);
      return;
    }
    if (e.shiftKey) {
      stop(e);
      activateCell(el, true, true);
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      stop(e);
      activateCell(el, true, false, true);
      return;
    }
    const wasFocused = el.classList.contains("focused");
    activateCell(el);
    if (live.locked || curRow.locked) {
      if (curCol.type === "title") live.open(curRow);
      return;
    }
    if (curCol.type === "title" && e.target.closest(".row-name") && curRow.title && !e.altKey) {
      live.open(curRow);
      return;
    }
    if (wasFocused || tagTypes.includes(curCol.type) || ["date", "check", "relation", "file", "person"].includes(curCol.type)) {
      editCell(live, curRow, curCol, el);
    }
  };
  el.ondblclick = (e) => {
    if (e.target.closest("button,input,a,.fill-handle")) return;
    const live = contexts.get(ctx.b.id) || ctx;
    const curRow = S.doc.pages[el.closest(".db-row")?.dataset.row] || p;
    const curCol = column(live.db, el.dataset.col) || c;
    if (live.locked || curRow.locked) return;
    activateCell(el);
    editCell(live, curRow, curCol, el);
  };
  el.addEventListener("compositionstart", () => {
    const live = contexts.get(ctx.b.id) || ctx;
    const curRow = S.doc.pages[el.closest(".db-row")?.dataset.row] || p;
    const curCol = column(live.db, el.dataset.col) || c;
    if (live.locked || curRow.locked || readOnly.includes(curCol.type) || curCol.type === "check") return;
    editCell(live, curRow, curCol, el, { initial: "" });
  });
  el.onfocus = (e) => {
    const live = contexts.get(ctx.b.id) || ctx;
    if (e.target === el && !e.relatedTarget?.closest?.("#pop") && !el.classList.contains("focused") && !live.shiftSelecting) activateCell(el, false);
  };
  el.onpointerdown = (e) => {
    if (e.shiftKey) e.preventDefault();
    if (e.pointerType === "mouse" && e.button === 0 && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.target.closest("input,button,a")) {
      rangeDrag = { el, block: ctx.b.id, x: e.clientX, y: e.clientY, moved: false };
    }
  };
  el.onkeydown = (e) => {
    const live = contexts.get(ctx.b.id) || ctx;
    const curRow = S.doc.pages[el.closest(".db-row")?.dataset.row] || p;
    const curCol = column(live.db, el.dataset.col) || c;
    keydown(e, live, curRow, curCol, el);
  };
  el.oncontextmenu = (e) => {
    if (e.target.closest("a")) return;
    const live = contexts.get(ctx.b.id) || ctx;
    const curRow = S.doc.pages[el.closest(".db-row")?.dataset.row] || p;
    const curCol = column(live.db, el.dataset.col) || c;
    const fixed = live.locked || curRow.locked || readOnly.includes(curCol.type) || !!S.team?.columnLocked(live, curCol);
    stop(e);
    activateCell(el);
    const r = pos(el);
    pop(e, [
      curCol.type === "title" ? item("panelRight", L("\u6253\u5F00\u9875\u9762", "Open page"), () => live.open(curRow)) : null,
      !live.locked ? item("checkSquare", selected(live).has(curRow.id) ? L("\u53D6\u6D88\u9009\u62E9\u6B64\u884C", "Deselect row") : L("\u9009\u62E9\u8BB0\u5F55", "Select row"), () => live.select(curRow)) : null,
      !fixed ? item("pen", L("\u7F16\u8F91", "Edit"), () => editCell(live, curRow, curCol, r)) : null,
      item("duplicate", L("\u590D\u5236\u5355\u5143\u683C", "Copy value"), () => copyText(display(S.doc, curRow, curCol)), "\u2318 C"),
      !fixed ? item("x", L("\u6E05\u7A7A", "Clear"), () => clearCells(live)) : null,
      line(),
      item("more", L("\u884C\u64CD\u4F5C", "Row actions"), () => rowMenu(live, curRow, r), icon("right", 14))
    ], { width: 192 });
  };
  el.onpaste = (e) => {
    const live = contexts.get(ctx.b.id) || ctx;
    if (live.locked) return;
    const curRow = S.doc.pages[el.closest(".db-row")?.dataset.row] || p;
    const curCol = column(live.db, el.dataset.col) || c;
    const fixed = live.locked || curRow.locked || readOnly.includes(curCol.type) || !!S.team?.columnLocked(live, curCol);
    stop(e);
    if (curCol.type === "file" && e.clipboardData.files.length) {
      if (fixed) return;
      sendFiles([...e.clipboardData.files], (files) => viewChange(live, () => setCell(S.doc, curRow, curCol, [...cell(S.doc, curRow, curCol), ...files])));
    } else pasteGrid(live, curRow, curCol, e.clipboardData.getData("text/plain"));
  };
  if (c.type === "file") fileDrop(el, ctx, p, c);
  return el;
}
function dragRow(ctx, p, grip, el) {
  const liveRow = () => el?.dataset?.row ? S.doc.pages[el.dataset.row] || p : p;
  grip.draggable = true;
  if (el && !p.locked) touchMove(grip, el, "row", () => {
    const cur = liveRow();
    if (cur && !cur.locked) S.drag = { type: "dbrow", db: ctx.db.id, row: cur.id };
  }, () => S.drag = null, el.matches(".record-list") ? ".record-list" : ".db-row", (t) => rowMenu(contexts.get(ctx.b.id) || ctx, liveRow(), t));
  grip.ondragstart = (e) => {
    const cur = liveRow();
    if (!cur || cur.locked) {
      e.preventDefault();
      return;
    }
    e.stopPropagation();
    S.drag = { type: "dbrow", db: ctx.db.id, row: cur.id };
    e.dataTransfer.setData("text/plain", title(cur));
    e.dataTransfer.effectAllowed = "move";
    if (el) e.dataTransfer.setDragImage(el, 10, 10);
  };
  grip.ondragend = () => {
    S.drag = null;
    $$(".drop-before,.drop-after", ctx.root).forEach((x) => x.classList.remove("drop-before", "drop-after"));
  };
}
function rowTools(ctx, p, el, groupKey) {
  const live = () => contexts.get(ctx.b.id) || ctx;
  const record = () => S.doc.pages[el.dataset.row];
  const add = ib("plus", L("\u5728\u4E0B\u65B9\u63D2\u5165", "Insert below"), () => {
    const current = live(), after = record();
    if (after) current.add({ after, inline: true, group: current.v.group ? groupKey() : void 0 });
  }, "row-insert tiny", 16);
  const grip = ib("grip", L("\u62D6\u52A8\u6392\u5E8F\uFF0C\u70B9\u51FB\u6253\u5F00\u83DC\u5355", "Drag to reorder, click for options"), (e, t) => rowMenu(live(), record(), t), "row-grip tiny", 16);
  const check = checkbox(selected(ctx).has(p.id), (yes, e) => selectRow(live(), record(), yes, e.shiftKey || live().shiftSelecting), L("\u9009\u62E9\u8BB0\u5F55", "Select row"));
  check.addEventListener("click", (e) => live().shiftSelecting = e.shiftKey);
  dragRow(ctx, p, grip, el);
  const accepts = () => S.drag?.type === "dbrow" && S.drag.db === ctx.db.id && !live().locked;
  const below = (e) => {
    const r = pos(el);
    return e.clientY >= r.top + r.height / 2;
  };
  el.ondragover = (e) => {
    if (!accepts()) return;
    stop(e);
    markEdge(el, S.drag.row === el.dataset.row ? null : below(e) ? "after" : "before");
  };
  el.ondragleave = (e) => {
    if (!el.contains(e.relatedTarget)) markEdge(el);
  };
  el.ondrop = (e) => {
    if (!accepts()) return;
    stop(e);
    const current = live(), source = S.doc.pages[S.drag.row], target = record();
    const after = el.classList.contains("drop-after") || !el.classList.contains("drop-before") && below(e);
    S.drag = null;
    markEdge(el);
    if (!source || source.locked || !target || source === target) return;
    if (e.altKey && !current.configLocked && !target.locked) {
      viewChange(current, () => {
        if (!setRecordParent(S.doc, source, target)) throw Error(L("\u4E0D\u80FD\u79FB\u5165\u81EA\u5DF1\u7684\u5B50\u9879\u76EE", "Cannot move into a descendant"));
        S.collapsed.delete(foldedKey(current, target));
      });
      return;
    }
    const group = column(current.db, current.v.group), key = groupKey();
    const regroup = group && key != null && !groupBy(S.doc, [source], group).some(([k]) => k === key);
    if (regroup && (readOnly.includes(group.type) || group.type === "title" || S.team?.columnLocked(current, group))) return;
    const sorted = filteredView(current).sorts.length > 0;
    if (sorted && !regroup) return toast(L("\u8BF7\u5148\u79FB\u9664\u6392\u5E8F\uFF0C\u518D\u624B\u52A8\u8C03\u6574\u884C\u987A\u5E8F\u3002", "Remove sorts before manually reordering."));
    viewChange(current, () => {
      if (!sorted) {
        moveTo(current.db.order, source.id, target.id, after);
        invalidateDB(current.db);
      }
      if (regroup) moveGroup(current, source, key);
    });
  };
  return div("row-tools", add, grip, h("label", "row-selector", check));
}
function moveGroup(ctx, p, key) {
  const c = column(ctx.db, ctx.v.group);
  if (!c || readOnly.includes(c.type) || c.type === "title" || p.locked || S.team?.columnLocked(ctx, c)) return;
  const val = c.type === "person" ? key ? [String(key)] : [] : parseCell(S.doc, c, key);
  setCell(S.doc, p, c, val);
}
function columnAffectsView(ctx, colId) {
  const v = filteredView(ctx);
  const depCols = getFormulaGraph(ctx.db).getAffectedColumns(colId);
  const affected = /* @__PURE__ */ new Set([colId, ...depCols]);
  if (v.group && affected.has(v.group)) return true;
  if (v.subGroup && affected.has(v.subGroup)) return true;
  if ((v.sorts || []).some((s) => affected.has(s.col))) return true;
  if ((v.colors || []).some((r) => affected.has(r.col))) return true;
  const hasFilter = (rules) => (rules || []).some((f) => f.filters ? hasFilter(f.filters) : affected.has(f.col));
  if (hasFilter(v.filters)) return true;
  if (S.query[ctx.b.id]?.trim()) return true;
  return false;
}
class VirtualTableController {
  ctx;
  virtualizer;
  flatItems;
  rowIdToFlat;
  heightCache;
  pendingMeasurements;
  observedContents;
  wrapColumns;
  mounted;
  rowPool;
  headCells;
  scrollFrame;
  measureFrame;
  summaryToken;
  summaryFrames;
  lastAnchorIndex;
  lastColKey;
  metrics;
  baseHeight = 36;
  heightSignature = "";
  destroyed;
  resizeObs;
  viewportObs;
  vscroll;
  grid;
  head;
  body;
  footer;
  emptyHint;
  onScrollBound;
  onWindowResizeBound;
  constructor(ctx) {
    this.ctx = ctx;
    this.virtualizer = new AdaptiveVirtualizer(5, 14);
    this.flatItems = [];
    this.rowIdToFlat = /* @__PURE__ */ new Map();
    this.heightCache = /* @__PURE__ */ new Map();
    this.pendingMeasurements = /* @__PURE__ */ new Map();
    this.observedContents = /* @__PURE__ */ new Map();
    this.wrapColumns = [];
    this.mounted = /* @__PURE__ */ new Map();
    this.rowPool = [];
    this.headCells = /* @__PURE__ */ new Map();
    this.scrollFrame = 0;
    this.measureFrame = 0;
    this.summaryToken = 0;
    this.summaryFrames = /* @__PURE__ */ new Set();
    this.lastAnchorIndex = 0;
    this.lastColKey = "";
    this.metrics = null;
    this.destroyed = false;
    this.resizeObs = typeof ResizeObserver === "function" ? new ResizeObserver((entries) => this.onResize(entries)) : null;
    this.vscroll = div("db-vscroll");
    this.grid = h("div", { class: "db-grid db-vgrid", role: "grid" });
    this.head = h("div", { class: "db-head db-vhead", role: "row" });
    this.body = div("db-vbody");
    this.emptyHint = div("db-empty-hint", L("\u6CA1\u6709\u7B26\u5408\u5F53\u524D\u7B5B\u9009\u6216\u641C\u7D22\u6761\u4EF6\u7684\u8BB0\u5F55", "No pages match the current filters or search"));
    this.emptyHint.hidden = true;
    this.grid.append(this.head, this.body, this.emptyHint);
    this.vscroll.append(this.grid);
    this.onScrollBound = () => {
      const mem = scrollMemory.get(this.ctx.b.id) || { top: 0, left: 0 };
      mem.top = this.vscroll.scrollTop;
      mem.left = this.vscroll.scrollLeft;
      scrollMemory.set(this.ctx.b.id, mem);
      if (!this.scrollFrame) {
        this.scrollFrame = requestAnimationFrame(() => {
          this.scrollFrame = 0;
          if (!this.destroyed) this.renderWindow();
        });
      }
    };
    this.vscroll.addEventListener("scroll", this.onScrollBound, { passive: true });
    this.onWindowResizeBound = () => {
      if (this.destroyed) return;
      const prevGutter = this.metrics?.gutterWidth ?? -1;
      const prevFrozen = this.metrics?.frozenCount ?? -1;
      const prevBase = this.baseHeight;
      this.computeMetrics();
      if (prevGutter !== this.metrics.gutterWidth || prevFrozen !== this.metrics.frozenCount || prevBase !== this.baseHeight) {
        this.updateData(this.ctx, false);
        return;
      }
      this.head.style.width = this.metrics.totalWidth + "px";
      this.body.style.width = this.metrics.totalWidth + "px";
      this.updateLayoutClasses();
      this.renderWindow();
      if (this.wrapColumns.length) this.measureWrappedRows(this.mounted);
    };
    window.addEventListener("resize", this.onWindowResizeBound, { passive: true });
    window.addEventListener("orientationchange", this.onWindowResizeBound, { passive: true });
    window.visualViewport?.addEventListener("resize", this.onWindowResizeBound, { passive: true });
    this.viewportObs = typeof ResizeObserver === "function" ? new ResizeObserver(this.onWindowResizeBound) : null;
    this.viewportObs?.observe(this.vscroll);
    this.updateData(ctx, true);
  }
  destroy() {
    this.destroyed = true;
    if (this.scrollFrame) cancelAnimationFrame(this.scrollFrame);
    if (this.measureFrame) cancelAnimationFrame(this.measureFrame);
    this.summaryToken++;
    for (const fid of this.summaryFrames) cancelAnimationFrame(fid);
    this.summaryFrames.clear();
    this.vscroll.removeEventListener("scroll", this.onScrollBound);
    window.removeEventListener("resize", this.onWindowResizeBound);
    window.removeEventListener("orientationchange", this.onWindowResizeBound);
    window.visualViewport?.removeEventListener("resize", this.onWindowResizeBound);
    this.resizeObs?.disconnect();
    this.viewportObs?.disconnect();
    this.pendingMeasurements.clear();
    this.observedContents.clear();
    this.heightCache.clear();
    this.mounted.clear();
    this.rowPool.length = 0;
    this.headCells.clear();
  }
  computeMetrics() {
    const ctx = this.ctx;
    const widths = ctx.cols.map((c) => width(ctx, c));
    const gutter = gutterWidthFor(ctx);
    const available = this.vscroll.clientWidth;
    if ((ctx.p.database || ctx.expanded) && available >= 560 && !Object.keys(ctx.v.widths).length) {
      const total = widths.reduce((sum, w) => sum + w, 0);
      const remaining = available - gutter - 64;
      if (total > remaining && remaining >= total * 0.76) {
        const factor = remaining / total;
        widths.forEach((w, i) => {
          widths[i] = Math.max(Math.min(86, w), Math.floor(w * factor));
        });
      }
    }
    this.metrics = computeColumnMetrics(widths, frozenCountFor(ctx), gutter, 64);
    this.baseHeight = baseRowHeight(ctx);
    const styleKey = JSON.stringify([this.baseHeight, !!ctx.v.compact, window.innerWidth, available, ctx.v.showPageIcon !== false]);
    this.wrapColumns = [];
    for (let x = 0; x < ctx.cols.length; x++) {
      const c = ctx.cols[x];
      if (ctx.v.wrap[c.id] ?? ctx.v.wrapAll) {
        this.wrapColumns.push({ c, x, signature: JSON.stringify([styleKey, c.id, c.type, this.metrics.widths[x]]) });
      }
    }
    this.heightSignature = JSON.stringify(this.wrapColumns.map((w) => w.signature));
    if (!this.wrapColumns.length) this.heightCache.clear();
  }
  wrappedHeightRecord(item2) {
    const previous = this.heightCache.get(item2.key), cells = /* @__PURE__ */ new Map();
    let height = this.baseHeight;
    for (const { c, x, signature: colSignature } of this.wrapColumns) {
      const signature = c.type === "title" ? colSignature + "|" + JSON.stringify([item2.tree?.depth, item2.tree?.count, item2.tree?.closed]) : colSignature;
      const text = display(S.doc, item2.p, c);
      let cached = previous?.cells.get(c.id);
      if (!cached || cached.signature !== signature || cached.text !== text) {
        const charsPerLine = Math.max(6, Math.floor((Math.max(60, this.metrics.widths[x]) - 18) / 11));
        let lines = 0;
        for (const part of text.split(/\r\n?|\n/)) lines += Math.max(1, Math.ceil(part.length / charsPerLine));
        cached = { signature, text, height: Math.max(this.baseHeight, Math.min(12, lines) * 20 + (this.ctx.v.compact ? 8 : 16)) };
      }
      cells.set(c.id, cached);
      height = Math.max(height, cached.height);
    }
    const record = { signature: this.heightSignature, cells, height };
    this.heightCache.set(item2.key, record);
    return record;
  }
  buildFlatItems() {
    const ctx = this.ctx, { db, v } = ctx;
    const prop = column(db, v.group);
    const subProp = prop && v.subGroup && v.subGroup !== v.group ? column(db, v.subGroup) : null;
    const buckets = subProp ? groupByNested(S.doc, ctx.rows, prop, subProp, v.hideEmpty === false) : groupBy(S.doc, ctx.rows, prop, v.hideEmpty === false).map(([key, rows]) => ({ key, rows, subGroups: void 0 }));
    if (!buckets.length) buckets.push({ key: "", rows: [], subGroups: void 0 });
    this.footer?.el.remove();
    this.footer = null;
    const items = [];
    const drawn = [];
    const drawnIndex = /* @__PURE__ */ new Map();
    const rowIdToFlat = /* @__PURE__ */ new Map();
    const nested = db.subitems && (!v.subitems || v.subitems === "nested");
    const hasSummary = ctx.cols.some((c) => v.calc?.[c.id]);
    let rowCounter = 0;
    const pushRowList = (list, groupKey, subKey) => {
      const visible = nested ? recordTree(list, (p) => S.collapsed.has(foldedKey(ctx, p))) : list;
      for (let i = 0; i < visible.length; i++) {
        const entry = visible[i];
        const p = nested ? entry.p : entry;
        const dIdx = drawn.length;
        drawn.push(p);
        drawnIndex.set(p.id, dIdx);
        const flatIdx = items.length;
        rowIdToFlat.set(p.id, flatIdx);
        items.push({ kind: "row", key: "r:" + p.id + ":" + groupKey + (subKey !== void 0 ? ":" + subKey : ""), p, rowNo: rowCounter++, drawnIdx: dIdx, groupKey, subKey, tree: nested ? entry : null });
      }
    };
    for (const { key, rows, subGroups } of buckets) {
      const closed = prop && S.collapsed.has(v.id + ":" + key);
      if (prop) {
        items.push({ kind: "group", key: "g:" + key, groupKey: key, prop, count: rows.length, closed });
        if (closed) continue;
      }
      if (subProp && subGroups) {
        for (const sg of subGroups) {
          const subUid = "sub:" + v.id + ":" + key + ":" + sg.key;
          const subClosed = S.collapsed.has(subUid);
          items.push({ kind: "subgroup", key: "sg:" + key + ":" + sg.key, groupKey: key, subKey: sg.key, subUid, prop: subProp, count: sg.rows.length, closed: subClosed });
          if (!subClosed) pushRowList(sg.rows, key, sg.key);
        }
      } else {
        pushRowList(rows, key);
      }
      if (!ctx.locked) {
        items.push({ kind: "add", key: "a:" + key, groupKey: key, prop });
      }
      if (hasSummary || !prop && !ctx.configLocked) {
        const item2 = { kind: "summary", key: "s:" + key, groupKey: key, rows };
        if (prop) {
          if (hasSummary) items.push(item2);
        } else {
          const el = div("db-vsummary db-vfooter" + (hasSummary ? " has-calc" : " hover-calc"));
          el.setAttribute("role", "row");
          this.footer = { el, item: item2, colMap: /* @__PURE__ */ new Map(), hasCalc: hasSummary };
          if (this.metrics.gutterWidth) {
            const gutter = div("db-v-gutter frozen");
            gutter.style.width = this.metrics.gutterWidth + "px";
            el.append(gutter);
          }
          this.grid.append(el);
        }
      }
    }
    ctx.drawn = drawn;
    ctx.drawnIndex = drawnIndex;
    this.flatItems = items;
    this.rowIdToFlat = rowIdToFlat;
    selectionFor(ctx.b.id).clampToBounds(drawn.length, ctx.cols.length);
    if (S.cell?.block === ctx.b.id && !drawnIndex.has(S.cell.p)) S.cell = null;
    const baseH = baseRowHeight(ctx);
    const heights = new Int32Array(items.length);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.kind === "group") {
        heights[i] = 44;
        continue;
      }
      if (it.kind === "subgroup") {
        heights[i] = 36;
        continue;
      }
      if (it.kind === "add") {
        heights[i] = 35;
        continue;
      }
      if (it.kind === "summary") {
        heights[i] = 34;
        continue;
      }
      heights[i] = this.wrapColumns.length ? this.wrappedHeightRecord(it).height : baseH;
    }
    this.virtualizer.resetHeights(heights);
  }
  updateLayoutClasses() {
    const ctx = this.ctx, { v, db } = ctx;
    this.grid.className = "db-grid db-vgrid" + (v.lines === false ? " borderless" : "") + (v.compact ? " compact-rows" : "");
    this.grid.style.setProperty("--db-add-inset", this.metrics.gutterWidth + "px");
    this.grid.setAttribute("aria-label", db.title || title(ctx.p));
    const fullPage = !!(ctx.p.database || ctx.expanded);
    const inlineVirtual = !fullPage && (this.flatItems.length > 40 || ctx.cols.length > 12);
    this.vscroll.classList.toggle("full-vscroll", fullPage);
    this.vscroll.classList.toggle("inline-vscroll", inlineVirtual);
    this.vscroll.classList.toggle("natural-vscroll", !fullPage && !inlineVirtual);
  }
  updateData(ctx, restoreScroll = false) {
    const canAnimate = !restoreScroll && moving() && this.mounted.size > 0 && this.mounted.size <= 120;
    const beforePos = canAnimate ? /* @__PURE__ */ new Map() : null;
    const prevFlatLen = this.flatItems.length;
    if (beforePos) {
      const scrollTop = this.vscroll.scrollTop;
      const mapping = this.virtualizer.computeWindow(scrollTop, this.getViewportSize().vh, performance.now()).mapping;
      for (const [idx, entry] of this.mounted) {
        if (entry.item.kind === "row" || entry.item.kind === "group") {
          const y = Math.round(toVisualTop(this.virtualizer.tree.offsetOf(idx), scrollTop, mapping));
          beforePos.set(entry.itemKey, y);
        }
      }
    }
    this.ctx = ctx;
    this.computeMetrics();
    this.buildFlatItems();
    this.updateLayoutClasses();
    this.emptyHint.hidden = !(ctx.rows.length === 0 && (filteredView(ctx).filters.length || S.query[ctx.b.id]));
    this.summaryToken++;
    for (const fid of this.summaryFrames) cancelAnimationFrame(fid);
    this.summaryFrames.clear();
    for (const [idx, entry] of this.mounted) {
      this.unobserveRow(entry);
      entry.el.remove();
    }
    this.mounted.clear();
    this.rowPool.length = 0;
    this.head.replaceChildren();
    this.headCells.clear();
    this.lastColKey = "";
    this.head.style.width = this.metrics.totalWidth + "px";
    this.body.style.width = this.metrics.totalWidth + "px";
    if (restoreScroll) {
      const mem = scrollMemory.get(ctx.b.id);
      if (mem) {
        this.vscroll.scrollTop = mem.top;
        this.vscroll.scrollLeft = mem.left;
      }
    }
    this.renderWindow();
    if (beforePos && beforePos.size) {
      const vh = this.getViewportSize().vh;
      const scrollTop = this.vscroll.scrollTop;
      const mapping = this.virtualizer.computeWindow(scrollTop, vh, performance.now()).mapping;
      let animated = 0, openedDown = false;
      const structuralChange = this.flatItems.length !== prevFlatLen;
      const fresh = [];
      for (const [idx, entry] of this.mounted) {
        if (animated >= 36) break;
        if (entry.item.kind !== "row" && entry.item.kind !== "group" && entry.item.kind !== "add") continue;
        const newY = Math.round(toVisualTop(this.virtualizer.tree.offsetOf(idx), scrollTop, mapping));
        const oldY = beforePos.get(entry.itemKey);
        if (oldY !== void 0) {
          const dy = oldY - newY;
          if (dy < -8) openedDown = true;
          if (Math.abs(dy) >= 2 && Math.abs(dy) <= vh * 1.15) {
            entry.el.getAnimations?.().forEach((a) => a.cancel());
            animateUI(entry.el, [{ transform: "translate3d(0," + oldY + "px,0)" }, { transform: "translate3d(0," + newY + "px,0)" }], 225);
            animated++;
          }
        } else if (structuralChange && fresh.length < 24) {
          fresh.push({ entry, newY });
        }
      }
      fresh.forEach(({ entry, newY }, i) => {
        entry.el.getAnimations?.().forEach((a) => a.cancel());
        if (openedDown) {
          const stagger = Math.min(i, 5) * 15;
          animateUI(entry.el, [
            { opacity: 0, transform: "translate3d(0," + (newY - 6) + "px,0)" },
            { opacity: 0, offset: 0.3, transform: "translate3d(0," + (newY - 4) + "px,0)" },
            { opacity: 1, transform: "translate3d(0," + newY + "px,0)" }
          ], 220 + stagger);
        } else {
          animateUI(entry.el, [{ opacity: 0.45, transform: "translate3d(0," + (newY + 5) + "px,0)" }, { opacity: 1, transform: "translate3d(0," + newY + "px,0)" }], 175);
        }
      });
    }
  }
  getViewportSize() {
    const fullPage = !!(this.ctx.p.database || this.ctx.expanded);
    const height = this.vscroll.clientHeight || (fullPage ? Math.max(480, (window.innerHeight || 900) - 160) : Math.min(680, Math.max(320, this.virtualizer.tree.total + 36)));
    const vh = Math.max(1, height - 36 - (this.footer?.hasCalc ? 34 : 0));
    const vw = this.vscroll.clientWidth || this.ctx.root?.clientWidth || window.innerWidth || 1200;
    return { vh, vw };
  }
  getPinnedIndices() {
    const pinnedRows = [], pinnedCols = [];
    if (editingCell && editingCell.block === this.ctx.b.id) {
      const rIdx = this.rowIdToFlat.get(editingCell.rowId);
      const cIdx = this.ctx.cols.findIndex((c) => c.id === editingCell.colId);
      if (rIdx !== void 0) pinnedRows.push(rIdx);
      if (cIdx >= 0) pinnedCols.push(cIdx);
    }
    if (S.cell && S.cell.block === this.ctx.b.id) {
      const rIdx = this.rowIdToFlat.get(S.cell.p);
      const cIdx = this.ctx.cols.findIndex((c) => c.id === S.cell.c);
      if (rIdx !== void 0) pinnedRows.push(rIdx);
      if (cIdx >= 0) pinnedCols.push(cIdx);
    }
    return { pinnedRows, pinnedCols };
  }
  renderHeader(visibleCols2) {
    const ctx = this.ctx, { v, cols, rows } = ctx, metrics = this.metrics;
    const colKey = visibleCols2.mountedIndices.join(",") + "|" + metrics.frozenCount + "|" + metrics.gutterWidth + "|" + ctx.locked + "|" + ctx.configLocked + "|" + JSON.stringify(filteredView(ctx).sorts);
    if (colKey === this.lastColKey) {
      for (const [x, el] of this.headCells) positionColumnElement(el, metrics, x);
      const tail2 = $(".db-tail", this.head);
      if (tail2) tail2.style.left = metrics.totalWidth - metrics.tailWidth + "px";
      return;
    }
    this.lastColKey = colKey;
    this.head.replaceChildren();
    this.headCells.clear();
    if (!ctx.locked || v.rowNumbers) {
      const gutter = div("db-v-gutter frozen");
      gutter.style.width = metrics.gutterWidth + "px";
      if (!ctx.locked) {
        const picked = selected(ctx).size;
        const boxes = checkbox(picked === rows.length && rows.length > 0, (yes) => {
          S.rows.set(ctx.b.id, new Set(yes ? ctx.rows.map((x) => x.id) : []));
          updateSelected(ctx);
        }, L("\u9009\u62E9\u6240\u6709\u884C", "Select all rows"));
        if (picked > 0 && picked < rows.length) boxes.indeterminate = true;
        gutter.append(span("row-tools check-all", boxes));
      }
      if (v.rowNumbers) gutter.append(span("row-no", "#"));
      this.head.append(gutter);
    }
    for (const x of visibleCols2.mountedIndices) {
      const c = cols[x];
      const el = h("div", { class: "head-cell db-vcell", "data-col": c.id, "data-col-idx": String(x), role: "columnheader" });
      const name = btn(typeIcon(c, 16), c.name, (e, t) => columnMenu(ctx, c, el), "head-name");
      name.setAttribute("aria-haspopup", "dialog");
      name.dataset.menuAction = "column:" + c.id;
      if (c.description) name.dataset.tip = c.description;
      const sort = filteredView(ctx).sorts.find((s) => s.col === c.id);
      if (sort) {
        el.setAttribute("aria-sort", sort.desc ? "descending" : "ascending");
        name.append(icon(sort.desc ? "sortDown" : "sortUp", 14));
      }
      el.append(name);
      if (!ctx.configLocked) {
        const size = div("col-resize");
        size.onpointerdown = (e) => {
          const start = this.metrics.widths[x];
          let next = start;
          dragResize(e, (dx) => {
            next = clamp(Math.round(start + dx), 64, 1080);
            this.patchColumnWidth(c.id, next);
          }, () => {
            if (next !== start) {
              change(ctx.db.title || title(ctx.p), () => v.widths[c.id] = next, { type: "db", db: ctx.db.id, kind: "col-width", colId: c.id, width: next }, ctx.p);
            }
          });
        };
        size.ondblclick = (e) => {
          stop(e);
          const canvas = document.createElement("canvas").getContext("2d");
          canvas.font = "14px " + getComputedStyle(el).fontFamily;
          const max = Math.max(canvas.measureText(c.name).width + 25, ...rows.slice(0, 800).map((p) => canvas.measureText(display(S.doc, p, c)).width));
          const nextW = clamp(Math.ceil(max + (c.type === "title" ? 66 : 34)), 82, 650);
          change(ctx.db.title || title(ctx.p), () => v.widths[c.id] = nextW, { type: "db", db: ctx.db.id, kind: "col-width", colId: c.id, width: nextW }, ctx.p);
        };
        name.draggable = true;
        name.ondragstart = (e) => {
          e.stopPropagation();
          S.drag = { type: "dbcol", block: ctx.b.id, col: c };
          e.dataTransfer.setData("text/plain", c.name);
          e.dataTransfer.effectAllowed = "move";
        };
        name.ondragend = () => {
          S.drag = null;
          this.headCells.forEach((cellEl) => cellEl.classList.remove("before", "after"));
        };
        el.ondragover = (e) => {
          const d = S.drag;
          if (d?.type !== "dbcol" || d.block !== ctx.b.id || d.col === c) return;
          stop(e);
          el.classList.remove("before", "after");
          el.classList.add(e.clientX > pos(el).left + pos(el).width / 2 ? "after" : "before");
        };
        el.ondragleave = (e) => {
          if (!el.contains(e.relatedTarget)) el.classList.remove("before", "after");
        };
        el.ondrop = (e) => {
          const d = S.drag;
          const after = el.classList.contains("after");
          this.headCells.forEach((cellEl) => cellEl.classList.remove("before", "after"));
          if (d?.type !== "dbcol" || d.block !== ctx.b.id || d.col === c) return;
          stop(e);
          S.drag = null;
          viewChange(ctx, () => {
            const allIds = ctx.db.columns.map((colItem) => colItem.id);
            const valid = new Set(allIds);
            const order = (v.columnOrder || []).filter((id) => valid.has(id));
            for (const id of allIds) if (!order.includes(id)) order.push(id);
            moveTo(order, d.col.id, c.id, after);
            v.columnOrder = order;
          });
        };
        el.append(size);
      }
      positionColumnElement(el, metrics, x);
      this.headCells.set(x, el);
      this.head.append(el);
    }
    const tail = div(
      "db-tail db-vcell",
      !ctx.configLocked ? ib("plus", L("\u6DFB\u52A0\u5C5E\u6027", "Add property"), (e, t) => chooseColumnType(ctx, t), "", 17) : null,
      ib("more", L("\u66F4\u591A\u5C5E\u6027\u8BBE\u7F6E", "More options"), (e, t) => ctx.configLocked ? settings(ctx, t) : S.properties(ctx, t), "", 17)
    );
    tail.style.left = metrics.totalWidth - metrics.tailWidth + "px";
    tail.style.width = metrics.tailWidth + "px";
    this.head.append(tail);
  }
  mountRowItem(flatIdx, item2, visibleCols2) {
    const ctx = this.ctx, { v, db } = ctx, metrics = this.metrics;
    if (item2.kind === "group") {
      const el2 = div("db-vitem db-vgroup");
      const groupUid = v.id + ":" + item2.groupKey;
      const lbl = btn(item2.closed ? "right" : "down", [groupLabel(ctx, item2.prop, item2.groupKey), span("group-count", String(item2.count))], () => {
        const opened = !!item2.closed;
        if (item2.closed) S.collapsed.delete(groupUid);
        else S.collapsed.add(groupUid);
        S.render("db:" + db.id);
        const svg = ctx.root?.querySelector('.group-label[data-group-key="' + CSS.escape(groupUid) + '"] > svg:first-child');
        if (svg) animateUI(svg, [{ rotate: opened ? "-90deg" : "90deg" }, { rotate: "0deg" }], 170);
      }, "btn group-label", "", 14);
      lbl.dataset.groupKey = groupUid;
      lbl.setAttribute("aria-expanded", String(!item2.closed));
      el2.append(div("group-heading", lbl, !ctx.locked ? ib("plus", L("\u5728\u6B64\u7EC4\u65B0\u5EFA", "New page in group"), () => ctx.add({ group: item2.groupKey, inline: true }), "tiny", 16) : null));
      if (!ctx.locked && item2.prop && !readOnly.includes(item2.prop.type)) {
        el2.ondragover = (e) => {
          if (S.drag?.type === "dbrow" && S.drag.db === db.id) {
            stop(e);
            el2.classList.add("drop-over");
          }
        };
        el2.ondragleave = (e) => {
          if (!el2.contains(e.relatedTarget)) el2.classList.remove("drop-over");
        };
        el2.ondrop = (e) => {
          if (S.drag?.type !== "dbrow" || S.drag.db !== db.id) return;
          stop(e);
          el2.classList.remove("drop-over");
          const source = S.doc.pages[S.drag.row];
          S.drag = null;
          if (!source || source.locked) return;
          viewChange(ctx, () => moveGroup(ctx, source, item2.groupKey));
        };
      }
      return { el: el2, itemKey: item2.key, item: item2, colMap: null };
    }
    if (item2.kind === "subgroup") {
      const el2 = div("db-vitem db-vsubgroup");
      const lbl = btn(item2.closed ? "right" : "down", [groupLabel(ctx, item2.prop, item2.subKey), span("group-count", String(item2.count))], () => {
        if (item2.closed) S.collapsed.delete(item2.subUid);
        else S.collapsed.add(item2.subUid);
        S.render("db:" + db.id);
      }, "btn group-label sub-group-label", "", 13);
      lbl.dataset.groupKey = item2.subUid;
      lbl.setAttribute("aria-expanded", String(!item2.closed));
      el2.append(div("group-heading sub-heading", lbl));
      return { el: el2, itemKey: item2.key, item: item2, colMap: null };
    }
    if (item2.kind === "add") {
      const el2 = div("db-vitem db-vadd", btn("plus", L("\u65B0\u5EFA\u9875\u9762", "New page"), () => ctx.add({ group: item2.prop ? item2.groupKey : void 0, inline: true }), "btn add-row"));
      return { el: el2, itemKey: item2.key, item: item2, colMap: null };
    }
    if (item2.kind === "summary") {
      const el2 = div("db-vitem db-vsummary");
      const colMap2 = /* @__PURE__ */ new Map();
      if (metrics.gutterWidth) {
        const gutter = div("db-v-gutter frozen");
        gutter.style.width = metrics.gutterWidth + "px";
        el2.append(gutter);
      }
      this.syncSummaryCells(el2, colMap2, item2, visibleCols2);
      return { el: el2, itemKey: item2.key, item: item2, colMap: colMap2 };
    }
    const { p, rowNo, drawnIdx, groupKey, tree } = item2;
    const color = (v.colors || []).find((rule) => matches(S.doc, p, column(db, rule.col), rule));
    const pooled = this.rowPool.length ? this.rowPool.pop() : null;
    if (pooled) {
      const el2 = pooled.el;
      el2.className = "db-row db-vitem db-vrow" + (selected(ctx).has(p.id) ? " selected-row" : "") + (color ? " tinted color-" + color.color : "");
      el2.dataset.row = p.id;
      el2.dataset.flatIdx = String(flatIdx);
      if (tree) el2.setAttribute("aria-level", String(tree.depth + 1));
      else el2.removeAttribute("aria-level");
      if (pooled.rowNoEl) pooled.rowNoEl.textContent = String(rowNo + 1);
      if (pooled.checkEl) pooled.checkEl.checked = selected(ctx).has(p.id);
      pooled.itemKey = item2.key;
      pooled.item = item2;
      const wanted = new Set(visibleCols2.mountedIndices);
      for (const [x, node] of pooled.colMap) {
        if (!wanted.has(x)) {
          node.remove();
          pooled.colMap.delete(x);
        } else fillCellNode(node, ctx, p, ctx.cols[x], x, tree, metrics, drawnIdx);
      }
      for (const x of visibleCols2.mountedIndices) {
        if (!pooled.colMap.has(x)) {
          const cellEl = makeCellNode(ctx, p, ctx.cols[x], x, tree, metrics, drawnIdx);
          pooled.colMap.set(x, cellEl);
          el2.append(cellEl);
        }
      }
      if (pooled.tailEl) {
        pooled.tailEl.style.left = metrics.totalWidth - metrics.tailWidth + "px";
        pooled.tailEl.style.width = metrics.tailWidth + "px";
      }
      return pooled;
    }
    const el = h("div", {
      class: "db-row db-vitem db-vrow" + (selected(ctx).has(p.id) ? " selected-row" : "") + (color ? " tinted color-" + color.color : ""),
      role: "row",
      "data-row": p.id,
      "data-flat-idx": String(flatIdx),
      "aria-level": tree ? tree.depth + 1 : null
    });
    let checkEl = null, rowNoEl = null;
    if (metrics.gutterWidth || !ctx.locked) {
      const gutter = div("db-v-gutter frozen");
      gutter.style.width = metrics.gutterWidth + "px";
      if (!ctx.locked) {
        const tools = rowTools(ctx, p, el, () => this.flatItems[Number(el.dataset.flatIdx)]?.groupKey);
        checkEl = $(".row-selector input", tools);
        gutter.append(tools);
      }
      if (v.rowNumbers) {
        rowNoEl = span("row-no", String(rowNo + 1));
        gutter.append(rowNoEl);
      }
      el.append(gutter);
    }
    const colMap = /* @__PURE__ */ new Map();
    for (const x of visibleCols2.mountedIndices) {
      const c = ctx.cols[x];
      const cellEl = makeCellNode(ctx, p, c, x, tree, metrics, drawnIdx);
      colMap.set(x, cellEl);
      el.append(cellEl);
    }
    const tailEl = div("db-tail db-vcell");
    tailEl.style.left = metrics.totalWidth - metrics.tailWidth + "px";
    tailEl.style.width = metrics.tailWidth + "px";
    el.append(tailEl);
    return { el, itemKey: item2.key, item: item2, colMap, checkEl, rowNoEl, tailEl };
  }
  syncRowColumns(entry, visibleCols2) {
    const ctx = this.ctx, metrics = this.metrics;
    const { el, item: item2, colMap } = entry;
    if (!colMap) return;
    if (item2.kind === "summary") {
      this.syncSummaryCells(el, colMap, item2, visibleCols2);
      return;
    }
    const wanted = new Set(visibleCols2.mountedIndices);
    for (const [x, node] of colMap) {
      if (!wanted.has(x)) {
        this.unobserveCell(entry, node);
        node.remove();
        colMap.delete(x);
      } else {
        positionColumnElement(node, metrics, x);
      }
    }
    for (const x of visibleCols2.mountedIndices) {
      if (!colMap.has(x)) {
        const cellEl = makeCellNode(ctx, item2.p, ctx.cols[x], x, item2.tree, metrics, item2.drawnIdx);
        colMap.set(x, cellEl);
        el.append(cellEl);
        this.observeCell(entry, cellEl);
        if (cellEl.classList.contains("wrap")) entry.measureDirty = true;
      }
    }
    const tail = $(".db-tail", el);
    if (tail) tail.style.left = metrics.totalWidth - metrics.tailWidth + "px";
  }
  syncSummaryCells(el, colMap, item2, visibleCols2) {
    const ctx = this.ctx, metrics = this.metrics;
    const showHoverCalc = el.classList.contains("hover-calc") && !ctx.configLocked;
    const visible = visibleCols2.mountedIndices.filter((x) => showHoverCalc || x < metrics.frozenCount || ctx.v.calc?.[ctx.cols[x].id]);
    const wanted = new Set(visible);
    for (const [x, node] of colMap) {
      if (!wanted.has(x)) {
        node.remove();
        colMap.delete(x);
      } else positionColumnElement(node, metrics, x);
    }
    for (const x of visible) {
      if (colMap.has(x)) continue;
      const c = ctx.cols[x];
      const mode = ctx.v.calc?.[c.id];
      let node;
      if (mode) node = this.buildSummaryCell(c, x, item2.rows, mode);
      else if (showHoverCalc) {
        node = btn(null, span("agg-prompt", L("\u8BA1\u7B97", "Calculate") + " \u25BE"), (e, t) => calcMenu(ctx, c, t), "calc-cell calc-empty db-vcell");
        node.dataset.col = c.id;
        node.dataset.colIdx = String(x);
      } else node = div("db-vcell");
      positionColumnElement(node, metrics, x);
      colMap.set(x, node);
      el.append(node);
    }
  }
  buildSummaryCell(c, x, rows, mode) {
    const ctx = this.ctx;
    const lbl = aggLabel(mode);
    let val = null, deferred = false;
    if (rows.length > 4e3) {
      const cached = getCachedColumnAggregate(ctx.db, rows, c, mode);
      if (cached.hit) val = cached.value;
      else deferred = true;
    } else {
      val = calculateColumn(S.doc, ctx.db, rows, c, mode);
    }
    const valEl = span("agg-value", deferred ? "\u2026" : typeof val === "number" ? formatNumber(val, ["sum", "avg", "median", "min", "max", "range"].includes(mode) ? c : null) : String(val));
    const el = btn(null, [span("agg-label", lbl), valEl], (e, t) => calcMenu(ctx, c, t), "calc-cell db-vcell");
    el.dataset.col = c.id;
    el.dataset.colIdx = String(x);
    el.disabled = ctx.configLocked;
    el.setAttribute("aria-label", c.name + " \xB7 " + lbl + " " + valEl.textContent);
    valEl.setAttribute("aria-live", "polite");
    if (deferred) this.scheduleSummaryCalc(valEl, c, mode, rows);
    return el;
  }
  scheduleSummaryCalc(valEl, c, mode, rows) {
    const token = this.summaryToken, db = this.ctx.db, doc = S.doc;
    const vals = new Array(rows.length);
    let cursor = 0;
    const step = () => {
      if (this.destroyed || this.summaryToken !== token || !valEl.isConnected) return;
      const t0 = performance.now();
      while (cursor < rows.length && performance.now() - t0 < 3.5) {
        const end = Math.min(rows.length, cursor + 400);
        for (; cursor < end; cursor++) vals[cursor] = cell(doc, rows[cursor], c);
      }
      if (cursor < rows.length) {
        const fid2 = requestAnimationFrame(() => {
          this.summaryFrames.delete(fid2);
          step();
        });
        this.summaryFrames.add(fid2);
        return;
      }
      const res = calculate(vals, mode);
      setCachedColumnAggregate(db, rows, c, mode, res);
      if (!this.destroyed && this.summaryToken === token && valEl.isConnected) {
        valEl.textContent = typeof res === "number" ? formatNumber(res, ["sum", "avg", "median", "min", "max", "range"].includes(mode) ? c : null) : String(res);
        valEl.parentElement.setAttribute("aria-label", c.name + " \xB7 " + aggLabel(mode) + " " + valEl.textContent);
      }
    };
    const fid = requestAnimationFrame(() => {
      this.summaryFrames.delete(fid);
      step();
    });
    this.summaryFrames.add(fid);
  }
  renderWindow() {
    if (this.destroyed) return;
    const { vh, vw } = this.getViewportSize();
    const scrollTop = this.vscroll.scrollTop;
    const scrollLeft = this.vscroll.scrollLeft;
    const { pinnedRows, pinnedCols } = this.getPinnedIndices();
    const win = this.virtualizer.computeWindow(scrollTop, vh, performance.now(), pinnedRows);
    const visCols = computeVisibleColumns(this.metrics, scrollLeft, vw, 2, pinnedCols);
    this.lastAnchorIndex = win.anchorIndex;
    this.body.style.height = Math.max(0, win.mapping.virtualHeight) + "px";
    this.renderHeader(visCols);
    if (this.footer) {
      const { el, colMap, item: item2 } = this.footer;
      el.style.width = this.metrics.totalWidth + "px";
      this.syncSummaryCells(el, colMap, item2, visCols);
    }
    const wanted = new Set(win.mountedIndices);
    for (const [idx, entry] of this.mounted) {
      if (!wanted.has(idx)) {
        this.unobserveRow(entry);
        entry.el.remove();
        this.mounted.delete(idx);
        if (entry.item.kind === "row" && this.rowPool.length < 48) {
          entry.el.getAnimations?.().forEach((a) => a.cancel());
          this.rowPool.push(entry);
        }
      }
    }
    const wrapAny = this.wrapColumns.length > 0;
    const frag = document.createDocumentFragment();
    const toMeasure = [];
    for (const idx of win.mountedIndices) {
      const item2 = this.flatItems[idx];
      if (!item2) continue;
      let entry = this.mounted.get(idx);
      if (!entry) {
        entry = this.mountRowItem(idx, item2, visCols);
        this.mounted.set(idx, entry);
        frag.append(entry.el);
        if (wrapAny && item2.kind === "row") {
          for (const node of entry.colMap.values()) this.observeCell(entry, node);
          entry.measureDirty = true;
        }
      } else {
        this.syncRowColumns(entry, visCols);
      }
      if (wrapAny && item2.kind === "row" && (entry.measureDirty || entry.heightSignature !== this.heightSignature)) toMeasure.push([idx, entry]);
      const logicalY = this.virtualizer.tree.offsetOf(idx);
      const visualY = toVisualTop(logicalY, scrollTop, win.mapping);
      entry.el.style.transform = "translate3d(0," + Math.round(visualY) + "px,0)";
      entry.el.style.height = this.virtualizer.tree.get(idx) + "px";
    }
    if (frag.childNodes.length) this.body.append(frag);
    if (toMeasure.length || this.pendingMeasurements.size) this.measureWrappedRows(toMeasure);
  }
  measureWrappedRows(pairs) {
    for (const [idx, entry] of pairs) {
      if (entry.item.kind === "row" && this.wrapColumns.length) this.pendingMeasurements.set(idx, entry);
    }
    if (this.destroyed || this.measureFrame || !this.pendingMeasurements.size) return;
    this.measureFrame = requestAnimationFrame(() => {
      this.measureFrame = 0;
      this.flushWrappedRows();
    });
  }
  flushWrappedRows() {
    if (this.destroyed || !this.vscroll.isConnected || !this.vscroll.clientWidth || !this.vscroll.clientHeight) return;
    const pairs = [];
    for (const [idx, entry] of this.pendingMeasurements) {
      if (this.mounted.get(idx) !== entry) {
        this.pendingMeasurements.delete(idx);
        continue;
      }
      if (!entry.el.isConnected) continue;
      const box = entry.el.getClientRects()[0];
      if (box && box.width > 0 && box.height > 0) {
        pairs.push([idx, entry]);
        this.pendingMeasurements.delete(idx);
      }
    }
    if (!pairs.length) return;
    let totalAdjust = 0, changed = false;
    for (const [, entry] of pairs) entry.el.classList.add("db-measuring");
    try {
      for (const [idx, entry] of pairs) {
        const record = this.wrappedHeightRecord(entry.item);
        const border = parseFloat(getComputedStyle(entry.el).borderBottomWidth) || 0;
        for (const [x, node] of entry.colMap) {
          if (!node.classList.contains("wrap")) continue;
          const box = node.getBoundingClientRect();
          if (box.width <= 0 || box.height <= 0) continue;
          const cached = record.cells.get(this.ctx.cols[x].id);
          if (cached) cached.height = Math.ceil(box.height + border);
        }
        let height = this.baseHeight;
        for (const cached of record.cells.values()) height = Math.max(height, cached.height);
        record.height = height;
        entry.measureDirty = false;
        entry.heightSignature = this.heightSignature;
        const { delta, scrollAdjust } = this.virtualizer.updateHeight(idx, height, this.lastAnchorIndex);
        if (delta !== 0) {
          changed = true;
          totalAdjust += scrollAdjust;
        }
      }
    } finally {
      for (const [, entry] of pairs) entry.el.classList.remove("db-measuring");
    }
    if (changed) {
      if (totalAdjust !== 0) this.vscroll.scrollTop += totalAdjust;
      this.renderWindow();
    }
  }
  observeCell(entry, node) {
    if (!this.resizeObs || !node.classList.contains("wrap")) return;
    const targets = [...node.children].filter((child) => !child.matches(".open-row,.fill-handle"));
    if (!entry.observedCells) entry.observedCells = /* @__PURE__ */ new Map();
    entry.observedCells.set(node, targets);
    for (const target of targets) {
      this.observedContents.set(target, { entry, width: -1, height: -1 });
      this.resizeObs.observe(target);
    }
  }
  unobserveCell(entry, node) {
    const targets = entry.observedCells?.get(node);
    if (!targets) return;
    for (const target of targets) {
      this.resizeObs?.unobserve(target);
      this.observedContents.delete(target);
    }
    entry.observedCells.delete(node);
  }
  unobserveRow(entry) {
    if (entry.observedCells) for (const node of entry.observedCells.keys()) this.unobserveCell(entry, node);
    const idx = Number(entry.el.dataset.flatIdx);
    if (this.pendingMeasurements.get(idx) === entry) this.pendingMeasurements.delete(idx);
  }
  onResize(entries) {
    if (this.destroyed) return;
    const pairs = [];
    for (const rec of entries) {
      const observed = this.observedContents.get(rec.target);
      if (!observed) continue;
      const { width: width2, height } = rec.contentRect;
      if (observed.width === width2 && observed.height === height) continue;
      observed.width = width2;
      observed.height = height;
      const entry = observed.entry, idx = Number(entry.el.dataset.flatIdx);
      if (this.mounted.get(idx) === entry) pairs.push([idx, entry]);
    }
    this.measureWrappedRows(pairs);
  }
  scrollToCell(rowId, colId) {
    const flatIdx = this.rowIdToFlat.get(rowId);
    if (flatIdx === void 0) return;
    const { vh, vw } = this.getViewportSize();
    const mapping = this.virtualizer.computeWindow(this.vscroll.scrollTop, vh, performance.now()).mapping;
    const rowTop = this.virtualizer.tree.offsetOf(flatIdx);
    const rowH = this.virtualizer.tree.get(flatIdx);
    const logicalCur = mapping.compressed ? this.vscroll.scrollTop * mapping.scale : this.vscroll.scrollTop;
    if (rowTop < logicalCur) {
      this.vscroll.scrollTop = toScrollTopForLogical(rowTop, vh, mapping);
    } else if (rowTop + rowH > logicalCur + vh) {
      this.vscroll.scrollTop = toScrollTopForLogical(rowTop + rowH - vh + 8, vh, mapping);
    }
    const cIdx = this.ctx.cols.findIndex((c) => c.id === colId);
    if (cIdx >= this.metrics.frozenCount) {
      const left = this.metrics.lefts[cIdx], w = this.metrics.widths[cIdx];
      const visLeft = this.vscroll.scrollLeft + this.metrics.frozenWidth;
      const visRight = this.vscroll.scrollLeft + vw;
      if (left < visLeft) this.vscroll.scrollLeft = Math.max(0, left - this.metrics.frozenWidth);
      else if (left + w > visRight) this.vscroll.scrollLeft = Math.max(0, left + w - vw + 16);
    }
    this.renderWindow();
  }
  /**
   * Fine-grained column width update: zero row rebuilds.
   */
  patchColumnWidth(colId, nextWidth) {
    const ctx = this.ctx;
    const x = ctx.cols.findIndex((c) => c.id === colId);
    if (x < 0) return;
    ctx.v.widths[colId] = nextWidth;
    this.computeMetrics();
    this.head.style.width = this.metrics.totalWidth + "px";
    this.body.style.width = this.metrics.totalWidth + "px";
    for (const [ci, el] of this.headCells) positionColumnElement(el, this.metrics, ci);
    if (this.footer) {
      this.footer.el.style.width = this.metrics.totalWidth + "px";
      for (const [ci, node] of this.footer.colMap) positionColumnElement(node, this.metrics, ci);
    }
    const headTail = $(".db-tail", this.head);
    if (headTail) headTail.style.left = this.metrics.totalWidth - this.metrics.tailWidth + "px";
    for (const entry of this.mounted.values()) {
      if (!entry.colMap) continue;
      for (const [ci, node] of entry.colMap) positionColumnElement(node, this.metrics, ci);
      const tail = $(".db-tail", entry.el);
      if (tail) tail.style.left = this.metrics.totalWidth - this.metrics.tailWidth + "px";
    }
    this.renderWindow();
  }
  /**
   * Fine-grained cell patch: updates only affected cells + dependent formulas + summary cells.
   * Returns true if handled in-place without rebuilding rows.
   */
  patchCells(rows, colId) {
    const ctx = this.ctx;
    if (columnAffectsView(ctx, colId)) return false;
    const depCols = /* @__PURE__ */ new Set([colId, ...getFormulaGraph(ctx.db).getAffectedColumns(colId)]);
    const changedColIndices = /* @__PURE__ */ new Set();
    ctx.cols.forEach((c, idx) => {
      if (depCols.has(c.id)) changedColIndices.add(idx);
    });
    const wrapAffected = this.wrapColumns.some(({ c }) => depCols.has(c.id));
    const toMeasure = [];
    let totalAdjust = 0, heightsChanged = false;
    for (const p of rows) {
      const flatIdx = this.rowIdToFlat.get(p.id);
      if (flatIdx === void 0) continue;
      const item2 = this.flatItems[flatIdx];
      item2.p = p;
      const entry = this.mounted.get(flatIdx);
      if (wrapAffected) {
        const cached = this.heightCache.get(item2.key);
        for (const id of depCols) cached?.cells.delete(id);
        if (entry) {
          entry.measureDirty = true;
          toMeasure.push([flatIdx, entry]);
        } else {
          const { delta, scrollAdjust } = this.virtualizer.updateHeight(flatIdx, this.wrappedHeightRecord(item2).height, this.lastAnchorIndex);
          if (delta !== 0) {
            heightsChanged = true;
            totalAdjust += scrollAdjust;
          }
        }
      }
      if (!entry || !entry.colMap) continue;
      for (const x of changedColIndices) {
        const node = entry.colMap.get(x);
        if (node) {
          this.unobserveCell(entry, node);
          fillCellNode(node, ctx, p, ctx.cols[x], x, entry.item.tree, this.metrics, entry.item.drawnIdx);
          this.observeCell(entry, node);
        }
      }
    }
    const summaries = this.footer ? [this.footer] : this.mounted.values();
    for (const entry of summaries) {
      if (entry.item.kind !== "summary" || !entry.colMap) continue;
      for (const x of changedColIndices) {
        const c = ctx.cols[x];
        const mode = ctx.v.calc?.[c.id];
        if (!mode) continue;
        const oldNode = entry.colMap.get(x);
        if (!oldNode) continue;
        const fresh = this.buildSummaryCell(c, x, entry.item.rows, mode);
        positionColumnElement(fresh, this.metrics, x);
        oldNode.replaceWith(fresh);
        entry.colMap.set(x, fresh);
      }
    }
    if (totalAdjust !== 0) this.vscroll.scrollTop += totalAdjust;
    if (heightsChanged) this.renderWindow();
    if (toMeasure.length) this.measureWrappedRows(toMeasure);
    return true;
  }
}
function databaseTitle(ctx) {
  const { db, b, p } = ctx;
  if (p.database && !ctx.expanded || b.hideTitle && !ctx.expanded) return null;
  const canEdit = !ctx.configLocked;
  const name = h("div", {
    class: "db-title",
    contenteditable: canEdit ? "plaintext-only" : "false",
    role: "textbox",
    "aria-label": L("\u6570\u636E\u5E93\u540D\u79F0", "Database title"),
    "data-placeholder": L("\u65B0\u6570\u636E\u5E93", "New database"),
    oninput: () => typing(p, b.id + "-db-name", () => {
      db.title = name.textContent.replace(/\n/g, "");
      if (S.doc.pages[db.page]?.database) S.doc.pages[db.page].title = db.title;
    }, "workspace"),
    onkeydown: (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        stop(e);
        name.blur();
        if (!ctx.locked && !db.order.length) ctx.add({ inline: true });
      }
    },
    onblur: () => {
      if (!name.textContent) name.replaceChildren();
    }
  }, db.title);
  const tools = ib("more", L("\u6570\u636E\u5E93\u64CD\u4F5C", "Database options"), (e, t) => settings(ctx, t), "db-name-more tiny");
  tools.dataset.menuAction = "db-title";
  tools.append(icon("down", 18));
  return div("db-title-row", b.linked ? ib("arrowUpRight", L("\u524D\u5F80\u6570\u636E\u6E90", "Open source"), () => openSource(ctx), "tiny") : null, name, db.locked ? icon("lock", 17) : null, tools);
}
function databaseHeading(ctx) {
  const name = databaseTitle(ctx);
  const single = !!name && !ctx.expanded && ctx.b.views.length === 1;
  ctx.root.classList.toggle("single-toolbar", single);
  if (single) return [toolbar(ctx, name)];
  return [name, toolbar(ctx)].filter(Boolean);
}
function redrawRows(ctx) {
  ctx.rows = query(S.doc, ctx.db, filteredView(ctx), S.query[ctx.b.id] || "");
  ctx.drawn = ctx.rows;
  ctx.drawnIndex = new Map(ctx.rows.map((p, i) => [p.id, i]));
  const view = $(".db-canvas", ctx.root);
  if (!view) return;
  if (ctx.v.layout === "table") {
    destroyLayout(ctx.b.id);
    let ctrl = controllers.get(ctx.b.id);
    if (ctrl && !ctrl.destroyed && view.contains(ctrl.vscroll)) {
      ctrl.updateData(ctx, false);
    } else {
      ctrl?.destroy();
      ctrl = new VirtualTableController(ctx);
      controllers.set(ctx.b.id, ctrl);
      view.replaceChildren(ctrl.vscroll);
    }
  } else {
    controllers.get(ctx.b.id)?.destroy();
    controllers.delete(ctx.b.id);
    destroyLayout(ctx.b.id);
    const x = view.scrollLeft;
    view.replaceChildren(renderLayout(ctx));
    view.scrollLeft = x;
  }
  updateSelected(ctx);
}
function buildContext(p, b, v, db, root, expanded) {
  const ctx = {
    p,
    b,
    v,
    db,
    root,
    expanded,
    cols: visibleCols(db, v),
    locked: !!(p.locked || S.doc.pages[db.page]?.locked),
    configLocked: !!(db.locked || p.locked || S.doc.pages[db.page]?.locked),
    revision: S.rev,
    serial: S.editSerial,
    access: S.team?.access
  };
  S.team?.configureDB(ctx);
  attachFilters(ctx, S.team && !S.team.public ? S.team.info.user.id : "");
  ctx.open = (record, options = {}) => S.openRow(record, { ctx, mode: v.peek || "side", ...options });
  ctx.add = (options) => addRow(ctx, options);
  ctx.menu = (rec, r) => rowMenu(ctx, rec, r);
  ctx.move = (rec, k) => moveGroup(ctx, rec, k);
  ctx.drag = (rec, t) => dragRow(ctx, rec, t);
  ctx.rowTools = (rec, el, key) => rowTools(ctx, rec, el, () => key);
  ctx.select = (rec) => selectRow(ctx, rec, !selected(ctx).has(rec.id));
  return ctx;
}
function renderDatabase(p, b, expanded = false) {
  const db = S.doc.dbs[b.db];
  if (!db || db.trash || trashed(S.doc, S.doc.pages[db.page])) return div("missing-db", icon("table"), L("\u6570\u636E\u6E90\u5DF2\u79FB\u81F3\u56DE\u6536\u7AD9", "Data source removed"));
  const v = b.views.find((x) => x.id === pref.views[b.id]) || b.views[0];
  const root = h("section", { class: "database layout-" + v.layout + (expanded ? " expanded" : ""), "data-block": b.id, "data-db": db.id });
  const ctx = buildContext(p, b, v, db, root, expanded);
  const prior = contexts.get(b.id);
  if (prior && prior.expanded !== expanded && prior.root.closest("#scroll") && prior.root.isConnected && v.layout === "table" && ["p", "b", "v", "db", "revision", "serial", "access", "locked", "configLocked"].every((k) => prior[k] === ctx[k]) && !prior.root.querySelector("video,audio,iframe,.db-cell:focus-within")) {
    prior.expanded = expanded;
    const live = prior.root;
    live.classList.toggle("expanded", expanded);
    $(":scope > .db-title-row", live)?.remove();
    $(":scope > .db-toolbar", live).replaceWith(...databaseHeading(prior));
    for (const el of $$(".db-cell.focused,.db-cell.in-range", live)) el.classList.remove("focused", "in-range");
    if (live.classList.contains("selecting-rows") || S.rows.get(b.id)?.size) updateSelected(prior);
    const ctrl = controllers.get(b.id);
    if (ctrl) {
      ctrl.updateLayoutClasses();
      ctrl.renderWindow();
    }
    return live;
  }
  contexts.set(b.id, ctx);
  append(root, databaseHeading(ctx), div("bulk-holder"), h("div", { class: "db-canvas", "data-scroll-key": b.id }));
  redrawRows(ctx);
  return root;
}
function refreshDatabase(id, hint = null) {
  refreshOneDatabase(id, hint);
  const visible = new Set([...contexts.values()].filter((ctx) => ctx.root.isConnected).map((ctx) => ctx.db.id));
  for (const other of visible) if (other !== id && needsTableRefresh(other)) refreshOneDatabase(other);
}
function refreshOneDatabase(id, hint = null) {
  const autoEdits = consumeCellEdits(id);
  if (autoEdits === "full") hint = null;
  if (!hint && autoEdits && autoEdits !== "full" && autoEdits.cols.size === 1) {
    hint = { kind: "cell", rows: [...autoEdits.rows], colId: [...autoEdits.cols][0] };
  }
  const focus = document.activeElement, old = focus?.closest?.(".db-cell");
  for (const root of $$('.database[data-db="' + id + '"]')) {
    const blockId = root.dataset.block;
    const prevCtx = contexts.get(blockId);
    if (!prevCtx) continue;
    const current = S.doc.pages[prevCtx.p.id], b = current?.blocks.find((x2) => x2.id === blockId);
    if (!b) continue;
    const db = S.doc.dbs[b.db];
    if (!db || db.trash) {
      controllers.get(blockId)?.destroy();
      controllers.delete(blockId);
      destroyLayout(blockId);
      root.replaceWith(renderDatabase(current, b, prevCtx.expanded));
      continue;
    }
    const v = b.views.find((x2) => x2.id === pref.views[b.id]) || b.views[0];
    const ctrl = controllers.get(blockId);
    if (hint?.kind === "col-width" && ctrl && !ctrl.destroyed && v.layout === "table" && prevCtx.v.id === v.id) {
      ctrl.patchColumnWidth(hint.colId, hint.width);
      continue;
    }
    if (hint?.kind === "cell" && ctrl && !ctrl.destroyed && v.layout === "table" && prevCtx.v.id === v.id && prevCtx.cols.length === visibleCols(db, v).length) {
      prevCtx.revision = S.rev;
      prevCtx.serial = S.editSerial;
      if (ctrl.patchCells(hint.rows, hint.colId)) {
        updateSelected(prevCtx);
        continue;
      }
    }
    if (ctrl && !ctrl.destroyed && v.layout === "table" && prevCtx.v.id === v.id && prevCtx.v.layout === "table" && root.contains(ctrl.vscroll)) {
      const nextCtx = buildContext(current, b, v, db, root, prevCtx.expanded);
      contexts.set(blockId, nextCtx);
      const oldBar = $(":scope > .db-toolbar", root);
      const oldTitle = $(":scope > .db-title-row", root);
      const activeInBar = oldBar?.contains(document.activeElement) || oldTitle?.contains(document.activeElement);
      if (!activeInBar && (!editingCell || editingCell.block !== blockId)) {
        const hadSingle = root.classList.contains("single-toolbar");
        oldTitle?.remove();
        const heading = databaseHeading(nextCtx);
        if (oldBar) oldBar.replaceWith(...heading);
        else if (hadSingle) root.prepend(...heading);
      }
      redrawRows(nextCtx);
      continue;
    }
    const x = $(".db-canvas", root).scrollLeft, tabs = $(".db-tabs", root)?.scrollLeft || 0;
    const previous = viewBefore(root);
    ctrl?.destroy();
    controllers.delete(blockId);
    destroyLayout(blockId);
    const next = renderDatabase(current, b, prevCtx.expanded);
    root.replaceWith(next);
    rebindMenu(root, next);
    if ($(".db-canvas", next)) $(".db-canvas", next).scrollLeft = x;
    if ($(".db-tabs", next)) $(".db-tabs", next).scrollLeft = tabs;
    viewAfter(previous, next);
  }
  for (const group of $$('.row-props[data-props="' + id + '"]')) {
    const p = S.doc.pages[group.dataset.record];
    if (p) group.replaceWith(rowProperties(p, S.doc.dbs[id]));
  }
  if (old && S.cell && !editingCell) findCell(S.cell.block, S.cell.p, S.cell.c)?.focus({ preventScroll: true });
}
function setupDB() {
  setupViews();
  document.addEventListener("pointermove", (e) => {
    if (fillDrag && e.buttons & 1) {
      const ctrl2 = controllers.get(fillDrag.block);
      const ctx = contexts.get(fillDrag.block);
      if (!ctx) return;
      autoScroller.update(ctrl2?.vscroll || null, e.clientX, e.clientY);
      const target2 = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".db-cell");
      if (!target2 || target2.closest(".database")?.dataset.block !== fillDrag.block) return;
      const r = getDrawnIndex(ctx, target2.closest(".db-row")?.dataset.row);
      const c = Number(target2.dataset.colIdx);
      if (r < 0 || c < 0) return;
      const s = fillDrag.source;
      const dy = r < s.top ? s.top - r : r > s.bottom ? r - s.bottom : 0;
      const dx = c < s.left ? s.left - c : c > s.right ? c - s.right : 0;
      if (dy >= dx && dy > 0) {
        fillDrag.axis = "vertical";
        fillDrag.target = { top: Math.min(s.top, r), bottom: Math.max(s.bottom, r), left: s.left, right: s.right };
      } else if (dx > 0) {
        fillDrag.axis = "horizontal";
        fillDrag.target = { top: s.top, bottom: s.bottom, left: Math.min(s.left, c), right: Math.max(s.right, c) };
      } else {
        fillDrag.axis = null;
        fillDrag.target = { ...s };
      }
      const t = fillDrag.target;
      for (const rowEl of $$(".db-row", ctx.root)) {
        const ry = getDrawnIndex(ctx, rowEl.dataset.row);
        for (const cellEl of $$(".db-cell", rowEl)) {
          const cx = Number(cellEl.dataset.colIdx);
          const inPreview = ry >= t.top && ry <= t.bottom && cx >= t.left && cx <= t.right && !(ry >= s.top && ry <= s.bottom && cx >= s.left && cx <= s.right);
          cellEl.classList.toggle("in-fill-preview", inPreview);
        }
      }
      return;
    }
    if (!rangeDrag || !(e.buttons & 1) || hasPop()) return;
    if (!rangeDrag.moved && Math.hypot(e.clientX - rangeDrag.x, e.clientY - rangeDrag.y) < 5) return;
    const ctrl = controllers.get(rangeDrag.block);
    autoScroller.update(ctrl?.vscroll || null, e.clientX, e.clientY);
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".db-cell");
    if (!target || target.closest(".database")?.dataset.block !== rangeDrag.block) return;
    if (!rangeDrag.moved) {
      if (target === rangeDrag.el) return;
      rangeDrag.moved = true;
      activateCell(rangeDrag.el, true);
    }
    if (!target.classList.contains("focused")) activateCell(target, true, true);
  });
  function endDrag(e) {
    autoScroller.stop();
    if (fillDrag) {
      const drag = fillDrag;
      fillDrag = null;
      $$(".db-cell.in-fill-preview").forEach((x) => x.classList.remove("in-fill-preview"));
      applyFillDrag(drag, !!e?.altKey);
      ignoreNextClick = true;
      setTimeout(() => ignoreNextClick = false, 0);
    }
    if (rangeDrag?.moved) {
      ignoreNextClick = true;
      setTimeout(() => ignoreNextClick = false, 0);
    }
    rangeDrag = null;
  }
  document.addEventListener("dragover", (e) => {
    if (S.drag?.type !== "dbrow") return;
    const vscroll = e.target?.closest?.(".db-vscroll");
    if (vscroll) autoScroller.update(vscroll, e.clientX, e.clientY);
  });
  document.addEventListener("dragend", () => autoScroller.stop(), true);
  document.addEventListener("drop", () => autoScroller.stop(), true);
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);
  Object.assign(S, {
    database: renderDatabase,
    redrawRows,
    stepCell,
    pasteGrid,
    rowProperties,
    parentPicker,
    setEditingCell: (info) => {
      editingCell = info;
    },
    context: (id) => contexts.get(id),
    tableController: (id) => controllers.get(id),
    clearContexts: (keep) => {
      const ctx = keep && contexts.get(keep);
      for (const [id, ctrl] of controllers) {
        if (id !== keep) {
          ctrl.destroy();
          controllers.delete(id);
        }
      }
      if (!keep) destroyLayout();
      else {
        for (const id of contexts.keys()) if (id !== keep) destroyLayout(id);
      }
      contexts.clear();
      if (ctx) contexts.set(keep, ctx);
    },
    addRow: (p, b) => {
      const ctx = contexts.get(b.id);
      if (ctx) addRow(ctx);
    }
  });
  document.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".db-cell,#pop,.bulk-bar,.row-tools,.fill-handle")) return;
    S.cell = null;
    for (const [id, sel] of selections) {
      if (sel.ranges.length) {
        sel.clear();
        syncSelectionDOM(contexts.get(id));
      }
    }
    $$(".db-cell.focused,.in-range").forEach((x) => x.classList.remove("focused", "in-range"));
    for (const [id, selection] of S.rows) {
      if (!selection.size || e.target.closest(".database")?.dataset.block === id) continue;
      selection.clear();
      if (contexts.has(id)) updateSelected(contexts.get(id));
    }
  }, true);
  function clipboard(e, cut) {
    const el = document.activeElement;
    if (!S.cell || hasPop() || !el?.classList.contains("db-cell")) return;
    const ctx = contexts.get(S.cell.block);
    if (!ctx) return;
    const [x1, x2, y1, y2] = bounds(ctx);
    if (x1 < 0 || y1 < 0) return;
    const values = ctx.drawn.slice(y1, y2 + 1).map((p) => ctx.cols.slice(x1, x2 + 1).map((c) => display(S.doc, p, c)));
    stop(e);
    e.clipboardData.setData("text/plain", delimited(values, "	"));
    if (cut) clearCells(ctx);
  }
  document.addEventListener("copy", (e) => clipboard(e, false));
  document.addEventListener("cut", (e) => clipboard(e, true));
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.isComposing || hasPop() || e.target.closest("input,textarea,.picker,[contenteditable=true],[contenteditable=plaintext-only],#dialog")) return;
    const ctx = [...contexts.values()].find((c) => c.root.isConnected && S.rows.get(c.b.id)?.size);
    if (!ctx) return;
    if (e.key === "Escape") {
      stop(e);
      selected(ctx).clear();
      updateSelected(ctx);
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      stop(e);
      removeRows(ctx, selectedRows(ctx));
    }
  });
}
export {addRow, refreshDatabase, renderDatabase, setupDB}
