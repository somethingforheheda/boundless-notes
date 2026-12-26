// Auto-generated from engine/formula-engine.ts by ops/engine-build.ts. Do not edit directly.
var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// engine/formula-engine.ts
var REFERENCE_SYM = /* @__PURE__ */ Symbol("page");
function pageReference(id, name) {
  return { [REFERENCE_SYM]: true, id, name };
}
__name(pageReference, "pageReference");
function isPageRef(v) {
  return typeof v === "object" && v !== null && REFERENCE_SYM in v;
}
__name(isPageRef, "isPageRef");
function scalar(x) {
  if (x == null) return "";
  if (Array.isArray(x)) return x.map(scalar).join(", ");
  if (typeof x === "object") {
    const obj = x;
    return obj.start ? [obj.start, obj.end].filter(Boolean).join(" \u2192 ") : obj.name || "";
  }
  return String(x);
}
__name(scalar, "scalar");
function compareValue(x) {
  if (isPageRef(x)) return x.name;
  if (typeof x === "object" && x !== null && "start" in x) {
    return x.start;
  }
  return x;
}
__name(compareValue, "compareValue");
function equalValues(x, y) {
  if (isPageRef(x) && isPageRef(y)) return x.id === y.id;
  return compareValue(x) === compareValue(y);
}
__name(equalValues, "equalValues");
function toNum(x) {
  const n = Number(x);
  if (!Number.isFinite(n)) throw Error("\u9700\u8981\u6570\u5B57");
  return n;
}
__name(toNum, "toNum");
function asList(v) {
  return Array.isArray(v) ? v : [v];
}
__name(asList, "asList");
var DATE_ONLY_RE = /^\d{4}([-/])\d{1,2}\1\d{1,2}$/;
var DATE_STRICT_RE = /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})(?:(?:T|\s)(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
function dateOnly(v) {
  return typeof v === "string" && DATE_ONLY_RE.test(v.trim());
}
__name(dateOnly, "dateOnly");
function daysInMonthGregorian(y, mo) {
  if (mo === 2) return y % 4 === 0 && y % 100 !== 0 || y % 400 === 0 ? 29 : 28;
  if (mo === 4 || mo === 6 || mo === 9 || mo === 11) return 30;
  return 31;
}
__name(daysInMonthGregorian, "daysInMonthGregorian");
function dateValue(v) {
  const raw = typeof v === "object" && v !== null && "start" in v ? v.start : v;
  if (raw instanceof Date) {
    if (!Number.isFinite(+raw)) throw Error("\u65E5\u671F\u65E0\u6548");
    return /* @__PURE__ */ new Date(+raw);
  }
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) throw Error("\u65E5\u671F\u65E0\u6548");
    const d2 = new Date(raw);
    if (!Number.isFinite(+d2)) throw Error("\u65E5\u671F\u65E0\u6548");
    return d2;
  }
  if (typeof raw !== "string") throw Error("\u65E5\u671F\u65E0\u6548");
  const s = raw.trim();
  const m = DATE_STRICT_RE.exec(s);
  if (!m) throw Error("\u65E5\u671F\u65E0\u6548");
  const y = +m[1];
  const mo = +m[3];
  const day = +m[4];
  if (mo < 1 || mo > 12 || day < 1 || day > daysInMonthGregorian(y, mo)) throw Error("\u65E5\u671F\u65E0\u6548");
  if (m[5] === void 0) {
    const d2 = /* @__PURE__ */ new Date(0);
    d2.setFullYear(y, mo - 1, day);
    d2.setHours(0, 0, 0, 0);
    if (!Number.isFinite(+d2)) throw Error("\u65E5\u671F\u65E0\u6548");
    return d2;
  }
  const hour = +m[5];
  const minute = +m[6];
  const second = m[7] !== void 0 ? +m[7] : 0;
  if (hour > 23 || minute > 59 || second > 59) throw Error("\u65E5\u671F\u65E0\u6548");
  const frac = m[8] ?? "";
  const ms = frac ? +frac.slice(0, 3).padEnd(3, "0") : 0;
  const tz = m[9];
  if (tz) {
    let offsetMin = 0;
    if (tz !== "Z") {
      const sign = tz[0] === "-" ? -1 : 1;
      const digits = tz.slice(1).replace(":", "");
      const th = +digits.slice(0, 2);
      const tm = +digits.slice(2, 4);
      if (th > 23 || tm > 59) throw Error("\u65E5\u671F\u65E0\u6548");
      offsetMin = sign * (th * 60 + tm);
    }
    const d2 = /* @__PURE__ */ new Date(0);
    d2.setUTCFullYear(y, mo - 1, day);
    d2.setUTCHours(hour, minute, second, ms);
    if (offsetMin !== 0) d2.setTime(d2.getTime() - offsetMin * 6e4);
    if (!Number.isFinite(+d2)) throw Error("\u65E5\u671F\u65E0\u6548");
    return d2;
  }
  const d = /* @__PURE__ */ new Date(0);
  d.setFullYear(y, mo - 1, day);
  d.setHours(hour, minute, second, ms);
  if (!Number.isFinite(+d)) throw Error("\u65E5\u671F\u65E0\u6548");
  return d;
}
__name(dateValue, "dateValue");
function calendarDate(d) {
  const y = String(d.getFullYear()).padStart(4, "0");
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${mo}-${day}`;
}
__name(calendarDate, "calendarDate");
function dateShift(raw, n, unit = "days") {
  const d = dateValue(raw);
  const kind = String(unit).replace(/s$/, "");
  const amount = toNum(n);
  if (kind === "year" || kind === "quarter" || kind === "month") {
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + amount * (kind === "year" ? 12 : kind === "quarter" ? 3 : 1));
    d.setDate(Math.min(day, daysInMonthGregorian(d.getFullYear(), d.getMonth() + 1)));
  } else if (kind === "week" || kind === "day") {
    d.setDate(d.getDate() + amount * (kind === "week" ? 7 : 1));
  } else if (kind === "hour") d.setHours(d.getHours() + amount);
  else if (kind === "minute") d.setMinutes(d.getMinutes() + amount);
  else if (kind === "second") d.setSeconds(d.getSeconds() + amount);
  else throw Error("\u65E5\u671F\u5355\u4F4D\u65E0\u6548");
  if (!Number.isFinite(+d)) throw Error("\u65E5\u671F\u65E0\u6548");
  const inner = typeof raw === "object" && raw !== null && "start" in raw ? raw.start : raw;
  if (dateOnly(inner) && kind !== "hour" && kind !== "minute" && kind !== "second") return calendarDate(d);
  return d.toISOString();
}
__name(dateShift, "dateShift");
function weekNumber(v) {
  const x = dateValue(v);
  const d = /* @__PURE__ */ new Date(0);
  d.setUTCFullYear(x.getFullYear(), x.getMonth(), x.getDate());
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const jan1 = /* @__PURE__ */ new Date(0);
  jan1.setUTCFullYear(d.getUTCFullYear(), 0, 1);
  return Math.ceil(((d.getTime() - jan1.getTime()) / 864e5 + 1) / 7);
}
__name(weekNumber, "weekNumber");
function joinValues(a, sep = ",") {
  const s = scalar(sep);
  const list = asList(a);
  if (Math.max(list.length - 1, 0) * s.length > 3e4) throw Error("\u7ED3\u679C\u8FC7\u957F");
  return list.map(scalar).join(s);
}
__name(joinValues, "joinValues");
var sortList = /* @__PURE__ */ __name((a) => [...asList(a)].sort(
  (x, y) => typeof x === "number" && typeof y === "number" ? x - y : scalar(x).localeCompare(scalar(y), "zh-CN", { numeric: true })
), "sortList");
var fns = {
  if: /* @__PURE__ */ __name((cond, yes, no) => cond ? yes : no, "if"),
  ifs: /* @__PURE__ */ __name((...a) => {
    for (let i = 0; i < a.length; i += 2) {
      if (i === a.length - 1 || a[i]) return i === a.length - 1 ? a[i] : a[i + 1];
    }
    return "";
  }, "ifs"),
  and: /* @__PURE__ */ __name((...a) => a.every(Boolean), "and"),
  or: /* @__PURE__ */ __name((...a) => a.some(Boolean), "or"),
  not: /* @__PURE__ */ __name((v) => !v, "not"),
  empty: /* @__PURE__ */ __name((x) => x == null || x === 0 || x === false || x === "" || Array.isArray(x) && !x.length, "empty"),
  format: scalar,
  toNumber: toNum,
  length: /* @__PURE__ */ __name((x) => Array.isArray(x) ? x.length : [...scalar(x)].length, "length"),
  lower: /* @__PURE__ */ __name((x) => scalar(x).toLowerCase(), "lower"),
  upper: /* @__PURE__ */ __name((x) => scalar(x).toUpperCase(), "upper"),
  trim: /* @__PURE__ */ __name((x) => scalar(x).trim(), "trim"),
  substring: /* @__PURE__ */ __name((x, a, b) => scalar(x).substring(Number(a), b === void 0 ? void 0 : Number(b)), "substring"),
  slice: /* @__PURE__ */ __name((x, a, b) => {
    const start = Number(a);
    const end = b === void 0 ? void 0 : Number(b);
    return Array.isArray(x) ? x.slice(start, end) : scalar(x ?? "").slice(start, end);
  }, "slice"),
  replace: /* @__PURE__ */ __name((x, a, b) => scalar(x).replace(scalar(a), () => scalar(b)), "replace"),
  replaceAll: /* @__PURE__ */ __name((x, a, b) => {
    const sx = scalar(x);
    const sa = scalar(a);
    const sb = scalar(b);
    if (sx.length * sb.length > 1e6) throw Error("\u7ED3\u679C\u8FC7\u957F");
    if (sa === "") {
      const cps = [...sx];
      return cps.length ? sb + cps.join(sb) + sb : sb;
    }
    return sx.replaceAll(sa, () => sb);
  }, "replaceAll"),
  contains: /* @__PURE__ */ __name((x, a) => scalar(x).includes(scalar(a)), "contains"),
  includes: /* @__PURE__ */ __name((x, a) => Array.isArray(x) ? x.some((y) => equalValues(y, a)) : scalar(x).includes(scalar(a)), "includes"),
  equal: equalValues,
  unequal: /* @__PURE__ */ __name((x, y) => !equalValues(x, y), "unequal"),
  repeat: /* @__PURE__ */ __name((x, n) => {
    const s = scalar(x);
    const count = Math.trunc(toNum(n));
    if (count < 0 || count > 3e4 || count * s.length > 3e4) throw Error("\u7ED3\u679C\u8FC7\u957F");
    return s.repeat(count);
  }, "repeat"),
  concat: /* @__PURE__ */ __name((...a) => a.some(Array.isArray) ? a.flat() : a.map(scalar).join(""), "concat"),
  split: /* @__PURE__ */ __name((x, sep) => {
    const s = scalar(x);
    const d = scalar(sep);
    return d === "" ? [...s] : s.split(d);
  }, "split"),
  join: joinValues,
  at: /* @__PURE__ */ __name((a, n) => asList(a).at(toNum(n)), "at"),
  sort: sortList,
  reverse: /* @__PURE__ */ __name((a) => [...asList(a)].reverse(), "reverse"),
  flat: /* @__PURE__ */ __name((a) => asList(a).flat(), "flat"),
  first: /* @__PURE__ */ __name((a) => asList(a)[0], "first"),
  last: /* @__PURE__ */ __name((a) => asList(a).at(-1), "last"),
  unique: /* @__PURE__ */ __name((a) => [...new Map(asList(a).map((x) => [isPageRef(x) ? x.id : x, x])).values()], "unique"),
  sign: /* @__PURE__ */ __name((x) => Math.sign(toNum(x)), "sign"),
  cbrt: /* @__PURE__ */ __name((x) => Math.cbrt(toNum(x)), "cbrt"),
  pi: /* @__PURE__ */ __name(() => Math.PI, "pi"),
  exp: /* @__PURE__ */ __name((x) => Math.exp(toNum(x)), "exp"),
  log10: /* @__PURE__ */ __name((x) => Math.log10(toNum(x)), "log10"),
  log2: /* @__PURE__ */ __name((x) => Math.log2(toNum(x)), "log2"),
  ln: /* @__PURE__ */ __name((x) => Math.log(toNum(x)), "ln"),
  median: /* @__PURE__ */ __name((...a) => {
    const list = a.flat().map(toNum).sort((x, y) => x - y);
    const mid = Math.floor(list.length / 2);
    return !list.length ? "" : list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
  }, "median"),
  abs: /* @__PURE__ */ __name((x) => Math.abs(toNum(x)), "abs"),
  round: /* @__PURE__ */ __name((x, n = 0) => {
    const p = 10 ** Math.min(12, Math.max(-12, Number(n)));
    return Math.round(toNum(x) * p) / p;
  }, "round"),
  floor: /* @__PURE__ */ __name((x) => Math.floor(toNum(x)), "floor"),
  ceil: /* @__PURE__ */ __name((x) => Math.ceil(toNum(x)), "ceil"),
  sqrt: /* @__PURE__ */ __name((x) => Math.sqrt(toNum(x)), "sqrt"),
  pow: /* @__PURE__ */ __name((a, b) => toNum(a) ** toNum(b), "pow"),
  mod: /* @__PURE__ */ __name((a, b) => toNum(a) % toNum(b), "mod"),
  min: /* @__PURE__ */ __name((...a) => Math.min(...a.flat().map(toNum)), "min"),
  max: /* @__PURE__ */ __name((...a) => Math.max(...a.flat().map(toNum)), "max"),
  sum: /* @__PURE__ */ __name((...a) => a.flat().reduce((prev, curr) => prev + toNum(curr), 0), "sum"),
  mean: /* @__PURE__ */ __name((...a) => fns.sum(...a) / a.flat().length, "mean"),
  add: /* @__PURE__ */ __name((a, b) => toNum(a) + toNum(b), "add"),
  subtract: /* @__PURE__ */ __name((a, b) => toNum(a) - toNum(b), "subtract"),
  multiply: /* @__PURE__ */ __name((a, b) => toNum(a) * toNum(b), "multiply"),
  divide: /* @__PURE__ */ __name((a, b) => toNum(a) / toNum(b), "divide"),
  now: /* @__PURE__ */ __name(() => (/* @__PURE__ */ new Date()).toISOString(), "now"),
  today: /* @__PURE__ */ __name(() => calendarDate(/* @__PURE__ */ new Date()), "today"),
  dateRange: /* @__PURE__ */ __name((start, end) => ({
    start: typeof start === "object" && start !== null && "start" in start ? start.start : start,
    end: typeof end === "object" && end !== null && ("end" in end || "start" in end) ? end.end ?? end.start : end
  }), "dateRange"),
  dateStart: /* @__PURE__ */ __name((x) => typeof x === "object" && x !== null && "start" in x ? x.start : x, "dateStart"),
  dateEnd: /* @__PURE__ */ __name((x) => typeof x === "object" && x !== null && ("end" in x || "start" in x) ? x.end || x.start || x : x, "dateEnd"),
  fromTimestamp: /* @__PURE__ */ __name((x) => new Date(Math.floor(toNum(x) / 6e4) * 6e4).toISOString(), "fromTimestamp"),
  week: weekNumber,
  hour: /* @__PURE__ */ __name((x) => dateValue(x).getHours(), "hour"),
  minute: /* @__PURE__ */ __name((x) => dateValue(x).getMinutes(), "minute"),
  year: /* @__PURE__ */ __name((x) => dateValue(x).getFullYear(), "year"),
  month: /* @__PURE__ */ __name((x) => dateValue(x).getMonth() + 1, "month"),
  date: /* @__PURE__ */ __name((x) => dateValue(x).getDate(), "date"),
  day: /* @__PURE__ */ __name((x) => dateValue(x).getDay() || 7, "day"),
  timestamp: /* @__PURE__ */ __name((x) => dateValue(x).getTime(), "timestamp"),
  parseDate: /* @__PURE__ */ __name((x) => dateOnly(x) ? calendarDate(dateValue(x)) : dateValue(x).toISOString(), "parseDate"),
  dateAdd: dateShift,
  dateSubtract: /* @__PURE__ */ __name((d, n, u) => dateShift(d, -toNum(n), u), "dateSubtract"),
  dateBetween: /* @__PURE__ */ __name((x, y, u = "days") => {
    const a = dateValue(x);
    const b = dateValue(y);
    const unit = String(u);
    const delta = (a.getFullYear() - b.getFullYear()) * 12 + a.getMonth() - b.getMonth();
    if (unit === "years" || unit === "quarters" || unit === "months") {
      const shifted = dateValue(dateShift(b, delta, "months"));
      const months = delta - (delta > 0 && a < shifted ? 1 : delta < 0 && a > shifted ? -1 : 0);
      return Math.trunc(months / (unit === "years" ? 12 : unit === "quarters" ? 3 : 1)) || 0;
    }
    const ms = a.getTime() - b.getTime() + (unit === "weeks" || unit === "days" ? (b.getTimezoneOffset() - a.getTimezoneOffset()) * 6e4 : 0);
    const div = {
      seconds: 1e3,
      minutes: 6e4,
      hours: 36e5,
      days: 864e5,
      weeks: 6048e5
    };
    return Math.trunc(ms / (div[unit] || 864e5)) || 0;
  }, "dateBetween"),
  formatDate: /* @__PURE__ */ __name((x, fmt = "YYYY-MM-DD") => {
    const d = dateValue(x);
    const pad = /* @__PURE__ */ __name((n) => String(n).padStart(2, "0"), "pad");
    const h24 = d.getHours();
    const h12 = h24 % 12 || 12;
    const parts = {
      YYYY: String(d.getFullYear()).padStart(4, "0"),
      Y: d.getFullYear(),
      YY: String(d.getFullYear()).padStart(4, "0").slice(-2),
      MM: pad(d.getMonth() + 1),
      M: d.getMonth() + 1,
      DD: pad(d.getDate()),
      D: d.getDate(),
      HH: pad(h24),
      H: h24,
      hh: pad(h12),
      h: h12,
      mm: pad(d.getMinutes()),
      ss: pad(d.getSeconds()),
      A: h24 < 12 ? "AM" : "PM",
      d: d.getDay(),
      W: weekNumber(d)
    };
    return String(fmt).replace(
      /\[([^\]]*)\]|YYYY|YY|Y|MMMM|MMM|MM|DD|HH|hh|mm|ss|dddd|ddd|M|D|H|h|A|d|W/g,
      (k, quoted) => {
        if (quoted !== void 0) return quoted;
        if (k.length >= 3 && /^[Md]/.test(k)) {
          return d.toLocaleDateString("en-US", { [k[0] === "M" ? "month" : "weekday"]: k.length === 4 ? "long" : "short" });
        }
        return String(parts[k]);
      }
    );
  }, "formatDate"),
  formatNumber: /* @__PURE__ */ __name((x, format = "number", digits = 2) => {
    const fmt = String(format).toUpperCase();
    const n = Math.max(0, Math.min(12, Math.floor(toNum(digits))));
    const opts = { minimumFractionDigits: n, maximumFractionDigits: n };
    if (/^[A-Z]{3}$/.test(fmt)) {
      opts.style = "currency";
      opts.currency = fmt;
    } else if (fmt === "PERCENT") {
      opts.style = "percent";
    }
    return toNum(x).toLocaleString("en-US", opts);
  }, "formatNumber")
};
var FUNCTION_CATALOG_LIST = [
  { name: "prop", category: "property", signature: 'prop("\u5C5E\u6027\u540D") \u6216 prop(\u5173\u8054\u9875\u9762, "\u5C5E\u6027\u540D")', description: "\u8BFB\u53D6\u5F53\u524D\u8BB0\u5F55\u6216\u5173\u8054\u9875\u9762\u7684\u5C5E\u6027\u503C", example: 'prop("\u5DE5\u65F6") * prop("\u5355\u4EF7")', minArgs: 1, maxArgs: 2, returnType: "any" },
  { name: "id", category: "property", signature: "id([\u9875\u9762])", description: "\u8FD4\u56DE\u5F53\u524D\u8BB0\u5F55\u6216\u6307\u5B9A\u9875\u9762\u7684\u552F\u4E00 ID", example: "id()", minArgs: 0, maxArgs: 1, returnType: "string" },
  { name: "let", category: "logic", signature: "let(\u53D8\u91CF, \u503C, \u8868\u8FBE\u5F0F)", description: "\u5B9A\u4E49\u5355\u4E2A\u5C40\u90E8\u53D8\u91CF\u5E76\u6C42\u503C", example: 'let(total, prop("\u5DE5\u65F6") * prop("\u5355\u4EF7"), round(total, 2))', minArgs: 3, maxArgs: 3, returnType: "any" },
  { name: "lets", category: "logic", signature: "lets(\u53D8\u91CF1, \u503C1, \u53D8\u91CF2, \u503C2, \u2026, \u8868\u8FBE\u5F0F)", description: "\u4F9D\u6B21\u5B9A\u4E49\u591A\u4E2A\u5C40\u90E8\u53D8\u91CF\u5E76\u6C42\u503C", example: "lets(a, 10, b, a * 2, a + b)", minArgs: 3, returnType: "any" },
  { name: "if", category: "logic", signature: "if(\u6761\u4EF6, \u4E3A\u771F\u7ED3\u679C, \u4E3A\u5047\u7ED3\u679C)", description: "\u6309\u6761\u4EF6\u60F0\u6027\u8FD4\u56DE\u4E24\u4E2A\u5206\u652F\u4E4B\u4E00", example: 'if(prop("\u5B8C\u6210"), "\u5DF2\u8FBE\u6807", "\u8FDB\u884C\u4E2D")', minArgs: 3, maxArgs: 3, returnType: "any" },
  { name: "ifs", category: "logic", signature: "ifs(\u6761\u4EF61, \u7ED3\u679C1, \u6761\u4EF62, \u7ED3\u679C2, \u2026, \u9ED8\u8BA4\u503C)", description: "\u591A\u6761\u4EF6\u987A\u5E8F\u5339\u914D\u5206\u652F", example: 'ifs(prop("\u5DE5\u65F6") > 20, "\u9AD8", prop("\u5DE5\u65F6") > 8, "\u4E2D", "\u4F4E")', minArgs: 2, returnType: "any" },
  { name: "and", category: "logic", signature: "and(\u6761\u4EF61, \u6761\u4EF62, \u2026)", description: "\u6240\u6709\u6761\u4EF6\u90FD\u4E3A\u771F\u65F6\u8FD4\u56DE true", example: 'and(prop("\u5B8C\u6210"), prop("\u5DE5\u65F6") > 0)', returnType: "boolean" },
  { name: "or", category: "logic", signature: "or(\u6761\u4EF61, \u6761\u4EF62, \u2026)", description: "\u4EFB\u4E00\u6761\u4EF6\u4E3A\u771F\u65F6\u8FD4\u56DE true", example: 'or(prop("\u72B6\u6001") == "\u5DF2\u5B8C\u6210", prop("\u5B8C\u6210"))', returnType: "boolean" },
  { name: "not", category: "logic", signature: "not(\u6761\u4EF6)", description: "\u903B\u8F91\u53D6\u53CD", example: 'not(empty(prop("\u622A\u6B62\u65E5\u671F")))', minArgs: 1, maxArgs: 1, returnType: "boolean" },
  { name: "empty", category: "logic", signature: "empty(\u503C)", description: "\u5224\u65AD\u503C\u662F\u5426\u4E3A\u7A7A\u30010\u3001false \u6216\u7A7A\u5217\u8868", example: 'empty(prop("\u5907\u6CE8"))', minArgs: 1, maxArgs: 1, returnType: "boolean" },
  { name: "equal", category: "logic", signature: "equal(\u503C1, \u503C2)", description: "\u5224\u65AD\u4E24\u4E2A\u503C\u6216\u9875\u9762\u5F15\u7528\u662F\u5426\u76F8\u7B49", example: 'equal(prop("\u72B6\u6001"), "\u5DF2\u5B8C\u6210")', minArgs: 2, maxArgs: 2, returnType: "boolean" },
  { name: "unequal", category: "logic", signature: "unequal(\u503C1, \u503C2)", description: "\u5224\u65AD\u4E24\u4E2A\u503C\u662F\u5426\u4E0D\u76F8\u7B49", example: 'unequal(prop("\u72B6\u6001"), "\u5DF2\u5F52\u6863")', minArgs: 2, maxArgs: 2, returnType: "boolean" },
  { name: "sum", category: "math", signature: "sum(\u6570\u503C\u6216\u5217\u8868, \u2026)", description: "\u6C42\u548C", example: 'sum(prop("\u6240\u5C5E\u9879\u76EE").map(current.prop("\u6743\u91CD")))', returnType: "number" },
  { name: "mean", category: "math", signature: "mean(\u6570\u503C\u6216\u5217\u8868, \u2026)", description: "\u8BA1\u7B97\u7B97\u672F\u5E73\u5747\u503C", example: "mean(10, 20, 30)", returnType: "number" },
  { name: "median", category: "math", signature: "median(\u6570\u503C\u6216\u5217\u8868, \u2026)", description: "\u8BA1\u7B97\u4E2D\u4F4D\u6570", example: "median([1, 5, 9])", returnType: "number" },
  { name: "min", category: "math", signature: "min(\u6570\u503C\u6216\u5217\u8868, \u2026)", description: "\u8FD4\u56DE\u6700\u5C0F\u503C", example: 'min(prop("\u5DE5\u65F6"), 40)', returnType: "number" },
  { name: "max", category: "math", signature: "max(\u6570\u503C\u6216\u5217\u8868, \u2026)", description: "\u8FD4\u56DE\u6700\u5927\u503C", example: 'max(prop("\u5DE5\u65F6"), 0)', returnType: "number" },
  { name: "round", category: "math", signature: "round(\u6570\u503C, [\u5C0F\u6570\u4F4D])", description: "\u56DB\u820D\u4E94\u5165\u5230\u6307\u5B9A\u5C0F\u6570\u4F4D", example: 'round(prop("\u9884\u7B97\u603B\u989D") / 3, 2)', minArgs: 1, maxArgs: 2, returnType: "number" },
  { name: "floor", category: "math", signature: "floor(\u6570\u503C)", description: "\u5411\u4E0B\u53D6\u6574", example: "floor(3.9)", minArgs: 1, maxArgs: 1, returnType: "number" },
  { name: "ceil", category: "math", signature: "ceil(\u6570\u503C)", description: "\u5411\u4E0A\u53D6\u6574", example: "ceil(3.1)", minArgs: 1, maxArgs: 1, returnType: "number" },
  { name: "abs", category: "math", signature: "abs(\u6570\u503C)", description: "\u8FD4\u56DE\u7EDD\u5BF9\u503C", example: "abs(-12)", minArgs: 1, maxArgs: 1, returnType: "number" },
  { name: "sqrt", category: "math", signature: "sqrt(\u6570\u503C)", description: "\u5E73\u65B9\u6839", example: "sqrt(16)", minArgs: 1, maxArgs: 1, returnType: "number" },
  { name: "pow", category: "math", signature: "pow(\u5E95\u6570, \u6307\u6570)", description: "\u5E42\u8FD0\u7B97", example: "pow(2, 10)", minArgs: 2, maxArgs: 2, returnType: "number" },
  { name: "mod", category: "math", signature: "mod(\u88AB\u9664\u6570, \u9664\u6570)", description: "\u53D6\u4F59\u6570", example: "mod(10, 3)", minArgs: 2, maxArgs: 2, returnType: "number" },
  { name: "toNumber", category: "math", signature: "toNumber(\u503C)", description: "\u5C06\u503C\u8F6C\u6362\u4E3A\u6570\u5B57", example: 'toNumber("42")', minArgs: 1, maxArgs: 1, returnType: "number" },
  { name: "formatNumber", category: "math", signature: "formatNumber(\u6570\u503C, [\u683C\u5F0F], [\u5C0F\u6570\u4F4D])", description: "\u683C\u5F0F\u5316\u4E3A\u5343\u5206\u4F4D\u3001\u8D27\u5E01(CNY/USD)\u6216\u767E\u5206\u6BD4", example: 'formatNumber(prop("\u9884\u7B97\u603B\u989D"), "CNY", 2)', minArgs: 1, maxArgs: 3, returnType: "string" },
  { name: "format", category: "text", signature: "format(\u503C)", description: "\u5C06\u4EFB\u610F\u503C\u8F6C\u6362\u4E3A\u6587\u672C", example: 'format(prop("\u5DE5\u65F6")) + " \u5C0F\u65F6"', minArgs: 1, maxArgs: 1, returnType: "string" },
  { name: "concat", category: "text", signature: "concat(\u98791, \u98792, \u2026)", description: "\u62FC\u63A5\u5B57\u7B26\u4E32\u6216\u5408\u5E76\u5217\u8868", example: 'concat(prop("\u7F16\u53F7"), " - ", prop("\u4EFB\u52A1\u540D\u79F0"))', returnType: "any" },
  { name: "length", category: "text", signature: "length(\u6587\u672C\u6216\u5217\u8868)", description: "\u8FD4\u56DE\u5B57\u7B26\u6570\u6216\u5217\u8868\u5143\u7D20\u6570", example: 'length(prop("\u6807\u7B7E"))', minArgs: 1, maxArgs: 1, returnType: "number" },
  { name: "contains", category: "text", signature: "contains(\u6587\u672C, \u5B50\u4E32)", description: "\u5224\u65AD\u6587\u672C\u662F\u5426\u5305\u542B\u6307\u5B9A\u5B50\u4E32", example: 'contains(prop("\u4EFB\u52A1\u540D\u79F0"), "\u5F15\u64CE")', minArgs: 2, maxArgs: 2, returnType: "boolean" },
  { name: "replace", category: "text", signature: "replace(\u6587\u672C, \u67E5\u627E, \u66FF\u6362)", description: "\u66FF\u6362\u9996\u4E2A\u5339\u914D\u5B50\u4E32", example: 'replace(prop("\u4EFB\u52A1\u540D\u79F0"), "\u65E7", "\u65B0")', minArgs: 3, maxArgs: 3, returnType: "string" },
  { name: "replaceAll", category: "text", signature: "replaceAll(\u6587\u672C, \u67E5\u627E, \u66FF\u6362)", description: "\u66FF\u6362\u5168\u90E8\u5339\u914D\u5B50\u4E32", example: 'replaceAll("a-b-c", "-", "_")', minArgs: 3, maxArgs: 3, returnType: "string" },
  { name: "lower", category: "text", signature: "lower(\u6587\u672C)", description: "\u8F6C\u6362\u4E3A\u5C0F\u5199", example: 'lower("Boundless")', minArgs: 1, maxArgs: 1, returnType: "string" },
  { name: "upper", category: "text", signature: "upper(\u6587\u672C)", description: "\u8F6C\u6362\u4E3A\u5927\u5199", example: 'upper("v3")', minArgs: 1, maxArgs: 1, returnType: "string" },
  { name: "trim", category: "text", signature: "trim(\u6587\u672C)", description: "\u53BB\u9664\u9996\u5C3E\u7A7A\u767D\u5B57\u7B26", example: 'trim(prop("\u5907\u6CE8"))', minArgs: 1, maxArgs: 1, returnType: "string" },
  { name: "split", category: "text", signature: "split(\u6587\u672C, \u5206\u9694\u7B26)", description: "\u6309\u5206\u9694\u7B26\u62C6\u5206\u4E3A\u5217\u8868", example: 'split("a,b,c", ",")', minArgs: 2, maxArgs: 2, returnType: "list" },
  { name: "join", category: "text", signature: "join(\u5217\u8868, [\u5206\u9694\u7B26])", description: "\u7528\u5206\u9694\u7B26\u5C06\u5217\u8868\u62FC\u63A5\u4E3A\u6587\u672C", example: 'join(prop("\u6807\u7B7E"), " / ")', minArgs: 1, maxArgs: 2, returnType: "string" },
  { name: "slice", category: "text", signature: "slice(\u6587\u672C\u6216\u5217\u8868, \u8D77\u59CB, [\u7ED3\u675F])", description: "\u622A\u53D6\u5B50\u4E32\u6216\u5B50\u5217\u8868", example: 'slice(prop("\u4EFB\u52A1\u540D\u79F0"), 0, 10)', minArgs: 2, maxArgs: 3, returnType: "any" },
  { name: "substring", category: "text", signature: "substring(\u6587\u672C, \u8D77\u59CB, [\u7ED3\u675F])", description: "\u6309\u7D22\u5F15\u63D0\u53D6\u5B50\u5B57\u7B26\u4E32", example: 'substring("Boundless", 0, 5)', minArgs: 2, maxArgs: 3, returnType: "string" },
  { name: "repeat", category: "text", signature: "repeat(\u6587\u672C, \u6B21\u6570)", description: "\u91CD\u590D\u6587\u672C\u6307\u5B9A\u6B21\u6570", example: 'repeat("\u2605", 5)', minArgs: 2, maxArgs: 2, returnType: "string" },
  { name: "today", category: "date", signature: "today()", description: "\u8FD4\u56DE\u5F53\u524D\u672C\u5730\u65E5\u671F (YYYY-MM-DD)", example: 'dateBetween(prop("\u622A\u6B62\u65E5\u671F"), today(), "days")', minArgs: 0, maxArgs: 0, returnType: "date", volatile: true },
  { name: "now", category: "date", signature: "now()", description: "\u8FD4\u56DE\u5F53\u524D\u65F6\u95F4\u6233 (ISO)", example: 'formatDate(now(), "YYYY-MM-DD HH:mm")', minArgs: 0, maxArgs: 0, returnType: "date", volatile: true },
  { name: "dateBetween", category: "date", signature: "dateBetween(\u65E5\u671F1, \u65E5\u671F2, \u5355\u4F4D)", description: "\u8BA1\u7B97\u4E24\u4E2A\u65E5\u671F\u76F8\u5DEE\u7684\u5929/\u5468/\u6708/\u5E74/\u5C0F\u65F6\u7B49", example: 'dateBetween(prop("\u622A\u6B62\u65E5\u671F"), today(), "days")', minArgs: 2, maxArgs: 3, returnType: "number" },
  { name: "dateAdd", category: "date", signature: "dateAdd(\u65E5\u671F, \u6570\u91CF, \u5355\u4F4D)", description: "\u65E5\u671F\u52A0\u4E0A\u6307\u5B9A\u5929\u6570/\u6708\u6570/\u5E74\u6570\u7B49", example: 'dateAdd(today(), 7, "days")', minArgs: 2, maxArgs: 3, returnType: "date" },
  { name: "dateSubtract", category: "date", signature: "dateSubtract(\u65E5\u671F, \u6570\u91CF, \u5355\u4F4D)", description: "\u65E5\u671F\u51CF\u53BB\u6307\u5B9A\u6570\u91CF\u5355\u4F4D", example: 'dateSubtract(today(), 1, "months")', minArgs: 2, maxArgs: 3, returnType: "date" },
  { name: "formatDate", category: "date", signature: "formatDate(\u65E5\u671F, \u683C\u5F0F)", description: "\u6309\u6A21\u677F\u683C\u5F0F\u5316\u65E5\u671F", example: 'formatDate(prop("\u622A\u6B62\u65E5\u671F"), "YYYY\u5E74MM\u6708DD\u65E5")', minArgs: 1, maxArgs: 2, returnType: "string" },
  { name: "dateStart", category: "date", signature: "dateStart(\u65E5\u671F\u8303\u56F4)", description: "\u83B7\u53D6\u65E5\u671F\u8303\u56F4\u7684\u8D77\u59CB\u65E5\u671F", example: 'dateStart(prop("\u622A\u6B62\u65E5\u671F"))', minArgs: 1, maxArgs: 1, returnType: "date" },
  { name: "dateEnd", category: "date", signature: "dateEnd(\u65E5\u671F\u8303\u56F4)", description: "\u83B7\u53D6\u65E5\u671F\u8303\u56F4\u7684\u7ED3\u675F\u65E5\u671F", example: 'dateEnd(prop("\u622A\u6B62\u65E5\u671F"))', minArgs: 1, maxArgs: 1, returnType: "date" },
  { name: "dateRange", category: "date", signature: "dateRange(\u5F00\u59CB\u65E5\u671F, \u7ED3\u675F\u65E5\u671F)", description: "\u6784\u9020\u65E5\u671F\u8303\u56F4\u5BF9\u8C61", example: 'dateRange(today(), dateAdd(today(), 7, "days"))', minArgs: 2, maxArgs: 2, returnType: "date" },
  { name: "year", category: "date", signature: "year(\u65E5\u671F)", description: "\u63D0\u53D6\u5E74\u4EFD", example: "year(today())", minArgs: 1, maxArgs: 1, returnType: "number" },
  { name: "month", category: "date", signature: "month(\u65E5\u671F)", description: "\u63D0\u53D6\u6708\u4EFD (1-12)", example: "month(today())", minArgs: 1, maxArgs: 1, returnType: "number" },
  { name: "date", category: "date", signature: "date(\u65E5\u671F)", description: "\u63D0\u53D6\u6708\u4E2D\u7B2C\u51E0\u5929 (1-31)", example: "date(today())", minArgs: 1, maxArgs: 1, returnType: "number" },
  { name: "day", category: "date", signature: "day(\u65E5\u671F)", description: "\u63D0\u53D6\u661F\u671F\u51E0 (1=\u5468\u4E00 \u2026 7=\u5468\u65E5)", example: "day(today())", minArgs: 1, maxArgs: 1, returnType: "number" },
  { name: "week", category: "date", signature: "week(\u65E5\u671F)", description: "\u63D0\u53D6 ISO \u5468\u6570", example: "week(today())", minArgs: 1, maxArgs: 1, returnType: "number" },
  { name: "timestamp", category: "date", signature: "timestamp(\u65E5\u671F)", description: "\u8FD4\u56DE\u6BEB\u79D2\u65F6\u95F4\u6233", example: "timestamp(now())", minArgs: 1, maxArgs: 1, returnType: "number" },
  { name: "parseDate", category: "date", signature: "parseDate(\u6587\u672C)", description: "\u89E3\u6790\u65E5\u671F\u6587\u672C", example: 'parseDate("2026-01-01")', minArgs: 1, maxArgs: 1, returnType: "date" },
  { name: "map", category: "list", signature: "\u5217\u8868.map(\u8868\u8FBE\u5F0F)", description: "\u5BF9\u5217\u8868\u6BCF\u9879\u6267\u884C\u53D8\u6362\uFF0C\u4F7F\u7528 current \u8868\u793A\u5F53\u524D\u9879", example: 'prop("\u6240\u5C5E\u9879\u76EE").map(current.prop("\u6743\u91CD"))', minArgs: 2, maxArgs: 2, returnType: "list" },
  { name: "filter", category: "list", signature: "\u5217\u8868.filter(\u6761\u4EF6\u8868\u8FBE\u5F0F)", description: "\u6309\u6761\u4EF6\u7B5B\u9009\u5217\u8868\u5143\u7D20", example: 'prop("\u6240\u5C5E\u9879\u76EE").filter(current.prop("\u6743\u91CD") > 50)', minArgs: 2, maxArgs: 2, returnType: "list" },
  { name: "find", category: "list", signature: "\u5217\u8868.find(\u6761\u4EF6\u8868\u8FBE\u5F0F)", description: "\u67E5\u627E\u9996\u4E2A\u7B26\u5408\u6761\u4EF6\u7684\u5217\u8868\u5143\u7D20", example: 'prop("\u6807\u7B7E").find(current == "\u6838\u5FC3\u5F15\u64CE")', minArgs: 2, maxArgs: 2, returnType: "any" },
  { name: "findIndex", category: "list", signature: "\u5217\u8868.findIndex(\u6761\u4EF6\u8868\u8FBE\u5F0F)", description: "\u67E5\u627E\u9996\u4E2A\u7B26\u5408\u6761\u4EF6\u5143\u7D20\u7684\u4E0B\u6807", example: "[10, 20, 30].findIndex(current == 20)", minArgs: 2, maxArgs: 2, returnType: "number" },
  { name: "every", category: "list", signature: "\u5217\u8868.every(\u6761\u4EF6\u8868\u8FBE\u5F0F)", description: "\u5224\u65AD\u5217\u8868\u6240\u6709\u5143\u7D20\u662F\u5426\u5747\u6EE1\u8DB3\u6761\u4EF6", example: "[2, 4, 6].every(current % 2 == 0)", minArgs: 2, maxArgs: 2, returnType: "boolean" },
  { name: "some", category: "list", signature: "\u5217\u8868.some(\u6761\u4EF6\u8868\u8FBE\u5F0F)", description: "\u5224\u65AD\u5217\u8868\u662F\u5426\u5B58\u5728\u6EE1\u8DB3\u6761\u4EF6\u7684\u5143\u7D20", example: 'prop("\u6807\u7B7E").some(current == "\u6838\u5FC3\u5F15\u64CE")', minArgs: 2, maxArgs: 2, returnType: "boolean" },
  { name: "includes", category: "list", signature: "includes(\u5217\u8868, \u76EE\u6807\u503C)", description: "\u5224\u65AD\u5217\u8868\u662F\u5426\u5305\u542B\u67D0\u5143\u7D20", example: 'includes(prop("\u6807\u7B7E"), "\u6570\u636E\u5E93")', minArgs: 2, maxArgs: 2, returnType: "boolean" },
  { name: "first", category: "list", signature: "first(\u5217\u8868)", description: "\u8FD4\u56DE\u5217\u8868\u7B2C\u4E00\u9879", example: 'first(prop("\u6807\u7B7E"))', minArgs: 1, maxArgs: 1, returnType: "any" },
  { name: "last", category: "list", signature: "last(\u5217\u8868)", description: "\u8FD4\u56DE\u5217\u8868\u6700\u540E\u4E00\u9879", example: 'last(prop("\u6807\u7B7E"))', minArgs: 1, maxArgs: 1, returnType: "any" },
  { name: "at", category: "list", signature: "at(\u5217\u8868, \u4E0B\u6807)", description: "\u8BFB\u53D6\u6307\u5B9A\u4E0B\u6807\u7684\u5143\u7D20\uFF08\u652F\u6301\u8D1F\u6570\uFF09", example: 'at(prop("\u6807\u7B7E"), -1)', minArgs: 2, maxArgs: 2, returnType: "any" },
  { name: "unique", category: "list", signature: "unique(\u5217\u8868)", description: "\u5217\u8868\u53BB\u91CD", example: 'unique(prop("\u6807\u7B7E"))', minArgs: 1, maxArgs: 1, returnType: "list" },
  { name: "sort", category: "list", signature: "sort(\u5217\u8868)", description: "\u5BF9\u5217\u8868\u5347\u5E8F\u6392\u5E8F", example: "sort([3, 1, 2])", minArgs: 1, maxArgs: 1, returnType: "list" },
  { name: "reverse", category: "list", signature: "reverse(\u5217\u8868)", description: "\u53CD\u8F6C\u5217\u8868\u987A\u5E8F", example: "reverse([1, 2, 3])", minArgs: 1, maxArgs: 1, returnType: "list" },
  { name: "flat", category: "list", signature: "flat(\u5217\u8868)", description: "\u5C55\u5E73\u4E00\u5C42\u5D4C\u5957\u5217\u8868", example: "flat([[1, 2], [3]])", minArgs: 1, maxArgs: 1, returnType: "list" }
];
var functionCatalog = [...FUNCTION_CATALOG_LIST];
var functionMetaMap = new Map(FUNCTION_CATALOG_LIST.map((m) => [m.name, m]));
var ITERATORS = /* @__PURE__ */ new Set(["map", "filter", "find", "findIndex", "every", "some"]);
function registerFormulaFunction(meta, impl) {
  if (!meta.name || !/^[\p{L}_][\p{L}_\d]*$/u.test(meta.name)) {
    throw Error("\u51FD\u6570\u540D\u4E0D\u5408\u6CD5");
  }
  fns[meta.name] = impl;
  customRegisteredFns.add(meta.name);
  customFnRevision++;
  compiledCache.clear();
  functionMetaMap.set(meta.name, meta);
  const existingIdx = functionCatalog.findIndex((m) => m.name === meta.name);
  if (existingIdx >= 0) functionCatalog[existingIdx] = meta;
  else functionCatalog.push(meta);
  if (!functionNames.includes(meta.name)) functionNames.push(meta.name);
}
__name(registerFormulaFunction, "registerFormulaFunction");
function getFunctionMeta(name) {
  return functionMetaMap.get(name);
}
__name(getFunctionMeta, "getFunctionMeta");
var functionNames = [
  .../* @__PURE__ */ new Set(["if", "ifs", "empty", "prop", "let", "lets", "map", "filter", "sum", "length", "id", ...ITERATORS, ...Object.keys(fns)])
];
var LEVELS = {
  or: 1,
  "||": 1,
  and: 2,
  "&&": 2,
  "==": 3,
  "!=": 3,
  "===": 3,
  "!==": 3,
  "=": 3,
  ">": 4,
  "<": 4,
  ">=": 4,
  "<=": 4,
  "+": 5,
  "-": 5,
  "*": 6,
  "/": 6,
  "%": 6,
  "^": 7,
  "**": 7
};
var KEYWORDS = /* @__PURE__ */ new Set(["true", "false", "and", "or", "not"]);
function offsetToLineCol(source, offset) {
  let line = 1;
  let col = 1;
  const lim = Math.min(offset, source.length);
  for (let i = 0; i < lim; i++) {
    if (source[i] === "\n") {
      line++;
      col = 1;
    } else {
      col++;
    }
  }
  return { line, column: col };
}
__name(offsetToLineCol, "offsetToLineCol");
function makeSyntaxError(source, start, end, message) {
  const { line, column } = offsetToLineCol(source, start);
  const err = new Error(message);
  err.start = start;
  err.end = Math.max(start + 1, end);
  err.line = line;
  err.column = column;
  return err;
}
__name(makeSyntaxError, "makeSyntaxError");
function tokenizeFormula(rawSource) {
  const source = String(rawSource || "");
  const trimmed = source.trim().replace(/^=/, "").trim();
  if (trimmed.length > 2e3) throw makeSyntaxError(source, 0, source.length, "\u516C\u5F0F\u8FC7\u957F");
  const re = /\s*(?:(\d*\.?\d+(?:[eE][+-]?\d+)?)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|([\p{L}_][\p{L}_\d]*)|(>=|<=|===|!==|==|!=|&&|\|\||\*\*|[+\-*/%^=<>!?:.,()[\]]))/uy;
  const tokens = [];
  let pos = 0;
  const lead = /^\s*=/.exec(source);
  if (lead) pos = lead[0].length;
  while (pos < source.length) {
    const ws = /\s*/y;
    ws.lastIndex = pos;
    const wm = ws.exec(source);
    if (wm) pos += wm[0].length;
    if (pos >= source.length) break;
    re.lastIndex = pos;
    const m = re.exec(source);
    if (!m) {
      throw makeSyntaxError(source, pos, Math.min(source.length, pos + 10), "\u65E0\u6CD5\u8BC6\u522B " + source.slice(pos, pos + 10));
    }
    const start = pos;
    const end = re.lastIndex;
    const raw = source.slice(start, end);
    if (m[1]) {
      tokens.push({ kind: "number", raw, value: +m[1], start, end });
    } else if (m[2]) {
      const strVal = m[2].slice(1, -1).replace(/\\(.)/g, (_, c) => c === "n" ? "\n" : c === "t" ? "	" : c);
      tokens.push({ kind: "string", raw, value: strVal, start, end });
    } else if (m[3]) {
      tokens.push({ kind: KEYWORDS.has(m[3]) ? "keyword" : "ident", raw: m[3], value: m[3], start, end });
    } else {
      const sym = m[4];
      const kind = Object.hasOwn(LEVELS, sym) || sym === "!" || sym === "?" || sym === ":" ? "op" : "punct";
      tokens.push({ kind, raw: sym, value: sym, start, end });
    }
    pos = end;
    if (tokens.length > 440) throw makeSyntaxError(source, start, end, "\u516C\u5F0F\u8FC7\u957F");
  }
  return tokens;
}
__name(tokenizeFormula, "tokenizeFormula");
function parseFormulaAst(rawSource) {
  const source = String(rawSource || "");
  const tokens = tokenizeFormula(source);
  if (!tokens.length) return { tokens, ast: null };
  let i = 0;
  const peek = /* @__PURE__ */ __name(() => tokens[i], "peek");
  const eat = /* @__PURE__ */ __name((raw) => {
    if (tokens[i]?.raw === raw) return tokens[i++];
    return null;
  }, "eat");
  const need = /* @__PURE__ */ __name((raw) => {
    const t = eat(raw);
    if (!t) {
      const cur = tokens[i];
      const at = cur ? cur.start : source.length;
      throw makeSyntaxError(source, at, at + 1, "\u7F3A\u5C11 " + raw);
    }
    return t;
  }, "need");
  function parseArgs(endToken) {
    const list = [];
    const closed = eat(endToken);
    if (closed) return { args: list, end: closed.end };
    do {
      list.push(parseExpr());
    } while (eat(","));
    const endTok = need(endToken);
    return { args: list, end: endTok.end };
  }
  __name(parseArgs, "parseArgs");
  function parseExpr(min = 0) {
    const t = tokens[i++];
    if (!t) throw makeSyntaxError(source, source.length, source.length, "\u8868\u8FBE\u5F0F\u4E0D\u5B8C\u6574");
    let left;
    if (t.kind === "number" || t.kind === "string") {
      left = { type: "literal", value: t.value, start: t.start, end: t.end };
    } else if (t.raw === "(") {
      left = parseExpr();
      const close = need(")");
      left = { ...left, start: t.start, end: close.end };
    } else if (t.raw === "[") {
      const { args, end } = parseArgs("]");
      left = { type: "array", items: args, start: t.start, end };
    } else if (t.raw === "true" || t.raw === "false") {
      left = { type: "bool", value: t.raw === "true", start: t.start, end: t.end };
    } else if (t.raw === "!" || t.raw === "-" || t.raw === "+" || t.raw === "not" && tokens[i]?.raw !== "(") {
      const operand = parseExpr(8);
      left = { type: "unary", op: t.raw, arg: operand, start: t.start, end: operand.end };
    } else if (t.kind === "ident" || t.kind === "keyword") {
      if (eat("(")) {
        const { args, end } = parseArgs(")");
        left = { type: "call", name: t.raw, args, start: t.start, end };
      } else {
        left = { type: "ident", name: t.raw, start: t.start, end: t.end };
      }
    } else {
      throw makeSyntaxError(source, t.start, t.end, "\u65E0\u6CD5\u8BC6\u522B " + t.raw);
    }
    while (eat(".")) {
      const member = tokens[i++];
      if (!member || member.kind !== "ident" && member.kind !== "keyword") {
        const at = member ? member.start : source.length;
        throw makeSyntaxError(source, at, at + 1, "\u70B9\u53F7\u540E\u9700\u8981\u51FD\u6570\u540D\u6216\u5C5E\u6027\u540D");
      }
      if (eat("(")) {
        const { args, end } = parseArgs(")");
        left = { type: "call", name: member.raw, args: [left, ...args], start: left.start, end };
      } else {
        left = { type: "memberProp", target: left, propName: member.raw, start: left.start, end: member.end };
      }
    }
    while (peek() && Object.hasOwn(LEVELS, peek().raw) && LEVELS[peek().raw] >= min) {
      const opTok = tokens[i++];
      const op = opTok.raw;
      const right = parseExpr(LEVELS[op] + (op === "^" || op === "**" ? 0 : 1));
      left = { type: "binary", op, left, right, start: left.start, end: right.end };
    }
    if (!min && eat("?")) {
      const yes = parseExpr();
      need(":");
      const no = parseExpr();
      left = { type: "ternary", cond: left, yes, no, start: left.start, end: no.end };
    }
    return left;
  }
  __name(parseExpr, "parseExpr");
  const ast = parseExpr();
  if (i !== tokens.length) {
    const extra = tokens[i];
    throw makeSyntaxError(source, extra.start, extra.end, "\u516C\u5F0F\u672B\u5C3E\u591A\u4F59\u5185\u5BB9");
  }
  return { tokens, ast };
}
__name(parseFormulaAst, "parseFormulaAst");
function checkResult(result) {
  let capacity = 3e4;
  function measure(v) {
    if (typeof v === "number" && !Number.isFinite(v)) throw Error("\u8BA1\u7B97\u7ED3\u679C\u65E0\u6548");
    capacity -= typeof v === "string" ? v.length + 1 : 1;
    if (capacity < 0) throw Error("\u7ED3\u679C\u8FC7\u957F");
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) measure(v[i]);
    } else if (isPageRef(v)) {
      measure(v.name);
    } else if (v && typeof v === "object") {
      const obj = v;
      if (obj.start != null) measure(obj.start);
      if (obj.end != null) measure(obj.end);
    }
  }
  __name(measure, "measure");
  measure(result);
  return result;
}
__name(checkResult, "checkResult");
function lookupVar(env, key) {
  for (let s = env; s; s = s.parent) {
    if (Object.hasOwn(s.vars, key)) return s.vars[key];
  }
  return checkResult(env.get(key));
}
__name(lookupVar, "lookupVar");
function createScope(env, vars) {
  return { get: env.get, id: env.id, vars, parent: env, budget: env.budget };
}
__name(createScope, "createScope");
function tickBudget(env) {
  if (--env.budget.left < 0) throw Error("\u516C\u5F0F\u8BA1\u7B97\u91CF\u8FC7\u5927");
}
__name(tickBudget, "tickBudget");
function applyBinary(op, a, b) {
  switch (op) {
    case "+":
      return Array.isArray(a) && Array.isArray(b) ? [...a, ...b] : typeof a === "string" || typeof b === "string" ? scalar(a) + scalar(b) : toNum(a) + toNum(b);
    case "-":
      return toNum(a) - toNum(b);
    case "*":
      return toNum(a) * toNum(b);
    case "/":
      return toNum(a) / toNum(b);
    case "%":
      return toNum(a) % toNum(b);
    case "^":
    case "**":
      return toNum(a) ** toNum(b);
    case "=":
    case "==":
    case "===":
      return equalValues(a, b);
    case "!=":
    case "!==":
      return !equalValues(a, b);
    case ">":
      return compareValue(a) > compareValue(b);
    case "<":
      return compareValue(a) < compareValue(b);
    case ">=":
      return compareValue(a) >= compareValue(b);
    case "<=":
      return compareValue(a) <= compareValue(b);
    default:
      throw Error("\u8FD0\u7B97\u7B26\u65E0\u6548");
  }
}
__name(applyBinary, "applyBinary");
function compileNode(node, source) {
  switch (node.type) {
    case "literal": {
      const val = node.value;
      return () => checkResult(val);
    }
    case "bool": {
      const val = node.value;
      return () => val;
    }
    case "ident": {
      const name = node.name;
      return Object.assign((env) => lookupVar(env, name), { identifier: name });
    }
    case "array": {
      const items = (node.items || []).map((n) => compileNode(n, source));
      return (env) => checkResult(items.map((fn) => fn(env)));
    }
    case "unary": {
      const fn = compileNode(node.arg, source);
      const op = node.op;
      return (env) => op === "-" ? -toNum(fn(env)) : op === "+" ? toNum(fn(env)) : !fn(env);
    }
    case "memberProp": {
      const targetFn = compileNode(node.target, source);
      const propName = node.propName;
      return (env) => {
        const target = targetFn(env);
        if (!isPageRef(target)) throw Error("\u9700\u8981\u5173\u8054\u9875\u9762");
        return checkResult(env.get(propName, target.id));
      };
    }
    case "binary": {
      const op = node.op;
      const a = compileNode(node.left, source);
      const b = compileNode(node.right, source);
      if (op === "&&" || op === "and") return (env) => a(env) && b(env);
      if (op === "||" || op === "or") return (env) => a(env) || b(env);
      return (env) => checkResult(applyBinary(op, a(env), b(env)));
    }
    case "ternary": {
      const cond = compileNode(node.cond, source);
      const yes = compileNode(node.yes, source);
      const no = compileNode(node.no, source);
      return (env) => cond(env) ? yes(env) : no(env);
    }
    case "call": {
      const name = node.name;
      const rawArgs = node.args || [];
      const compiledArgs = rawArgs.map((a) => compileNode(a, source));
      const arity = /* @__PURE__ */ __name((n) => {
        if (compiledArgs.length !== n) {
          throw makeSyntaxError(source, node.start, node.end, `${name} \u9700\u8981 ${n} \u4E2A\u53C2\u6570`);
        }
      }, "arity");
      if (name === "id") {
        if (compiledArgs.length > 1) throw makeSyntaxError(source, node.start, node.end, "id \u6700\u591A\u63A5\u53D7\u4E00\u4E2A\u9875\u9762");
        return (env) => {
          if (!compiledArgs.length) return env.id || "";
          const v = compiledArgs[0](env);
          return isPageRef(v) ? v.id : "";
        };
      }
      if (name === "prop") {
        if (compiledArgs.length === 1) return (env) => checkResult(env.get(scalar(compiledArgs[0](env))));
        arity(2);
        return (env) => {
          const page = compiledArgs[0](env);
          if (!isPageRef(page)) throw Error("\u9700\u8981\u5173\u8054\u9875\u9762");
          return checkResult(env.get(scalar(compiledArgs[1](env)), page.id));
        };
      }
      if (name === "if") {
        arity(3);
        return (env) => compiledArgs[0](env) ? compiledArgs[1](env) : compiledArgs[2](env);
      }
      if (name === "ifs") {
        return (env) => {
          for (let j = 0; j < compiledArgs.length; j += 2) {
            if (j === compiledArgs.length - 1) return compiledArgs[j](env);
            if (compiledArgs[j](env)) return compiledArgs[j + 1](env);
          }
          return "";
        };
      }
      if (name === "and" || name === "or") {
        return (env) => name === "and" ? compiledArgs.every((fn) => fn(env)) : compiledArgs.some((fn) => fn(env));
      }
      if (name === "let" || name === "lets") {
        if (name === "let") arity(3);
        if (compiledArgs.length < 3 || compiledArgs.length % 2 !== 1) {
          throw makeSyntaxError(source, node.start, node.end, "\u6309\u53D8\u91CF\u540D\u3001\u503C\u3001\u6700\u7EC8\u8868\u8FBE\u5F0F\u7684\u987A\u5E8F\u586B\u5199");
        }
        for (let j = 0; j < compiledArgs.length - 1; j += 2) {
          if (!compiledArgs[j].identifier) {
            throw makeSyntaxError(source, rawArgs[j].start, rawArgs[j].end, "\u9700\u8981\u53D8\u91CF\u540D");
          }
        }
        return (env) => {
          const local = createScope(env, /* @__PURE__ */ Object.create(null));
          for (let j = 0; j < compiledArgs.length - 1; j += 2) {
            local.vars[compiledArgs[j].identifier] = compiledArgs[j + 1](local);
          }
          return compiledArgs[compiledArgs.length - 1](local);
        };
      }
      if (ITERATORS.has(name)) {
        arity(2);
        return (env) => {
          const values = compiledArgs[0](env);
          if (!Array.isArray(values)) throw Error(name + " \u9700\u8981\u5217\u8868");
          let size = 0;
          const iterFn = /* @__PURE__ */ __name((current, index) => {
            tickBudget(env);
            const v = compiledArgs[1](createScope(env, { current, index }));
            if (name === "map" && (size += typeof v === "string" || Array.isArray(v) ? v.length + 1 : 1) > 3e4) {
              throw Error("\u7ED3\u679C\u8FC7\u957F");
            }
            return v;
          }, "iterFn");
          let result;
          if (name === "map") result = values.map(iterFn);
          else if (name === "filter") result = values.filter(iterFn);
          else if (name === "find") result = values.find(iterFn);
          else if (name === "findIndex") result = values.findIndex(iterFn);
          else if (name === "every") result = values.every(iterFn);
          else result = values.some(iterFn);
          return checkResult(result);
        };
      }
      if (!Object.hasOwn(fns, name)) {
        throw makeSyntaxError(source, node.start, node.end, "\u672A\u77E5\u51FD\u6570 " + name);
      }
      const impl = fns[name];
      return (env) => {
        tickBudget(env);
        return checkResult(impl(...compiledArgs.map((x) => x(env))));
      };
    }
  }
}
__name(compileNode, "compileNode");
var OP_CONST = 1;
var OP_PROP = 2;
var OP_LOAD_LOCAL = 3;
var OP_STORE_LOCAL = 4;
var OP_ADD = 5;
var OP_SUB = 6;
var OP_MUL = 7;
var OP_DIV = 8;
var OP_MOD = 9;
var OP_POW = 10;
var OP_NEG = 11;
var OP_POS = 12;
var OP_NOT = 13;
var OP_EQ = 14;
var OP_NEQ = 15;
var OP_LT = 16;
var OP_LTE = 17;
var OP_GT = 18;
var OP_GTE = 19;
var OP_JMP = 20;
var OP_JMP_IF_FALSE = 21;
var OP_JMP_IF_FALSE_PEEK = 22;
var OP_JMP_IF_TRUE_PEEK = 23;
var OP_CALL_FN = 24;
var OP_ROUND_FAST = 25;
var OP_EMPTY = 26;
var OP_TO_BOOL = 27;
var customRegisteredFns = /* @__PURE__ */ new Set();
var customFnRevision = 0;
var vmStack = new Array(256);
var vmSp = 0;
function checkResultFast(v) {
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw Error("\u8BA1\u7B97\u7ED3\u679C\u65E0\u6548");
    return v;
  }
  if (typeof v === "string") {
    if (v.length >= 3e4) throw Error("\u7ED3\u679C\u8FC7\u957F");
    return v;
  }
  if (v == null || typeof v === "boolean") return v;
  return checkResult(v);
}
__name(checkResultFast, "checkResultFast");
function compileBytecode(ast) {
  const ops = [];
  const consts = [];
  const propNames = [];
  const propIndex = /* @__PURE__ */ new Map();
  const fnList = [];
  const fnIndex = /* @__PURE__ */ new Map();
  let localCount = 0;
  const addConst = /* @__PURE__ */ __name((v) => {
    checkResult(v);
    consts.push(v);
    return consts.length - 1;
  }, "addConst");
  const addProp = /* @__PURE__ */ __name((name) => {
    let idx = propIndex.get(name);
    if (idx === void 0) {
      idx = propNames.length;
      propNames.push(name);
      propIndex.set(name, idx);
    }
    return idx;
  }, "addProp");
  const addFn = /* @__PURE__ */ __name((name) => {
    let idx = fnIndex.get(name);
    if (idx === void 0) {
      idx = fnList.length;
      fnList.push(fns[name]);
      fnIndex.set(name, idx);
    }
    return idx;
  }, "addFn");
  function emit(node, locals) {
    switch (node.type) {
      case "literal":
      case "bool": {
        ops.push(OP_CONST, addConst(node.value));
        return true;
      }
      case "ident": {
        const name = node.name;
        const slot = locals.get(name);
        if (slot !== void 0) {
          ops.push(OP_LOAD_LOCAL, slot);
        } else {
          ops.push(OP_PROP, addProp(name));
        }
        return true;
      }
      case "unary": {
        if (!emit(node.arg, locals)) return false;
        const op = node.op;
        if (op === "-") ops.push(OP_NEG);
        else if (op === "+") ops.push(OP_POS);
        else ops.push(OP_NOT);
        return true;
      }
      case "binary": {
        const op = node.op;
        if (op === "&&" || op === "and") {
          if (!emit(node.left, locals)) return false;
          ops.push(OP_JMP_IF_FALSE_PEEK, 0);
          const patch = ops.length - 1;
          if (!emit(node.right, locals)) return false;
          ops[patch] = ops.length;
          return true;
        }
        if (op === "||" || op === "or") {
          if (!emit(node.left, locals)) return false;
          ops.push(OP_JMP_IF_TRUE_PEEK, 0);
          const patch = ops.length - 1;
          if (!emit(node.right, locals)) return false;
          ops[patch] = ops.length;
          return true;
        }
        if (!emit(node.left, locals)) return false;
        if (!emit(node.right, locals)) return false;
        switch (op) {
          case "+":
            ops.push(OP_ADD);
            return true;
          case "-":
            ops.push(OP_SUB);
            return true;
          case "*":
            ops.push(OP_MUL);
            return true;
          case "/":
            ops.push(OP_DIV);
            return true;
          case "%":
            ops.push(OP_MOD);
            return true;
          case "^":
          case "**":
            ops.push(OP_POW);
            return true;
          case "=":
          case "==":
          case "===":
            ops.push(OP_EQ);
            return true;
          case "!=":
          case "!==":
            ops.push(OP_NEQ);
            return true;
          case "<":
            ops.push(OP_LT);
            return true;
          case "<=":
            ops.push(OP_LTE);
            return true;
          case ">":
            ops.push(OP_GT);
            return true;
          case ">=":
            ops.push(OP_GTE);
            return true;
          default:
            return false;
        }
      }
      case "ternary": {
        if (!emit(node.cond, locals)) return false;
        ops.push(OP_JMP_IF_FALSE, 0);
        const patchElse = ops.length - 1;
        if (!emit(node.yes, locals)) return false;
        ops.push(OP_JMP, 0);
        const patchEnd = ops.length - 1;
        ops[patchElse] = ops.length;
        if (!emit(node.no, locals)) return false;
        ops[patchEnd] = ops.length;
        return true;
      }
      case "call": {
        const name = node.name;
        const args = node.args || [];
        if (name === "prop") {
          if (args.length === 1 && args[0].type === "literal" && typeof args[0].value === "string") {
            ops.push(OP_PROP, addProp(args[0].value));
            return true;
          }
          return false;
        }
        if (name === "if") {
          if (args.length !== 3) return false;
          if (!emit(args[0], locals)) return false;
          ops.push(OP_JMP_IF_FALSE, 0);
          const patchElse = ops.length - 1;
          if (!emit(args[1], locals)) return false;
          ops.push(OP_JMP, 0);
          const patchEnd = ops.length - 1;
          ops[patchElse] = ops.length;
          if (!emit(args[2], locals)) return false;
          ops[patchEnd] = ops.length;
          return true;
        }
        if (name === "ifs") {
          if (!args.length) {
            ops.push(OP_CONST, addConst(""));
            return true;
          }
          const endPatches = [];
          for (let j = 0; j < args.length; j += 2) {
            if (j === args.length - 1) {
              if (!emit(args[j], locals)) return false;
            } else {
              if (!emit(args[j], locals)) return false;
              ops.push(OP_JMP_IF_FALSE, 0);
              const patchNext = ops.length - 1;
              if (!emit(args[j + 1], locals)) return false;
              ops.push(OP_JMP, 0);
              endPatches.push(ops.length - 1);
              ops[patchNext] = ops.length;
            }
          }
          if (args.length % 2 === 0) {
            ops.push(OP_CONST, addConst(""));
          }
          for (let p = 0; p < endPatches.length; p++) ops[endPatches[p]] = ops.length;
          return true;
        }
        if (name === "and") {
          if (!args.length) {
            ops.push(OP_CONST, addConst(true));
            return true;
          }
          const failPatches = [];
          for (let j = 0; j < args.length; j++) {
            if (!emit(args[j], locals)) return false;
            if (j < args.length - 1) {
              ops.push(OP_JMP_IF_FALSE, 0);
              failPatches.push(ops.length - 1);
            } else {
              ops.push(OP_TO_BOOL);
            }
          }
          if (failPatches.length) {
            ops.push(OP_JMP, 0);
            const endPatch = ops.length - 1;
            for (let p = 0; p < failPatches.length; p++) ops[failPatches[p]] = ops.length;
            ops.push(OP_CONST, addConst(false));
            ops[endPatch] = ops.length;
          }
          return true;
        }
        if (name === "or") {
          if (!args.length) {
            ops.push(OP_CONST, addConst(false));
            return true;
          }
          const okPatches = [];
          for (let j = 0; j < args.length; j++) {
            if (!emit(args[j], locals)) return false;
            if (j < args.length - 1) {
              ops.push(OP_NOT, OP_JMP_IF_FALSE, 0);
              okPatches.push(ops.length - 1);
            } else {
              ops.push(OP_TO_BOOL);
            }
          }
          if (okPatches.length) {
            ops.push(OP_JMP, 0);
            const endPatch = ops.length - 1;
            for (let p = 0; p < okPatches.length; p++) ops[okPatches[p]] = ops.length;
            ops.push(OP_CONST, addConst(true));
            ops[endPatch] = ops.length;
          }
          return true;
        }
        if (name === "let" || name === "lets") {
          if (name === "let" && args.length !== 3) return false;
          if (args.length < 3 || args.length % 2 !== 1) return false;
          const nextLocals = new Map(locals);
          for (let j = 0; j < args.length - 1; j += 2) {
            if (args[j].type !== "ident" || !args[j].name) return false;
            if (!emit(args[j + 1], nextLocals)) return false;
            const slot = localCount++;
            ops.push(OP_STORE_LOCAL, slot);
            nextLocals.set(args[j].name, slot);
          }
          return emit(args[args.length - 1], nextLocals);
        }
        if (name === "id" || ITERATORS.has(name) || !Object.hasOwn(fns, name)) return false;
        if (name === "round" && !customRegisteredFns.has("round") && (args.length === 1 || args.length === 2)) {
          for (let j = 0; j < args.length; j++) if (!emit(args[j], locals)) return false;
          ops.push(OP_ROUND_FAST, args.length);
          return true;
        }
        if (name === "empty" && !customRegisteredFns.has("empty") && args.length === 1) {
          if (!emit(args[0], locals)) return false;
          ops.push(OP_EMPTY);
          return true;
        }
        for (let j = 0; j < args.length; j++) {
          if (!emit(args[j], locals)) return false;
        }
        ops.push(OP_CALL_FN, addFn(name), args.length);
        return true;
      }
      default:
        return false;
    }
  }
  __name(emit, "emit");
  if (!emit(ast, /* @__PURE__ */ new Map())) return null;
  return {
    ops: Int32Array.from(ops),
    consts,
    propNames,
    fnList,
    localCount
  };
}
__name(compileBytecode, "compileBytecode");
function executeBytecode(program, readProp, budget) {
  const ops = program.ops;
  const len = ops.length;
  const consts = program.consts;
  const fnList = program.fnList;
  const baseSp = vmSp;
  const localBase = baseSp;
  let sp = baseSp + program.localCount;
  vmSp = sp;
  try {
    let ip = 0;
    while (ip < len) {
      const op = ops[ip++];
      switch (op) {
        case OP_CONST:
          vmStack[sp++] = consts[ops[ip++]];
          break;
        case OP_PROP: {
          const propIdx = ops[ip++];
          vmSp = sp;
          vmStack[sp++] = checkResultFast(readProp(propIdx));
          break;
        }
        case OP_LOAD_LOCAL:
          vmStack[sp++] = vmStack[localBase + ops[ip++]];
          break;
        case OP_STORE_LOCAL:
          vmStack[localBase + ops[ip++]] = vmStack[--sp];
          break;
        case OP_ADD: {
          const b = vmStack[--sp];
          const a = vmStack[--sp];
          let res;
          if (typeof a === "number" && typeof b === "number") {
            res = a + b;
            if (!Number.isFinite(res)) throw Error("\u8BA1\u7B97\u7ED3\u679C\u65E0\u6548");
          } else if (Array.isArray(a) && Array.isArray(b)) {
            res = checkResult([...a, ...b]);
          } else if (typeof a === "string" || typeof b === "string") {
            res = scalar(a) + scalar(b);
            if (res.length >= 3e4) throw Error("\u7ED3\u679C\u8FC7\u957F");
          } else {
            res = toNum(a) + toNum(b);
            if (!Number.isFinite(res)) throw Error("\u8BA1\u7B97\u7ED3\u679C\u65E0\u6548");
          }
          vmStack[sp++] = res;
          break;
        }
        case OP_SUB: {
          const b = vmStack[--sp];
          const a = vmStack[--sp];
          const res = (typeof a === "number" ? a : toNum(a)) - (typeof b === "number" ? b : toNum(b));
          if (!Number.isFinite(res)) throw Error("\u8BA1\u7B97\u7ED3\u679C\u65E0\u6548");
          vmStack[sp++] = res;
          break;
        }
        case OP_MUL: {
          const b = vmStack[--sp];
          const a = vmStack[--sp];
          const res = (typeof a === "number" ? a : toNum(a)) * (typeof b === "number" ? b : toNum(b));
          if (!Number.isFinite(res)) throw Error("\u8BA1\u7B97\u7ED3\u679C\u65E0\u6548");
          vmStack[sp++] = res;
          break;
        }
        case OP_DIV: {
          const b = vmStack[--sp];
          const a = vmStack[--sp];
          const res = (typeof a === "number" ? a : toNum(a)) / (typeof b === "number" ? b : toNum(b));
          if (!Number.isFinite(res)) throw Error("\u8BA1\u7B97\u7ED3\u679C\u65E0\u6548");
          vmStack[sp++] = res;
          break;
        }
        case OP_MOD: {
          const b = vmStack[--sp];
          const a = vmStack[--sp];
          const res = (typeof a === "number" ? a : toNum(a)) % (typeof b === "number" ? b : toNum(b));
          if (!Number.isFinite(res)) throw Error("\u8BA1\u7B97\u7ED3\u679C\u65E0\u6548");
          vmStack[sp++] = res;
          break;
        }
        case OP_POW: {
          const b = vmStack[--sp];
          const a = vmStack[--sp];
          const res = (typeof a === "number" ? a : toNum(a)) ** (typeof b === "number" ? b : toNum(b));
          if (!Number.isFinite(res)) throw Error("\u8BA1\u7B97\u7ED3\u679C\u65E0\u6548");
          vmStack[sp++] = res;
          break;
        }
        case OP_NEG: {
          const a = vmStack[sp - 1];
          const res = -(typeof a === "number" ? a : toNum(a));
          if (!Number.isFinite(res)) throw Error("\u8BA1\u7B97\u7ED3\u679C\u65E0\u6548");
          vmStack[sp - 1] = res;
          break;
        }
        case OP_POS: {
          const a = vmStack[sp - 1];
          const res = typeof a === "number" ? a : toNum(a);
          if (!Number.isFinite(res)) throw Error("\u8BA1\u7B97\u7ED3\u679C\u65E0\u6548");
          vmStack[sp - 1] = res;
          break;
        }
        case OP_NOT:
          vmStack[sp - 1] = !vmStack[sp - 1];
          break;
        case OP_TO_BOOL:
          vmStack[sp - 1] = Boolean(vmStack[sp - 1]);
          break;
        case OP_EQ: {
          const b = vmStack[--sp];
          const a = vmStack[--sp];
          vmStack[sp++] = equalValues(a, b);
          break;
        }
        case OP_NEQ: {
          const b = vmStack[--sp];
          const a = vmStack[--sp];
          vmStack[sp++] = !equalValues(a, b);
          break;
        }
        case OP_LT: {
          const b = vmStack[--sp];
          const a = vmStack[--sp];
          vmStack[sp++] = compareValue(a) < compareValue(b);
          break;
        }
        case OP_LTE: {
          const b = vmStack[--sp];
          const a = vmStack[--sp];
          vmStack[sp++] = compareValue(a) <= compareValue(b);
          break;
        }
        case OP_GT: {
          const b = vmStack[--sp];
          const a = vmStack[--sp];
          vmStack[sp++] = compareValue(a) > compareValue(b);
          break;
        }
        case OP_GTE: {
          const b = vmStack[--sp];
          const a = vmStack[--sp];
          vmStack[sp++] = compareValue(a) >= compareValue(b);
          break;
        }
        case OP_JMP:
          ip = ops[ip];
          break;
        case OP_JMP_IF_FALSE: {
          const target = ops[ip++];
          if (!vmStack[--sp]) ip = target;
          break;
        }
        case OP_JMP_IF_FALSE_PEEK: {
          const target = ops[ip++];
          if (!vmStack[sp - 1]) ip = target;
          else sp--;
          break;
        }
        case OP_JMP_IF_TRUE_PEEK: {
          const target = ops[ip++];
          if (vmStack[sp - 1]) ip = target;
          else sp--;
          break;
        }
        case OP_EMPTY: {
          if (--budget.left < 0) throw Error("\u516C\u5F0F\u8BA1\u7B97\u91CF\u8FC7\u5927");
          const x = vmStack[sp - 1];
          vmStack[sp - 1] = x == null || x === 0 || x === false || x === "" || Array.isArray(x) && !x.length;
          break;
        }
        case OP_ROUND_FAST: {
          if (--budget.left < 0) throw Error("\u516C\u5F0F\u8BA1\u7B97\u91CF\u8FC7\u5927");
          const argc = ops[ip++];
          let n = 0;
          if (argc === 2) n = Number(vmStack[--sp]);
          const x = vmStack[--sp];
          const num = typeof x === "number" ? x : toNum(x);
          const p = 10 ** Math.min(12, Math.max(-12, n));
          const res = Math.round(num * p) / p;
          if (!Number.isFinite(res)) throw Error("\u8BA1\u7B97\u7ED3\u679C\u65E0\u6548");
          vmStack[sp++] = res;
          break;
        }
        case OP_CALL_FN: {
          if (--budget.left < 0) throw Error("\u516C\u5F0F\u8BA1\u7B97\u91CF\u8FC7\u5927");
          const fn = fnList[ops[ip++]];
          const argc = ops[ip++];
          let res;
          if (argc === 0) {
            res = fn();
          } else if (argc === 1) {
            res = fn(vmStack[--sp]);
          } else if (argc === 2) {
            const a1 = vmStack[--sp];
            const a0 = vmStack[--sp];
            res = fn(a0, a1);
          } else if (argc === 3) {
            const a2 = vmStack[--sp];
            const a1 = vmStack[--sp];
            const a0 = vmStack[--sp];
            res = fn(a0, a1, a2);
          } else if (argc === 4) {
            const a3 = vmStack[--sp];
            const a2 = vmStack[--sp];
            const a1 = vmStack[--sp];
            const a0 = vmStack[--sp];
            res = fn(a0, a1, a2, a3);
          } else {
            const start = sp - argc;
            const callArgs = new Array(argc);
            for (let k = 0; k < argc; k++) callArgs[k] = vmStack[start + k];
            sp = start;
            res = fn(...callArgs);
          }
          vmStack[sp++] = checkResultFast(res);
          break;
        }
      }
    }
    return checkResultFast(vmStack[--sp]);
  } finally {
    const clearEnd = Math.max(sp, vmSp);
    for (let k = baseSp; k < clearEnd; k++) vmStack[k] = void 0;
    vmSp = baseSp;
  }
}
__name(executeBytecode, "executeBytecode");
var compiledCache = /* @__PURE__ */ new Map();
function mapColumnTypeToFormulaType(colType) {
  switch (colType) {
    case "number":
      return "number";
    case "check":
      return "boolean";
    case "date":
    case "created":
    case "updated":
      return "date";
    case "multi":
    case "relation":
    case "file":
    case "person":
      return "list";
    case "title":
    case "text":
    case "select":
    case "status":
    case "url":
    case "email":
    case "phone":
    case "id":
      return "string";
    default:
      return "any";
  }
}
__name(mapColumnTypeToFormulaType, "mapColumnTypeToFormulaType");
function analyzeFormula(rawSource, columnTypes) {
  const source = String(rawSource || "");
  const diagnostics = [];
  let tokens = [];
  let ast = null;
  try {
    const parsed = parseFormulaAst(source);
    tokens = parsed.tokens;
    ast = parsed.ast;
    if (ast) {
      compileNode(ast, source);
    }
  } catch (err) {
    const fe = err;
    const start = fe.start ?? 0;
    const end = fe.end ?? Math.max(start + 1, source.length);
    const loc = offsetToLineCol(source, start);
    diagnostics.push({
      start,
      end,
      line: fe.line ?? loc.line,
      column: fe.column ?? loc.column,
      message: fe.message || "\u516C\u5F0F\u8BED\u6CD5\u9519\u8BEF",
      severity: "error"
    });
    return {
      ok: false,
      source,
      tokens,
      ast: null,
      dependencies: [],
      crossTableAccess: false,
      volatile: false,
      inferredType: "unknown",
      diagnostics
    };
  }
  const deps = /* @__PURE__ */ new Set();
  let crossTableAccess = false;
  let volatile = false;
  function walk(node, boundVars) {
    if (!node) return "string";
    switch (node.type) {
      case "literal":
        return typeof node.value === "number" ? "number" : "string";
      case "bool":
        return "boolean";
      case "array":
        for (const it of node.items || []) walk(it, boundVars);
        return "list";
      case "ident": {
        const name = node.name;
        if (!boundVars.has(name)) {
          deps.add(name);
          if (columnTypes && !Object.hasOwn(columnTypes, name)) {
            const loc = offsetToLineCol(source, node.start);
            diagnostics.push({
              start: node.start,
              end: node.end,
              line: loc.line,
              column: loc.column,
              message: `\u627E\u4E0D\u5230\u5C5E\u6027\u6216\u53D8\u91CF\u300C${name}\u300D`,
              severity: "warning"
            });
          }
          if (columnTypes && columnTypes[name]) return mapColumnTypeToFormulaType(columnTypes[name]);
        }
        return "any";
      }
      case "unary": {
        walk(node.arg, boundVars);
        return node.op === "!" || node.op === "not" ? "boolean" : "number";
      }
      case "memberProp": {
        crossTableAccess = true;
        walk(node.target, boundVars);
        return "any";
      }
      case "binary": {
        const lt = walk(node.left, boundVars);
        const rt = walk(node.right, boundVars);
        const op = node.op;
        if (["==", "!=", "===", "!==", "=", ">", "<", ">=", "<=", "and", "&&", "or", "||"].includes(op)) return "boolean";
        if (op === "+") {
          if (lt === "list" && rt === "list") return "list";
          if (lt === "string" || rt === "string") return "string";
          return "number";
        }
        return "number";
      }
      case "ternary": {
        walk(node.cond, boundVars);
        const yt = walk(node.yes, boundVars);
        const nt = walk(node.no, boundVars);
        return yt === nt ? yt : "any";
      }
      case "call": {
        const name = node.name;
        const args = node.args || [];
        const meta = functionMetaMap.get(name);
        if (meta?.volatile) volatile = true;
        if (name === "prop") {
          if (args.length === 1 && args[0].type === "literal" && typeof args[0].value === "string") {
            const propName = args[0].value;
            deps.add(propName);
            if (columnTypes && !Object.hasOwn(columnTypes, propName)) {
              const loc = offsetToLineCol(source, args[0].start);
              diagnostics.push({
                start: args[0].start,
                end: args[0].end,
                line: loc.line,
                column: loc.column,
                message: `\u5C5E\u6027\u300C${propName}\u300D\u4E0D\u5B58\u5728\u4E8E\u5F53\u524D\u6570\u636E\u5E93`,
                severity: "error"
              });
            }
            return columnTypes && columnTypes[propName] ? mapColumnTypeToFormulaType(columnTypes[propName]) : "any";
          }
          if (args.length === 2) {
            crossTableAccess = true;
            walk(args[0], boundVars);
            walk(args[1], boundVars);
            return "any";
          }
        }
        if (name === "let" || name === "lets") {
          const nextScope = new Set(boundVars);
          for (let j = 0; j < args.length - 1; j += 2) {
            walk(args[j + 1], nextScope);
            if (args[j].type === "ident" && args[j].name) nextScope.add(args[j].name);
          }
          return walk(args[args.length - 1], nextScope);
        }
        if (ITERATORS.has(name)) {
          walk(args[0], boundVars);
          const iterScope = new Set(boundVars);
          iterScope.add("current");
          iterScope.add("index");
          walk(args[1], iterScope);
          return meta?.returnType || "any";
        }
        for (const a of args) walk(a, boundVars);
        return meta?.returnType || "any";
      }
    }
  }
  __name(walk, "walk");
  const inferredType = walk(ast, /* @__PURE__ */ new Set());
  return {
    ok: diagnostics.every((d) => d.severity !== "error"),
    source,
    tokens,
    ast,
    dependencies: [...deps],
    crossTableAccess,
    volatile,
    inferredType,
    diagnostics
  };
}
__name(analyzeFormula, "analyzeFormula");
function getOrCompileEntry(rawSource) {
  const normalized = String(rawSource || "").trim().replace(/^=/, "").trim();
  if (!normalized) return null;
  const hit = compiledCache.get(normalized);
  if (hit) return hit;
  const { ast } = parseFormulaAst(normalized);
  if (!ast) return null;
  const fn = compileNode(ast, normalized);
  const bytecode = compileBytecode(ast);
  const runner = bytecode ? (get, _id, budget = { left: 3e4 }) => executeBytecode(bytecode, (idx) => get(bytecode.propNames[idx]), budget) : (get, id, budget = { left: 3e4 }) => checkResult(fn({ get, id, vars: /* @__PURE__ */ Object.create(null), parent: null, budget }));
  const analysis = analyzeFormula(normalized);
  const entry = { runner, bytecode, analysis };
  if (compiledCache.size > 300) compiledCache.clear();
  compiledCache.set(normalized, entry);
  return entry;
}
__name(getOrCompileEntry, "getOrCompileEntry");
function compileFormula(rawSource) {
  const entry = getOrCompileEntry(rawSource);
  return entry ? entry.runner : () => "";
}
__name(compileFormula, "compileFormula");
function compileFormulaAstOnly(rawSource) {
  const normalized = String(rawSource || "").trim().replace(/^=/, "").trim();
  if (!normalized) return () => "";
  const { ast } = parseFormulaAst(normalized);
  if (!ast) return () => "";
  const fn = compileNode(ast, normalized);
  return (get, id, budget = { left: 3e4 }) => checkResult(fn({ get, id, vars: /* @__PURE__ */ Object.create(null), parent: null, budget }));
}
__name(compileFormulaAstOnly, "compileFormulaAstOnly");
function getCompiledMeta(rawSource) {
  const normalized = String(rawSource || "").trim().replace(/^=/, "").trim();
  if (!normalized) return { volatile: false, dependencies: [], crossTableAccess: false };
  let hit = compiledCache.get(normalized);
  if (!hit) {
    try {
      hit = getOrCompileEntry(normalized) || void 0;
    } catch {
      return { volatile: false, dependencies: [], crossTableAccess: false };
    }
  }
  return hit ? {
    volatile: hit.analysis.volatile,
    dependencies: hit.analysis.dependencies,
    crossTableAccess: hit.analysis.crossTableAccess
  } : { volatile: false, dependencies: [], crossTableAccess: false };
}
__name(getCompiledMeta, "getCompiledMeta");
var FormulaDependencyGraph = class {
  static {
    __name(this, "FormulaDependencyGraph");
  }
  snapCount = -1;
  snapCols = [];
  snapNames = [];
  snapTypes = [];
  specialIdx = [];
  specialFormulas = [];
  specialRels = [];
  specialProps = [];
  specialTargets = [];
  specialAggs = [];
  specialPrefixes = [];
  customVersion = -1;
  // colId -> direct dependency colIds in same DB
  deps = /* @__PURE__ */ new Map();
  // colId -> direct dependent colIds in same DB
  dependents = /* @__PURE__ */ new Map();
  // colId -> cycle error message if part of cycle
  cycles = /* @__PURE__ */ new Map();
  // colId -> volatile (uses now()/today() or cross-table prop)
  volatileCols = /* @__PURE__ */ new Set();
  // targetDbId -> colIds in THIS db that depend on targetDbId via relation/rollup
  crossDbDeps = /* @__PURE__ */ new Map();
  byName = /* @__PURE__ */ new Map();
  byId = /* @__PURE__ */ new Map();
  colPlans = /* @__PURE__ */ new Map();
  getColumnByName(name) {
    return this.byName.get(name);
  }
  getColumnById(id) {
    return this.byId.get(id);
  }
  getColumnPlan(colId) {
    return this.colPlans.get(colId);
  }
  isSchemaUnchanged(cols) {
    const n = cols.length;
    if (n !== this.snapCount || this.customVersion !== customFnRevision) return false;
    const sIdx = this.specialIdx;
    for (let j = 0; j < sIdx.length; j++) {
      const c = cols[sIdx[j]];
      if (c.formula !== this.specialFormulas[j] || c.rel !== this.specialRels[j] || c.prop !== this.specialProps[j] || c.target !== this.specialTargets[j] || c.aggregation !== this.specialAggs[j] || c.prefix !== this.specialPrefixes[j]) {
        return false;
      }
    }
    const sc = this.snapCols;
    const sn = this.snapNames;
    const st = this.snapTypes;
    for (let i = 0; i < n; i++) {
      const c = cols[i];
      if (c !== sc[i] || c.name !== sn[i] || c.type !== st[i]) return false;
    }
    return true;
  }
  sync(db) {
    const cols = db.columns;
    if (this.isSchemaUnchanged(cols)) return;
    valueCacheRegistry.delete(db);
    const n = cols.length;
    this.snapCount = n;
    this.customVersion = customFnRevision;
    this.snapCols.length = n;
    this.snapNames.length = n;
    this.snapTypes.length = n;
    this.specialIdx.length = 0;
    this.specialFormulas.length = 0;
    this.specialRels.length = 0;
    this.specialProps.length = 0;
    this.specialTargets.length = 0;
    this.specialAggs.length = 0;
    this.specialPrefixes.length = 0;
    for (let i = 0; i < n; i++) {
      const c = cols[i];
      this.snapCols[i] = c;
      this.snapNames[i] = c.name;
      this.snapTypes[i] = c.type;
      if (c.type === "formula" || c.type === "rollup" || c.type === "relation" || c.type === "id") {
        this.specialIdx.push(i);
        this.specialFormulas.push(c.formula);
        this.specialRels.push(c.rel);
        this.specialProps.push(c.prop);
        this.specialTargets.push(c.target);
        this.specialAggs.push(c.aggregation);
        this.specialPrefixes.push(c.prefix);
      }
    }
    this.deps.clear();
    this.dependents.clear();
    this.cycles.clear();
    this.volatileCols.clear();
    this.crossDbDeps.clear();
    this.colPlans.clear();
    const byName = /* @__PURE__ */ new Map();
    const byId = /* @__PURE__ */ new Map();
    for (const c of cols) {
      byName.set(c.name, c);
      byId.set(c.id, c);
      this.deps.set(c.id, /* @__PURE__ */ new Set());
      this.dependents.set(c.id, /* @__PURE__ */ new Set());
    }
    this.byName = byName;
    this.byId = byId;
    const addEdge = /* @__PURE__ */ __name((fromCol, depCol) => {
      this.deps.get(fromCol)?.add(depCol);
      this.dependents.get(depCol)?.add(fromCol);
    }, "addEdge");
    for (const c of cols) {
      if (c.type === "formula") {
        if (!c.formula || !c.formula.trim()) {
          this.colPlans.set(c.id, { runner: /* @__PURE__ */ __name(() => "", "runner"), bytecode: null, depCols: [], hasComputedDep: false, compileError: null });
          continue;
        }
        try {
          const entry = getOrCompileEntry(c.formula);
          if (entry) {
            const meta = entry.analysis;
            if (meta.volatile) this.volatileCols.add(c.id);
            for (const depName of meta.dependencies) {
              const target = byName.get(depName);
              if (target) {
                addEdge(c.id, target.id);
                if (target.type === "relation" && target.target && meta.crossTableAccess) {
                  let set = this.crossDbDeps.get(target.target);
                  if (!set) {
                    set = /* @__PURE__ */ new Set();
                    this.crossDbDeps.set(target.target, set);
                  }
                  set.add(c.id);
                }
              }
            }
            const depCols = entry.bytecode ? entry.bytecode.propNames.map((name) => byName.get(name) || null) : [];
            const hasComputedDep = depCols.some((d) => !!d && (d.type === "formula" || d.type === "rollup"));
            this.colPlans.set(c.id, { runner: entry.runner, bytecode: entry.bytecode, depCols, hasComputedDep, compileError: null });
          } else {
            this.colPlans.set(c.id, { runner: /* @__PURE__ */ __name(() => "", "runner"), bytecode: null, depCols: [], hasComputedDep: false, compileError: null });
          }
        } catch (err) {
          const msg = err?.message || "\u516C\u5F0F\u8BED\u6CD5\u9519\u8BEF";
          this.colPlans.set(c.id, {
            runner: /* @__PURE__ */ __name(() => {
              throw Error(msg);
            }, "runner"),
            bytecode: null,
            depCols: [],
            hasComputedDep: false,
            compileError: msg
          });
        }
      } else if (c.type === "rollup" && c.rel) {
        const relCol = byId.get(c.rel);
        if (relCol) {
          addEdge(c.id, relCol.id);
          if (relCol.target) {
            let set = this.crossDbDeps.get(relCol.target);
            if (!set) {
              set = /* @__PURE__ */ new Set();
              this.crossDbDeps.set(relCol.target, set);
            }
            set.add(c.id);
          }
        }
      }
    }
    for (const id of this.volatileCols) {
      for (const downstream of this.getAffectedColumns(id)) this.volatileCols.add(downstream);
    }
    const state = /* @__PURE__ */ new Map();
    const path = [];
    const visit = /* @__PURE__ */ __name((id) => {
      state.set(id, 1);
      path.push(id);
      for (const dep of this.deps.get(id) || []) {
        const st = state.get(dep) || 0;
        if (st === 1) {
          const startIdx = path.indexOf(dep);
          const cycleIds = [...path.slice(startIdx), dep];
          const cycleNames = cycleIds.map((cid) => byId.get(cid)?.name || cid).join(" \u2192 ");
          const msg = `\u68C0\u6D4B\u5230\u5FAA\u73AF\u5F15\u7528\uFF1A${cycleNames}`;
          for (const cid of cycleIds) this.cycles.set(cid, msg);
        } else if (st === 0) {
          visit(dep);
        }
      }
      path.pop();
      state.set(id, 2);
    }, "visit");
    for (const c of db.columns) {
      if ((state.get(c.id) || 0) === 0) visit(c.id);
    }
  }
  getCycleError(colId) {
    return this.cycles.get(colId);
  }
  isVolatile(colId) {
    return this.volatileCols.has(colId);
  }
  getDirectDependencies(colId) {
    return [...this.deps.get(colId) || []];
  }
  /**
   * Returns all transitively dependent computed column IDs affected when `colId` changes.
   */
  getAffectedColumns(colId) {
    const visited = /* @__PURE__ */ new Set();
    const queue = [...this.dependents.get(colId) || []];
    while (queue.length) {
      const cur = queue.shift();
      if (visited.has(cur)) continue;
      visited.add(cur);
      for (const next of this.dependents.get(cur) || []) {
        if (!visited.has(next)) queue.push(next);
      }
    }
    return [...visited];
  }
  getColumnsDependingOnDatabase(targetDbId) {
    return [...this.crossDbDeps.get(targetDbId) || []];
  }
};
var graphRegistry = /* @__PURE__ */ new WeakMap();
var valueCacheRegistry = /* @__PURE__ */ new WeakMap();
function getFormulaGraph(db) {
  let g = graphRegistry.get(db);
  if (!g) {
    g = new FormulaDependencyGraph();
    graphRegistry.set(db, g);
  }
  g.sync(db);
  return g;
}
__name(getFormulaGraph, "getFormulaGraph");
function getCachedComputed(db, recordId, colId, recordUpdated, graph) {
  const g = graph || getFormulaGraph(db);
  if (g.isVolatile(colId)) return void 0;
  const dbCache = valueCacheRegistry.get(db);
  const slot = dbCache?.get(colId)?.get(recordId);
  if (!slot) return void 0;
  if (slot.updated !== recordUpdated) return void 0;
  return slot;
}
__name(getCachedComputed, "getCachedComputed");
function setCachedComputed(db, recordId, colId, recordUpdated, slot, graph) {
  const g = graph || getFormulaGraph(db);
  if (g.isVolatile(colId)) return;
  let dbCache = valueCacheRegistry.get(db);
  if (!dbCache) {
    dbCache = /* @__PURE__ */ new Map();
    valueCacheRegistry.set(db, dbCache);
  }
  let colCache = dbCache.get(colId);
  if (!colCache) {
    colCache = /* @__PURE__ */ new Map();
    dbCache.set(colId, colCache);
  }
  colCache.set(recordId, { ok: slot.ok, value: slot.value, error: slot.error, updated: recordUpdated });
}
__name(setCachedComputed, "setCachedComputed");
function invalidateFormulaRecord(db, recordId, changedColId) {
  if (!db) return [];
  const dbCache = valueCacheRegistry.get(db);
  if (!dbCache) return [];
  if (!changedColId) {
    for (const colCache of dbCache.values()) colCache.delete(recordId);
    return [];
  }
  const g = getFormulaGraph(db);
  const affected = g.getAffectedColumns(changedColId);
  dbCache.get(changedColId)?.delete(recordId);
  for (let i = 0; i < affected.length; i++) {
    dbCache.get(affected[i])?.delete(recordId);
  }
  return affected;
}
__name(invalidateFormulaRecord, "invalidateFormulaRecord");
function invalidateFormulaDatabase(db) {
  if (!db) return;
  valueCacheRegistry.delete(db);
  graphRegistry.delete(db);
}
__name(invalidateFormulaDatabase, "invalidateFormulaDatabase");
function invalidateCrossDatabaseDependents(allDbs, changedDbId) {
  const reverse = /* @__PURE__ */ new Map();
  for (const db of Object.values(allDbs)) {
    if (!db) continue;
    for (const c of db.columns) {
      if (c.type !== "relation" || !c.target) continue;
      let refs = reverse.get(c.target);
      if (!refs) reverse.set(c.target, refs = /* @__PURE__ */ new Set());
      refs.add(db.id);
    }
  }
  const affected = new Set(reverse.get(changedDbId));
  for (const id of affected) {
    valueCacheRegistry.delete(allDbs[id]);
    for (const next of reverse.get(id) || []) affected.add(next);
  }
  return affected;
}
__name(invalidateCrossDatabaseDependents, "invalidateCrossDatabaseDependents");
function inspectFormulaCaret(source, caretPos) {
  const stack = [];
  const pairs = [];
  const unmatched = [];
  let activeCall = null;
  let inString = null;
  let escaped = false;
  let inPropString = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === inString) {
        inString = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
      const before = source.slice(Math.max(0, i - 20), i);
      if (/prop\s*\(\s*$/.test(before) && caretPos > i) {
        const closeQuote = source.indexOf(ch, i + 1);
        if (closeQuote < 0 || caretPos <= closeQuote) inPropString = true;
      }
      continue;
    }
    if (ch === "(" || ch === "[") {
      let fnName;
      if (ch === "(") {
        const m = /([\p{L}_][\p{L}_\d]*)\s*$/u.exec(source.slice(0, i));
        if (m) fnName = m[1];
      }
      stack.push({ ch, pos: i, fnName, commas: 0 });
    } else if (ch === "," && stack.length) {
      if (i < caretPos) stack[stack.length - 1].commas++;
    } else if (ch === ")" || ch === "]") {
      const want = ch === ")" ? "(" : "[";
      const top = stack[stack.length - 1];
      if (top && top.ch === want) {
        stack.pop();
        pairs.push([top.pos, i]);
        if (top.fnName && caretPos > top.pos && caretPos <= i && !activeCall) {
          activeCall = { name: top.fnName, argIndex: top.commas, meta: functionMetaMap.get(top.fnName) };
        }
      } else {
        unmatched.push(i);
      }
    }
  }
  for (let i = stack.length - 1; i >= 0; i--) {
    unmatched.push(stack[i].pos);
    if (!activeCall && stack[i].fnName && caretPos > stack[i].pos) {
      activeCall = { name: stack[i].fnName, argIndex: stack[i].commas, meta: functionMetaMap.get(stack[i].fnName) };
    }
  }
  let matchingBrackets = null;
  for (const [a, b] of pairs) {
    if (caretPos === a || caretPos === a + 1 || caretPos === b || caretPos === b + 1) {
      matchingBrackets = [a, b];
      break;
    }
  }
  let start = caretPos;
  while (start > 0 && /[\p{L}\d_]/u.test(source[start - 1])) start--;
  const wordText = source.slice(start, caretPos);
  return {
    activeCall,
    matchingBrackets,
    unmatchedBrackets: unmatched,
    wordAtCaret: { text: wordText, start, end: caretPos, inPropString }
  };
}
__name(inspectFormulaCaret, "inspectFormulaCaret");
export {FormulaDependencyGraph, analyzeFormula, compileFormula, compileFormulaAstOnly, executeBytecode, functionCatalog, functionNames, getCachedComputed, getCompiledMeta, getFormulaGraph, getFunctionMeta, inspectFormulaCaret, invalidateCrossDatabaseDependents, invalidateFormulaDatabase, invalidateFormulaRecord, pageReference, parseFormulaAst, registerFormulaFunction, setCachedComputed, tokenizeFormula}
