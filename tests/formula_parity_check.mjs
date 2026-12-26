#!/usr/bin/env node
/**
 * Portable 4-way exact formula differential regression suite:
 *   TS AST vs TS Bytecode VM vs Rust AST vs Rust Bytecode VM
 *
 * Covers:
 * - 69 original core cases
 * - 26 round-1 peer-review boundary cases
 * - 19 round-2 peer-review extra cases (large round-trip ints, >u128 hex, U+0085 NEL, slash/short dates)
 * - 6 additional regression cases (valid short/slash dates, huge hex overflow, multi-codepoint ZWJ)
 * - 19 round-3 dates plus calendar, whitespace and time-range checks
 *
 * Self-contained with zero personal/machine-specific paths and explicit expected outcomes.
 * Usage:
 *   cargo build --locked --release --manifest-path rust/Cargo.toml --example diff_eval
 *   TZ=Asia/Shanghai node tests/formula_parity_check.mjs
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  compileFormula,
  compileFormulaAstOnly,
  pageReference,
} from '../public/db-formula.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '..')
const target = process.env.CARGO_TARGET_DIR || path.join(REPO, 'rust/target')
const RUST_DIFF_BIN = path.resolve(target, 'release/examples', process.platform === 'win32' ? 'diff_eval.exe' : 'diff_eval')

const FIXED_NOW_MS = 1766620800000
// Rust takes a numeric offset. Use the offset at each fixture's wall time,
// independently of which season the tests run in.
const referenceDate = new Date(FIXED_NOW_MS)
const newYearInstant = new Date('2026-01-01T00:00:00+08:00')
const marchMorning = new Date(2026, 2, 8, 10)
const februaryMorning = new Date(2026, 1, 5, 1, 2)

const baseProps = {
  工时: 12,
  单价: 85.5,
  折扣: 0.85,
  完成: true,
  空值: '',
  零: 0,
  状态: '进行中',
  标签: ['核心引擎', '数据库', 'Rust'],
  数字列: [10, 20, 30, 40],
  截止日期: '2026-01-31',
  日期区间: { start: '2026-01-31', end: '2026-02-15' },
  项目: [
    { __pageRef: true, id: 'p_1', name: '引擎重构' },
    { __pageRef: true, id: 'p_2', name: '移动适配' },
  ],
}
const related = {
  p_1: { 权重: 60, 名称: '引擎重构' },
  p_2: { 权重: 40, 名称: '移动适配' },
}

// 69 original core cases: [id, source]
const orig69 = [
  ['arith_prec', '2 + 3 * 4 - 10 / 2'],
  ['arith_pow_right', '2 ^ 3 ^ 2'],
  ['arith_mod', '17 % 5'],
  ['arith_unary', '-prop("工时") + +prop("单价")'],
  ['arith_lead_eq', '= round(prop("工时") * prop("单价") * prop("折扣"), 2)'],
  ['arith_round_neg_half', 'round(-1.5)'],
  ['arith_round_pos_half', 'round(2.5)'],
  ['arith_round_digits', 'round(3.1415926, 3)'],
  ['arith_div_zero_err', '10 / 0'],
  ['arith_nan_err', 'sqrt(-1)'],
  ['arith_math_fns', 'abs(-12) + floor(3.9) + ceil(3.1) + sqrt(16) + pow(2, 5) + sign(-9)'],
  ['arith_agg', 'sum(1, 2, [3, 4]) + mean(10, 20, 30) + median([9, 1, 5, 3]) + min(9, 2, 7) + max(9, 2, 7)'],
  ['arith_to_num', 'toNumber("42.5") + toNumber(true) + toNumber("")'],
  ['arith_to_num_err', 'toNumber("abc")'],
  ['arith_format_num', 'formatNumber(12345.678, "number", 2)'],
  ['arith_format_pct', 'formatNumber(0.256, "percent", 1)'],
  ['logic_if_lazy_true', 'if(true, 42, 1 / 0)'],
  ['logic_if_lazy_false', 'if(false, 1 / 0, "安全分支")'],
  ['logic_ternary_lazy', 'prop("完成") ? prop("工时") * 2 : 1 / 0'],
  ['logic_ifs', 'ifs(prop("工时") > 20, "高", prop("工时") > 10, "中", "低")'],
  ['logic_ifs_default', 'ifs(false, 1, false, 2, "默认")'],
  ['logic_ifs_empty', 'ifs(false, 1, false, 2)'],
  ['logic_and_short', 'false && (1 / 0)'],
  ['logic_or_short', 'true || (1 / 0)'],
  ['logic_and_fn', 'and(prop("完成"), prop("工时") > 0, !empty(prop("状态")))'],
  ['logic_or_fn', 'or(false, 0, prop("状态") == "进行中")'],
  ['logic_not_kw', 'not empty(prop("状态"))'],
  ['logic_empty_vals', 'and(empty(0), empty(""), empty(false), !empty("x"), !empty(1))'],
  ['logic_eq_neq', 'and(equal(12, prop("工时")), unequal("已完成", prop("状态")), prop("工时") >= 12, prop("工时") <= 12)'],
  ['let_basic', 'let(total, prop("工时") * prop("单价"), round(total * 1.13, 2))'],
  ['lets_chain', 'lets(a, prop("工时") * 2, b, a + 10, c, b / 2, a + b + c)'],
  ['let_shadow', 'let(x, 10, let(x, x + 5, x * 2))'],
  ['let_nested_if', 'let(s, prop("工时") * prop("单价"), if(s > 1000, round(s * 0.1, 2), 0))'],
  ['str_concat_plus', '"任务-" + prop("状态") + ":" + format(prop("工时"))'],
  ['str_concat_fn', 'concat("无界", "·", "笔记", " ", 3)'],
  ['str_len_unicode', 'length("无界笔记🚀")'],
  ['str_case_trim', 'upper(trim("  boundless  ")) + "|" + lower("V3")'],
  ['str_sub_slice', 'substring("Boundless", 0, 5) + ":" + slice("Boundless", -4)'],
  ['str_replace', 'replace("a-b-c", "-", "_") + "|" + replaceAll("a-b-c", "-", "_")'],
  ['str_contains_repeat', 'if(contains(prop("状态"), "进行"), repeat("★", 3), "")'],
  ['str_split_join', 'join(split("甲,乙,丙", ","), " / ")'],
  ['str_escape', '"行1\\n行2\\t列"'],
  ['list_literal_ops', 'length([1, 2, 3]) + first([10, 20]) + last([10, 20]) + at([10, 20, 30], -2)'],
  ['list_methods', 'join(reverse(unique(flat([[1, 2], [2, 3]]))), "-")'],
  ['list_sort_num', 'join(sort([10, 2, 30, 1]), ",")'],
  ['list_includes', 'includes(prop("标签"), "Rust")'],
  ['list_map', 'sum(prop("数字列").map(current * 2 + index))'],
  ['list_filter', 'length(prop("数字列").filter(current >= 20))'],
  ['list_find', 'prop("数字列").find(current > 15)'],
  ['list_find_idx', 'prop("数字列").findIndex(current == 30)'],
  ['list_every_some', 'and(prop("数字列").every(current > 0), prop("数字列").some(current == 40))'],
  ['list_concat_arr', 'length(concat([1, 2], [3, 4]))'],
  ['rel_map_prop', 'sum(prop("项目").map(current.prop("权重")))'],
  ['rel_map_member', 'sum(prop("项目").map(current.权重))'],
  ['rel_id', 'id() + ":" + first(prop("项目")).id()'],
  ['date_add_eom_clamp', 'dateAdd(prop("截止日期"), 1, "months")'],
  ['date_add_leap_clamp', 'dateAdd("2024-02-29", 1, "years")'],
  ['date_sub_days', 'dateSubtract("2026-03-01", 1, "days")'],
  ['date_between_days', 'dateBetween("2026-03-01", "2026-02-01", "days")'],
  ['date_between_months', 'dateBetween("2026-02-28", "2026-01-31", "months")'],
  ['date_between_years', 'dateBetween("2027-02-28", "2024-02-29", "years")'],
  ['date_format_zh', 'formatDate("2026-01-31", "YYYY年MM月DD日 [W]W ddd MMM")'],
  ['date_parts', 'year("2026-01-31") * 10000 + month("2026-01-31") * 100 + date("2026-01-31") + day("2026-01-31") + week("2026-01-31")'],
  ['date_range_start_end', 'dateStart(prop("日期区间")) + "~" + dateEnd(prop("日期区间"))'],
  ['date_invalid_err', 'dateAdd("not-a-date", 1, "days")'],
  ['err_missing_prop', 'prop("不存在列") + 1'],
  ['err_unknown_fn', 'noSuchFunc(1, 2)'],
  ['err_syntax_unclosed', 'round(1.5, 2'],
  ['err_repeat_limit', 'repeat("a", 40000)'],
]

// 26 round-1 + 19 round-2 + 6 extra explicit expectation cases:
// [id, source, { ok: true, value } | { ok: false }]
const edgeCasesWithExpectations = [
  // Round-1 26 cases
  ['r1_01', 'length(split("🐱",""))', { ok: true, value: 1 }],
  ['r1_02', 'length("🐱")', { ok: true, value: 1 }],
  ['r1_03', 'trim("\uFEFFabc")', { ok: true, value: 'abc' }],
  ['r1_04', 'round(1.005,2)', { ok: true, value: 1 }],
  ['r1_05', 'round(1.255,2)', { ok: true, value: 1.25 }],
  ['r1_06', 'round(-1.5)', { ok: true, value: -1 }],
  ['r1_07', 'format(0.0000001)', { ok: true, value: '1e-7' }],
  ['r1_08', 'toNumber("0x10")', { ok: true, value: 16 }],
  ['r1_09', 'toNumber("1e3")', { ok: true, value: 1000 }],
  ['r1_10', 'toNumber("")', { ok: true, value: 0 }],
  ['r1_11', 'toNumber("1,234")', { ok: false }],
  ['r1_12', 'unique([1,"1",true])', { ok: true, value: [1, '1', true] }],
  ['r1_13', 'unique([1,"1"])', { ok: true, value: [1, '1'] }],
  ['r1_14', 'replaceAll("🐱","","x")', { ok: true, value: 'x🐱x' }],
  ['r1_15', 'dateAdd("2026-01-31",1,"months")', { ok: true, value: '2026-02-28' }],
  ['r1_16', 'dateBetween("2026-02-28","2026-01-31","months")', { ok: true, value: 1 }],
  ['r1_17', 'parseDate("2026-02-30")', { ok: false }],
  ['r1_18', 'formatDate("2026-12-31","YYYY-MM-DD")', { ok: true, value: '2026-12-31' }],
  ['r1_19', 'upper("ß")', { ok: true, value: 'SS' }],
  ['r1_20', 'round(1.5,1.5)', { ok: true, value: 1.4862705002791383 }],
  ['r1_21', 'repeat("a",0)', { ok: true, value: '' }],
  ['r1_22', 'contains("🐱","猫")', { ok: true, value: false }],
  ['r1_23', 'year("2026-01-01T00:00:00+08:00")', { ok: true, value: newYearInstant.getFullYear() }, newYearInstant],
  ['r1_24', 'format(1/3)', { ok: true, value: '0.3333333333333333' }],
  ['r1_25', 'split("a,,b",",")', { ok: true, value: ['a', '', 'b'] }],
  ['r1_26', 'sum([1,2,3])', { ok: true, value: 6 }],

  // Round-2 19 cases (exact match to reviewer extra.json)
  ['r2_01', 'format(1000000000000000100)', { ok: true, value: '1000000000000000100' }],
  ['r2_02', 'format(12345678901234567000)', { ok: true, value: '12345678901234567000' }],
  ['r2_03', 'format(1e-7)', { ok: true, value: '1e-7' }],
  ['r2_04', 'format(1e+21)', { ok: true, value: '1e+21' }],
  ['r2_05', 'format(0.000001)', { ok: true, value: '0.000001' }],
  ['r2_06', 'toNumber("0x100000000000000000000000000000000")', { ok: true, value: 3.402823669209385e38 }],
  ['r2_07', 'parseDate("2024-02-29")', { ok: true, value: '2024-02-29' }],
  ['r2_08', 'parseDate("2026-2-30")', { ok: false }],
  ['r2_09', 'parseDate("2026/02/30")', { ok: false }],
  ['r2_10', 'parseDate("2026-02-30T00:00:00Z")', { ok: false }],
  ['r2_11', 'trim("\u0085abc")', { ok: true, value: '\u0085abc' }],
  ['r2_12', 'trim("\uFEFFabc")', { ok: true, value: 'abc' }],
  ['r2_13', 'length("🐱")', { ok: true, value: 1 }],
  ['r2_14', 'replaceAll("","","X")', { ok: true, value: 'X' }],
  ['r2_15', 'split("","")', { ok: true, value: [] }],
  ['r2_16', 'join(split("👨‍👩‍👧",""),"|")', { ok: true, value: '👨|\u200d|👩|\u200d|👧' }],
  ['r2_17', 'toNumber("0x10")', { ok: true, value: 16 }],
  ['r2_18', 'toNumber("0b11010")', { ok: true, value: 26 }],
  ['r2_19', 'toNumber("0o25")', { ok: true, value: 21 }],

  // Extra strict format & range boundary assertions + Round-3 19 date cases
  ['r2_extra_01', 'parseDate("2026-2-5")', { ok: true, value: '2026-02-05' }],
  ['r2_extra_02', 'parseDate("2026/02/28")', { ok: true, value: '2026-02-28' }],
  ['r2_extra_03', 'parseDate("2026/02/29")', { ok: false }],
  ['r2_extra_04', `toNumber("0x${'f'.repeat(256)}")`, { ok: false }], // overflows f64 to Infinity -> rejected in both
  ['r2_extra_05', 'toNumber("\u008516")', { ok: false }], // U+0085 is NOT JS whitespace
  ['r2_extra_06', 'format(100000000000000000000)', { ok: true, value: '100000000000000000000' }],

  // Round-3 19 date edge cases (mirrors reviewer date_check/extra.json)
  ['r3_d01', 'parseDate("2026-2-5")', { ok: true, value: '2026-02-05' }],
  ['r3_d02', 'parseDate("2026/02/28")', { ok: true, value: '2026-02-28' }],
  ['r3_d03', 'parseDate("2026-02-29")', { ok: false }],
  ['r3_d04', 'parseDate("2026-02-30")', { ok: false }],
  ['r3_d05', 'parseDate("2026/12/01 13:00:00+0800")', { ok: true, value: '2026-12-01T05:00:00.000Z' }],
  ['r3_d06', 'parseDate("2026-2-5T03:04:05.040Z")', { ok: true, value: '2026-02-05T03:04:05.040Z' }],
  ['r3_d07', 'parseDate("2026-02-05T13:00:00-05:00")', { ok: true, value: '2026-02-05T18:00:00.000Z' }],
  ['r3_d08', 'parseDate("2026-12-30T13:15.5Z")', { ok: false }],
  ['r3_d09', 'parseDate("2026-02-05T12:00:00+08:00")', { ok: true, value: '2026-02-05T04:00:00.000Z' }],
  ['r3_d10', 'parseDate("2026-02-05T12:00:00Z")', { ok: true, value: '2026-02-05T12:00:00.000Z' }],
  ['r3_d11', 'parseDate("0099-12-31T12:00:00Z")', { ok: true, value: '0099-12-31T12:00:00.000Z' }],
  ['r3_d12', 'parseDate("0099-12-31")', { ok: true, value: '0099-12-31' }],
  ['r3_d13', 'parseDate("2026-12-31T23:30:00Z")', { ok: true, value: '2026-12-31T23:30:00.000Z' }],
  ['r3_d14', 'parseDate("2026-01-02T11:00:00.0+0800")', { ok: true, value: '2026-01-02T03:00:00.000Z' }],
  ['r3_d15', 'dateBetween("2026-03-09","2026-03-08","days")', { ok: true, value: 1 }],
  ['r3_d16', 'dateAdd("2026-03-08", 10,"hours")', { ok: true, value: marchMorning.toISOString() }, marchMorning],
  ['r3_d17', 'parseDate(0)', { ok: true, value: '1970-01-01T00:00:00.000Z' }],
  ['r3_d18', 'parseDate(1766620800000)', { ok: true, value: '2025-12-25T00:00:00.000Z' }],
  ['r3_d19', 'parseDate("2026-02-05 1:2")', { ok: true, value: februaryMorning.toISOString() }, februaryMorning],

  ['date_bom', 'parseDate("\uFEFF2026-01-01")', { ok: true, value: '2026-01-01' }],
  ['date_nel', 'parseDate("\u00852026-01-01")', { ok: false }],
  ['date_ideographic_space', 'parseDate("2026-03-01\u300013:15Z")', { ok: true, value: '2026-03-01T13:15:00.000Z' }],
  ['date_tab', 'parseDate("2026-03-01\t13:15Z")', { ok: true, value: '2026-03-01T13:15:00.000Z' }],
  ['date_offset_quarter_hour', 'parseDate("2026-12-25T00:00:00+05:45")', { ok: true, value: '2026-12-24T18:15:00.000Z' }],
  ['date_invalid_offset', 'parseDate("2026-02-01T12:00:00+08:60")', { ok: false }],
  ['date_max', 'parseDate(8640000000000000)', { ok: true, value: '+275760-09-13T00:00:00.000Z' }],
  ['date_min', 'parseDate(-8640000000000000)', { ok: true, value: '-271821-04-20T00:00:00.000Z' }],
  ['date_out_of_range', 'parseDate(8640000000000001)', { ok: false }],
  ['date_timestamp_out_of_range', 'fromTimestamp(-8640000000000001)', { ok: false }],
  ['date_before_zero', 'parseDate("0000-01-01T00:00:00+0800")', { ok: true, value: '-000001-12-31T16:00:00.000Z' }],
  ['date_after_9999', 'parseDate("9999-12-31T23:59:59-0800")', { ok: true, value: '+010000-01-01T07:59:59.000Z' }],
  ['date_leap_zero', 'dateAdd("0000-01-31", 1, "months")', { ok: true, value: '0000-02-29' }],
  ['date_week_0099', 'week("0099-01-01")', { ok: true, value: 1 }],
]

const cases = [
  ...orig69.map(([id, source]) => ({
    id,
    source,
    props: baseProps,
    related,
    record_id: 'r_42',
    now_ms: FIXED_NOW_MS,
    tz_offset_min: -referenceDate.getTimezoneOffset(),
    expected: null,
  })),
  ...edgeCasesWithExpectations.map(([id, source, expected, localDate = referenceDate]) => ({
    id,
    source,
    props: {},
    related: {},
    record_id: 'r_edge',
    now_ms: FIXED_NOW_MS,
    tz_offset_min: -localDate.getTimezoneOffset(),
    expected,
  })),
]

function hydrateTsProps(props) {
  const out = {}
  for (const [k, v] of Object.entries(props)) {
    if (Array.isArray(v)) {
      out[k] = v.map((it) => (it && typeof it === 'object' && it.__pageRef ? pageReference(it.id, it.name) : it))
    } else if (v && typeof v === 'object' && v.__pageRef) {
      out[k] = pageReference(v.id, v.name)
    } else {
      out[k] = v
    }
  }
  return out
}

function exactCanon(v) {
  if (v === undefined) return null
  if (typeof v === 'number') return Object.is(v, -0) ? 0 : v
  if (Array.isArray(v)) return v.map(exactCanon)
  return v
}

const rustRaw = execFileSync(RUST_DIFF_BIN, [], {
  input: JSON.stringify(cases.map(({ expected: _, ...rest }) => rest)),
  encoding: 'utf-8',
  maxBuffer: 16 * 1024 * 1024,
})
const rustMap = new Map(JSON.parse(rustRaw).map((r) => [r.id, r]))

const mismatches = []
let rustBcCovered = 0
for (const c of cases) {
  const tsProps = hydrateTsProps(c.props)
  const getProp = (name, rid) => {
    if (rid && c.related?.[rid]) {
      if (!(name in c.related[rid])) throw Error('找不到属性 ' + name)
      return c.related[rid][name]
    }
    if (!(name in tsProps)) throw Error('找不到属性 ' + name)
    return tsProps[name]
  }

  let tsAstOk = true, tsAstVal = null, tsAstErr = null
  try { tsAstVal = compileFormulaAstOnly(c.source)(getProp, c.record_id) }
  catch (e) { tsAstOk = false; tsAstErr = e.message }

  let tsBcOk = true, tsBcVal = null, tsBcErr = null
  try { tsBcVal = compileFormula(c.source)(getProp, c.record_id) }
  catch (e) { tsBcOk = false; tsBcErr = e.message }

  const nr = rustMap.get(c.id)
  assert.ok(nr, `missing rust result for ${c.id}`)
  if (nr.bc_supported) rustBcCovered++

  const okAgree = tsAstOk === tsBcOk && tsAstOk === nr.ast_ok && (!nr.bc_supported || nr.bc_ok === tsAstOk)
  let valAgree = true
  if (okAgree && tsAstOk) {
    const a = JSON.stringify(exactCanon(tsAstVal))
    const b = JSON.stringify(exactCanon(tsBcVal))
    const rA = JSON.stringify(exactCanon(nr.ast_val))
    const rB = JSON.stringify(exactCanon(nr.bc_val))
    valAgree = a === b && a === rA && (!nr.bc_supported || a === rB)
  }

  let expAgree = true
  if (c.expected) {
    if (c.expected.ok !== tsAstOk) {
      expAgree = false
    } else if (c.expected.ok) {
      expAgree = JSON.stringify(exactCanon(tsAstVal)) === JSON.stringify(exactCanon(c.expected.value))
    }
  }

  if (!okAgree || !valAgree || !expAgree) {
    mismatches.push({
      id: c.id,
      source: c.source,
      expected: c.expected,
      tsAst: { ok: tsAstOk, val: tsAstVal, err: tsAstErr },
      tsBc: { ok: tsBcOk, val: tsBcVal, err: tsBcErr },
      rust: nr,
    })
  }
}

const report = {
  totalCases: cases.length,
  originalCases: orig69.length,
  edgeCasesWithExpectations: edgeCasesWithExpectations.length,
  passed: cases.length - mismatches.length,
  failed: mismatches.length,
  rustBytecodeCovered: rustBcCovered,
  exactNoRoundingComparison: true,
  mismatches,
}
console.log(JSON.stringify(report, null, 2))
if (mismatches.length > 0) process.exit(1)
