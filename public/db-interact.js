// Auto-generated from engine/table-interaction.ts by ops/engine-build.ts. Do not edit directly.
var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// engine/table-interaction.ts
function normalizeRect(a, b) {
  return {
    top: Math.min(a.row, b.row),
    bottom: Math.max(a.row, b.row),
    left: Math.min(a.col, b.col),
    right: Math.max(a.col, b.col)
  };
}
__name(normalizeRect, "normalizeRect");
function rectContains(r, row, col) {
  return row >= r.top && row <= r.bottom && col >= r.left && col <= r.right;
}
__name(rectContains, "rectContains");
var SelectionModel = class {
  static {
    __name(this, "SelectionModel");
  }
  active = null;
  anchor = null;
  // Supports Ctrl/Cmd multi-area selections (each entry is a normalized rectangle)
  ranges = [];
  clear() {
    this.active = null;
    this.anchor = null;
    this.ranges = [];
  }
  selectSingle(row, col) {
    this.active = { row, col };
    this.anchor = { row, col };
    this.ranges = [normalizeRect(this.active, this.anchor)];
  }
  extendTo(row, col) {
    if (!this.anchor) {
      this.selectSingle(row, col);
      return;
    }
    this.active = { row, col };
    const rect = normalizeRect(this.anchor, this.active);
    if (this.ranges.length === 0) this.ranges = [rect];
    else this.ranges[this.ranges.length - 1] = rect;
  }
  addRange(row, col) {
    this.active = { row, col };
    this.anchor = { row, col };
    this.ranges.push(normalizeRect(this.active, this.anchor));
  }
  selectAll(rowCount, colCount) {
    if (rowCount <= 0 || colCount <= 0) {
      this.clear();
      return;
    }
    this.anchor = { row: 0, col: 0 };
    this.active = this.active ? {
      row: Math.max(0, Math.min(rowCount - 1, this.active.row)),
      col: Math.max(0, Math.min(colCount - 1, this.active.col))
    } : { row: 0, col: 0 };
    this.ranges = [{ top: 0, bottom: rowCount - 1, left: 0, right: colCount - 1 }];
  }
  primaryRange() {
    if (!this.ranges.length) return null;
    return this.ranges[this.ranges.length - 1];
  }
  contains(row, col) {
    for (let i = 0; i < this.ranges.length; i++) {
      if (rectContains(this.ranges[i], row, col)) return true;
    }
    return false;
  }
  isActive(row, col) {
    return this.active !== null && this.active.row === row && this.active.col === col;
  }
  /**
   * Clamp or drop selections safely when rows/cols shrink (e.g., after filtering).
   */
  clampToBounds(rowCount, colCount) {
    if (rowCount <= 0 || colCount <= 0) {
      this.clear();
      return;
    }
    const maxR = rowCount - 1;
    const maxC = colCount - 1;
    const clamped = [];
    for (const r of this.ranges) {
      if (r.top > maxR || r.left > maxC) continue;
      clamped.push({
        top: Math.max(0, Math.min(maxR, r.top)),
        bottom: Math.max(0, Math.min(maxR, r.bottom)),
        left: Math.max(0, Math.min(maxC, r.left)),
        right: Math.max(0, Math.min(maxC, r.right))
      });
    }
    this.ranges = clamped;
    if (!clamped.length) {
      this.active = null;
      this.anchor = null;
      return;
    }
    if (this.active) {
      this.active = {
        row: Math.max(0, Math.min(maxR, this.active.row)),
        col: Math.max(0, Math.min(maxC, this.active.col))
      };
    }
    if (this.anchor) {
      this.anchor = {
        row: Math.max(0, Math.min(maxR, this.anchor.row)),
        col: Math.max(0, Math.min(maxC, this.anchor.col))
      };
    }
  }
  allSelectedCells() {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const r of this.ranges) {
      for (let y = r.top; y <= r.bottom; y++) {
        for (let x = r.left; x <= r.right; x++) {
          const k = y + ":" + x;
          if (!seen.has(k)) {
            seen.add(k);
            out.push({ row: y, col: x });
          }
        }
      }
    }
    return out;
  }
};
function parseIsoDay(s) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
  const d = /* @__PURE__ */ new Date(s.slice(0, 10) + "T12:00:00");
  return Number.isFinite(d.getTime()) ? d : null;
}
__name(parseIsoDay, "parseIsoDay");
function formatIsoDay(d) {
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  return `${y}-${m < 10 ? "0" + m : m}-${day < 10 ? "0" + day : day}`;
}
__name(formatIsoDay, "formatIsoDay");
function shiftIsoDateString(raw, daysDelta) {
  const d = parseIsoDay(raw);
  if (!d) return raw;
  d.setDate(d.getDate() + daysDelta);
  return formatIsoDay(d) + raw.slice(10);
}
__name(shiftIsoDateString, "shiftIsoDateString");
function shiftDateValue(val, daysDelta) {
  if (typeof val === "string") return shiftIsoDateString(val, daysDelta);
  if (val && typeof val === "object" && "start" in val) {
    const dr = val;
    if (!dr.start) return val;
    return {
      start: shiftIsoDateString(dr.start, daysDelta),
      ...dr.end ? { end: shiftIsoDateString(dr.end, daysDelta) } : {}
    };
  }
  return val;
}
__name(shiftDateValue, "shiftDateValue");
function dayDeltaBetween(a, b) {
  const sa = typeof a === "string" ? a : a?.start;
  const sb = typeof b === "string" ? b : b?.start;
  if (!sa || !sb) return null;
  const da = parseIsoDay(sa);
  const db = parseIsoDay(sb);
  if (!da || !db) return null;
  return Math.round((db.getTime() - da.getTime()) / 864e5);
}
__name(dayDeltaBetween, "dayDeltaBetween");
function computeFillSeries(sourceValues, targetCount, colType, options = {}) {
  if (!sourceValues.length || targetCount <= 0) return [];
  const n = sourceValues.length;
  const dir = options.reverse ? -1 : 1;
  const out = new Array(targetCount);
  if (colType === "number") {
    const nums = sourceValues.map((v) => v === "" || v == null ? NaN : Number(v));
    if (nums.every(Number.isFinite)) {
      if (n >= 2) {
        const step = nums[1] - nums[0];
        const arithmetic = nums.every((v, i) => i === 0 || Math.abs(v - nums[i - 1] - step) < 1e-9);
        if (arithmetic) {
          const base = options.reverse ? nums[0] : nums[n - 1];
          for (let i = 0; i < targetCount; i++) {
            out[i] = Math.round((base + step * dir * (i + 1)) * 1e9) / 1e9;
          }
          return out;
        }
      } else if (options.forceStep) {
        for (let i = 0; i < targetCount; i++) out[i] = nums[0] + dir * (i + 1);
        return out;
      }
    }
  }
  if (colType === "date") {
    const first = sourceValues[0];
    const allDates = sourceValues.every((v) => dayDeltaBetween(v, v) === 0);
    if (allDates && first) {
      let stepDays = 1;
      if (n >= 2) {
        const d0 = dayDeltaBetween(sourceValues[0], sourceValues[1]);
        if (d0 !== null) {
          const uniform = sourceValues.every(
            (v, i) => i === 0 || dayDeltaBetween(sourceValues[i - 1], v) === d0
          );
          stepDays = uniform ? d0 : 1;
        }
      }
      const base = options.reverse ? sourceValues[0] : sourceValues[n - 1];
      for (let i = 0; i < targetCount; i++) {
        out[i] = shiftDateValue(base, stepDays * dir * (i + 1));
      }
      return out;
    }
  }
  if (colType === "text" || colType === "title") {
    const pattern = /^(.*?)(\d+)(\s*)$/;
    const parsed = sourceValues.map((v) => typeof v === "string" ? pattern.exec(v) : null);
    if (parsed.every(Boolean)) {
      const prefix = parsed[0][1];
      const suffix = parsed[0][3];
      const sameFrame = parsed.every((m) => m[1] === prefix && m[3] === suffix);
      if (sameFrame) {
        const nums = parsed.map((m) => Number(m[2]));
        const width = parsed[0][2].startsWith("0") ? parsed[0][2].length : 0;
        const step = n >= 2 ? nums[1] - nums[0] : options.forceStep ? 1 : 0;
        if (step !== 0 && nums.every((v, i) => i === 0 || v - nums[i - 1] === step)) {
          const base = options.reverse ? nums[0] : nums[n - 1];
          for (let i = 0; i < targetCount; i++) {
            const nextVal = Math.max(0, base + step * dir * (i + 1));
            const formatted = width > 0 ? String(nextVal).padStart(width, "0") : String(nextVal);
            out[i] = prefix + formatted + suffix;
          }
          return out;
        }
      }
    }
  }
  for (let i = 0; i < targetCount; i++) {
    const src = sourceValues[options.reverse ? n - 1 - i % n : i % n];
    out[i] = Array.isArray(src) ? src.slice() : src && typeof src === "object" ? { ...src } : src;
  }
  return out;
}
__name(computeFillSeries, "computeFillSeries");
var EdgeAutoScroller = class {
  static {
    __name(this, "EdgeAutoScroller");
  }
  container = null;
  frame = 0;
  vx = 0;
  vy = 0;
  onTick = null;
  update(container, clientX, clientY, onTick, edgePx = 38, maxSpeed = 18) {
    this.container = container;
    this.onTick = onTick || null;
    if (!container) {
      this.stop();
      return;
    }
    const r = container.getBoundingClientRect();
    let vx = 0;
    let vy = 0;
    if (clientY < r.top + edgePx) vy = -Math.ceil((r.top + edgePx - clientY) / edgePx * maxSpeed);
    else if (clientY > r.bottom - edgePx) vy = Math.ceil((clientY - (r.bottom - edgePx)) / edgePx * maxSpeed);
    if (clientX < r.left + edgePx) vx = -Math.ceil((r.left + edgePx - clientX) / edgePx * maxSpeed);
    else if (clientX > r.right - edgePx) vx = Math.ceil((clientX - (r.right - edgePx)) / edgePx * maxSpeed);
    this.vx = vx;
    this.vy = vy;
    if ((vx !== 0 || vy !== 0) && !this.frame) {
      const step = /* @__PURE__ */ __name(() => {
        if (!this.container || this.vx === 0 && this.vy === 0) {
          this.frame = 0;
          return;
        }
        const prevTop = this.container.scrollTop;
        const prevLeft = this.container.scrollLeft;
        if (this.vy !== 0) this.container.scrollTop += this.vy;
        if (this.vx !== 0) this.container.scrollLeft += this.vx;
        if (this.container.scrollTop !== prevTop || this.container.scrollLeft !== prevLeft) {
          this.onTick?.();
        }
        this.frame = requestAnimationFrame(step);
      }, "step");
      this.frame = requestAnimationFrame(step);
    } else if (vx === 0 && vy === 0) {
      this.stop();
    }
  }
  stop() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.vx = 0;
    this.vy = 0;
    this.container = null;
    this.onTick = null;
  }
};
export {EdgeAutoScroller, SelectionModel, computeFillSeries, normalizeRect, rectContains}
