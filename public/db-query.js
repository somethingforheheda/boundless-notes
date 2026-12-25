// Auto-generated from engine/query.ts by ops/engine-build.ts. Do not edit directly.
var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// engine/query.ts
var UNARY_FILTERS = [
  "empty",
  "notEmpty",
  "checked",
  "unchecked",
  "next7",
  "last7",
  "thisWeek",
  "thisMonth",
  "lastMonth"
];
var UNARY_SET = new Set(UNARY_FILTERS);
var DATE_TYPES = /* @__PURE__ */ new Set(["date", "created", "updated"]);
var COMPUTED_TYPES = /* @__PURE__ */ new Set(["formula", "rollup"]);
var collator = new Intl.Collator("zh-Hans-CN", { numeric: true, sensitivity: "base" });
function isEmptyValue(v) {
  return v == null || v === "" || Array.isArray(v) && v.length === 0;
}
__name(isEmptyValue, "isEmptyValue");
function stringifyValue(v) {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(stringifyValue).join(", ");
  if (typeof v === "object") {
    const obj = v;
    if (obj.start) return [obj.start, obj.end].filter(Boolean).join(" \u2192 ");
    return obj.name || "";
  }
  return String(v);
}
__name(stringifyValue, "stringifyValue");
function extractDayRange(v) {
  if (typeof v === "object" && v !== null) {
    const obj = v;
    return [obj.start || "", obj.end || ""];
  }
  return [typeof v === "string" ? v : "", ""];
}
__name(extractDayRange, "extractDayRange");
function localDayKey(date = /* @__PURE__ */ new Date()) {
  const d = typeof date === "object" ? date : new Date(date);
  if (!Number.isFinite(d.getTime())) return "";
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  return `${y}-${m < 10 ? "0" + m : m}-${day < 10 ? "0" + day : day}`;
}
__name(localDayKey, "localDayKey");
function shiftDaysKey(n, base = /* @__PURE__ */ new Date()) {
  const d = new Date(base);
  d.setDate(d.getDate() + n);
  return localDayKey(d);
}
__name(shiftDaysKey, "shiftDaysKey");
function resolveRelativeDay(key, todayKey, tomorrowKey, yesterdayKey) {
  if (key === "today") return todayKey;
  if (key === "tomorrow") return tomorrowKey;
  if (key === "yesterday") return yesterdayKey;
  return key;
}
__name(resolveRelativeDay, "resolveRelativeDay");
function activeFilterNodes(rules) {
  if (!rules || !rules.length) return [];
  const result = [];
  for (let i = 0; i < rules.length; i++) {
    const f = rules[i];
    if (f && "filters" in f && Array.isArray(f.filters)) {
      const nested = activeFilterNodes(f.filters);
      if (nested.length) result.push({ ...f, filters: nested });
    } else if (f) {
      const leaf = f;
      if (UNARY_SET.has(leaf.op) || !isEmptyValue(leaf.value)) result.push(leaf);
    }
  }
  return result;
}
__name(activeFilterNodes, "activeFilterNodes");
function createDayContext() {
  const now = /* @__PURE__ */ new Date();
  const today = localDayKey(now);
  const dayOfWeek = now.getDay() || 7;
  return {
    today,
    tomorrow: shiftDaysKey(1, now),
    yesterday: shiftDaysKey(-1, now),
    next7: shiftDaysKey(7, now),
    last7: shiftDaysKey(-7, now),
    thisMonth: today.slice(0, 7),
    lastMonth: localDayKey(new Date(now.getFullYear(), now.getMonth() - 1, 1)).slice(0, 7),
    weekStart: shiftDaysKey(1 - dayOfWeek, now),
    weekEnd: shiftDaysKey(7 - dayOfWeek, now)
  };
}
__name(createDayContext, "createDayContext");
function defaultTrashed(doc, p) {
  if (!p || p.trash) return true;
  let cur = p.parent;
  let hops = 0;
  while (cur && hops < 64) {
    const parent = doc.pages[cur];
    if (!parent) break;
    if (parent.trash) return true;
    cur = parent.parent;
    hops++;
  }
  return false;
}
__name(defaultTrashed, "defaultTrashed");
function readDirectCell(p, c) {
  const t = c.type;
  if (t === "title") return p.title;
  if (t === "check") return !!p.props[c.id];
  if (t === "id") return (c.prefix ? c.prefix + "-" : "") + (p.num ?? "");
  if (t === "created") return new Date(p.created).toISOString();
  if (t === "updated") return new Date(p.updated).toISOString();
  const v = p.props[c.id];
  if (v !== void 0 && v !== null) return v;
  return t === "multi" || t === "file" || t === "relation" || t === "person" ? [] : "";
}
__name(readDirectCell, "readDirectCell");
function compileFilterNode(node, colMap, dayCtx) {
  if ("filters" in node && Array.isArray(node.filters)) {
    const grp = node;
    return {
      isGroup: true,
      isOr: grp.logic === "or",
      children: grp.filters.map((child) => compileFilterNode(child, colMap, dayCtx))
    };
  }
  const leaf = node;
  const col = colMap.get(leaf.col);
  const isDate = !!col && DATE_TYPES.has(col.type);
  let strLower = stringifyValue(leaf.value).toLowerCase();
  let strEndLower = stringifyValue(leaf.valueEnd).toLowerCase();
  if (isDate) {
    strLower = resolveRelativeDay(strLower, dayCtx.today, dayCtx.tomorrow, dayCtx.yesterday);
    strEndLower = resolveRelativeDay(strEndLower, dayCtx.today, dayCtx.tomorrow, dayCtx.yesterday);
  }
  return {
    isGroup: false,
    col,
    op: leaf.op,
    isDate,
    isNumCol: col?.type === "number",
    isComputed: !!col && COMPUTED_TYPES.has(col.type),
    rawValue: leaf.value,
    strLower,
    strEndLower,
    numValue: Number(strLower),
    numEndValue: Number(strEndLower),
    isEmptyTarget: isEmptyValue(strLower)
  };
}
__name(compileFilterNode, "compileFilterNode");
var INDEXABLE_COL_TYPES = /* @__PURE__ */ new Set(["select", "status", "multi", "check", "person", "relation"]);
var INVERTED_INDEX_MIN_ROWS = 256;
var LRU_CAPACITY = 32;
function intersectSorted(a, b) {
  if (!a.length || !b.length) return [];
  const out = [];
  let i = 0;
  let j = 0;
  const la = a.length;
  const lb = b.length;
  while (i < la && j < lb) {
    const va = a[i];
    const vb = b[j];
    if (va === vb) {
      out.push(va);
      i++;
      j++;
    } else if (va < vb) {
      i++;
    } else {
      j++;
    }
  }
  return out;
}
__name(intersectSorted, "intersectSorted");
function unionSorted(lists) {
  if (!lists.length) return [];
  if (lists.length === 1) return lists[0].slice();
  let cur = lists[0];
  for (let k = 1; k < lists.length; k++) {
    const next = lists[k];
    if (!next.length) continue;
    if (!cur.length) {
      cur = next;
      continue;
    }
    const merged = [];
    let i = 0;
    let j = 0;
    while (i < cur.length && j < next.length) {
      const a = cur[i];
      const b = next[j];
      if (a === b) {
        merged.push(a);
        i++;
        j++;
      } else if (a < b) {
        merged.push(a);
        i++;
      } else {
        merged.push(b);
        j++;
      }
    }
    while (i < cur.length) merged.push(cur[i++]);
    while (j < next.length) merged.push(next[j++]);
    cur = merged;
  }
  return cur === lists[0] ? cur.slice() : cur;
}
__name(unionSorted, "unionSorted");
var TableIndex = class {
  static {
    __name(this, "TableIndex");
  }
  db;
  version = 0;
  docRef = null;
  orderedIds = null;
  parentPage = "";
  nested = false;
  schemaSig = "";
  activeRecords = [];
  titles = [];
  idToActivePos = /* @__PURE__ */ new Map();
  colMap = /* @__PURE__ */ new Map();
  // Pre-classified column groups for zero-overhead type-pruned full-text search
  strCols = [];
  arrCols = [];
  dateCols = [];
  numCols = [];
  boolCols = [];
  idCols = [];
  metaDateCols = [];
  computedCols = [];
  // Per-computed-column cache only (zero waste for raw properties)
  computedCache = /* @__PURE__ */ new Map();
  // Lazy sort key cache (Schwartzian Transform)
  sortCache = /* @__PURE__ */ new Map();
  // Lazy inverted posting index for high-selectivity discrete columns (select/status/multi/check/person/relation)
  invertedCache = /* @__PURE__ */ new Map();
  // Prefix-narrowing search cache (works with or without filters/subitems!)
  lastSearchScope = "";
  lastSearchQuery = "";
  lastSearchMatches = null;
  // LRU query cache & aggregate cache
  queryLRU = [];
  aggCache = /* @__PURE__ */ new Map();
  groupCache = /* @__PURE__ */ new Map();
  constructor(db) {
    this.db = db;
  }
  // Moving interior cards can leave the first, middle and last IDs unchanged.
  // Compare the exact order on queries, never on the cell-patch path.
  sameOrder() {
    const { order, page, subitems } = this.db;
    const ids = this.orderedIds;
    if (!ids || ids.length !== order.length || page !== this.parentPage || !!subitems !== this.nested) return false;
    for (let i = 0; i < ids.length; i++) if (ids[i] !== order[i]) return false;
    return true;
  }
  computeSchemaSig() {
    let s = String(this.db.columns.length);
    for (let i = 0; i < this.db.columns.length; i++) {
      const c = this.db.columns[i];
      s += "|" + c.id + ":" + c.name + ":" + (c.target || "") + ":" + (c.prefix || "") + ":" + c.type + ":" + (c.formula || "") + ":" + (c.rel || "") + ":" + (c.prop || "") + ":" + (c.aggregation || "");
      if (c.options?.length) {
        s += "[" + c.options.map((o) => o.name).join(",") + "]";
      }
    }
    return s;
  }
  ensureSynced(doc, evaluator) {
    const sSig = this.computeSchemaSig();
    const orderChanged = this.docRef !== doc || !this.sameOrder();
    const schemaChanged = sSig !== this.schemaSig;
    if (!orderChanged && !schemaChanged) return;
    this.docRef = doc;
    this.schemaSig = sSig;
    if (schemaChanged || this.colMap.size === 0) {
      this.colMap.clear();
      for (let i = 0; i < this.db.columns.length; i++) {
        this.colMap.set(this.db.columns[i].id, this.db.columns[i]);
      }
      this.classifySearchColumns();
    }
    if (orderChanged) {
      this.orderedIds = this.db.order.slice();
      this.parentPage = this.db.page;
      this.nested = !!this.db.subitems;
      this.rebuildActiveRecords(doc, evaluator);
    }
    this.clearDerivedCaches();
    this.version++;
  }
  rebuildActiveRecords(doc, evaluator) {
    const trashedFn = evaluator.trashed || defaultTrashed;
    const order = this.db.order;
    const pageId = this.db.page;
    const active = [];
    const posMap = /* @__PURE__ */ new Map();
    for (let i = 0; i < order.length; i++) {
      const id = order[i];
      const p = doc.pages[id];
      if (!p || p.trash || p.template) continue;
      if (p.parent !== pageId && trashedFn(doc, p)) continue;
      if (evaluator.canViewRecord && !evaluator.canViewRecord(id)) continue;
      posMap.set(id, active.length);
      active.push(p);
    }
    this.titles = active.map((p) => p.title);
    this.activeRecords = active;
    this.idToActivePos = posMap;
  }
  clearDerivedCaches() {
    this.computedCache.clear();
    this.sortCache.clear();
    this.invertedCache.clear();
    this.lastSearchScope = "";
    this.lastSearchQuery = "";
    this.lastSearchMatches = null;
    this.queryLRU.length = 0;
    this.aggCache.clear();
    this.groupCache.clear();
  }
  invalidateAll() {
    this.orderedIds = null;
    this.schemaSig = "";
    this.clearDerivedCaches();
    this.version++;
  }
  /**
   * O(1) incremental invalidation when a single record changes.
   */
  invalidateRecord(doc, recordId, colIds, _evaluator, exactCols = false) {
    const pos = this.idToActivePos.get(recordId);
    if (pos === void 0) {
      this.invalidateAll();
      return;
    }
    const p = doc.pages[recordId];
    if (!p || p.trash || p.template) {
      this.invalidateAll();
      return;
    }
    this.activeRecords[pos] = p;
    this.titles[pos] = p.title;
    this.version++;
    this.queryLRU.length = 0;
    this.aggCache.clear();
    this.groupCache.clear();
    this.lastSearchScope = "";
    this.lastSearchMatches = null;
    if (!colIds || !colIds.length) {
      this.computedCache.clear();
      this.sortCache.clear();
      this.invertedCache.clear();
      return;
    }
    const colSet = new Set(colIds);
    if (!exactCols) {
      for (let i = 0; i < this.db.columns.length; i++) {
        const c = this.db.columns[i];
        if (COMPUTED_TYPES.has(c.type)) colSet.add(c.id);
      }
    }
    for (const cid of colSet) {
      this.computedCache.get(cid)?.delete(pos);
      this.invertedCache.delete(cid);
      for (const sk of [...this.sortCache.keys()]) {
        if (sk.startsWith(cid + ":")) this.sortCache.delete(sk);
      }
    }
  }
  getActiveRecords() {
    return this.activeRecords;
  }
  readCellFast(doc, pos, col, evaluator) {
    if (!COMPUTED_TYPES.has(col.type)) {
      return readDirectCell(this.activeRecords[pos], col);
    }
    let map = this.computedCache.get(col.id);
    if (!map) {
      map = /* @__PURE__ */ new Map();
      this.computedCache.set(col.id, map);
    }
    if (map.has(pos)) return map.get(pos);
    const val = evaluator.cell(doc, this.activeRecords[pos], col);
    map.set(pos, val);
    return val;
  }
  classifySearchColumns() {
    this.strCols = [];
    this.arrCols = [];
    this.dateCols = [];
    this.numCols = [];
    this.boolCols = [];
    this.idCols = [];
    this.metaDateCols = [];
    this.computedCols = [];
    const byName = /* @__PURE__ */ new Map();
    for (let i = 0; i < this.db.columns.length; i++) {
      byName.set(this.db.columns[i].name, this.db.columns[i]);
    }
    const numericRollups = /* @__PURE__ */ new Set([
      "count",
      "count_values",
      "count_unique",
      "count_empty",
      "count_not_empty",
      "sum",
      "avg",
      "median",
      "min",
      "max",
      "range",
      "percent_empty",
      "percent_not_empty",
      "percent_checked",
      "percent_unchecked"
    ]);
    const numericMemo = /* @__PURE__ */ new Map();
    const isNumericCol = /* @__PURE__ */ __name((col, visiting = /* @__PURE__ */ new Set()) => {
      if (numericMemo.has(col.id)) return numericMemo.get(col.id);
      if (col.type === "number") return true;
      if (col.type === "rollup") {
        const res2 = numericRollups.has(col.aggregation || "count");
        numericMemo.set(col.id, res2);
        return res2;
      }
      if (col.type !== "formula") return false;
      if (visiting.has(col.id)) return false;
      visiting.add(col.id);
      const f = (col.formula || "").trim();
      if (!f) {
        numericMemo.set(col.id, true);
        return true;
      }
      let validProps = true;
      const stripped = f.replace(/\bprop\s*\(\s*(?:"([^"]*)"|'([^']*)')\s*\)/g, (_m, a, b) => {
        const ref = byName.get(a || b || "");
        if (!ref || !isNumericCol(ref, visiting)) validProps = false;
        return " 0 ";
      });
      visiting.delete(col.id);
      if (!validProps || /['"]/.test(stripped)) {
        numericMemo.set(col.id, false);
        return false;
      }
      const math = stripped.replace(/\b(?:round|floor|ceil|abs|min|max|sqrt|pow)\s*(?=\()/gi, "");
      const res = /^[0-9+*/%^().,\s-]+$/.test(math);
      numericMemo.set(col.id, res);
      return res;
    }, "isNumericCol");
    for (let i = 0; i < this.db.columns.length; i++) {
      const c = this.db.columns[i];
      const t = c.type;
      if (t === "title") continue;
      if (t === "text" || t === "select" || t === "status" || t === "url" || t === "email" || t === "phone") {
        this.strCols.push(c);
      } else if (t === "multi" || t === "relation" || t === "file" || t === "person") {
        this.arrCols.push(c);
      } else if (t === "date") {
        this.dateCols.push(c);
      } else if (t === "number") {
        this.numCols.push(c);
      } else if (t === "check") {
        this.boolCols.push(c);
      } else if (t === "id") {
        this.idCols.push({ col: c, prefixLower: (c.prefix || "").toLowerCase() });
      } else if (t === "created" || t === "updated") {
        this.metaDateCols.push(c);
      } else if (t === "rollup" || t === "formula") {
        this.computedCols.push({ col: c, numericOnly: isNumericCol(c) });
      }
    }
  }
  prepareSearchPlan(q) {
    const hasCase = q.toUpperCase() !== q;
    const canMatchNum = /^[0-9e.+\-%, ]+$/.test(q);
    const canMatchBool = "true".includes(q) || "false".includes(q);
    const canMatchDate = /^[0-9t:.\-z→ ]+$/.test(q);
    const canMatchId = canMatchNum || this.idCols.some((ic) => ic.prefixLower ? ic.prefixLower.includes(q) || q.includes("-") : false);
    const canMatchNumericComputed = canMatchNum || q.includes("\u26A0");
    return { q, hasCase, canMatchNum, canMatchBool, canMatchDate, canMatchId, canMatchNumericComputed };
  }
  rowMatchesSearch(doc, pos, plan, evaluator) {
    const { q, hasCase } = plan;
    const p = this.activeRecords[pos];
    if (p.title) {
      if (hasCase ? p.title.toLowerCase().includes(q) : p.title.includes(q)) return true;
    }
    const props = p.props;
    const strCols = this.strCols;
    for (let i = 0; i < strCols.length; i++) {
      const raw = props[strCols[i].id];
      if (typeof raw === "string" && raw.length >= q.length) {
        if (hasCase ? raw.toLowerCase().includes(q) : raw.includes(q)) return true;
      }
    }
    const arrCols = this.arrCols;
    for (let i = 0; i < arrCols.length; i++) {
      const c = arrCols[i];
      const raw = props[c.id];
      if (!Array.isArray(raw) || !raw.length) continue;
      if (raw.length > 1 && q.includes(",") && evaluator.display(doc, p, c).toLowerCase().includes(q)) return true;
      const t = c.type;
      if (t === "multi") {
        for (let j = 0; j < raw.length; j++) {
          const s = String(raw[j]);
          if (hasCase ? s.toLowerCase().includes(q) : s.includes(q)) return true;
        }
      } else if (t === "relation") {
        for (let j = 0; j < raw.length; j++) {
          const relTitle = doc.pages[String(raw[j])]?.title;
          if (relTitle && (hasCase ? relTitle.toLowerCase().includes(q) : relTitle.includes(q))) return true;
        }
      } else if (t === "file") {
        for (let j = 0; j < raw.length; j++) {
          const fname = raw[j]?.name;
          if (fname && (hasCase ? fname.toLowerCase().includes(q) : fname.includes(q))) return true;
        }
      } else {
        const s = evaluator.display(doc, p, c);
        if (s && (hasCase ? s.toLowerCase().includes(q) : s.includes(q))) return true;
      }
    }
    if (plan.canMatchDate) {
      const dateCols = this.dateCols;
      for (let i = 0; i < dateCols.length; i++) {
        const raw = props[dateCols[i].id];
        if (!raw) continue;
        if (typeof raw === "string") {
          if (hasCase ? raw.toLowerCase().includes(q) : raw.includes(q)) return true;
        } else if (typeof raw === "object") {
          const d = raw;
          if (q.includes("\u2192") && stringifyValue(d).toLowerCase().includes(q)) return true;
          if (d.start && (hasCase ? d.start.toLowerCase().includes(q) : d.start.includes(q))) return true;
          if (d.end && (hasCase ? d.end.toLowerCase().includes(q) : d.end.includes(q))) return true;
        }
      }
      const metaCols = this.metaDateCols;
      for (let i = 0; i < metaCols.length; i++) {
        const c = metaCols[i];
        const iso = new Date(c.type === "created" ? p.created : p.updated).toISOString();
        if (iso.toLowerCase().includes(q)) return true;
      }
    }
    if (plan.canMatchNum) {
      const numCols = this.numCols;
      for (let i = 0; i < numCols.length; i++) {
        const raw = props[numCols[i].id];
        if (raw != null && raw !== "" && String(raw).includes(q)) return true;
      }
    }
    if (plan.canMatchBool) {
      const boolCols = this.boolCols;
      for (let i = 0; i < boolCols.length; i++) {
        const raw = !!props[boolCols[i].id];
        if ((raw ? "true" : "false").includes(q)) return true;
      }
    }
    if (plan.canMatchId) {
      const idCols = this.idCols;
      for (let i = 0; i < idCols.length; i++) {
        const { col: c } = idCols[i];
        const idStr = (c.prefix ? c.prefix + "-" : "") + (p.num ?? "");
        if (hasCase ? idStr.toLowerCase().includes(q) : idStr.includes(q)) return true;
      }
    }
    const computedCols = this.computedCols;
    for (let i = 0; i < computedCols.length; i++) {
      const { col: c, numericOnly } = computedCols[i];
      if (numericOnly && !plan.canMatchNumericComputed) continue;
      const val = this.readCellFast(doc, pos, c, evaluator);
      if (val != null && val !== "") {
        const s = stringifyValue(val);
        if (hasCase ? s.toLowerCase().includes(q) : s.includes(q)) return true;
      }
    }
    return false;
  }
  getSortColumnCache(doc, col, customOrder, evaluator) {
    const customKey = customOrder?.join("") || "";
    const key = `${col.id}:${customKey}`;
    const cached = this.sortCache.get(key);
    if (cached && cached.version === this.version) return cached;
    const rows = this.activeRecords;
    const n = rows.length;
    const emptyFlags = new Uint8Array(n);
    const isSelectOrder = !!(customOrder?.length || col.type === "select" || col.type === "status");
    if (isSelectOrder) {
      const orderList = customOrder?.length ? customOrder : (col.options || []).map((o) => o.name);
      const rank = /* @__PURE__ */ new Map();
      for (let i = 0; i < orderList.length; i++) rank.set(orderList[i], i);
      const nums2 = new Float64Array(n);
      const cid = col.id;
      for (let i = 0; i < n; i++) {
        const raw = rows[i].props[cid];
        if (raw == null || raw === "") {
          emptyFlags[i] = 1;
          nums2[i] = -1;
        } else {
          const idx = rank.get(typeof raw === "string" ? raw : stringifyValue(raw));
          nums2[i] = idx !== void 0 ? idx : -1;
        }
      }
      const entry2 = { colId: col.id, version: this.version, kind: "opt", emptyFlags, nums: nums2, customKey };
      this.sortCache.set(key, entry2);
      return entry2;
    }
    if (col.type === "number" || col.type === "check") {
      const nums2 = new Float64Array(n);
      const cid = col.id;
      const isCheck = col.type === "check";
      for (let i = 0; i < n; i++) {
        const raw = rows[i].props[cid];
        if (isCheck) {
          nums2[i] = raw ? 1 : 0;
        } else if (raw == null || raw === "") {
          emptyFlags[i] = 1;
          nums2[i] = NaN;
        } else {
          nums2[i] = Number(raw);
        }
      }
      const entry2 = { colId: col.id, version: this.version, kind: "num", emptyFlags, nums: nums2 };
      this.sortCache.set(key, entry2);
      return entry2;
    }
    const strs = new Array(n);
    const nums = new Float64Array(n);
    let allNumericOrEmpty = COMPUTED_TYPES.has(col.type);
    const useDisplay = col.type === "relation" || col.type === "person";
    for (let i = 0; i < n; i++) {
      const raw = this.readCellFast(doc, i, col, evaluator);
      if (isEmptyValue(raw)) {
        emptyFlags[i] = 1;
        strs[i] = "";
        nums[i] = NaN;
        continue;
      }
      if (typeof raw === "number" || typeof raw === "boolean") {
        nums[i] = Number(raw);
        strs[i] = String(raw);
      } else {
        allNumericOrEmpty = false;
        nums[i] = NaN;
        strs[i] = useDisplay ? evaluator.display(doc, rows[i], col) : stringifyValue(raw);
      }
    }
    const entry = allNumericOrEmpty ? { colId: col.id, version: this.version, kind: "num", emptyFlags, nums } : { colId: col.id, version: this.version, kind: "str", emptyFlags, strs, nums };
    this.sortCache.set(key, entry);
    return entry;
  }
  getInvertedIndex(col) {
    const cached = this.invertedCache.get(col.id);
    if (cached && cached.version === this.version) return cached;
    const postings = /* @__PURE__ */ new Map();
    const emptyPos = [];
    const rows = this.activeRecords;
    const cid = col.id;
    const t = col.type;
    if (t === "check") {
      const yes = [];
      const no = [];
      for (let i = 0; i < rows.length; i++) {
        if (rows[i].props[cid]) yes.push(i);
        else no.push(i);
      }
      postings.set("true", yes);
      postings.set("false", no);
    } else if (t === "select" || t === "status") {
      const rawBuckets = /* @__PURE__ */ new Map();
      for (let i = 0; i < rows.length; i++) {
        const raw = rows[i].props[cid];
        if (raw == null || raw === "") {
          emptyPos.push(i);
          continue;
        }
        if (Array.isArray(raw) && raw.length === 0) {
          emptyPos.push(i);
          continue;
        }
        const s = typeof raw === "string" ? raw : stringifyValue(raw);
        let bucket = rawBuckets.get(s);
        if (!bucket) {
          bucket = [];
          rawBuckets.set(s, bucket);
        }
        bucket.push(i);
      }
      for (const [rawKey, bucket] of rawBuckets) {
        const lower = rawKey.toLowerCase();
        const prev = postings.get(lower);
        postings.set(lower, prev ? unionSorted([prev, bucket]) : bucket);
      }
    } else {
      const rawBuckets = /* @__PURE__ */ new Map();
      for (let i = 0; i < rows.length; i++) {
        const raw = rows[i].props[cid];
        if (!Array.isArray(raw) || raw.length === 0) {
          emptyPos.push(i);
          continue;
        }
        for (let j = 0; j < raw.length; j++) {
          const item = raw[j];
          const s = typeof item === "string" ? item : stringifyValue(item);
          let bucket = rawBuckets.get(s);
          if (!bucket) {
            bucket = [];
            rawBuckets.set(s, bucket);
          }
          if (bucket.length === 0 || bucket[bucket.length - 1] !== i) bucket.push(i);
        }
      }
      for (const [rawKey, bucket] of rawBuckets) {
        const lower = rawKey.toLowerCase();
        const prev = postings.get(lower);
        postings.set(lower, prev ? unionSorted([prev, bucket]) : bucket);
      }
    }
    const idx = { version: this.version, postings, emptyPos };
    this.invertedCache.set(cid, idx);
    return idx;
  }
  resolveIndexedLeaf(leaf) {
    const col = leaf.col;
    if (!col || !INDEXABLE_COL_TYPES.has(col.type)) return null;
    const op = leaf.op;
    const t = col.type;
    if (op === "empty") {
      if (t === "check") return null;
      return this.getInvertedIndex(col).emptyPos;
    }
    if (t === "check") {
      if (op === "checked") return this.getInvertedIndex(col).postings.get("true") || [];
      if (op === "unchecked") return this.getInvertedIndex(col).postings.get("false") || [];
      return null;
    }
    if (leaf.isEmptyTarget) return null;
    if (t === "select" || t === "status") {
      if (op === "eq") return this.getInvertedIndex(col).postings.get(leaf.strLower) || [];
      return null;
    }
    if (op === "eq" || op === "contains") {
      return this.getInvertedIndex(col).postings.get(leaf.strLower) || [];
    }
    return null;
  }
  resolveIndexedCandidates(node) {
    if (this.activeRecords.length < INVERTED_INDEX_MIN_ROWS || !node.children.length) {
      return { candidates: null, residual: node };
    }
    if (!node.isOr) {
      const indexedLists = [];
      const remaining = [];
      for (let i = 0; i < node.children.length; i++) {
        const child = node.children[i];
        if (!child.isGroup) {
          const list = this.resolveIndexedLeaf(child);
          if (list !== null) indexedLists.push(list);
          else remaining.push(child);
        } else {
          const sub = this.resolveIndexedCandidates(child);
          if (sub.candidates !== null && !sub.residual) indexedLists.push(sub.candidates);
          else remaining.push(child);
        }
      }
      if (!indexedLists.length) return { candidates: null, residual: node };
      indexedLists.sort((a, b) => a.length - b.length);
      let candidates = indexedLists[0];
      for (let i = 1; i < indexedLists.length; i++) {
        candidates = intersectSorted(candidates, indexedLists[i]);
        if (!candidates.length) break;
      }
      const residual = remaining.length ? { isGroup: true, isOr: false, children: remaining } : null;
      return { candidates, residual };
    }
    const unionLists = [];
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i];
      if (!child.isGroup) {
        const list = this.resolveIndexedLeaf(child);
        if (list === null) return { candidates: null, residual: node };
        unionLists.push(list);
      } else {
        const sub = this.resolveIndexedCandidates(child);
        if (sub.candidates === null || sub.residual) return { candidates: null, residual: node };
        unionLists.push(sub.candidates);
      }
    }
    return { candidates: unionSorted(unionLists), residual: null };
  }
  getCachedGroup(doc, rows, col, evaluator, showEmpty = false) {
    this.ensureSynced(doc, evaluator);
    const isFullActive = rows.length === this.activeRecords.length && (rows.length === 0 || rows[0] === this.activeRecords[0]);
    const cacheKey = isFullActive ? `${this.version}:${col?.id || ""}:${showEmpty ? 1 : 0}` : "";
    if (cacheKey && this.groupCache.has(cacheKey)) {
      return this.groupCache.get(cacheKey).map(([k, list]) => [k, list.slice()]);
    }
    const grouped = groupRows(doc, rows, col, evaluator, showEmpty);
    if (cacheKey) {
      if (this.groupCache.size > 16) this.groupCache.clear();
      this.groupCache.set(cacheKey, grouped.map(([k, list]) => [k, list.slice()]));
    }
    return grouped;
  }
  query(doc, view, evaluator, opts = {}) {
    this.ensureSynced(doc, evaluator);
    for (let i = 0; i < this.activeRecords.length; i++) {
      const p = this.activeRecords[i];
      if (p.title !== this.titles[i]) this.invalidateRecord(doc, p.id);
    }
    const q = (opts.search || "").trim().toLowerCase();
    const filters = activeFilterNodes(view.filters);
    const logic = view.logic === "or" ? "or" : "and";
    const sorts = view.sorts || [];
    const subitems = view.subitems || "";
    const dayCtx = createDayContext();
    const filtersSig = filters.length ? JSON.stringify(filters) : "";
    const searchScope = `${this.version}|${dayCtx.today}|${subitems}|${logic}|${filtersSig}`;
    const cacheKey = opts.bypassCache ? "" : `${searchScope}|${q}|${sorts.length ? JSON.stringify(sorts) : ""}`;
    if (cacheKey) {
      for (let i = this.queryLRU.length - 1; i >= 0; i--) {
        if (this.queryLRU[i].key === cacheKey) {
          const hit = this.queryLRU[i];
          if (i !== this.queryLRU.length - 1) {
            this.queryLRU.splice(i, 1);
            this.queryLRU.push(hit);
          }
          return hit.rows.slice();
        }
      }
    }
    const active = this.activeRecords;
    const pageId = this.db.page;
    const compiledRoot = filters.length ? compileFilterNode({ logic, filters }, this.colMap, dayCtx) : null;
    const usePrefixCandidates = !!q && this.lastSearchScope === searchScope && this.lastSearchMatches !== null && this.lastSearchQuery.length > 0 && q.startsWith(this.lastSearchQuery);
    const matchedIndices = [];
    const checkCancelled = opts.isCancelled;
    const checkParents = subitems === "parents";
    const checkChildren = subitems === "children";
    const searchPlan = q ? this.prepareSearchPlan(q) : null;
    if (usePrefixCandidates && searchPlan) {
      const prev = this.lastSearchMatches;
      for (let i = 0; i < prev.length; i++) {
        const pos = prev[i];
        if (this.rowMatchesSearch(doc, pos, searchPlan, evaluator)) matchedIndices.push(pos);
      }
      this.lastSearchQuery = q;
      this.lastSearchMatches = matchedIndices.slice();
    } else if (!compiledRoot && !searchPlan && !checkParents && !checkChildren) {
      if (!sorts.length) {
        const out2 = active.slice();
        if (cacheKey) {
          this.queryLRU.push({ key: cacheKey, rows: out2 });
          if (this.queryLRU.length > LRU_CAPACITY) this.queryLRU.shift();
        }
        return out2.slice();
      }
      for (let i = 0; i < active.length; i++) matchedIndices.push(i);
    } else {
      const indexed = compiledRoot ? this.resolveIndexedCandidates(compiledRoot) : { candidates: null, residual: null };
      if (indexed.candidates !== null) {
        const cand = indexed.candidates;
        const residual = indexed.residual;
        for (let k = 0; k < cand.length; k++) {
          if ((k & 8191) === 0 && checkCancelled?.()) return [];
          const pos = cand[k];
          const p = active[pos];
          if (checkParents && p.parent !== pageId) continue;
          if (checkChildren && p.parent === pageId) continue;
          if (residual && !this.evalCompiledGroup(doc, pos, residual, dayCtx, evaluator)) continue;
          if (searchPlan && !this.rowMatchesSearch(doc, pos, searchPlan, evaluator)) continue;
          matchedIndices.push(pos);
        }
      } else {
        for (let i = 0; i < active.length; i++) {
          if ((i & 8191) === 0 && checkCancelled?.()) return [];
          const p = active[i];
          if (checkParents && p.parent !== pageId) continue;
          if (checkChildren && p.parent === pageId) continue;
          if (compiledRoot && !this.evalCompiledGroup(doc, i, compiledRoot, dayCtx, evaluator)) continue;
          if (searchPlan && !this.rowMatchesSearch(doc, i, searchPlan, evaluator)) continue;
          matchedIndices.push(i);
        }
      }
      if (searchPlan) {
        this.lastSearchScope = searchScope;
        this.lastSearchQuery = q;
        this.lastSearchMatches = matchedIndices.slice();
      }
    }
    if (checkCancelled?.()) return [];
    if (sorts.length && matchedIndices.length > 1) {
      const sortSpecs = [];
      for (let i = 0; i < sorts.length; i++) {
        const s = sorts[i];
        const c = this.colMap.get(s.col);
        if (!c) continue;
        sortSpecs.push({
          cache: this.getSortColumnCache(doc, c, s.customOrder, evaluator),
          desc: !!s.desc
        });
      }
      if (sortSpecs.length) {
        const specCount = sortSpecs.length;
        matchedIndices.sort((ia, ib) => {
          for (let k = 0; k < specCount; k++) {
            const { cache, desc } = sortSpecs[k];
            const ea = cache.emptyFlags[ia];
            const eb = cache.emptyFlags[ib];
            if (ea || eb) {
              if (ea !== eb) return ea ? 1 : -1;
              continue;
            }
            let cmp = 0;
            if (cache.kind === "num" || cache.kind === "opt") {
              cmp = cache.nums[ia] - cache.nums[ib];
            } else {
              const na = cache.nums[ia];
              const nb = cache.nums[ib];
              if (Number.isFinite(na) && Number.isFinite(nb)) {
                cmp = na - nb;
              } else {
                const sa = cache.strs[ia];
                const sb = cache.strs[ib];
                if (sa !== sb) cmp = collator.compare(sa, sb);
              }
            }
            if (cmp !== 0) return desc ? -cmp : cmp;
          }
          return ia - ib;
        });
      }
    }
    const out = new Array(matchedIndices.length);
    for (let i = 0; i < matchedIndices.length; i++) {
      out[i] = active[matchedIndices[i]];
    }
    if (cacheKey) {
      this.queryLRU.push({ key: cacheKey, rows: out });
      if (this.queryLRU.length > LRU_CAPACITY) this.queryLRU.shift();
    }
    return out.slice();
  }
  evalCompiledGroup(doc, pos, group, dayCtx, evaluator) {
    const list = group.children;
    const len = list.length;
    if (!len) return true;
    const isOr = group.isOr;
    for (let i = 0; i < len; i++) {
      const node = list[i];
      const ok = node.isGroup ? this.evalCompiledGroup(doc, pos, node, dayCtx, evaluator) : this.evalCompiledLeaf(doc, pos, node, dayCtx, evaluator);
      if (isOr && ok) return true;
      if (!isOr && !ok) return false;
    }
    return !isOr;
  }
  evalCompiledLeaf(doc, pos, leaf, dayCtx, evaluator) {
    const col = leaf.col;
    if (!col) return true;
    const raw = this.readCellFast(doc, pos, col, evaluator);
    const op = leaf.op;
    if (op === "empty") return isEmptyValue(raw);
    if (op === "notEmpty") return !isEmptyValue(raw);
    if (op === "checked") return !!raw;
    if (op === "unchecked") return !raw;
    if (leaf.isDate) {
      const [startRaw, endRaw] = extractDayRange(raw);
      const rStart = startRaw ? col.type === "date" ? startRaw.slice(0, 10) : localDayKey(new Date(startRaw)) : "";
      const rEnd = endRaw ? col.type === "date" ? endRaw.slice(0, 10) : localDayKey(new Date(endRaw)) : rStart;
      if (op === "next7") return Boolean(rStart) && rEnd >= dayCtx.today && rStart <= dayCtx.next7;
      if (op === "last7") return Boolean(rStart) && rEnd >= dayCtx.last7 && rStart <= dayCtx.today;
      if (op === "thisMonth") return Boolean(rStart) && rEnd.slice(0, 7) >= dayCtx.thisMonth && rStart.slice(0, 7) <= dayCtx.thisMonth;
      if (op === "lastMonth") return Boolean(rStart) && rEnd.slice(0, 7) >= dayCtx.lastMonth && rStart.slice(0, 7) <= dayCtx.lastMonth;
      if (op === "thisWeek") return Boolean(rStart) && rEnd >= dayCtx.weekStart && rStart <= dayCtx.weekEnd;
      if (op === "between") {
        if (!rStart) return false;
        return rEnd >= leaf.strLower && rStart <= (leaf.strEndLower || leaf.strLower);
      }
      if (leaf.isEmptyTarget) return true;
      const b2 = leaf.strLower;
      switch (op) {
        case "eq":
          return Boolean(rStart) && b2 >= rStart && b2 <= rEnd;
        case "neq":
          return !rStart || b2 < rStart || b2 > rEnd;
        case "gt":
          return Boolean(rStart) && rStart > b2;
        case "gte":
          return Boolean(rStart) && rEnd >= b2;
        case "lt":
          return Boolean(rStart) && rStart < b2;
        case "lte":
          return Boolean(rStart) && rStart <= b2;
        case "contains":
          return rStart.includes(b2) || rEnd.includes(b2);
        case "excludes":
          return !rStart.includes(b2) && !rEnd.includes(b2);
        default:
          return true;
      }
    }
    if (op === "between") {
      if (isEmptyValue(raw)) return false;
      const n = Number(raw);
      return Number.isFinite(n) && Number.isFinite(leaf.numValue) && Number.isFinite(leaf.numEndValue) && n >= leaf.numValue && n <= leaf.numEndValue;
    }
    if (leaf.isEmptyTarget) return true;
    if ((leaf.isNumCol || typeof raw === "number") && !isEmptyValue(raw)) {
      const a2 = Number(raw);
      const b2 = leaf.numValue;
      switch (op) {
        case "eq":
          return a2 === b2;
        case "neq":
          return a2 !== b2;
        case "gt":
          return a2 > b2;
        case "gte":
          return a2 >= b2;
        case "lt":
          return a2 < b2;
        case "lte":
          return a2 <= b2;
        case "contains":
          return String(a2).includes(leaf.strLower);
        case "excludes":
          return !String(a2).includes(leaf.strLower);
        case "starts":
          return String(a2).startsWith(leaf.strLower);
        case "ends":
          return String(a2).endsWith(leaf.strLower);
        default:
          return true;
      }
    }
    const b = leaf.strLower;
    if (Array.isArray(raw)) {
      let eq = false;
      for (let i = 0; i < raw.length; i++) {
        if (stringifyValue(raw[i]).toLowerCase() === b) {
          eq = true;
          break;
        }
      }
      if (op === "eq") return eq;
      if (op === "neq") return !eq;
      if (col.type !== "file") {
        if (op === "contains") return eq;
        if (op === "excludes") return !eq;
      }
      const joined = stringifyValue(raw).toLowerCase();
      if (op === "contains") return joined.includes(b);
      if (op === "excludes") return !joined.includes(b);
      if (op === "starts") return joined.startsWith(b);
      if (op === "ends") return joined.endsWith(b);
      return true;
    }
    const a = typeof raw === "string" ? raw.toLowerCase() : stringifyValue(raw).toLowerCase();
    switch (op) {
      case "eq":
        return a === b;
      case "neq":
        return a !== b;
      case "contains":
        return a.includes(b);
      case "excludes":
        return !a.includes(b);
      case "starts":
        return a.startsWith(b);
      case "ends":
        return a.endsWith(b);
      case "gt":
        return !isEmptyValue(raw) && a > b;
      case "gte":
        return !isEmptyValue(raw) && a >= b;
      case "lt":
        return !isEmptyValue(raw) && a < b;
      case "lte":
        return !isEmptyValue(raw) && a <= b;
      default:
        return true;
    }
  }
  getCachedAggregate(colId, mode, rowCount) {
    if (rowCount !== this.activeRecords.length) return { hit: false, value: null };
    const key = `${this.version}:${colId}:${mode}`;
    return this.aggCache.has(key) ? { hit: true, value: this.aggCache.get(key) } : { hit: false, value: null };
  }
  setCachedAggregate(colId, mode, rowCount, value) {
    if (rowCount !== this.activeRecords.length) return;
    this.aggCache.set(`${this.version}:${colId}:${mode}`, value);
  }
  aggregateColumn(doc, rows, col, mode, evaluator) {
    this.ensureSynced(doc, evaluator);
    const isFullActive = rows.length === this.activeRecords.length;
    const cacheKey = isFullActive ? `${this.version}:${col.id}:${mode}` : "";
    if (cacheKey && this.aggCache.has(cacheKey)) {
      return this.aggCache.get(cacheKey);
    }
    const vals = new Array(rows.length);
    for (let i = 0; i < rows.length; i++) {
      const pos = this.idToActivePos.get(rows[i].id);
      vals[i] = pos !== void 0 ? this.readCellFast(doc, pos, col, evaluator) : evaluator.cell(doc, rows[i], col);
    }
    const result = aggregateValues(vals, mode);
    if (cacheKey) this.aggCache.set(cacheKey, result);
    return result;
  }
};
function evaluateFilterMatch(raw, c, f, dayCtx = createDayContext()) {
  if (!c) return true;
  const arr = Array.isArray(raw);
  let a = typeof raw === "object" && raw !== null && raw.start ? String(raw.start) : stringifyValue(raw).toLowerCase();
  let b = stringifyValue(f.value).toLowerCase();
  const isDate = DATE_TYPES.has(c.type);
  if (f.op === "empty") return isEmptyValue(raw);
  if (f.op === "notEmpty") return !isEmptyValue(raw);
  if (f.op === "checked") return !!raw;
  if (f.op === "unchecked") return !raw;
  if (isDate) {
    const [startRaw, endRaw] = extractDayRange(raw);
    const rStart = startRaw ? c.type === "date" ? startRaw.slice(0, 10) : localDayKey(new Date(startRaw)) : "";
    const rEnd = endRaw ? c.type === "date" ? endRaw.slice(0, 10) : localDayKey(new Date(endRaw)) : rStart;
    const target = resolveRelativeDay(String(b), dayCtx.today, dayCtx.tomorrow, dayCtx.yesterday);
    switch (f.op) {
      case "next7":
        return Boolean(rStart) && rEnd >= dayCtx.today && rStart <= dayCtx.next7;
      case "last7":
        return Boolean(rStart) && rEnd >= dayCtx.last7 && rStart <= dayCtx.today;
      case "thisMonth":
        return Boolean(rStart) && rEnd.slice(0, 7) >= dayCtx.thisMonth && rStart.slice(0, 7) <= dayCtx.thisMonth;
      case "lastMonth":
        return Boolean(rStart) && rEnd.slice(0, 7) >= dayCtx.lastMonth && rStart.slice(0, 7) <= dayCtx.lastMonth;
      case "thisWeek":
        return Boolean(rStart) && rEnd >= dayCtx.weekStart && rStart <= dayCtx.weekEnd;
      case "between": {
        if (!rStart) return false;
        const endVal = resolveRelativeDay(stringifyValue(f.valueEnd).toLowerCase(), dayCtx.today, dayCtx.tomorrow, dayCtx.yesterday);
        return rEnd >= target && rStart <= (endVal || target);
      }
    }
    if (isEmptyValue(target)) return true;
    switch (f.op) {
      case "eq":
        return Boolean(rStart) && target >= rStart && target <= rEnd;
      case "neq":
        return !rStart || target < rStart || target > rEnd;
      case "gt":
        return Boolean(rStart) && rStart > target;
      case "gte":
        return Boolean(rStart) && rEnd >= target;
      case "lt":
        return Boolean(rStart) && rStart < target;
      case "lte":
        return Boolean(rStart) && rStart <= target;
      case "contains":
        return rStart.includes(target) || rEnd.includes(target);
      case "excludes":
        return !rStart.includes(target) && !rEnd.includes(target);
      default:
        return true;
    }
  }
  if (f.op === "between") {
    if (isEmptyValue(raw)) return false;
    const n = Number(raw);
    const lo = Number(b);
    const hi = Number(stringifyValue(f.valueEnd).toLowerCase());
    return Number.isFinite(n) && Number.isFinite(lo) && Number.isFinite(hi) && n >= lo && n <= hi;
  }
  if (isEmptyValue(b)) return true;
  if (!isEmptyValue(raw) && (c.type === "number" || typeof raw === "number")) {
    a = Number(raw);
    b = Number(b);
  }
  const eq = arr ? raw.some((x) => stringifyValue(x).toLowerCase() === b) : a === b;
  switch (f.op) {
    case "eq":
      return eq;
    case "neq":
      return !eq;
    case "contains":
      return arr && c.type !== "file" ? eq : String(a).includes(String(b));
    case "excludes":
      return arr && c.type !== "file" ? !eq : !String(a).includes(String(b));
    case "starts":
      return String(a).startsWith(String(b));
    case "ends":
      return String(a).endsWith(String(b));
    case "gt":
      return !isEmptyValue(raw) && a > b;
    case "gte":
      return !isEmptyValue(raw) && a >= b;
    case "lt":
      return !isEmptyValue(raw) && a < b;
    case "lte":
      return !isEmptyValue(raw) && a <= b;
    default:
      return true;
  }
}
__name(evaluateFilterMatch, "evaluateFilterMatch");
function aggregateValues(values, mode = "count") {
  const n = values.length;
  if (mode === "count") return n;
  if (mode === "checked" || mode === "unchecked" || mode === "percentChecked") {
    let checked = 0;
    for (let i = 0; i < n; i++) if (values[i]) checked++;
    if (mode === "checked") return checked;
    if (mode === "unchecked") return n - checked;
    return n ? Math.round(checked * 1e3 / n) / 10 + "%" : "\u2014";
  }
  if (mode === "sum" || mode === "avg" || mode === "min" || mode === "max" || mode === "range") {
    let sum = 0;
    let count = 0;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < n; i++) {
      const v = values[i];
      if (v == null || v === "" || Array.isArray(v) && v.length === 0) continue;
      const num = typeof v === "number" ? v : Number(v);
      if (Number.isFinite(num)) {
        count++;
        sum += num;
        if (num < lo) lo = num;
        if (num > hi) hi = num;
      }
    }
    if (mode === "sum") return Math.round(sum * 1e9) / 1e9;
    if (!count) return "";
    if (mode === "avg") return Math.round(sum / count * 1e4) / 1e4;
    if (mode === "min") return lo;
    if (mode === "max") return hi;
    return hi - lo;
  }
  const valid = [];
  for (let i = 0; i < n; i++) {
    if (!isEmptyValue(values[i])) valid.push(values[i]);
  }
  const ratio = /* @__PURE__ */ __name((num) => n ? Math.round(num * 1e3 / n) / 10 + "%" : "\u2014", "ratio");
  switch (mode) {
    case "all":
      return valid.flat();
    case "uniqueValues":
      return [...new Set(valid.flat())];
    case "empty":
      return n - valid.length;
    case "filled":
      return valid.length;
    case "unique": {
      const seen = /* @__PURE__ */ new Set();
      const flat = valid.flat();
      for (let i = 0; i < flat.length; i++) seen.add(stringifyValue(flat[i]));
      return seen.size;
    }
    case "percent":
      return ratio(valid.length);
    case "percentEmpty":
      return ratio(n - valid.length);
    case "earliest": {
      let best = "";
      for (let i = 0; i < valid.length; i++) {
        const d = extractDayRange(valid[i])[0];
        if (d && (!best || d < best)) best = d;
      }
      return best;
    }
    case "latest": {
      let best = "";
      for (let i = 0; i < valid.length; i++) {
        const [s, e] = extractDayRange(valid[i]);
        const d = e || s;
        if (d && (!best || d > best)) best = d;
      }
      return best;
    }
    case "sum":
    case "avg":
    case "median":
    case "min":
    case "max":
    case "range": {
      const nums = [];
      let sum = 0;
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < valid.length; i++) {
        const num = Number(valid[i]);
        if (Number.isFinite(num)) {
          nums.push(num);
          sum += num;
          if (num < lo) lo = num;
          if (num > hi) hi = num;
        }
      }
      if (mode === "sum") return Math.round(sum * 1e9) / 1e9;
      if (!nums.length) return "";
      if (mode === "avg") return Math.round(sum / nums.length * 1e4) / 1e4;
      if (mode === "min") return lo;
      if (mode === "max") return hi;
      if (mode === "range") return hi - lo;
      nums.sort((a, b) => a - b);
      return (nums[Math.floor((nums.length - 1) / 2)] + nums[Math.floor(nums.length / 2)]) / 2;
    }
    default:
      return "";
  }
}
__name(aggregateValues, "aggregateValues");
function groupRows(doc, rows, c, evaluator, showEmpty = false) {
  if (!c) return [["", rows]];
  const groups = /* @__PURE__ */ new Map();
  if (c.type === "select" || c.type === "multi" || c.type === "status") {
    for (const o of c.options || []) groups.set(o.name, []);
  }
  if (c.type === "check") {
    groups.set("false", []);
    groups.set("true", []);
  }
  const isDate = DATE_TYPES.has(c.type);
  const isComputed = COMPUTED_TYPES.has(c.type);
  for (let i = 0; i < rows.length; i++) {
    const p = rows[i];
    const v = isComputed ? evaluator.cell(doc, p, c) : readDirectCell(p, c);
    const keys = isEmptyValue(v) ? [""] : Array.isArray(v) ? v : [v];
    for (let j = 0; j < keys.length; j++) {
      let k = stringifyValue(keys[j]);
      if (isDate) k = c.type === "date" ? extractDayRange(keys[j])[0].slice(0, 10) : k ? localDayKey(new Date(k)) : "";
      let bucket = groups.get(k);
      if (!bucket) {
        bucket = [];
        groups.set(k, bucket);
      }
      bucket.push(p);
    }
  }
  if (!groups.size) groups.set("", []);
  const out = [];
  for (const entry of groups) {
    if (showEmpty || entry[1].length) out.push(entry);
  }
  return out;
}
__name(groupRows, "groupRows");
function groupRowsNested(doc, rows, primaryCol, subCol, evaluator, showEmpty = false) {
  const top = groupRows(doc, rows, primaryCol, evaluator, showEmpty);
  if (!subCol || subCol.id === primaryCol?.id) {
    return top.map(([key, items]) => ({ key, rows: items }));
  }
  return top.map(([key, items]) => ({
    key,
    rows: items,
    subGroups: groupRows(doc, items, subCol, evaluator, false).map(([subKey, subItems]) => ({
      key: subKey,
      rows: subItems
    }))
  }));
}
__name(groupRowsNested, "groupRowsNested");
var indexRegistry = /* @__PURE__ */ new WeakMap();
function getTableIndex(db) {
  let idx = indexRegistry.get(db);
  if (!idx) {
    idx = new TableIndex(db);
    indexRegistry.set(db, idx);
  }
  return idx;
}
__name(getTableIndex, "getTableIndex");
function invalidateDatabaseIndex(db) {
  if (!db) return;
  indexRegistry.get(db)?.invalidateAll();
}
__name(invalidateDatabaseIndex, "invalidateDatabaseIndex");
function invalidateRecordIndex(doc, db, recordId, colIds, evaluator, exactCols = false) {
  if (!db) return;
  indexRegistry.get(db)?.invalidateRecord(doc, recordId, colIds, evaluator, exactCols);
}
__name(invalidateRecordIndex, "invalidateRecordIndex");
function queryDatabase(doc, db, view, evaluator, opts = {}) {
  return getTableIndex(db).query(doc, view, evaluator, opts);
}
__name(queryDatabase, "queryDatabase");
var QuerySession = class {
  static {
    __name(this, "QuerySession");
  }
  latestToken = 0;
  pendingTimer = null;
  nextToken() {
    return ++this.latestToken;
  }
  cancel() {
    this.latestToken++;
    if (this.pendingTimer !== null) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
  }
  isCurrent(token) {
    return token === this.latestToken;
  }
  runSync(doc, db, view, evaluator, search = "") {
    const token = this.nextToken();
    const rows = queryDatabase(doc, db, view, evaluator, {
      search,
      token,
      isCancelled: /* @__PURE__ */ __name(() => token !== this.latestToken, "isCancelled")
    });
    return { token, rows, stale: token !== this.latestToken };
  }
  runDebounced(delayMs, exec) {
    if (this.pendingTimer !== null) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    const token = this.nextToken();
    if (delayMs <= 0) {
      queueMicrotask(() => {
        if (token === this.latestToken) exec(token, () => token !== this.latestToken);
      });
      return token;
    }
    this.pendingTimer = setTimeout(() => {
      this.pendingTimer = null;
      if (token === this.latestToken) exec(token, () => token !== this.latestToken);
    }, delayMs);
    return token;
  }
};
export {QuerySession, TableIndex, UNARY_FILTERS, activeFilterNodes, aggregateValues, evaluateFilterMatch, extractDayRange, getTableIndex, groupRows, groupRowsNested, invalidateDatabaseIndex, invalidateRecordIndex, isEmptyValue, localDayKey, queryDatabase, shiftDaysKey, stringifyValue}
