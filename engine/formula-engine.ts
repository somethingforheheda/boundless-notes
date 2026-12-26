// Boundless Notes V3 Formula 2.0 Engine (Lexer with spans, AST, static dependency graph,
// cycle detection, function registry, type inference, and memoized incremental evaluation).
// Strictly zero eval / new Function; compiled to public/db-formula.js.

export type FormulaValueType =
  | 'number'
  | 'string'
  | 'boolean'
  | 'date'
  | 'list'
  | 'page'
  | 'any'
  | 'unknown'

export type TokenKind = 'number' | 'string' | 'ident' | 'keyword' | 'op' | 'punct'

export interface Token {
  kind: TokenKind
  raw: string
  value?: string | number
  start: number
  end: number
}

export interface FormulaDiagnostic {
  start: number
  end: number
  line: number
  column: number
  message: string
  severity: 'error' | 'warning'
}

export interface FormulaError extends Error {
  start?: number
  end?: number
  line?: number
  column?: number
}

export type FunctionCategory = 'logic' | 'math' | 'text' | 'date' | 'list' | 'property'

export interface FunctionMeta {
  name: string
  category: FunctionCategory
  signature: string
  description: string
  example: string
  minArgs?: number
  maxArgs?: number
  returnType: FormulaValueType
  volatile?: boolean
}

export interface AstNode {
  type:
    | 'literal'
    | 'bool'
    | 'ident'
    | 'array'
    | 'unary'
    | 'binary'
    | 'ternary'
    | 'call'
    | 'memberProp'
  start: number
  end: number
  value?: unknown
  name?: string
  op?: string
  items?: AstNode[]
  arg?: AstNode
  left?: AstNode
  right?: AstNode
  cond?: AstNode
  yes?: AstNode
  no?: AstNode
  args?: AstNode[]
  target?: AstNode
  propName?: string
}

export interface FormulaAnalysis {
  ok: boolean
  source: string
  tokens: Token[]
  ast: AstNode | null
  dependencies: string[]
  crossTableAccess: boolean
  volatile: boolean
  inferredType: FormulaValueType
  diagnostics: FormulaDiagnostic[]
}

export type FormulaRunner = (
  get: (name: string, recordId?: string) => unknown,
  id?: string,
  budget?: { left: number },
) => unknown

const REFERENCE_SYM = Symbol('page')

export interface PageRef {
  [REFERENCE_SYM]: true
  id: string
  name: string
}

export function pageReference(id: string, name: string): PageRef {
  return { [REFERENCE_SYM]: true, id, name }
}

function isPageRef(v: unknown): v is PageRef {
  return typeof v === 'object' && v !== null && REFERENCE_SYM in v
}

function scalar(x: unknown): string {
  if (x == null) return ''
  if (Array.isArray(x)) return x.map(scalar).join(', ')
  if (typeof x === 'object') {
    const obj = x as { start?: string; end?: string; name?: string }
    return obj.start ? [obj.start, obj.end].filter(Boolean).join(' → ') : obj.name || ''
  }
  return String(x)
}

function compareValue(x: unknown): unknown {
  if (isPageRef(x)) return x.name
  if (typeof x === 'object' && x !== null && 'start' in x) {
    return (x as { start?: unknown }).start
  }
  return x
}

function equalValues(x: unknown, y: unknown): boolean {
  if (isPageRef(x) && isPageRef(y)) return x.id === y.id
  return compareValue(x) === compareValue(y)
}

function toNum(x: unknown): number {
  const n = Number(x)
  if (!Number.isFinite(n)) throw Error('需要数字')
  return n
}

function asList(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [v]
}

const DATE_ONLY_RE = /^\d{4}([-/])\d{1,2}\1\d{1,2}$/
const DATE_STRICT_RE =
  /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})(?:(?:T|\s)(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})?)?$/

function dateOnly(v: unknown): v is string {
  return typeof v === 'string' && DATE_ONLY_RE.test(v.trim())
}

function daysInMonthGregorian(y: number, mo: number): number {
  if (mo === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28
  if (mo === 4 || mo === 6 || mo === 9 || mo === 11) return 30
  return 31
}

function dateValue(v: unknown): Date {
  const raw = typeof v === 'object' && v !== null && 'start' in v ? (v as { start?: unknown }).start : v
  if (raw instanceof Date) {
    if (!Number.isFinite(+raw)) throw Error('日期无效')
    return new Date(+raw)
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) throw Error('日期无效')
    const d = new Date(raw)
    if (!Number.isFinite(+d)) throw Error('日期无效')
    return d
  }
  if (typeof raw !== 'string') throw Error('日期无效')
  const s = raw.trim()
  const m = DATE_STRICT_RE.exec(s)
  if (!m) throw Error('日期无效')
  const y = +m[1]
  const mo = +m[3]
  const day = +m[4]
  if (mo < 1 || mo > 12 || day < 1 || day > daysInMonthGregorian(y, mo)) throw Error('日期无效')
  if (m[5] === undefined) {
    const d = new Date(0)
    d.setFullYear(y, mo - 1, day)
    d.setHours(0, 0, 0, 0)
    if (!Number.isFinite(+d)) throw Error('日期无效')
    return d
  }
  const hour = +m[5]
  const minute = +m[6]
  const second = m[7] !== undefined ? +m[7] : 0
  if (hour > 23 || minute > 59 || second > 59) throw Error('日期无效')
  const frac = m[8] ?? ''
  const ms = frac ? +frac.slice(0, 3).padEnd(3, '0') : 0
  const tz = m[9]
  if (tz) {
    let offsetMin = 0
    if (tz !== 'Z') {
      const sign = tz[0] === '-' ? -1 : 1
      const digits = tz.slice(1).replace(':', '')
      const th = +digits.slice(0, 2)
      const tm = +digits.slice(2, 4)
      if (th > 23 || tm > 59) throw Error('日期无效')
      offsetMin = sign * (th * 60 + tm)
    }
    const d = new Date(0)
    d.setUTCFullYear(y, mo - 1, day)
    d.setUTCHours(hour, minute, second, ms)
    if (offsetMin !== 0) d.setTime(d.getTime() - offsetMin * 60000)
    if (!Number.isFinite(+d)) throw Error('日期无效')
    return d
  }
  const d = new Date(0)
  d.setFullYear(y, mo - 1, day)
  d.setHours(hour, minute, second, ms)
  if (!Number.isFinite(+d)) throw Error('日期无效')
  return d
}

function calendarDate(d: Date): string {
  const y = String(d.getFullYear()).padStart(4, '0')
  const mo = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${mo}-${day}`
}

function dateShift(raw: unknown, n: unknown, unit: unknown = 'days'): string {
  const d = dateValue(raw)
  const kind = String(unit).replace(/s$/, '')
  const amount = toNum(n)
  if (kind === 'year' || kind === 'quarter' || kind === 'month') {
    const day = d.getDate()
    d.setDate(1)
    d.setMonth(d.getMonth() + amount * (kind === 'year' ? 12 : kind === 'quarter' ? 3 : 1))
    d.setDate(Math.min(day, daysInMonthGregorian(d.getFullYear(), d.getMonth() + 1)))
  } else if (kind === 'week' || kind === 'day') {
    d.setDate(d.getDate() + amount * (kind === 'week' ? 7 : 1))
  } else if (kind === 'hour') d.setHours(d.getHours() + amount)
  else if (kind === 'minute') d.setMinutes(d.getMinutes() + amount)
  else if (kind === 'second') d.setSeconds(d.getSeconds() + amount)
  else throw Error('日期单位无效')
  if (!Number.isFinite(+d)) throw Error('日期无效')
  const inner = typeof raw === 'object' && raw !== null && 'start' in raw ? (raw as { start?: unknown }).start : raw
  if (dateOnly(inner) && kind !== 'hour' && kind !== 'minute' && kind !== 'second') return calendarDate(d)
  return d.toISOString()
}

function weekNumber(v: unknown): number {
  const x = dateValue(v)
  // Date.UTC interprets 0..99 as 1900..1999. Keep the original calendar year.
  const d = new Date(0)
  d.setUTCFullYear(x.getFullYear(), x.getMonth(), x.getDate())
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7))
  const jan1 = new Date(0)
  jan1.setUTCFullYear(d.getUTCFullYear(), 0, 1)
  return Math.ceil(((d.getTime() - jan1.getTime()) / 86400000 + 1) / 7)
}

function joinValues(a: unknown, sep: unknown = ','): string {
  const s = scalar(sep)
  const list = asList(a)
  if (Math.max(list.length - 1, 0) * s.length > 30000) throw Error('结果过长')
  return list.map(scalar).join(s)
}

const sortList = (a: unknown): unknown[] =>
  [...asList(a)].sort((x, y) =>
    typeof x === 'number' && typeof y === 'number'
      ? x - y
      : scalar(x).localeCompare(scalar(y), 'zh-CN', { numeric: true }),
  )

// Built-in function registry (extensible via registerFormulaFunction)
const fns: Record<string, (...args: unknown[]) => unknown> = {
  if: (cond, yes, no) => (cond ? yes : no),
  ifs: (...a) => {
    for (let i = 0; i < a.length; i += 2) {
      if (i === a.length - 1 || a[i]) return i === a.length - 1 ? a[i] : a[i + 1]
    }
    return ''
  },
  and: (...a) => a.every(Boolean),
  or: (...a) => a.some(Boolean),
  not: (v) => !v,
  empty: (x) => x == null || x === 0 || x === false || x === '' || (Array.isArray(x) && !x.length),
  format: scalar,
  toNumber: toNum,
  length: (x) => (Array.isArray(x) ? x.length : [...scalar(x)].length),
  lower: (x) => scalar(x).toLowerCase(),
  upper: (x) => scalar(x).toUpperCase(),
  trim: (x) => scalar(x).trim(),
  substring: (x, a, b) => scalar(x).substring(Number(a), b === undefined ? undefined : Number(b)),
  slice: (x, a, b) => {
    const start = Number(a)
    const end = b === undefined ? undefined : Number(b)
    return Array.isArray(x) ? x.slice(start, end) : scalar(x ?? '').slice(start, end)
  },
  replace: (x, a, b) => scalar(x).replace(scalar(a), () => scalar(b)),
  replaceAll: (x, a, b) => {
    const sx = scalar(x)
    const sa = scalar(a)
    const sb = scalar(b)
    if (sx.length * sb.length > 1000000) throw Error('结果过长')
    if (sa === '') {
      const cps = [...sx]
      return cps.length ? sb + cps.join(sb) + sb : sb
    }
    return sx.replaceAll(sa, () => sb)
  },
  contains: (x, a) => scalar(x).includes(scalar(a)),
  includes: (x, a) => (Array.isArray(x) ? x.some((y) => equalValues(y, a)) : scalar(x).includes(scalar(a))),
  equal: equalValues,
  unequal: (x, y) => !equalValues(x, y),
  repeat: (x, n) => {
    const s = scalar(x)
    const count = Math.trunc(toNum(n))
    if (count < 0 || count > 30000 || count * s.length > 30000) throw Error('结果过长')
    return s.repeat(count)
  },
  concat: (...a) => (a.some(Array.isArray) ? a.flat() : a.map(scalar).join('')),
  split: (x, sep) => {
    const s = scalar(x)
    const d = scalar(sep)
    return d === '' ? [...s] : s.split(d)
  },
  join: joinValues,
  at: (a, n) => asList(a).at(toNum(n)),
  sort: sortList,
  reverse: (a) => [...asList(a)].reverse(),
  flat: (a) => asList(a).flat(),
  first: (a) => asList(a)[0],
  last: (a) => asList(a).at(-1),
  unique: (a) => [...new Map(asList(a).map((x) => [isPageRef(x) ? x.id : x, x])).values()],
  sign: (x) => Math.sign(toNum(x)),
  cbrt: (x) => Math.cbrt(toNum(x)),
  pi: () => Math.PI,
  exp: (x) => Math.exp(toNum(x)),
  log10: (x) => Math.log10(toNum(x)),
  log2: (x) => Math.log2(toNum(x)),
  ln: (x) => Math.log(toNum(x)),
  median: (...a) => {
    const list = a.flat().map(toNum).sort((x, y) => x - y)
    const mid = Math.floor(list.length / 2)
    return !list.length ? '' : list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2
  },
  abs: (x) => Math.abs(toNum(x)),
  round: (x, n = 0) => {
    const p = 10 ** Math.min(12, Math.max(-12, Number(n)))
    return Math.round(toNum(x) * p) / p
  },
  floor: (x) => Math.floor(toNum(x)),
  ceil: (x) => Math.ceil(toNum(x)),
  sqrt: (x) => Math.sqrt(toNum(x)),
  pow: (a, b) => toNum(a) ** toNum(b),
  mod: (a, b) => toNum(a) % toNum(b),
  min: (...a) => Math.min(...a.flat().map(toNum)),
  max: (...a) => Math.max(...a.flat().map(toNum)),
  sum: (...a) => a.flat().reduce<number>((prev, curr) => prev + toNum(curr), 0),
  mean: (...a) => (fns.sum(...a) as number) / a.flat().length,
  add: (a, b) => toNum(a) + toNum(b),
  subtract: (a, b) => toNum(a) - toNum(b),
  multiply: (a, b) => toNum(a) * toNum(b),
  divide: (a, b) => toNum(a) / toNum(b),
  now: () => new Date().toISOString(),
  today: () => calendarDate(new Date()),
  dateRange: (start, end) => ({
    start: typeof start === 'object' && start !== null && 'start' in start ? (start as { start?: unknown }).start : start,
    end:
      typeof end === 'object' && end !== null && ('end' in end || 'start' in end)
        ? (end as { end?: unknown; start?: unknown }).end ?? (end as { start?: unknown }).start
        : end,
  }),
  dateStart: (x) => (typeof x === 'object' && x !== null && 'start' in x ? (x as { start?: unknown }).start : x),
  dateEnd: (x) =>
    typeof x === 'object' && x !== null && ('end' in x || 'start' in x)
      ? (x as { end?: unknown; start?: unknown }).end || (x as { start?: unknown }).start || x
      : x,
  fromTimestamp: (x) => new Date(Math.floor(toNum(x) / 60000) * 60000).toISOString(),
  week: weekNumber,
  hour: (x) => dateValue(x).getHours(),
  minute: (x) => dateValue(x).getMinutes(),
  year: (x) => dateValue(x).getFullYear(),
  month: (x) => dateValue(x).getMonth() + 1,
  date: (x) => dateValue(x).getDate(),
  day: (x) => dateValue(x).getDay() || 7,
  timestamp: (x) => dateValue(x).getTime(),
  parseDate: (x) => (dateOnly(x) ? calendarDate(dateValue(x)) : dateValue(x).toISOString()),
  dateAdd: dateShift,
  dateSubtract: (d, n, u) => dateShift(d, -toNum(n), u),
  dateBetween: (x, y, u = 'days') => {
    const a = dateValue(x)
    const b = dateValue(y)
    const unit = String(u)
    const delta = (a.getFullYear() - b.getFullYear()) * 12 + a.getMonth() - b.getMonth()
    if (unit === 'years' || unit === 'quarters' || unit === 'months') {
      const shifted = dateValue(dateShift(b, delta, 'months'))
      const months = delta - (delta > 0 && a < shifted ? 1 : delta < 0 && a > shifted ? -1 : 0)
      return Math.trunc(months / (unit === 'years' ? 12 : unit === 'quarters' ? 3 : 1)) || 0
    }
    const ms =
      a.getTime() -
      b.getTime() +
      (unit === 'weeks' || unit === 'days' ? (b.getTimezoneOffset() - a.getTimezoneOffset()) * 60000 : 0)
    const div: Record<string, number> = {
      seconds: 1000,
      minutes: 60000,
      hours: 3600000,
      days: 86400000,
      weeks: 604800000,
    }
    return Math.trunc(ms / (div[unit] || 86400000)) || 0
  },
  formatDate: (x, fmt = 'YYYY-MM-DD') => {
    const d = dateValue(x)
    const pad = (n: number) => String(n).padStart(2, '0')
    const h24 = d.getHours()
    const h12 = h24 % 12 || 12
    const parts: Record<string, string | number> = {
      YYYY: String(d.getFullYear()).padStart(4, '0'),
      Y: d.getFullYear(),
      YY: String(d.getFullYear()).padStart(4, '0').slice(-2),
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
      A: h24 < 12 ? 'AM' : 'PM',
      d: d.getDay(),
      W: weekNumber(d),
    }
    return String(fmt).replace(
      /\[([^\]]*)\]|YYYY|YY|Y|MMMM|MMM|MM|DD|HH|hh|mm|ss|dddd|ddd|M|D|H|h|A|d|W/g,
      (k, quoted) => {
        if (quoted !== undefined) return quoted
        if (k.length >= 3 && /^[Md]/.test(k)) {
          return d.toLocaleDateString('en-US', { [k[0] === 'M' ? 'month' : 'weekday']: k.length === 4 ? 'long' : 'short' })
        }
        return String(parts[k])
      },
    )
  },
  formatNumber: (x, format = 'number', digits = 2) => {
    const fmt = String(format).toUpperCase()
    const n = Math.max(0, Math.min(12, Math.floor(toNum(digits))))
    const opts: Intl.NumberFormatOptions = { minimumFractionDigits: n, maximumFractionDigits: n }
    if (/^[A-Z]{3}$/.test(fmt)) {
      opts.style = 'currency'
      opts.currency = fmt
    } else if (fmt === 'PERCENT') {
      opts.style = 'percent'
    }
    return toNum(x).toLocaleString('en-US', opts)
  },
}

// Rich metadata catalog for Notion Formula 2.0-style editor (signature, category, examples, return types)
const FUNCTION_CATALOG_LIST: FunctionMeta[] = [
  { name: 'prop', category: 'property', signature: 'prop("属性名") 或 prop(关联页面, "属性名")', description: '读取当前记录或关联页面的属性值', example: 'prop("工时") * prop("单价")', minArgs: 1, maxArgs: 2, returnType: 'any' },
  { name: 'id', category: 'property', signature: 'id([页面])', description: '返回当前记录或指定页面的唯一 ID', example: 'id()', minArgs: 0, maxArgs: 1, returnType: 'string' },
  { name: 'let', category: 'logic', signature: 'let(变量, 值, 表达式)', description: '定义单个局部变量并求值', example: 'let(total, prop("工时") * prop("单价"), round(total, 2))', minArgs: 3, maxArgs: 3, returnType: 'any' },
  { name: 'lets', category: 'logic', signature: 'lets(变量1, 值1, 变量2, 值2, …, 表达式)', description: '依次定义多个局部变量并求值', example: 'lets(a, 10, b, a * 2, a + b)', minArgs: 3, returnType: 'any' },
  { name: 'if', category: 'logic', signature: 'if(条件, 为真结果, 为假结果)', description: '按条件惰性返回两个分支之一', example: 'if(prop("完成"), "已达标", "进行中")', minArgs: 3, maxArgs: 3, returnType: 'any' },
  { name: 'ifs', category: 'logic', signature: 'ifs(条件1, 结果1, 条件2, 结果2, …, 默认值)', description: '多条件顺序匹配分支', example: 'ifs(prop("工时") > 20, "高", prop("工时") > 8, "中", "低")', minArgs: 2, returnType: 'any' },
  { name: 'and', category: 'logic', signature: 'and(条件1, 条件2, …)', description: '所有条件都为真时返回 true', example: 'and(prop("完成"), prop("工时") > 0)', returnType: 'boolean' },
  { name: 'or', category: 'logic', signature: 'or(条件1, 条件2, …)', description: '任一条件为真时返回 true', example: 'or(prop("状态") == "已完成", prop("完成"))', returnType: 'boolean' },
  { name: 'not', category: 'logic', signature: 'not(条件)', description: '逻辑取反', example: 'not(empty(prop("截止日期")))', minArgs: 1, maxArgs: 1, returnType: 'boolean' },
  { name: 'empty', category: 'logic', signature: 'empty(值)', description: '判断值是否为空、0、false 或空列表', example: 'empty(prop("备注"))', minArgs: 1, maxArgs: 1, returnType: 'boolean' },
  { name: 'equal', category: 'logic', signature: 'equal(值1, 值2)', description: '判断两个值或页面引用是否相等', example: 'equal(prop("状态"), "已完成")', minArgs: 2, maxArgs: 2, returnType: 'boolean' },
  { name: 'unequal', category: 'logic', signature: 'unequal(值1, 值2)', description: '判断两个值是否不相等', example: 'unequal(prop("状态"), "已归档")', minArgs: 2, maxArgs: 2, returnType: 'boolean' },
  { name: 'sum', category: 'math', signature: 'sum(数值或列表, …)', description: '求和', example: 'sum(prop("所属项目").map(current.prop("权重")))', returnType: 'number' },
  { name: 'mean', category: 'math', signature: 'mean(数值或列表, …)', description: '计算算术平均值', example: 'mean(10, 20, 30)', returnType: 'number' },
  { name: 'median', category: 'math', signature: 'median(数值或列表, …)', description: '计算中位数', example: 'median([1, 5, 9])', returnType: 'number' },
  { name: 'min', category: 'math', signature: 'min(数值或列表, …)', description: '返回最小值', example: 'min(prop("工时"), 40)', returnType: 'number' },
  { name: 'max', category: 'math', signature: 'max(数值或列表, …)', description: '返回最大值', example: 'max(prop("工时"), 0)', returnType: 'number' },
  { name: 'round', category: 'math', signature: 'round(数值, [小数位])', description: '四舍五入到指定小数位', example: 'round(prop("预算总额") / 3, 2)', minArgs: 1, maxArgs: 2, returnType: 'number' },
  { name: 'floor', category: 'math', signature: 'floor(数值)', description: '向下取整', example: 'floor(3.9)', minArgs: 1, maxArgs: 1, returnType: 'number' },
  { name: 'ceil', category: 'math', signature: 'ceil(数值)', description: '向上取整', example: 'ceil(3.1)', minArgs: 1, maxArgs: 1, returnType: 'number' },
  { name: 'abs', category: 'math', signature: 'abs(数值)', description: '返回绝对值', example: 'abs(-12)', minArgs: 1, maxArgs: 1, returnType: 'number' },
  { name: 'sqrt', category: 'math', signature: 'sqrt(数值)', description: '平方根', example: 'sqrt(16)', minArgs: 1, maxArgs: 1, returnType: 'number' },
  { name: 'pow', category: 'math', signature: 'pow(底数, 指数)', description: '幂运算', example: 'pow(2, 10)', minArgs: 2, maxArgs: 2, returnType: 'number' },
  { name: 'mod', category: 'math', signature: 'mod(被除数, 除数)', description: '取余数', example: 'mod(10, 3)', minArgs: 2, maxArgs: 2, returnType: 'number' },
  { name: 'toNumber', category: 'math', signature: 'toNumber(值)', description: '将值转换为数字', example: 'toNumber("42")', minArgs: 1, maxArgs: 1, returnType: 'number' },
  { name: 'formatNumber', category: 'math', signature: 'formatNumber(数值, [格式], [小数位])', description: '格式化为千分位、货币(CNY/USD)或百分比', example: 'formatNumber(prop("预算总额"), "CNY", 2)', minArgs: 1, maxArgs: 3, returnType: 'string' },
  { name: 'format', category: 'text', signature: 'format(值)', description: '将任意值转换为文本', example: 'format(prop("工时")) + " 小时"', minArgs: 1, maxArgs: 1, returnType: 'string' },
  { name: 'concat', category: 'text', signature: 'concat(项1, 项2, …)', description: '拼接字符串或合并列表', example: 'concat(prop("编号"), " - ", prop("任务名称"))', returnType: 'any' },
  { name: 'length', category: 'text', signature: 'length(文本或列表)', description: '返回字符数或列表元素数', example: 'length(prop("标签"))', minArgs: 1, maxArgs: 1, returnType: 'number' },
  { name: 'contains', category: 'text', signature: 'contains(文本, 子串)', description: '判断文本是否包含指定子串', example: 'contains(prop("任务名称"), "引擎")', minArgs: 2, maxArgs: 2, returnType: 'boolean' },
  { name: 'replace', category: 'text', signature: 'replace(文本, 查找, 替换)', description: '替换首个匹配子串', example: 'replace(prop("任务名称"), "旧", "新")', minArgs: 3, maxArgs: 3, returnType: 'string' },
  { name: 'replaceAll', category: 'text', signature: 'replaceAll(文本, 查找, 替换)', description: '替换全部匹配子串', example: 'replaceAll("a-b-c", "-", "_")', minArgs: 3, maxArgs: 3, returnType: 'string' },
  { name: 'lower', category: 'text', signature: 'lower(文本)', description: '转换为小写', example: 'lower("Boundless")', minArgs: 1, maxArgs: 1, returnType: 'string' },
  { name: 'upper', category: 'text', signature: 'upper(文本)', description: '转换为大写', example: 'upper("v3")', minArgs: 1, maxArgs: 1, returnType: 'string' },
  { name: 'trim', category: 'text', signature: 'trim(文本)', description: '去除首尾空白字符', example: 'trim(prop("备注"))', minArgs: 1, maxArgs: 1, returnType: 'string' },
  { name: 'split', category: 'text', signature: 'split(文本, 分隔符)', description: '按分隔符拆分为列表', example: 'split("a,b,c", ",")', minArgs: 2, maxArgs: 2, returnType: 'list' },
  { name: 'join', category: 'text', signature: 'join(列表, [分隔符])', description: '用分隔符将列表拼接为文本', example: 'join(prop("标签"), " / ")', minArgs: 1, maxArgs: 2, returnType: 'string' },
  { name: 'slice', category: 'text', signature: 'slice(文本或列表, 起始, [结束])', description: '截取子串或子列表', example: 'slice(prop("任务名称"), 0, 10)', minArgs: 2, maxArgs: 3, returnType: 'any' },
  { name: 'substring', category: 'text', signature: 'substring(文本, 起始, [结束])', description: '按索引提取子字符串', example: 'substring("Boundless", 0, 5)', minArgs: 2, maxArgs: 3, returnType: 'string' },
  { name: 'repeat', category: 'text', signature: 'repeat(文本, 次数)', description: '重复文本指定次数', example: 'repeat("★", 5)', minArgs: 2, maxArgs: 2, returnType: 'string' },
  { name: 'today', category: 'date', signature: 'today()', description: '返回当前本地日期 (YYYY-MM-DD)', example: 'dateBetween(prop("截止日期"), today(), "days")', minArgs: 0, maxArgs: 0, returnType: 'date', volatile: true },
  { name: 'now', category: 'date', signature: 'now()', description: '返回当前时间戳 (ISO)', example: 'formatDate(now(), "YYYY-MM-DD HH:mm")', minArgs: 0, maxArgs: 0, returnType: 'date', volatile: true },
  { name: 'dateBetween', category: 'date', signature: 'dateBetween(日期1, 日期2, 单位)', description: '计算两个日期相差的天/周/月/年/小时等', example: 'dateBetween(prop("截止日期"), today(), "days")', minArgs: 2, maxArgs: 3, returnType: 'number' },
  { name: 'dateAdd', category: 'date', signature: 'dateAdd(日期, 数量, 单位)', description: '日期加上指定天数/月数/年数等', example: 'dateAdd(today(), 7, "days")', minArgs: 2, maxArgs: 3, returnType: 'date' },
  { name: 'dateSubtract', category: 'date', signature: 'dateSubtract(日期, 数量, 单位)', description: '日期减去指定数量单位', example: 'dateSubtract(today(), 1, "months")', minArgs: 2, maxArgs: 3, returnType: 'date' },
  { name: 'formatDate', category: 'date', signature: 'formatDate(日期, 格式)', description: '按模板格式化日期', example: 'formatDate(prop("截止日期"), "YYYY年MM月DD日")', minArgs: 1, maxArgs: 2, returnType: 'string' },
  { name: 'dateStart', category: 'date', signature: 'dateStart(日期范围)', description: '获取日期范围的起始日期', example: 'dateStart(prop("截止日期"))', minArgs: 1, maxArgs: 1, returnType: 'date' },
  { name: 'dateEnd', category: 'date', signature: 'dateEnd(日期范围)', description: '获取日期范围的结束日期', example: 'dateEnd(prop("截止日期"))', minArgs: 1, maxArgs: 1, returnType: 'date' },
  { name: 'dateRange', category: 'date', signature: 'dateRange(开始日期, 结束日期)', description: '构造日期范围对象', example: 'dateRange(today(), dateAdd(today(), 7, "days"))', minArgs: 2, maxArgs: 2, returnType: 'date' },
  { name: 'year', category: 'date', signature: 'year(日期)', description: '提取年份', example: 'year(today())', minArgs: 1, maxArgs: 1, returnType: 'number' },
  { name: 'month', category: 'date', signature: 'month(日期)', description: '提取月份 (1-12)', example: 'month(today())', minArgs: 1, maxArgs: 1, returnType: 'number' },
  { name: 'date', category: 'date', signature: 'date(日期)', description: '提取月中第几天 (1-31)', example: 'date(today())', minArgs: 1, maxArgs: 1, returnType: 'number' },
  { name: 'day', category: 'date', signature: 'day(日期)', description: '提取星期几 (1=周一 … 7=周日)', example: 'day(today())', minArgs: 1, maxArgs: 1, returnType: 'number' },
  { name: 'week', category: 'date', signature: 'week(日期)', description: '提取 ISO 周数', example: 'week(today())', minArgs: 1, maxArgs: 1, returnType: 'number' },
  { name: 'timestamp', category: 'date', signature: 'timestamp(日期)', description: '返回毫秒时间戳', example: 'timestamp(now())', minArgs: 1, maxArgs: 1, returnType: 'number' },
  { name: 'parseDate', category: 'date', signature: 'parseDate(文本)', description: '解析日期文本', example: 'parseDate("2026-01-01")', minArgs: 1, maxArgs: 1, returnType: 'date' },
  { name: 'map', category: 'list', signature: '列表.map(表达式)', description: '对列表每项执行变换，使用 current 表示当前项', example: 'prop("所属项目").map(current.prop("权重"))', minArgs: 2, maxArgs: 2, returnType: 'list' },
  { name: 'filter', category: 'list', signature: '列表.filter(条件表达式)', description: '按条件筛选列表元素', example: 'prop("所属项目").filter(current.prop("权重") > 50)', minArgs: 2, maxArgs: 2, returnType: 'list' },
  { name: 'find', category: 'list', signature: '列表.find(条件表达式)', description: '查找首个符合条件的列表元素', example: 'prop("标签").find(current == "核心引擎")', minArgs: 2, maxArgs: 2, returnType: 'any' },
  { name: 'findIndex', category: 'list', signature: '列表.findIndex(条件表达式)', description: '查找首个符合条件元素的下标', example: '[10, 20, 30].findIndex(current == 20)', minArgs: 2, maxArgs: 2, returnType: 'number' },
  { name: 'every', category: 'list', signature: '列表.every(条件表达式)', description: '判断列表所有元素是否均满足条件', example: '[2, 4, 6].every(current % 2 == 0)', minArgs: 2, maxArgs: 2, returnType: 'boolean' },
  { name: 'some', category: 'list', signature: '列表.some(条件表达式)', description: '判断列表是否存在满足条件的元素', example: 'prop("标签").some(current == "核心引擎")', minArgs: 2, maxArgs: 2, returnType: 'boolean' },
  { name: 'includes', category: 'list', signature: 'includes(列表, 目标值)', description: '判断列表是否包含某元素', example: 'includes(prop("标签"), "数据库")', minArgs: 2, maxArgs: 2, returnType: 'boolean' },
  { name: 'first', category: 'list', signature: 'first(列表)', description: '返回列表第一项', example: 'first(prop("标签"))', minArgs: 1, maxArgs: 1, returnType: 'any' },
  { name: 'last', category: 'list', signature: 'last(列表)', description: '返回列表最后一项', example: 'last(prop("标签"))', minArgs: 1, maxArgs: 1, returnType: 'any' },
  { name: 'at', category: 'list', signature: 'at(列表, 下标)', description: '读取指定下标的元素（支持负数）', example: 'at(prop("标签"), -1)', minArgs: 2, maxArgs: 2, returnType: 'any' },
  { name: 'unique', category: 'list', signature: 'unique(列表)', description: '列表去重', example: 'unique(prop("标签"))', minArgs: 1, maxArgs: 1, returnType: 'list' },
  { name: 'sort', category: 'list', signature: 'sort(列表)', description: '对列表升序排序', example: 'sort([3, 1, 2])', minArgs: 1, maxArgs: 1, returnType: 'list' },
  { name: 'reverse', category: 'list', signature: 'reverse(列表)', description: '反转列表顺序', example: 'reverse([1, 2, 3])', minArgs: 1, maxArgs: 1, returnType: 'list' },
  { name: 'flat', category: 'list', signature: 'flat(列表)', description: '展平一层嵌套列表', example: 'flat([[1, 2], [3]])', minArgs: 1, maxArgs: 1, returnType: 'list' },
]

export const functionCatalog: FunctionMeta[] = [...FUNCTION_CATALOG_LIST]
const functionMetaMap = new Map<string, FunctionMeta>(FUNCTION_CATALOG_LIST.map((m) => [m.name, m]))

const ITERATORS = new Set<string>(['map', 'filter', 'find', 'findIndex', 'every', 'some'])

export function registerFormulaFunction(
  meta: FunctionMeta,
  impl: (...args: unknown[]) => unknown,
): void {
  if (!meta.name || !/^[\p{L}_][\p{L}_\d]*$/u.test(meta.name)) {
    throw Error('函数名不合法')
  }
  fns[meta.name] = impl
  customRegisteredFns.add(meta.name)
  customFnRevision++
  compiledCache.clear()
  functionMetaMap.set(meta.name, meta)
  const existingIdx = functionCatalog.findIndex((m) => m.name === meta.name)
  if (existingIdx >= 0) functionCatalog[existingIdx] = meta
  else functionCatalog.push(meta)
  if (!functionNames.includes(meta.name)) functionNames.push(meta.name)
}

export function getFunctionMeta(name: string): FunctionMeta | undefined {
  return functionMetaMap.get(name)
}

export const functionNames: string[] = [
  ...new Set(['if', 'ifs', 'empty', 'prop', 'let', 'lets', 'map', 'filter', 'sum', 'length', 'id', ...ITERATORS, ...Object.keys(fns)]),
]

const LEVELS: Record<string, number> = {
  or: 1,
  '||': 1,
  and: 2,
  '&&': 2,
  '==': 3,
  '!=': 3,
  '===': 3,
  '!==': 3,
  '=': 3,
  '>': 4,
  '<': 4,
  '>=': 4,
  '<=': 4,
  '+': 5,
  '-': 5,
  '*': 6,
  '/': 6,
  '%': 6,
  '^': 7,
  '**': 7,
}

const KEYWORDS = new Set(['true', 'false', 'and', 'or', 'not'])

function offsetToLineCol(source: string, offset: number): { line: number; column: number } {
  let line = 1
  let col = 1
  const lim = Math.min(offset, source.length)
  for (let i = 0; i < lim; i++) {
    if (source[i] === '\n') {
      line++
      col = 1
    } else {
      col++
    }
  }
  return { line, column: col }
}

function makeSyntaxError(source: string, start: number, end: number, message: string): FormulaError {
  const { line, column } = offsetToLineCol(source, start)
  const err = new Error(message) as FormulaError
  err.start = start
  err.end = Math.max(start + 1, end)
  err.line = line
  err.column = column
  return err
}

export function tokenizeFormula(rawSource: string): Token[] {
  const source = String(rawSource || '')
  const trimmed = source.trim().replace(/^=/, '').trim()
  if (trimmed.length > 2000) throw makeSyntaxError(source, 0, source.length, '公式过长')
  const re =
    /\s*(?:(\d*\.?\d+(?:[eE][+-]?\d+)?)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|([\p{L}_][\p{L}_\d]*)|(>=|<=|===|!==|==|!=|&&|\|\||\*\*|[+\-*/%^=<>!?:.,()[\]]))/uy
  const tokens: Token[] = []
  let pos = 0
  // Skip optional leading '='
  const lead = /^\s*=/.exec(source)
  if (lead) pos = lead[0].length

  while (pos < source.length) {
    // Skip trailing whitespace cleanly
    const ws = /\s*/y
    ws.lastIndex = pos
    const wm = ws.exec(source)
    if (wm) pos += wm[0].length
    if (pos >= source.length) break

    re.lastIndex = pos
    const m = re.exec(source)
    if (!m) {
      throw makeSyntaxError(source, pos, Math.min(source.length, pos + 10), '无法识别 ' + source.slice(pos, pos + 10))
    }
    const start = pos
    const end = re.lastIndex
    const raw = source.slice(start, end)
    if (m[1]) {
      tokens.push({ kind: 'number', raw, value: +m[1], start, end })
    } else if (m[2]) {
      const strVal = m[2].slice(1, -1).replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c))
      tokens.push({ kind: 'string', raw, value: strVal, start, end })
    } else if (m[3]) {
      tokens.push({ kind: KEYWORDS.has(m[3]) ? 'keyword' : 'ident', raw: m[3], value: m[3], start, end })
    } else {
      const sym = m[4]
      const kind: TokenKind = Object.hasOwn(LEVELS, sym) || sym === '!' || sym === '?' || sym === ':' ? 'op' : 'punct'
      tokens.push({ kind, raw: sym, value: sym, start, end })
    }
    pos = end
    if (tokens.length > 440) throw makeSyntaxError(source, start, end, '公式过长')
  }
  return tokens
}

export function parseFormulaAst(rawSource: string): { tokens: Token[]; ast: AstNode | null } {
  const source = String(rawSource || '')
  const tokens = tokenizeFormula(source)
  if (!tokens.length) return { tokens, ast: null }

  let i = 0
  const peek = () => tokens[i]
  const eat = (raw: string): Token | null => {
    if (tokens[i]?.raw === raw) return tokens[i++]
    return null
  }
  const need = (raw: string): Token => {
    const t = eat(raw)
    if (!t) {
      const cur = tokens[i]
      const at = cur ? cur.start : source.length
      throw makeSyntaxError(source, at, at + 1, '缺少 ' + raw)
    }
    return t
  }

  function parseArgs(endToken: string): { args: AstNode[]; end: number } {
    const list: AstNode[] = []
    const closed = eat(endToken)
    if (closed) return { args: list, end: closed.end }
    do {
      list.push(parseExpr())
    } while (eat(','))
    const endTok = need(endToken)
    return { args: list, end: endTok.end }
  }

  function parseExpr(min = 0): AstNode {
    const t = tokens[i++]
    if (!t) throw makeSyntaxError(source, source.length, source.length, '表达式不完整')
    let left: AstNode

    if (t.kind === 'number' || t.kind === 'string') {
      left = { type: 'literal', value: t.value, start: t.start, end: t.end }
    } else if (t.raw === '(') {
      left = parseExpr()
      const close = need(')')
      left = { ...left, start: t.start, end: close.end }
    } else if (t.raw === '[') {
      const { args, end } = parseArgs(']')
      left = { type: 'array', items: args, start: t.start, end }
    } else if (t.raw === 'true' || t.raw === 'false') {
      left = { type: 'bool', value: t.raw === 'true', start: t.start, end: t.end }
    } else if (t.raw === '!' || t.raw === '-' || t.raw === '+' || (t.raw === 'not' && tokens[i]?.raw !== '(')) {
      const operand = parseExpr(8)
      left = { type: 'unary', op: t.raw, arg: operand, start: t.start, end: operand.end }
    } else if (t.kind === 'ident' || t.kind === 'keyword') {
      if (eat('(')) {
        const { args, end } = parseArgs(')')
        left = { type: 'call', name: t.raw, args, start: t.start, end }
      } else {
        left = { type: 'ident', name: t.raw, start: t.start, end: t.end }
      }
    } else {
      throw makeSyntaxError(source, t.start, t.end, '无法识别 ' + t.raw)
    }

    // Method chaining (a.fn(x)) and Formula 2.0 member property access (current.Status)
    while (eat('.')) {
      const member = tokens[i++]
      if (!member || (member.kind !== 'ident' && member.kind !== 'keyword')) {
        const at = member ? member.start : source.length
        throw makeSyntaxError(source, at, at + 1, '点号后需要函数名或属性名')
      }
      if (eat('(')) {
        const { args, end } = parseArgs(')')
        left = { type: 'call', name: member.raw, args: [left, ...args], start: left.start, end }
      } else {
        left = { type: 'memberProp', target: left, propName: member.raw, start: left.start, end: member.end }
      }
    }

    while (peek() && Object.hasOwn(LEVELS, peek().raw) && LEVELS[peek().raw] >= min) {
      const opTok = tokens[i++]
      const op = opTok.raw
      const right = parseExpr(LEVELS[op] + (op === '^' || op === '**' ? 0 : 1))
      left = { type: 'binary', op, left, right, start: left.start, end: right.end }
    }

    if (!min && eat('?')) {
      const yes = parseExpr()
      need(':')
      const no = parseExpr()
      left = { type: 'ternary', cond: left, yes, no, start: left.start, end: no.end }
    }

    return left
  }

  const ast = parseExpr()
  if (i !== tokens.length) {
    const extra = tokens[i]
    throw makeSyntaxError(source, extra.start, extra.end, '公式末尾多余内容')
  }
  return { tokens, ast }
}

interface EvalEnv {
  get: (name: string, recordId?: string) => unknown
  id?: string
  vars: Record<string, unknown>
  parent: EvalEnv | null
  budget: { left: number }
}

function checkResult(result: unknown): unknown {
  let capacity = 30000
  function measure(v: unknown): void {
    if (typeof v === 'number' && !Number.isFinite(v)) throw Error('计算结果无效')
    capacity -= typeof v === 'string' ? v.length + 1 : 1
    if (capacity < 0) throw Error('结果过长')
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) measure(v[i])
    } else if (isPageRef(v)) {
      measure(v.name)
    } else if (v && typeof v === 'object') {
      const obj = v as { start?: unknown; end?: unknown }
      if (obj.start != null) measure(obj.start)
      if (obj.end != null) measure(obj.end)
    }
  }
  measure(result)
  return result
}

function lookupVar(env: EvalEnv, key: string): unknown {
  for (let s: EvalEnv | null = env; s; s = s.parent) {
    if (Object.hasOwn(s.vars, key)) return s.vars[key]
  }
  return checkResult(env.get(key))
}

function createScope(env: EvalEnv, vars: Record<string, unknown>): EvalEnv {
  return { get: env.get, id: env.id, vars, parent: env, budget: env.budget }
}

function tickBudget(env: EvalEnv): void {
  if (--env.budget.left < 0) throw Error('公式计算量过大')
}

function applyBinary(op: string, a: unknown, b: unknown): unknown {
  switch (op) {
    case '+':
      return Array.isArray(a) && Array.isArray(b)
        ? [...a, ...b]
        : typeof a === 'string' || typeof b === 'string'
          ? scalar(a) + scalar(b)
          : toNum(a) + toNum(b)
    case '-': return toNum(a) - toNum(b)
    case '*': return toNum(a) * toNum(b)
    case '/': return toNum(a) / toNum(b)
    case '%': return toNum(a) % toNum(b)
    case '^':
    case '**': return toNum(a) ** toNum(b)
    case '=':
    case '==':
    case '===': return equalValues(a, b)
    case '!=':
    case '!==': return !equalValues(a, b)
    case '>': return (compareValue(a) as number) > (compareValue(b) as number)
    case '<': return (compareValue(a) as number) < (compareValue(b) as number)
    case '>=': return (compareValue(a) as number) >= (compareValue(b) as number)
    case '<=': return (compareValue(a) as number) <= (compareValue(b) as number)
    default:
      throw Error('运算符无效')
  }
}

type CompiledFn = ((env: EvalEnv) => unknown) & { identifier?: string }

function compileNode(node: AstNode, source: string): CompiledFn {
  switch (node.type) {
    case 'literal': {
      const val = node.value
      return () => checkResult(val)
    }
    case 'bool': {
      const val = node.value
      return () => val
    }
    case 'ident': {
      const name = node.name!
      return Object.assign((env: EvalEnv) => lookupVar(env, name), { identifier: name })
    }
    case 'array': {
      const items = (node.items || []).map((n) => compileNode(n, source))
      return (env) => checkResult(items.map((fn) => fn(env)))
    }
    case 'unary': {
      const fn = compileNode(node.arg!, source)
      const op = node.op!
      return (env) => (op === '-' ? -toNum(fn(env)) : op === '+' ? toNum(fn(env)) : !fn(env))
    }
    case 'memberProp': {
      const targetFn = compileNode(node.target!, source)
      const propName = node.propName!
      return (env) => {
        const target = targetFn(env)
        if (!isPageRef(target)) throw Error('需要关联页面')
        return checkResult(env.get(propName, target.id))
      }
    }
    case 'binary': {
      const op = node.op!
      const a = compileNode(node.left!, source)
      const b = compileNode(node.right!, source)
      if (op === '&&' || op === 'and') return (env) => a(env) && b(env)
      if (op === '||' || op === 'or') return (env) => a(env) || b(env)
      return (env) => checkResult(applyBinary(op, a(env), b(env)))
    }
    case 'ternary': {
      const cond = compileNode(node.cond!, source)
      const yes = compileNode(node.yes!, source)
      const no = compileNode(node.no!, source)
      return (env) => (cond(env) ? yes(env) : no(env))
    }
    case 'call': {
      const name = node.name!
      const rawArgs = node.args || []
      const compiledArgs = rawArgs.map((a) => compileNode(a, source))
      const arity = (n: number) => {
        if (compiledArgs.length !== n) {
          throw makeSyntaxError(source, node.start, node.end, `${name} 需要 ${n} 个参数`)
        }
      }
      if (name === 'id') {
        if (compiledArgs.length > 1) throw makeSyntaxError(source, node.start, node.end, 'id 最多接受一个页面')
        return (env) => {
          if (!compiledArgs.length) return env.id || ''
          const v = compiledArgs[0](env)
          return isPageRef(v) ? v.id : ''
        }
      }
      if (name === 'prop') {
        if (compiledArgs.length === 1) return (env) => checkResult(env.get(scalar(compiledArgs[0](env))))
        arity(2)
        return (env) => {
          const page = compiledArgs[0](env)
          if (!isPageRef(page)) throw Error('需要关联页面')
          return checkResult(env.get(scalar(compiledArgs[1](env)), page.id))
        }
      }
      if (name === 'if') {
        arity(3)
        return (env) => (compiledArgs[0](env) ? compiledArgs[1](env) : compiledArgs[2](env))
      }
      if (name === 'ifs') {
        return (env) => {
          for (let j = 0; j < compiledArgs.length; j += 2) {
            if (j === compiledArgs.length - 1) return compiledArgs[j](env)
            if (compiledArgs[j](env)) return compiledArgs[j + 1](env)
          }
          return ''
        }
      }
      if (name === 'and' || name === 'or') {
        return (env) => (name === 'and' ? compiledArgs.every((fn) => fn(env)) : compiledArgs.some((fn) => fn(env)))
      }
      if (name === 'let' || name === 'lets') {
        if (name === 'let') arity(3)
        if (compiledArgs.length < 3 || compiledArgs.length % 2 !== 1) {
          throw makeSyntaxError(source, node.start, node.end, '按变量名、值、最终表达式的顺序填写')
        }
        for (let j = 0; j < compiledArgs.length - 1; j += 2) {
          if (!compiledArgs[j].identifier) {
            throw makeSyntaxError(source, rawArgs[j].start, rawArgs[j].end, '需要变量名')
          }
        }
        return (env) => {
          const local = createScope(env, Object.create(null) as Record<string, unknown>)
          for (let j = 0; j < compiledArgs.length - 1; j += 2) {
            local.vars[compiledArgs[j].identifier!] = compiledArgs[j + 1](local)
          }
          return compiledArgs[compiledArgs.length - 1](local)
        }
      }
      if (ITERATORS.has(name)) {
        arity(2)
        return (env) => {
          const values = compiledArgs[0](env)
          if (!Array.isArray(values)) throw Error(name + ' 需要列表')
          let size = 0
          const iterFn = (current: unknown, index: number) => {
            tickBudget(env)
            const v = compiledArgs[1](createScope(env, { current, index }))
            if (name === 'map' && (size += typeof v === 'string' || Array.isArray(v) ? v.length + 1 : 1) > 30000) {
              throw Error('结果过长')
            }
            return v
          }
          let result: unknown
          if (name === 'map') result = values.map(iterFn)
          else if (name === 'filter') result = values.filter(iterFn)
          else if (name === 'find') result = values.find(iterFn)
          else if (name === 'findIndex') result = values.findIndex(iterFn)
          else if (name === 'every') result = values.every(iterFn)
          else result = values.some(iterFn)
          return checkResult(result)
        }
      }
      if (!Object.hasOwn(fns, name)) {
        throw makeSyntaxError(source, node.start, node.end, '未知函数 ' + name)
      }
      const impl = fns[name]
      return (env) => {
        tickBudget(env)
        return checkResult(impl(...compiledArgs.map((x) => x(env))))
      }
    }
  }
}

// --- Zero-eval Stack Bytecode VM for Hot Formula Expressions ---

const OP_CONST = 1
const OP_PROP = 2
const OP_LOAD_LOCAL = 3
const OP_STORE_LOCAL = 4
const OP_ADD = 5
const OP_SUB = 6
const OP_MUL = 7
const OP_DIV = 8
const OP_MOD = 9
const OP_POW = 10
const OP_NEG = 11
const OP_POS = 12
const OP_NOT = 13
const OP_EQ = 14
const OP_NEQ = 15
const OP_LT = 16
const OP_LTE = 17
const OP_GT = 18
const OP_GTE = 19
const OP_JMP = 20
const OP_JMP_IF_FALSE = 21
const OP_JMP_IF_FALSE_PEEK = 22
const OP_JMP_IF_TRUE_PEEK = 23
const OP_CALL_FN = 24
const OP_ROUND_FAST = 25
const OP_EMPTY = 26
const OP_TO_BOOL = 27

export interface BytecodeProgram {
  ops: Int32Array
  consts: unknown[]
  propNames: string[]
  fnList: Array<(...args: unknown[]) => unknown>
  localCount: number
}

const customRegisteredFns = new Set<string>()
let customFnRevision = 0
const vmStack: unknown[] = new Array(256)
let vmSp = 0

function checkResultFast(v: unknown): unknown {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw Error('计算结果无效')
    return v
  }
  if (typeof v === 'string') {
    if (v.length >= 30000) throw Error('结果过长')
    return v
  }
  if (v == null || typeof v === 'boolean') return v
  return checkResult(v)
}

function compileBytecode(ast: AstNode): BytecodeProgram | null {
  const ops: number[] = []
  const consts: unknown[] = []
  const propNames: string[] = []
  const propIndex = new Map<string, number>()
  const fnList: Array<(...args: unknown[]) => unknown> = []
  const fnIndex = new Map<string, number>()
  let localCount = 0

  const addConst = (v: unknown): number => {
    checkResult(v)
    consts.push(v)
    return consts.length - 1
  }
  const addProp = (name: string): number => {
    let idx = propIndex.get(name)
    if (idx === undefined) {
      idx = propNames.length
      propNames.push(name)
      propIndex.set(name, idx)
    }
    return idx
  }
  const addFn = (name: string): number => {
    let idx = fnIndex.get(name)
    if (idx === undefined) {
      idx = fnList.length
      fnList.push(fns[name])
      fnIndex.set(name, idx)
    }
    return idx
  }

  function emit(node: AstNode, locals: Map<string, number>): boolean {
    switch (node.type) {
      case 'literal':
      case 'bool': {
        ops.push(OP_CONST, addConst(node.value))
        return true
      }
      case 'ident': {
        const name = node.name!
        const slot = locals.get(name)
        if (slot !== undefined) {
          ops.push(OP_LOAD_LOCAL, slot)
        } else {
          ops.push(OP_PROP, addProp(name))
        }
        return true
      }
      case 'unary': {
        if (!emit(node.arg!, locals)) return false
        const op = node.op!
        if (op === '-') ops.push(OP_NEG)
        else if (op === '+') ops.push(OP_POS)
        else ops.push(OP_NOT)
        return true
      }
      case 'binary': {
        const op = node.op!
        if (op === '&&' || op === 'and') {
          if (!emit(node.left!, locals)) return false
          ops.push(OP_JMP_IF_FALSE_PEEK, 0)
          const patch = ops.length - 1
          if (!emit(node.right!, locals)) return false
          ops[patch] = ops.length
          return true
        }
        if (op === '||' || op === 'or') {
          if (!emit(node.left!, locals)) return false
          ops.push(OP_JMP_IF_TRUE_PEEK, 0)
          const patch = ops.length - 1
          if (!emit(node.right!, locals)) return false
          ops[patch] = ops.length
          return true
        }
        if (!emit(node.left!, locals)) return false
        if (!emit(node.right!, locals)) return false
        switch (op) {
          case '+': ops.push(OP_ADD); return true
          case '-': ops.push(OP_SUB); return true
          case '*': ops.push(OP_MUL); return true
          case '/': ops.push(OP_DIV); return true
          case '%': ops.push(OP_MOD); return true
          case '^':
          case '**': ops.push(OP_POW); return true
          case '=':
          case '==':
          case '===': ops.push(OP_EQ); return true
          case '!=':
          case '!==': ops.push(OP_NEQ); return true
          case '<': ops.push(OP_LT); return true
          case '<=': ops.push(OP_LTE); return true
          case '>': ops.push(OP_GT); return true
          case '>=': ops.push(OP_GTE); return true
          default: return false
        }
      }
      case 'ternary': {
        if (!emit(node.cond!, locals)) return false
        ops.push(OP_JMP_IF_FALSE, 0)
        const patchElse = ops.length - 1
        if (!emit(node.yes!, locals)) return false
        ops.push(OP_JMP, 0)
        const patchEnd = ops.length - 1
        ops[patchElse] = ops.length
        if (!emit(node.no!, locals)) return false
        ops[patchEnd] = ops.length
        return true
      }
      case 'call': {
        const name = node.name!
        const args = node.args || []
        if (name === 'prop') {
          if (args.length === 1 && args[0].type === 'literal' && typeof args[0].value === 'string') {
            ops.push(OP_PROP, addProp(args[0].value))
            return true
          }
          return false
        }
        if (name === 'if') {
          if (args.length !== 3) return false
          if (!emit(args[0], locals)) return false
          ops.push(OP_JMP_IF_FALSE, 0)
          const patchElse = ops.length - 1
          if (!emit(args[1], locals)) return false
          ops.push(OP_JMP, 0)
          const patchEnd = ops.length - 1
          ops[patchElse] = ops.length
          if (!emit(args[2], locals)) return false
          ops[patchEnd] = ops.length
          return true
        }
        if (name === 'ifs') {
          if (!args.length) {
            ops.push(OP_CONST, addConst(''))
            return true
          }
          const endPatches: number[] = []
          for (let j = 0; j < args.length; j += 2) {
            if (j === args.length - 1) {
              if (!emit(args[j], locals)) return false
            } else {
              if (!emit(args[j], locals)) return false
              ops.push(OP_JMP_IF_FALSE, 0)
              const patchNext = ops.length - 1
              if (!emit(args[j + 1], locals)) return false
              ops.push(OP_JMP, 0)
              endPatches.push(ops.length - 1)
              ops[patchNext] = ops.length
            }
          }
          if (args.length % 2 === 0) {
            ops.push(OP_CONST, addConst(''))
          }
          for (let p = 0; p < endPatches.length; p++) ops[endPatches[p]] = ops.length
          return true
        }
        if (name === 'and') {
          if (!args.length) {
            ops.push(OP_CONST, addConst(true))
            return true
          }
          const failPatches: number[] = []
          for (let j = 0; j < args.length; j++) {
            if (!emit(args[j], locals)) return false
            if (j < args.length - 1) {
              ops.push(OP_JMP_IF_FALSE, 0)
              failPatches.push(ops.length - 1)
            } else {
              ops.push(OP_TO_BOOL)
            }
          }
          if (failPatches.length) {
            ops.push(OP_JMP, 0)
            const endPatch = ops.length - 1
            for (let p = 0; p < failPatches.length; p++) ops[failPatches[p]] = ops.length
            ops.push(OP_CONST, addConst(false))
            ops[endPatch] = ops.length
          }
          return true
        }
        if (name === 'or') {
          if (!args.length) {
            ops.push(OP_CONST, addConst(false))
            return true
          }
          const okPatches: number[] = []
          for (let j = 0; j < args.length; j++) {
            if (!emit(args[j], locals)) return false
            if (j < args.length - 1) {
              ops.push(OP_NOT, OP_JMP_IF_FALSE, 0)
              okPatches.push(ops.length - 1)
            } else {
              ops.push(OP_TO_BOOL)
            }
          }
          if (okPatches.length) {
            ops.push(OP_JMP, 0)
            const endPatch = ops.length - 1
            for (let p = 0; p < okPatches.length; p++) ops[okPatches[p]] = ops.length
            ops.push(OP_CONST, addConst(true))
            ops[endPatch] = ops.length
          }
          return true
        }
        if (name === 'let' || name === 'lets') {
          if (name === 'let' && args.length !== 3) return false
          if (args.length < 3 || args.length % 2 !== 1) return false
          const nextLocals = new Map(locals)
          for (let j = 0; j < args.length - 1; j += 2) {
            if (args[j].type !== 'ident' || !args[j].name) return false
            if (!emit(args[j + 1], nextLocals)) return false
            const slot = localCount++
            ops.push(OP_STORE_LOCAL, slot)
            nextLocals.set(args[j].name!, slot)
          }
          return emit(args[args.length - 1], nextLocals)
        }
        if (name === 'id' || ITERATORS.has(name) || !Object.hasOwn(fns, name)) return false
        if (name === 'round' && !customRegisteredFns.has('round') && (args.length === 1 || args.length === 2)) {
          for (let j = 0; j < args.length; j++) if (!emit(args[j], locals)) return false
          ops.push(OP_ROUND_FAST, args.length)
          return true
        }
        if (name === 'empty' && !customRegisteredFns.has('empty') && args.length === 1) {
          if (!emit(args[0], locals)) return false
          ops.push(OP_EMPTY)
          return true
        }
        for (let j = 0; j < args.length; j++) {
          if (!emit(args[j], locals)) return false
        }
        ops.push(OP_CALL_FN, addFn(name), args.length)
        return true
      }
      default:
        return false
    }
  }

  if (!emit(ast, new Map())) return null
  return {
    ops: Int32Array.from(ops),
    consts,
    propNames,
    fnList,
    localCount,
  }
}

export function executeBytecode(
  program: BytecodeProgram,
  readProp: (propIdx: number) => unknown,
  budget: { left: number },
): unknown {
  const ops = program.ops
  const len = ops.length
  const consts = program.consts
  const fnList = program.fnList
  const baseSp = vmSp
  const localBase = baseSp
  let sp = baseSp + program.localCount
  vmSp = sp
  try {
    let ip = 0
    while (ip < len) {
      const op = ops[ip++]
      switch (op) {
        case OP_CONST:
          vmStack[sp++] = consts[ops[ip++]]
          break
        case OP_PROP: {
          const propIdx = ops[ip++]
          vmSp = sp
          vmStack[sp++] = checkResultFast(readProp(propIdx))
          break
        }
        case OP_LOAD_LOCAL:
          vmStack[sp++] = vmStack[localBase + ops[ip++]]
          break
        case OP_STORE_LOCAL:
          vmStack[localBase + ops[ip++]] = vmStack[--sp]
          break
        case OP_ADD: {
          const b = vmStack[--sp]
          const a = vmStack[--sp]
          let res: unknown
          if (typeof a === 'number' && typeof b === 'number') {
            res = a + b
            if (!Number.isFinite(res as number)) throw Error('计算结果无效')
          } else if (Array.isArray(a) && Array.isArray(b)) {
            res = checkResult([...a, ...b])
          } else if (typeof a === 'string' || typeof b === 'string') {
            res = scalar(a) + scalar(b)
            if ((res as string).length >= 30000) throw Error('结果过长')
          } else {
            res = toNum(a) + toNum(b)
            if (!Number.isFinite(res as number)) throw Error('计算结果无效')
          }
          vmStack[sp++] = res
          break
        }
        case OP_SUB: {
          const b = vmStack[--sp]
          const a = vmStack[--sp]
          const res = (typeof a === 'number' ? a : toNum(a)) - (typeof b === 'number' ? b : toNum(b))
          if (!Number.isFinite(res)) throw Error('计算结果无效')
          vmStack[sp++] = res
          break
        }
        case OP_MUL: {
          const b = vmStack[--sp]
          const a = vmStack[--sp]
          const res = (typeof a === 'number' ? a : toNum(a)) * (typeof b === 'number' ? b : toNum(b))
          if (!Number.isFinite(res)) throw Error('计算结果无效')
          vmStack[sp++] = res
          break
        }
        case OP_DIV: {
          const b = vmStack[--sp]
          const a = vmStack[--sp]
          const res = (typeof a === 'number' ? a : toNum(a)) / (typeof b === 'number' ? b : toNum(b))
          if (!Number.isFinite(res)) throw Error('计算结果无效')
          vmStack[sp++] = res
          break
        }
        case OP_MOD: {
          const b = vmStack[--sp]
          const a = vmStack[--sp]
          const res = (typeof a === 'number' ? a : toNum(a)) % (typeof b === 'number' ? b : toNum(b))
          if (!Number.isFinite(res)) throw Error('计算结果无效')
          vmStack[sp++] = res
          break
        }
        case OP_POW: {
          const b = vmStack[--sp]
          const a = vmStack[--sp]
          const res = (typeof a === 'number' ? a : toNum(a)) ** (typeof b === 'number' ? b : toNum(b))
          if (!Number.isFinite(res)) throw Error('计算结果无效')
          vmStack[sp++] = res
          break
        }
        case OP_NEG: {
          const a = vmStack[sp - 1]
          const res = -(typeof a === 'number' ? a : toNum(a))
          if (!Number.isFinite(res)) throw Error('计算结果无效')
          vmStack[sp - 1] = res
          break
        }
        case OP_POS: {
          const a = vmStack[sp - 1]
          const res = typeof a === 'number' ? a : toNum(a)
          if (!Number.isFinite(res)) throw Error('计算结果无效')
          vmStack[sp - 1] = res
          break
        }
        case OP_NOT:
          vmStack[sp - 1] = !vmStack[sp - 1]
          break
        case OP_TO_BOOL:
          vmStack[sp - 1] = Boolean(vmStack[sp - 1])
          break
        case OP_EQ: {
          const b = vmStack[--sp]
          const a = vmStack[--sp]
          vmStack[sp++] = equalValues(a, b)
          break
        }
        case OP_NEQ: {
          const b = vmStack[--sp]
          const a = vmStack[--sp]
          vmStack[sp++] = !equalValues(a, b)
          break
        }
        case OP_LT: {
          const b = vmStack[--sp]
          const a = vmStack[--sp]
          vmStack[sp++] = (compareValue(a) as number) < (compareValue(b) as number)
          break
        }
        case OP_LTE: {
          const b = vmStack[--sp]
          const a = vmStack[--sp]
          vmStack[sp++] = (compareValue(a) as number) <= (compareValue(b) as number)
          break
        }
        case OP_GT: {
          const b = vmStack[--sp]
          const a = vmStack[--sp]
          vmStack[sp++] = (compareValue(a) as number) > (compareValue(b) as number)
          break
        }
        case OP_GTE: {
          const b = vmStack[--sp]
          const a = vmStack[--sp]
          vmStack[sp++] = (compareValue(a) as number) >= (compareValue(b) as number)
          break
        }
        case OP_JMP:
          ip = ops[ip]
          break
        case OP_JMP_IF_FALSE: {
          const target = ops[ip++]
          if (!vmStack[--sp]) ip = target
          break
        }
        case OP_JMP_IF_FALSE_PEEK: {
          const target = ops[ip++]
          if (!vmStack[sp - 1]) ip = target
          else sp--
          break
        }
        case OP_JMP_IF_TRUE_PEEK: {
          const target = ops[ip++]
          if (vmStack[sp - 1]) ip = target
          else sp--
          break
        }
        case OP_EMPTY: {
          if (--budget.left < 0) throw Error('公式计算量过大')
          const x = vmStack[sp - 1]
          vmStack[sp - 1] = x == null || x === 0 || x === false || x === '' || (Array.isArray(x) && !x.length)
          break
        }
        case OP_ROUND_FAST: {
          if (--budget.left < 0) throw Error('公式计算量过大')
          const argc = ops[ip++]
          let n = 0
          if (argc === 2) n = Number(vmStack[--sp])
          const x = vmStack[--sp]
          const num = typeof x === 'number' ? x : toNum(x)
          const p = 10 ** Math.min(12, Math.max(-12, n))
          const res = Math.round(num * p) / p
          if (!Number.isFinite(res)) throw Error('计算结果无效')
          vmStack[sp++] = res
          break
        }
        case OP_CALL_FN: {
          if (--budget.left < 0) throw Error('公式计算量过大')
          const fn = fnList[ops[ip++]]
          const argc = ops[ip++]
          let res: unknown
          if (argc === 0) {
            res = fn()
          } else if (argc === 1) {
            res = fn(vmStack[--sp])
          } else if (argc === 2) {
            const a1 = vmStack[--sp]
            const a0 = vmStack[--sp]
            res = fn(a0, a1)
          } else if (argc === 3) {
            const a2 = vmStack[--sp]
            const a1 = vmStack[--sp]
            const a0 = vmStack[--sp]
            res = fn(a0, a1, a2)
          } else if (argc === 4) {
            const a3 = vmStack[--sp]
            const a2 = vmStack[--sp]
            const a1 = vmStack[--sp]
            const a0 = vmStack[--sp]
            res = fn(a0, a1, a2, a3)
          } else {
            const start = sp - argc
            const callArgs = new Array<unknown>(argc)
            for (let k = 0; k < argc; k++) callArgs[k] = vmStack[start + k]
            sp = start
            res = fn(...callArgs)
          }
          vmStack[sp++] = checkResultFast(res)
          break
        }
      }
    }
    return checkResultFast(vmStack[--sp])
  } finally {
    const clearEnd = Math.max(sp, vmSp)
    for (let k = baseSp; k < clearEnd; k++) vmStack[k] = undefined
    vmSp = baseSp
  }
}

export interface CompiledEntry {
  runner: FormulaRunner
  bytecode: BytecodeProgram | null
  analysis: FormulaAnalysis
}

const compiledCache = new Map<string, CompiledEntry>()

function mapColumnTypeToFormulaType(colType: string): FormulaValueType {
  switch (colType) {
    case 'number': return 'number'
    case 'check': return 'boolean'
    case 'date':
    case 'created':
    case 'updated': return 'date'
    case 'multi':
    case 'relation':
    case 'file':
    case 'person': return 'list'
    case 'title':
    case 'text':
    case 'select':
    case 'status':
    case 'url':
    case 'email':
    case 'phone':
    case 'id': return 'string'
    default: return 'any'
  }
}

export function analyzeFormula(
  rawSource: string,
  columnTypes?: Record<string, string>,
): FormulaAnalysis {
  const source = String(rawSource || '')
  const diagnostics: FormulaDiagnostic[] = []
  let tokens: Token[] = []
  let ast: AstNode | null = null

  try {
    const parsed = parseFormulaAst(source)
    tokens = parsed.tokens
    ast = parsed.ast
    if (ast) {
      // Validate call arities & unknown functions by running compiler check
      compileNode(ast, source)
    }
  } catch (err) {
    const fe = err as FormulaError
    const start = fe.start ?? 0
    const end = fe.end ?? Math.max(start + 1, source.length)
    const loc = offsetToLineCol(source, start)
    diagnostics.push({
      start,
      end,
      line: fe.line ?? loc.line,
      column: fe.column ?? loc.column,
      message: fe.message || '公式语法错误',
      severity: 'error',
    })
    return {
      ok: false,
      source,
      tokens,
      ast: null,
      dependencies: [],
      crossTableAccess: false,
      volatile: false,
      inferredType: 'unknown',
      diagnostics,
    }
  }

  const deps = new Set<string>()
  let crossTableAccess = false
  let volatile = false

  function walk(node: AstNode | null, boundVars: Set<string>): FormulaValueType {
    if (!node) return 'string'
    switch (node.type) {
      case 'literal':
        return typeof node.value === 'number' ? 'number' : 'string'
      case 'bool':
        return 'boolean'
      case 'array':
        for (const it of node.items || []) walk(it, boundVars)
        return 'list'
      case 'ident': {
        const name = node.name!
        if (!boundVars.has(name)) {
          deps.add(name)
          if (columnTypes && !Object.hasOwn(columnTypes, name)) {
            const loc = offsetToLineCol(source, node.start)
            diagnostics.push({
              start: node.start,
              end: node.end,
              line: loc.line,
              column: loc.column,
              message: `找不到属性或变量「${name}」`,
              severity: 'warning',
            })
          }
          if (columnTypes && columnTypes[name]) return mapColumnTypeToFormulaType(columnTypes[name])
        }
        return 'any'
      }
      case 'unary': {
        walk(node.arg!, boundVars)
        return node.op === '!' || node.op === 'not' ? 'boolean' : 'number'
      }
      case 'memberProp': {
        crossTableAccess = true
        walk(node.target!, boundVars)
        return 'any'
      }
      case 'binary': {
        const lt = walk(node.left!, boundVars)
        const rt = walk(node.right!, boundVars)
        const op = node.op!
        if (['==', '!=', '===', '!==', '=', '>', '<', '>=', '<=', 'and', '&&', 'or', '||'].includes(op)) return 'boolean'
        if (op === '+') {
          if (lt === 'list' && rt === 'list') return 'list'
          if (lt === 'string' || rt === 'string') return 'string'
          return 'number'
        }
        return 'number'
      }
      case 'ternary': {
        walk(node.cond!, boundVars)
        const yt = walk(node.yes!, boundVars)
        const nt = walk(node.no!, boundVars)
        return yt === nt ? yt : 'any'
      }
      case 'call': {
        const name = node.name!
        const args = node.args || []
        const meta = functionMetaMap.get(name)
        if (meta?.volatile) volatile = true

        if (name === 'prop') {
          if (args.length === 1 && args[0].type === 'literal' && typeof args[0].value === 'string') {
            const propName = args[0].value
            deps.add(propName)
            if (columnTypes && !Object.hasOwn(columnTypes, propName)) {
              const loc = offsetToLineCol(source, args[0].start)
              diagnostics.push({
                start: args[0].start,
                end: args[0].end,
                line: loc.line,
                column: loc.column,
                message: `属性「${propName}」不存在于当前数据库`,
                severity: 'error',
              })
            }
            return columnTypes && columnTypes[propName] ? mapColumnTypeToFormulaType(columnTypes[propName]) : 'any'
          }
          if (args.length === 2) {
            crossTableAccess = true
            walk(args[0], boundVars)
            walk(args[1], boundVars)
            return 'any'
          }
        }
        if (name === 'let' || name === 'lets') {
          const nextScope = new Set(boundVars)
          for (let j = 0; j < args.length - 1; j += 2) {
            walk(args[j + 1], nextScope)
            if (args[j].type === 'ident' && args[j].name) nextScope.add(args[j].name!)
          }
          return walk(args[args.length - 1], nextScope)
        }
        if (ITERATORS.has(name)) {
          walk(args[0], boundVars)
          const iterScope = new Set(boundVars)
          iterScope.add('current')
          iterScope.add('index')
          walk(args[1], iterScope)
          return meta?.returnType || 'any'
        }
        for (const a of args) walk(a, boundVars)
        return meta?.returnType || 'any'
      }
    }
  }

  const inferredType = walk(ast, new Set())
  return {
    ok: diagnostics.every((d) => d.severity !== 'error'),
    source,
    tokens,
    ast,
    dependencies: [...deps],
    crossTableAccess,
    volatile,
    inferredType,
    diagnostics,
  }
}

function getOrCompileEntry(rawSource: string): CompiledEntry | null {
  const normalized = String(rawSource || '').trim().replace(/^=/, '').trim()
  if (!normalized) return null
  const hit = compiledCache.get(normalized)
  if (hit) return hit
  const { ast } = parseFormulaAst(normalized)
  if (!ast) return null
  const fn = compileNode(ast, normalized)
  const bytecode = compileBytecode(ast)
  const runner: FormulaRunner = bytecode
    ? (get, _id, budget = { left: 30000 }) => executeBytecode(bytecode, (idx) => get(bytecode.propNames[idx]), budget)
    : (get, id, budget = { left: 30000 }) =>
        checkResult(fn({ get, id, vars: Object.create(null) as Record<string, unknown>, parent: null, budget }))
  const analysis = analyzeFormula(normalized)
  const entry: CompiledEntry = { runner, bytecode, analysis }
  if (compiledCache.size > 300) compiledCache.clear()
  compiledCache.set(normalized, entry)
  return entry
}

export function compileFormula(rawSource: string): FormulaRunner {
  const entry = getOrCompileEntry(rawSource)
  return entry ? entry.runner : () => ''
}

export function compileFormulaAstOnly(rawSource: string): FormulaRunner {
  const normalized = String(rawSource || '').trim().replace(/^=/, '').trim()
  if (!normalized) return () => ''
  const { ast } = parseFormulaAst(normalized)
  if (!ast) return () => ''
  const fn = compileNode(ast, normalized)
  return (get, id, budget = { left: 30000 }) =>
    checkResult(fn({ get, id, vars: Object.create(null) as Record<string, unknown>, parent: null, budget }))
}

export function getCompiledMeta(rawSource: string): { volatile: boolean; dependencies: string[]; crossTableAccess: boolean } {
  const normalized = String(rawSource || '').trim().replace(/^=/, '').trim()
  if (!normalized) return { volatile: false, dependencies: [], crossTableAccess: false }
  let hit = compiledCache.get(normalized)
  if (!hit) {
    try {
      hit = getOrCompileEntry(normalized) || undefined
    } catch {
      return { volatile: false, dependencies: [], crossTableAccess: false }
    }
  }
  return hit
    ? {
        volatile: hit.analysis.volatile,
        dependencies: hit.analysis.dependencies,
        crossTableAccess: hit.analysis.crossTableAccess,
      }
    : { volatile: false, dependencies: [], crossTableAccess: false }
}

// --- Formula & Rollup Dependency Graph (DAG) + Memoized Evaluation Cache ---

export interface GraphColumn {
  id: string
  name: string
  type: string
  formula?: string
  rel?: string
  prop?: string
  target?: string
  aggregation?: string
  prefix?: string
}

export interface GraphDatabase {
  id: string
  columns: GraphColumn[]
}

export interface ColumnExecPlan {
  runner: FormulaRunner
  bytecode: BytecodeProgram | null
  depCols: Array<GraphColumn | null>
  hasComputedDep: boolean
  compileError: string | null
}

export class FormulaDependencyGraph {
  private snapCount = -1
  private snapCols: GraphColumn[] = []
  private snapNames: string[] = []
  private snapTypes: string[] = []
  private specialIdx: number[] = []
  private specialFormulas: Array<string | undefined> = []
  private specialRels: Array<string | undefined> = []
  private specialProps: Array<string | undefined> = []
  private specialTargets: Array<string | undefined> = []
  private specialAggs: Array<string | undefined> = []
  private specialPrefixes: Array<string | undefined> = []
  private customVersion = -1
  // colId -> direct dependency colIds in same DB
  private deps = new Map<string, Set<string>>()
  // colId -> direct dependent colIds in same DB
  private dependents = new Map<string, Set<string>>()
  // colId -> cycle error message if part of cycle
  private cycles = new Map<string, string>()
  // colId -> volatile (uses now()/today() or cross-table prop)
  private volatileCols = new Set<string>()
  // targetDbId -> colIds in THIS db that depend on targetDbId via relation/rollup
  private crossDbDeps = new Map<string, Set<string>>()
  private byName = new Map<string, GraphColumn>()
  private byId = new Map<string, GraphColumn>()
  private colPlans = new Map<string, ColumnExecPlan>()

  getColumnByName(name: string): GraphColumn | undefined {
    return this.byName.get(name)
  }

  getColumnById(id: string): GraphColumn | undefined {
    return this.byId.get(id)
  }

  getColumnPlan(colId: string): ColumnExecPlan | undefined {
    return this.colPlans.get(colId)
  }

  private isSchemaUnchanged(cols: GraphColumn[]): boolean {
    const n = cols.length
    if (n !== this.snapCount || this.customVersion !== customFnRevision) return false
    const sIdx = this.specialIdx
    for (let j = 0; j < sIdx.length; j++) {
      const c = cols[sIdx[j]]
      if (
        c.formula !== this.specialFormulas[j] ||
        c.rel !== this.specialRels[j] ||
        c.prop !== this.specialProps[j] ||
        c.target !== this.specialTargets[j] ||
        c.aggregation !== this.specialAggs[j] ||
        c.prefix !== this.specialPrefixes[j]
      ) {
        return false
      }
    }
    const sc = this.snapCols
    const sn = this.snapNames
    const st = this.snapTypes
    for (let i = 0; i < n; i++) {
      const c = cols[i]
      if (c !== sc[i] || c.name !== sn[i] || c.type !== st[i]) return false
    }
    return true
  }

  sync(db: GraphDatabase): void {
    const cols = db.columns
    if (this.isSchemaUnchanged(cols)) return
    // Schema edits do not change record timestamps. Cached errors also depend on the schema.
    valueCacheRegistry.delete(db)
    const n = cols.length
    this.snapCount = n
    this.customVersion = customFnRevision
    this.snapCols.length = n
    this.snapNames.length = n
    this.snapTypes.length = n
    this.specialIdx.length = 0
    this.specialFormulas.length = 0
    this.specialRels.length = 0
    this.specialProps.length = 0
    this.specialTargets.length = 0
    this.specialAggs.length = 0
    this.specialPrefixes.length = 0
    for (let i = 0; i < n; i++) {
      const c = cols[i]
      this.snapCols[i] = c
      this.snapNames[i] = c.name
      this.snapTypes[i] = c.type
      if (c.type === 'formula' || c.type === 'rollup' || c.type === 'relation' || c.type === 'id') {
        this.specialIdx.push(i)
        this.specialFormulas.push(c.formula)
        this.specialRels.push(c.rel)
        this.specialProps.push(c.prop)
        this.specialTargets.push(c.target)
        this.specialAggs.push(c.aggregation)
        this.specialPrefixes.push(c.prefix)
      }
    }
    this.deps.clear()
    this.dependents.clear()
    this.cycles.clear()
    this.volatileCols.clear()
    this.crossDbDeps.clear()
    this.colPlans.clear()

    const byName = new Map<string, GraphColumn>()
    const byId = new Map<string, GraphColumn>()
    for (const c of cols) {
      byName.set(c.name, c)
      byId.set(c.id, c)
      this.deps.set(c.id, new Set())
      this.dependents.set(c.id, new Set())
    }
    this.byName = byName
    this.byId = byId

    const addEdge = (fromCol: string, depCol: string) => {
      this.deps.get(fromCol)?.add(depCol)
      this.dependents.get(depCol)?.add(fromCol)
    }

    for (const c of cols) {
      if (c.type === 'formula') {
        if (!c.formula || !c.formula.trim()) {
          this.colPlans.set(c.id, { runner: () => '', bytecode: null, depCols: [], hasComputedDep: false, compileError: null })
          continue
        }
        try {
          const entry = getOrCompileEntry(c.formula)
          if (entry) {
            const meta = entry.analysis
            if (meta.volatile) this.volatileCols.add(c.id)
            for (const depName of meta.dependencies) {
              const target = byName.get(depName)
              if (target) {
                addEdge(c.id, target.id)
                if (target.type === 'relation' && target.target && meta.crossTableAccess) {
                  let set = this.crossDbDeps.get(target.target)
                  if (!set) {
                    set = new Set()
                    this.crossDbDeps.set(target.target, set)
                  }
                  set.add(c.id)
                }
              }
            }
            const depCols = entry.bytecode ? entry.bytecode.propNames.map((name) => byName.get(name) || null) : []
            const hasComputedDep = depCols.some((d) => !!d && (d.type === 'formula' || d.type === 'rollup'))
            this.colPlans.set(c.id, { runner: entry.runner, bytecode: entry.bytecode, depCols, hasComputedDep, compileError: null })
          } else {
            this.colPlans.set(c.id, { runner: () => '', bytecode: null, depCols: [], hasComputedDep: false, compileError: null })
          }
        } catch (err) {
          const msg = (err as Error)?.message || '公式语法错误'
          this.colPlans.set(c.id, {
            runner: () => { throw Error(msg) },
            bytecode: null,
            depCols: [],
            hasComputedDep: false,
            compileError: msg,
          })
        }
      } else if (c.type === 'rollup' && c.rel) {
        const relCol = byId.get(c.rel)
        if (relCol) {
          addEdge(c.id, relCol.id)
          if (relCol.target) {
            let set = this.crossDbDeps.get(relCol.target)
            if (!set) {
              set = new Set()
              this.crossDbDeps.set(relCol.target, set)
            }
            set.add(c.id)
          }
        }
      }
    }

    for (const id of this.volatileCols) {
      for (const downstream of this.getAffectedColumns(id)) this.volatileCols.add(downstream)
    }

    // 3-color DFS cycle detection with readable Chinese cycle path
    const state = new Map<string, 0 | 1 | 2>()
    const path: string[] = []
    const visit = (id: string) => {
      state.set(id, 1)
      path.push(id)
      for (const dep of this.deps.get(id) || []) {
        const st = state.get(dep) || 0
        if (st === 1) {
          const startIdx = path.indexOf(dep)
          const cycleIds = [...path.slice(startIdx), dep]
          const cycleNames = cycleIds.map((cid) => byId.get(cid)?.name || cid).join(' → ')
          const msg = `检测到循环引用：${cycleNames}`
          for (const cid of cycleIds) this.cycles.set(cid, msg)
        } else if (st === 0) {
          visit(dep)
        }
      }
      path.pop()
      state.set(id, 2)
    }
    for (const c of db.columns) {
      if ((state.get(c.id) || 0) === 0) visit(c.id)
    }
  }

  getCycleError(colId: string): string | undefined {
    return this.cycles.get(colId)
  }

  isVolatile(colId: string): boolean {
    return this.volatileCols.has(colId)
  }

  getDirectDependencies(colId: string): string[] {
    return [...(this.deps.get(colId) || [])]
  }

  /**
   * Returns all transitively dependent computed column IDs affected when `colId` changes.
   */
  getAffectedColumns(colId: string): string[] {
    const visited = new Set<string>()
    const queue = [...(this.dependents.get(colId) || [])]
    while (queue.length) {
      const cur = queue.shift()!
      if (visited.has(cur)) continue
      visited.add(cur)
      for (const next of this.dependents.get(cur) || []) {
        if (!visited.has(next)) queue.push(next)
      }
    }
    return [...visited]
  }

  getColumnsDependingOnDatabase(targetDbId: string): string[] {
    return [...(this.crossDbDeps.get(targetDbId) || [])]
  }
}

interface CacheSlot {
  ok: boolean
  value?: unknown
  error?: string
  updated?: number
}

const graphRegistry = new WeakMap<GraphDatabase, FormulaDependencyGraph>()
// Columnar layout: db -> colId -> recordId -> CacheSlot (avoids 100k per-row Map allocations!)
const valueCacheRegistry = new WeakMap<GraphDatabase, Map<string, Map<string, CacheSlot>>>()

export function getFormulaGraph(db: GraphDatabase): FormulaDependencyGraph {
  let g = graphRegistry.get(db)
  if (!g) {
    g = new FormulaDependencyGraph()
    graphRegistry.set(db, g)
  }
  g.sync(db)
  return g
}

export function getCachedComputed(
  db: GraphDatabase,
  recordId: string,
  colId: string,
  recordUpdated: number,
  graph?: FormulaDependencyGraph,
): CacheSlot | undefined {
  const g = graph || getFormulaGraph(db)
  if (g.isVolatile(colId)) return undefined
  const dbCache = valueCacheRegistry.get(db)
  const slot = dbCache?.get(colId)?.get(recordId)
  if (!slot) return undefined
  // Also guard against external direct mutation that bumped p.updated
  if (slot.updated !== recordUpdated) return undefined
  return slot
}

export function setCachedComputed(
  db: GraphDatabase,
  recordId: string,
  colId: string,
  recordUpdated: number,
  slot: { ok: boolean; value?: unknown; error?: string },
  graph?: FormulaDependencyGraph,
): void {
  const g = graph || getFormulaGraph(db)
  if (g.isVolatile(colId)) return
  let dbCache = valueCacheRegistry.get(db)
  if (!dbCache) {
    dbCache = new Map()
    valueCacheRegistry.set(db, dbCache)
  }
  let colCache = dbCache.get(colId)
  if (!colCache) {
    colCache = new Map()
    dbCache.set(colId, colCache)
  }
  colCache.set(recordId, { ok: slot.ok, value: slot.value, error: slot.error, updated: recordUpdated })
}

/**
 * Incrementally invalidates ONLY computed columns affected by changing `(recordId, colId)`.
 */
export function invalidateFormulaRecord(
  db: GraphDatabase | undefined,
  recordId: string,
  changedColId?: string,
): string[] {
  if (!db) return []
  const dbCache = valueCacheRegistry.get(db)
  if (!dbCache) return []
  if (!changedColId) {
    for (const colCache of dbCache.values()) colCache.delete(recordId)
    return []
  }
  const g = getFormulaGraph(db)
  const affected = g.getAffectedColumns(changedColId)
  dbCache.get(changedColId)?.delete(recordId)
  for (let i = 0; i < affected.length; i++) {
    dbCache.get(affected[i])?.delete(recordId)
  }
  return affected
}

export function invalidateFormulaDatabase(db: GraphDatabase | undefined): void {
  if (!db) return
  valueCacheRegistry.delete(db)
  graphRegistry.delete(db)
}

// Invalidate by table, including indirect rollups and self-relations. Walking the
// small schema graph avoids scanning every cached row after each keystroke.
export function invalidateCrossDatabaseDependents(
  allDbs: Record<string, GraphDatabase>,
  changedDbId: string,
): Set<string> {
  const reverse = new Map<string, Set<string>>()
  for (const db of Object.values(allDbs)) {
    if (!db) continue
    for (const c of db.columns) {
      if (c.type !== 'relation' || !c.target) continue
      let refs = reverse.get(c.target)
      if (!refs) reverse.set(c.target, (refs = new Set()))
      refs.add(db.id)
    }
  }
  const affected = new Set(reverse.get(changedDbId))
  for (const id of affected) {
    valueCacheRegistry.delete(allDbs[id])
    for (const next of reverse.get(id) || []) affected.add(next)
  }
  return affected
}

/**
 * Helper for formula editor: find active function call context & matching bracket pair at caret.
 */
export interface EditorCaretContext {
  activeCall: { name: string; argIndex: number; meta: FunctionMeta | undefined } | null
  matchingBrackets: [number, number] | null
  unmatchedBrackets: number[]
  wordAtCaret: { text: string; start: number; end: number; inPropString: boolean }
}

export function inspectFormulaCaret(source: string, caretPos: number): EditorCaretContext {
  const stack: Array<{ ch: string; pos: number; fnName?: string; commas: number }> = []
  const pairs: Array<[number, number]> = []
  const unmatched: number[] = []
  let activeCall: EditorCaretContext['activeCall'] = null
  let inString: string | null = null
  let escaped = false
  let inPropString = false

  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === inString) {
        inString = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      inString = ch
      // Check if inside prop("...|")
      const before = source.slice(Math.max(0, i - 20), i)
      if (/prop\s*\(\s*$/.test(before) && caretPos > i) {
        const closeQuote = source.indexOf(ch, i + 1)
        if (closeQuote < 0 || caretPos <= closeQuote) inPropString = true
      }
      continue
    }
    if (ch === '(' || ch === '[') {
      let fnName: string | undefined
      if (ch === '(') {
        const m = /([\p{L}_][\p{L}_\d]*)\s*$/u.exec(source.slice(0, i))
        if (m) fnName = m[1]
      }
      stack.push({ ch, pos: i, fnName, commas: 0 })
    } else if (ch === ',' && stack.length) {
      if (i < caretPos) stack[stack.length - 1].commas++
    } else if (ch === ')' || ch === ']') {
      const want = ch === ')' ? '(' : '['
      const top = stack[stack.length - 1]
      if (top && top.ch === want) {
        stack.pop()
        pairs.push([top.pos, i])
        if (top.fnName && caretPos > top.pos && caretPos <= i && !activeCall) {
          activeCall = { name: top.fnName, argIndex: top.commas, meta: functionMetaMap.get(top.fnName) }
        }
      } else {
        unmatched.push(i)
      }
    }
  }

  for (let i = stack.length - 1; i >= 0; i--) {
    unmatched.push(stack[i].pos)
    if (!activeCall && stack[i].fnName && caretPos > stack[i].pos) {
      activeCall = { name: stack[i].fnName!, argIndex: stack[i].commas, meta: functionMetaMap.get(stack[i].fnName!) }
    }
  }

  let matchingBrackets: [number, number] | null = null
  for (const [a, b] of pairs) {
    if (caretPos === a || caretPos === a + 1 || caretPos === b || caretPos === b + 1) {
      matchingBrackets = [a, b]
      break
    }
  }

  // Extract token fragment immediately before caret for autocomplete
  let start = caretPos
  while (start > 0 && /[\p{L}\d_]/u.test(source[start - 1])) start--
  const wordText = source.slice(start, caretPos)

  return {
    activeCall,
    matchingBrackets,
    unmatchedBrackets: unmatched,
    wordAtCaret: { text: wordText, start, end: caretPos, inPropString },
  }
}
