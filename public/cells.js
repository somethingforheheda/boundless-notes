// Auto-generated from web/cells.ts by ops/web-build.ts. Do not edit directly.
const cellKey = (y, x) => y + ":" + x;
const rectangle = (y, x, endY = y, endX = x) => ({
  top: Math.min(y, endY),
  left: Math.min(x, endX),
  bottom: Math.max(y, endY),
  right: Math.max(x, endX)
});
const multipleCells = (r) => r.top !== r.bottom || r.left !== r.right;
const intersects = (a, b) => a.top <= b.bottom && a.bottom >= b.top && a.left <= b.right && a.right >= b.left;
function eachCell(r, fn) {
  for (let y = r.top; y <= r.bottom; y++) for (let x = r.left; x <= r.right; x++) fn(y, x);
}
function spanIndex(b) {
  const map = /* @__PURE__ */ new Map();
  for (const region of b.merges || []) {
    const { top, left, bottom, right } = region;
    if (![top, left, bottom, right].every(Number.isSafeInteger) || top < 0 || left < 0 || bottom < top || right < left || bottom >= b.cells.length || right >= b.cells[0].length || !multipleCells(region)) throw Error("\u65E0\u6548\u7684\u5408\u5E76\u533A\u57DF");
    eachCell(region, (y, x) => {
      const k = cellKey(y, x);
      if (map.has(k)) throw Error("\u5408\u5E76\u533A\u57DF\u91CD\u53E0");
      map.set(k, region);
    });
  }
  return map;
}
function includeSpans(b, box) {
  let r = box;
  let changed = true;
  while (changed) {
    changed = false;
    for (const span of b.merges || []) {
      if (!intersects(r, span)) continue;
      if (span.top < r.top || span.bottom > r.bottom || span.left < r.left || span.right > r.right) {
        r = {
          top: Math.min(r.top, span.top),
          left: Math.min(r.left, span.left),
          bottom: Math.max(r.bottom, span.bottom),
          right: Math.max(r.right, span.right)
        };
        changed = true;
      }
    }
  }
  return r;
}
function unmergeCells(b, box) {
  if (b.merges) b.merges = b.merges.filter((r) => !intersects(r, box));
}
function mergeCells(b, box) {
  const r = includeSpans(b, box);
  if (!multipleCells(r)) return;
  unmergeCells(b, r);
  eachCell(r, (y, x) => {
    if (y !== r.top || x !== r.left) b.cells[y][x] = "";
  });
  (b.merges ??= []).push(r);
}
function colorCells(b, box, color, bg = false) {
  b.cellColors ??= {};
  eachCell(box, (y, x) => {
    const key = cellKey(y, x);
    if (!color) delete b.cellColors[key];
    else (b.cellColors[key] ??= {})[bg ? "bg" : "fg"] = color;
  });
}
function transformAxis(b, axis, action, index, from = -1) {
  const row = axis === "row", lo = row ? "top" : "left", hi = row ? "bottom" : "right";
  const m = b.cells.length, n = b.cells[0].length, length = row ? m : n;
  const indices = Array.from({ length }, (_, i) => i);
  const duplicate = action === "insert" && from >= 0;
  if (action === "insert") indices.splice(index, 0, -1);
  else if (action === "delete") {
    if (length <= 1) throw Error("\u8868\u683C\u81F3\u5C11\u4FDD\u7559\u4E00\u4E2A\u5355\u5143\u683C");
    indices.splice(index, 1);
  } else if (action === "move") {
    indices.splice(index, 0, indices.splice(from, 1)[0]);
  } else throw Error("\u672A\u77E5\u8868\u683C\u64CD\u4F5C");
  const map = Array(length).fill(-1);
  indices.forEach((old, i) => {
    if (old >= 0) map[old] = i;
  });
  const colors = {};
  for (const [key, value] of Object.entries(b.cellColors || {})) {
    const [y, x] = key.split(":").map(Number), old = row ? y : x;
    const next = map[old];
    if (next >= 0) colors[row ? cellKey(next, x) : cellKey(y, next)] = { ...value };
    if (duplicate && old === from) colors[row ? cellKey(index, x) : cellKey(y, index)] = { ...value };
  }
  const merges = [];
  for (const span of b.merges || []) {
    const start = span[lo], end = span[hi];
    if (action === "delete" && start === index && end > start) {
      const { top, left } = span;
      b.cells[top + Number(row)][left + Number(!row)] = b.cells[top][left];
      const old = b.cellColors?.[cellKey(top, left)];
      if (old) colors[cellKey(top, left)] = { ...old };
    }
    const kept = map.slice(start, end + 1).filter((i) => i >= 0);
    if (!kept.length) continue;
    const min = Math.min(...kept), max = Math.max(...kept);
    if ((action === "move" || duplicate) && kept.some((i, k) => i !== min + k)) continue;
    const next = { ...span, [lo]: min, [hi]: max };
    if (multipleCells(next)) merges.push(next);
  }
  if (row) b.cells = indices.map((i) => i >= 0 ? b.cells[i] : duplicate ? [...b.cells[from]] : Array(n).fill(""));
  else {
    b.widths = indices.map((i) => i >= 0 ? b.widths[i] : b.widths[duplicate ? from : Math.max(0, index - 1)] || 160);
    b.cells = b.cells.map((r) => indices.map((i) => i >= 0 ? r[i] : duplicate ? r[from] : ""));
  }
  b.merges = merges;
  b.cellColors = colors;
}
export {cellKey, colorCells, eachCell, includeSpans, intersects, mergeCells, multipleCells, rectangle, spanIndex, transformAxis, unmergeCells}
