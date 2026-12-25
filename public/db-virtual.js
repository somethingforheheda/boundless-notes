// Auto-generated from engine/virtual.ts by ops/engine-build.ts. Do not edit directly.
var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// engine/virtual.ts
var MAX_VIRTUAL_HEIGHT = 8e6;
var FenwickTree = class {
  static {
    __name(this, "FenwickTree");
  }
  n = 0;
  heights = new Int32Array(0);
  bit = new Int32Array(1);
  totalHeight = 0;
  get length() {
    return this.n;
  }
  get total() {
    return this.totalHeight;
  }
  reset(initialHeights) {
    const n = initialHeights.length;
    this.n = n;
    if (this.heights.length < n) {
      this.heights = new Int32Array(n);
      this.bit = new Int32Array(n + 1);
    } else {
      this.bit.fill(0, 0, n + 1);
    }
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const h = Math.max(1, Math.round(initialHeights[i]));
      this.heights[i] = h;
      sum += h;
      const idx = i + 1;
      this.bit[idx] += h;
      const parent = idx + (idx & -idx);
      if (parent <= n) this.bit[parent] += this.bit[idx];
    }
    this.totalHeight = sum;
  }
  resetUniform(count, defaultHeight) {
    const h = Math.max(1, Math.round(defaultHeight));
    const arr = new Int32Array(count);
    arr.fill(h);
    this.reset(arr);
  }
  get(index) {
    if (index < 0 || index >= this.n) return 0;
    return this.heights[index];
  }
  /**
   * Update height of row at `index` in O(log N). Returns height delta (next - prev).
   */
  set(index, nextHeight) {
    if (index < 0 || index >= this.n) return 0;
    const h = Math.max(1, Math.round(nextHeight));
    const prev = this.heights[index];
    const delta = h - prev;
    if (delta === 0) return 0;
    this.heights[index] = h;
    this.totalHeight += delta;
    for (let i = index + 1; i <= this.n; i += i & -i) {
      this.bit[i] += delta;
    }
    return delta;
  }
  /**
   * Prefix sum of heights [0, count), i.e., exact logical Y offset of row `count`.
   */
  offsetOf(index) {
    if (index <= 0) return 0;
    if (index >= this.n) return this.totalHeight;
    let sum = 0;
    for (let i = index; i > 0; i -= i & -i) {
      sum += this.bit[i];
    }
    return sum;
  }
  /**
   * O(log N) binary lifting search: returns largest row index whose top offset <= targetOffset.
   */
  findIndexAt(targetOffset) {
    if (this.n === 0) return -1;
    if (targetOffset <= 0) return 0;
    if (targetOffset >= this.totalHeight) return this.n - 1;
    let idx = 0;
    let remaining = targetOffset;
    let step = 1;
    while (step << 1 <= this.n) step <<= 1;
    for (; step > 0; step >>= 1) {
      const next = idx + step;
      if (next <= this.n && this.bit[next] <= remaining) {
        remaining -= this.bit[next];
        idx = next;
      }
    }
    return Math.min(idx, this.n - 1);
  }
};
function computeScrollMapping(realHeight, viewportHeight, maxHeight = MAX_VIRTUAL_HEIGHT) {
  const safeVp = Math.max(1, viewportHeight);
  const safeReal = Math.max(0, realHeight);
  if (safeReal <= maxHeight) {
    return { realHeight: safeReal, virtualHeight: safeReal, compressed: false, scale: 1 };
  }
  const virtualHeight = maxHeight;
  const scrollableReal = Math.max(1, safeReal - safeVp);
  const scrollableVirtual = Math.max(1, virtualHeight - safeVp);
  return {
    realHeight: safeReal,
    virtualHeight,
    compressed: true,
    scale: scrollableReal / scrollableVirtual
  };
}
__name(computeScrollMapping, "computeScrollMapping");
function toLogicalScrollTop(scrollTop, mapping) {
  if (!mapping.compressed) return Math.max(0, scrollTop);
  return Math.max(0, scrollTop * mapping.scale);
}
__name(toLogicalScrollTop, "toLogicalScrollTop");
function toVisualTop(logicalY, scrollTop, mapping) {
  if (!mapping.compressed) return logicalY;
  const logicalScrollTop = scrollTop * mapping.scale;
  return scrollTop + (logicalY - logicalScrollTop);
}
__name(toVisualTop, "toVisualTop");
function toScrollTopForLogical(logicalY, viewportHeight, mapping) {
  const maxLogical = Math.max(0, mapping.realHeight - viewportHeight);
  const clamped = Math.max(0, Math.min(maxLogical, logicalY));
  if (!mapping.compressed) return clamped;
  return clamped / mapping.scale;
}
__name(toScrollTopForLogical, "toScrollTopForLogical");
function computeColumnMetrics(widths, frozenCount, gutterWidth = 0, tailWidth = 64) {
  const count = widths.length;
  const safeFrozen = Math.max(0, Math.min(count, frozenCount));
  const lefts = new Array(count);
  let x = gutterWidth;
  for (let i = 0; i < count; i++) {
    lefts[i] = x;
    x += widths[i];
  }
  const frozenWidth = safeFrozen > 0 ? lefts[safeFrozen - 1] + widths[safeFrozen - 1] : gutterWidth;
  return {
    count,
    gutterWidth,
    tailWidth,
    frozenCount: safeFrozen,
    frozenWidth,
    widths: widths.slice(),
    lefts,
    totalWidth: x + tailWidth
  };
}
__name(computeColumnMetrics, "computeColumnMetrics");
function computeVisibleColumns(metrics, scrollLeft, viewportWidth, overscanX = 2, pinnedCols) {
  const { count, frozenCount, lefts, widths, frozenWidth } = metrics;
  const frozenIndices = [];
  for (let i = 0; i < frozenCount; i++) frozenIndices.push(i);
  if (frozenCount >= count) {
    return { frozenIndices, scrollStart: -1, scrollEnd: -1, mountedIndices: frozenIndices };
  }
  const viewLeft = Math.max(frozenWidth, scrollLeft + frozenWidth);
  const viewRight = scrollLeft + Math.max(viewportWidth, 320);
  let lo = frozenCount;
  let hi = count - 1;
  let first = count - 1;
  while (lo <= hi) {
    const mid = lo + hi >> 1;
    if (lefts[mid] + widths[mid] > viewLeft) {
      first = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  lo = first;
  hi = count - 1;
  let last = first;
  while (lo <= hi) {
    const mid = lo + hi >> 1;
    if (lefts[mid] < viewRight) {
      last = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const scrollStart = Math.max(frozenCount, first - overscanX);
  const scrollEnd = Math.min(count - 1, last + overscanX);
  const mountedSet = new Set(frozenIndices);
  for (let i = scrollStart; i <= scrollEnd; i++) mountedSet.add(i);
  if (pinnedCols) {
    for (const c of pinnedCols) {
      if (c >= 0 && c < count) mountedSet.add(c);
    }
  }
  const mountedIndices = [...mountedSet].sort((a, b) => a - b);
  return { frozenIndices, scrollStart, scrollEnd, mountedIndices };
}
__name(computeVisibleColumns, "computeVisibleColumns");
var AdaptiveVirtualizer = class {
  static {
    __name(this, "AdaptiveVirtualizer");
  }
  tree = new FenwickTree();
  lastScrollTop = 0;
  lastScrollTime = 0;
  velocity = 0;
  // px per ms
  baseOverscan;
  maxOverscan;
  constructor(baseOverscan = 5, maxOverscan = 14) {
    this.baseOverscan = baseOverscan;
    this.maxOverscan = maxOverscan;
  }
  resetHeights(heights) {
    this.tree.reset(heights);
  }
  resetUniform(count, rowHeight) {
    this.tree.resetUniform(count, rowHeight);
  }
  /**
   * Measure update with scroll anchoring: returns scrollTop adjustment delta if row is above anchor.
   */
  updateHeight(index, measuredHeight, anchorIndex) {
    const delta = this.tree.set(index, measuredHeight);
    if (delta === 0) return { delta: 0, scrollAdjust: 0 };
    const scrollAdjust = index < anchorIndex ? delta : 0;
    return { delta, scrollAdjust };
  }
  computeWindow(scrollTop, viewportHeight, nowMs, pinnedRows) {
    const count = this.tree.length;
    const mapping = computeScrollMapping(this.tree.total, viewportHeight);
    if (count === 0) {
      return {
        startIndex: 0,
        endIndex: -1,
        anchorIndex: 0,
        mountedIndices: [],
        mapping,
        logicalScrollTop: 0
      };
    }
    const dt = nowMs - this.lastScrollTime;
    if (dt > 0 && dt < 250) {
      const instantV = (scrollTop - this.lastScrollTop) / dt;
      this.velocity = this.velocity * 0.55 + instantV * 0.45;
    } else if (dt >= 250) {
      this.velocity = 0;
    }
    this.lastScrollTop = scrollTop;
    this.lastScrollTime = nowMs;
    const speed = Math.abs(this.velocity);
    const extra = Math.min(this.maxOverscan - this.baseOverscan, Math.floor(speed * 3));
    const overscanBefore = this.baseOverscan + (this.velocity < -0.15 ? extra : 0);
    const overscanAfter = this.baseOverscan + (this.velocity > 0.15 ? extra : 0);
    const logicalScrollTop = toLogicalScrollTop(scrollTop, mapping);
    const anchorIndex = this.tree.findIndexAt(logicalScrollTop);
    const endVisible = this.tree.findIndexAt(logicalScrollTop + Math.max(1, viewportHeight));
    const startIndex = Math.max(0, anchorIndex - overscanBefore);
    const endIndex = Math.min(count - 1, endVisible + overscanAfter);
    const mounted = [];
    let hasPinnedOutside = false;
    if (pinnedRows) {
      const set = /* @__PURE__ */ new Set();
      for (let i = startIndex; i <= endIndex; i++) set.add(i);
      for (const r of pinnedRows) {
        if (r >= 0 && r < count && !set.has(r)) {
          set.add(r);
          hasPinnedOutside = true;
        }
      }
      if (hasPinnedOutside) {
        return {
          startIndex,
          endIndex,
          anchorIndex,
          mountedIndices: [...set].sort((a, b) => a - b),
          mapping,
          logicalScrollTop
        };
      }
    }
    for (let i = startIndex; i <= endIndex; i++) mounted.push(i);
    return {
      startIndex,
      endIndex,
      anchorIndex,
      mountedIndices: mounted,
      mapping,
      logicalScrollTop
    };
  }
};
function estimateWrappedRowHeight(maxChars, colWidth, baseHeight, lineHeight = 20, verticalPadding = 16) {
  if (maxChars <= 0) return baseHeight;
  const charsPerLine = Math.max(6, Math.floor((Math.max(60, colWidth) - 18) / 11));
  const lines = Math.min(12, Math.max(1, Math.ceil(maxChars / charsPerLine)));
  return Math.max(baseHeight, lines * lineHeight + verticalPadding);
}
__name(estimateWrappedRowHeight, "estimateWrappedRowHeight");
function computeGridMetrics(containerWidth, minCardWidth, itemCount, gap = 12) {
  const safeWidth = Math.max(1, containerWidth);
  const safeMin = Math.max(120, minCardWidth);
  const colsPerRow = Math.max(1, Math.floor((safeWidth + gap) / (safeMin + gap)));
  const cardWidth = Math.max(1, (safeWidth - (colsPerRow - 1) * gap) / colsPerRow);
  const rowCount = itemCount > 0 ? Math.ceil(itemCount / colsPerRow) : 0;
  return { colsPerRow, cardWidth, rowCount, gap };
}
__name(computeGridMetrics, "computeGridMetrics");
export {AdaptiveVirtualizer, FenwickTree, MAX_VIRTUAL_HEIGHT, computeColumnMetrics, computeGridMetrics, computeScrollMapping, computeVisibleColumns, estimateWrappedRowHeight, toLogicalScrollTop, toScrollTopForLogical, toVisualTop}
