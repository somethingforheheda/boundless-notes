import test from 'node:test'
import assert from 'node:assert/strict'
import {
  analyzeFormula,
  compileFormula,
  compileFormulaAstOnly,
  parseFormulaAst,
  getFormulaGraph,
  registerFormulaFunction,
  inspectFormulaCaret,
  functionCatalog,
} from '../public/formula.js'
import { workspace, newPage, createDB, col, row, cell, setCell, column } from '../public/model.js'

test('formula AST keeps accurate spans, static dependencies, type inference and Chinese diagnostics', () => {
  const colTypes = { 工时: 'number', 单价: 'number', 状态: 'status', 完成: 'check' }
  const good = analyzeFormula('round(prop("工时") * prop("单价"), 2)', colTypes)
  assert.equal(good.ok, true)
  assert.equal(good.inferredType, 'number')
  assert.deepEqual(good.dependencies.sort(), ['单价', '工时'])
  assert.equal(good.volatile, false)

  const vol = analyzeFormula('dateBetween(today(), "2026-01-01", "days")', colTypes)
  assert.equal(vol.ok, true)
  assert.equal(vol.volatile, true)

  const missingProp = analyzeFormula('prop("不存在列") + 1', colTypes)
  assert.equal(missingProp.ok, false)
  assert.equal(missingProp.diagnostics[0].line, 1)
  assert.ok(missingProp.diagnostics[0].message.includes('不存在列'))

  const badSyntax = analyzeFormula('if(prop("完成"), 1)', colTypes)
  assert.equal(badSyntax.ok, false)
  assert.ok(badSyntax.diagnostics[0].message.includes('3 个参数'))

  const { ast } = parseFormulaAst('prop("A").filter(current.状态 == "进行中").map(current.工时)')
  assert.equal(ast.type, 'call')
  assert.equal(ast.name, 'map')
})

test('formula dependency DAG detects direct & indirect cycles with readable path and performs incremental recomputation', () => {
  const doc = workspace()
  const page = newPage('Calc', null, { database: true })
  doc.pages[page.id] = page

  const b = createDB(doc, page, 'Finance', [
    col('title', '项目'),
    col('number', '数量', 100, { id: 'qty' }),
    col('number', '单价', 100, { id: 'price' }),
    col('number', '独立项', 100, { id: 'other' }),
    col('formula', '小计', 120, { id: 'sub', formula: 'prop("数量") * prop("单价")' }),
    col('formula', '含税总额', 120, { id: 'taxed', formula: 'round(prop("小计") * 1.13, 2)' }),
    col('formula', '独立翻倍', 120, { id: 'double_other', formula: 'prop("独立项") * 2' }),
  ])
  page.blocks = [b]
  const db = doc.dbs[b.db]
  const r = row(doc, db, '订单1', { qty: 10, price: 20, other: 5 })

  assert.equal(cell(doc, r, column(db, 'sub')), 200)
  assert.equal(cell(doc, r, column(db, 'taxed')), 226)
  assert.equal(cell(doc, r, column(db, 'double_other')), 10)

  const g = getFormulaGraph(db)
  assert.deepEqual(g.getAffectedColumns('qty').sort(), ['sub', 'taxed'])
  assert.deepEqual(g.getAffectedColumns('other'), ['double_other'])

  // Updating qty recalculates sub & taxed without breaking independent formula
  setCell(doc, r, column(db, 'qty'), 15)
  assert.equal(cell(doc, r, column(db, 'sub')), 300)
  assert.equal(cell(doc, r, column(db, 'taxed')), 339)
  assert.equal(cell(doc, r, column(db, 'double_other')), 10)

  // Introduce a 3-node cycle: A -> B -> C -> A
  const cycA = col('formula', '环A', 100, { id: 'ca', formula: 'prop("环B") + 1' })
  const cycB = col('formula', '环B', 100, { id: 'cb', formula: 'prop("环C") + 1' })
  const cycC = col('formula', '环C', 100, { id: 'cc', formula: 'prop("环A") + 1' })
  db.columns.push(cycA, cycB, cycC)
  const res = cell(doc, r, cycA)
  assert.equal(typeof res, 'string')
  assert.ok(res.includes('检测到循环引用'))
  assert.ok(res.includes('环A') && res.includes('环B') && res.includes('环C'))
})

test('cross-table relation formula & member syntax (current.Prop) plus cross-db cache invalidation', () => {
  const doc = workspace()
  const pTasks = newPage('Tasks', null, { database: true })
  const pProj = newPage('Projects', null, { database: true })
  doc.pages[pTasks.id] = pTasks
  doc.pages[pProj.id] = pProj

  const bTasks = createDB(doc, pTasks, 'Tasks', [
    col('title', '任务'),
    col('number', '工时', 100, { id: 'hrs' }),
    col('status', '状态', 100, { id: 'st' }),
  ])
  pTasks.blocks = [bTasks]
  const dbTasks = doc.dbs[bTasks.db]
  const t1 = row(doc, dbTasks, 'T1', { hrs: 8, st: '已完成' })
  const t2 = row(doc, dbTasks, 'T2', { hrs: 12, st: '进行中' })

  const bProj = createDB(doc, pProj, 'Projects', [
    col('title', '项目'),
    col('relation', '任务列表', 160, { id: 'rel', target: dbTasks.id }),
    col('formula', '已完成工时', 120, { id: 'done_hrs', formula: 'sum(prop("任务列表").filter(current.状态 == "已完成").map(current.工时))' }),
  ])
  pProj.blocks = [bProj]
  const dbProj = doc.dbs[bProj.db]
  const pr = row(doc, dbProj, 'P1', { rel: [t1.id, t2.id] })

  assert.equal(cell(doc, pr, column(dbProj, 'done_hrs')), 8)

  // Modify task t2 status in dbTasks -> cross-DB cache invalidates done_hrs in dbProj
  setCell(doc, t2, column(dbTasks, 'st'), '已完成')
  assert.equal(cell(doc, pr, column(dbProj, 'done_hrs')), 20)
})

test('custom function registration and editor caret/bracket/signature inspection', () => {
  registerFormulaFunction(
    {
      name: 'clampNum',
      category: 'math',
      signature: 'clampNum(值, 最小, 最大)',
      description: '将数值限制在指定区间',
      example: 'clampNum(120, 0, 100)',
      minArgs: 3,
      maxArgs: 3,
      returnType: 'number',
    },
    (v, lo, hi) => Math.min(Number(hi), Math.max(Number(lo), Number(v))),
  )
  assert.ok(functionCatalog.some((m) => m.name === 'clampNum'))

  const expr = 'dateBetween(prop("截止"), today(), "days")'
  const insideCall = inspectFormulaCaret(expr, expr.indexOf('today()') + 1)
  assert.equal(insideCall.activeCall?.name, 'dateBetween')
  assert.equal(insideCall.activeCall?.argIndex, 1)

  const onBracket = inspectFormulaCaret('(1 + 2)', 0)
  assert.deepEqual(onBracket.matchingBrackets, [0, 6])
  assert.deepEqual(onBracket.unmatchedBrackets, [])

  const badBracket = inspectFormulaCaret('(1 + 2', 3)
  assert.deepEqual(badBracket.unmatchedBrackets, [0])

  const propStr = inspectFormulaCaret('prop("工', 7)
  assert.equal(propStr.wordAtCaret.inPropString, true)
  assert.equal(propStr.wordAtCaret.text, '工')
})

test('formula edits invalidate warmed cells, dependents and cached errors without touching rows', () => {
  const doc = workspace(), page = newPage('Budget')
  doc.pages[page.id] = page
  const qty = col('number','N')
  const amount = col('formula','F',100,{formula:'prop("N") * 2'})
  const total = col('formula','G',100,{formula:'prop("F") + 1'})
  const db = doc.dbs[createDB(doc,page,'Budget',[col('title'),qty,amount,total]).db]
  const p = row(doc,db,'x',{[qty.id]:10})
  const values = () => [cell(doc,p,amount),cell(doc,p,total)]
  assert.deepEqual(values(),[20,21])
  amount.formula = 'prop("N") * 3'
  assert.deepEqual(values(),[30,31])
  amount.formula = 'prop("missing")'
  assert.match(cell(doc,p,total),/^⚠/)
  amount.formula = '1234567'
  assert.deepEqual(values(),[1234567,1234568])
})

test('bytecode VM matches AST-only evaluator across operators, lazy branches, let/lets, functions & errors', () => {
  const rowVals: Record<string, unknown> = {
    数量: 12,
    单价: 45.5,
    折扣: 0.15,
    完成: true,
    空值: '',
    状态: '进行中',
    开始: '2026-01-10',
    截止: '2026-01-25',
    文本: '  Boundless Notes  ',
  }
  const get = (name: string) => {
    if (!(name in rowVals)) throw Error('找不到属性 ' + name)
    return rowVals[name]
  }
  const expressions = [
    'prop("数量") * prop("单价")',
    'round(prop("数量") * prop("单价") * (1 - prop("折扣")), 2)',
    'round(3.456)',
    '-prop("数量") + +prop("单价") - 5 % 3 + 2 ^ 3',
    'if(prop("完成"), prop("数量") * 10, 1 / 0)',
    'if(not(prop("完成")), 1 / 0, "安全分支")',
    'prop("完成") ? "OK" : 1 / 0',
    'ifs(prop("数量") > 20, "高", prop("数量") > 10, "中", "低")',
    'ifs(false, "a", false, "b")',
    'and(prop("完成"), prop("数量") > 5, prop("状态") == "进行中")',
    'and(prop("完成"), false, 1 / 0)',
    'or(false, prop("完成"), 1 / 0)',
    'or(false, prop("数量") < 0)',
    'and()',
    'or()',
    'prop("状态") && prop("数量")',
    'prop("空值") || prop("状态")',
    'let(sub, prop("数量") * prop("单价"), let(net, sub * (1 - prop("折扣")), round(net, 2)))',
    'lets(a, prop("数量"), b, a * 2, c, b + prop("单价"), round(c, 1))',
    'empty(prop("空值")) && not(empty(prop("状态")))',
    'concat(trim(prop("文本")), " - ", format(prop("数量")))',
    'upper(trim(prop("文本")))',
    'lower(trim(prop("文本")))',
    'contains(prop("文本"), "Notes")',
    'length(trim(prop("文本")))',
    'dateBetween(prop("截止"), prop("开始"), "days")',
    'formatDate(dateAdd(prop("开始"), 5, "days"), "YYYY-MM-DD")',
    'formatNumber(prop("数量") * prop("单价"), "CNY", 2)',
    'prop("数量") == 12 && prop("数量") != 10 && prop("数量") >= 12 && prop("数量") <= 12',
    'min(prop("数量"), 5, 20) + max(prop("数量"), 5, 20) + abs(-7) + floor(3.9) + ceil(3.1)',
    // Error parity cases
    '1 / 0',
    'prop("不存在") + 1',
    'prop("状态") * 2',
    'repeat("x", 40000)',
  ]

  const evalSafe = (fn: (...a: any[]) => unknown) => {
    try {
      return { ok: true, value: fn(get, 'r1', { left: 30000 }) }
    } catch (e: any) {
      return { ok: false, error: e.message }
    }
  }
  for (const expr of expressions) {
    const vmRes = evalSafe(compileFormula(expr))
    const astRes = evalSafe(compileFormulaAstOnly(expr))
    assert.deepEqual(vmRes, astRes, `Mismatch between bytecode VM and AST evaluator on: ${expr}`)
  }

  // Verify intermediate DAG caching reuses computed upstream formula cleanly
  const doc = workspace(), p = newPage('DAG')
  doc.pages[p.id] = p
  const b = createDB(doc, p, 'DAG', [
    col('title', 'Name'),
    col('number', 'A', 100, { id: 'a' }),
    col('formula', 'B', 100, { id: 'b', formula: 'prop("A") * 3' }),
    col('formula', 'C', 100, { id: 'c', formula: 'prop("B") + prop("B") + 1' }),
  ])
  p.blocks = [b]
  const db = doc.dbs[b.db]
  const rec = row(doc, db, 'R1', { a: 7 })
  assert.equal(cell(doc, rec, column(db, 'c')), 43)
  assert.equal(cell(doc, rec, column(db, 'b')), 21)
  setCell(doc, rec, column(db, 'a'), 10)
  assert.equal(cell(doc, rec, column(db, 'c')), 61)
})

test('unified formula edge-case semantics (Unicode codepoints, strict dates, hex/bin/oct, BOM, scientific format)', () => {
  const evalBoth = (expr: string) => {
    const run = (fn: (...a: any[]) => unknown) => {
      try {
        return { ok: true, value: fn(() => undefined, 'r1', { left: 30000 }) }
      } catch (e: any) {
        return { ok: false, error: e.message }
      }
    }
    const vmRes = run(compileFormula(expr))
    const astRes = run(compileFormulaAstOnly(expr))
    assert.deepEqual(vmRes, astRes, `VM vs AST mismatch on: ${expr}`)
    return vmRes
  }

  // Unicode codepoint split & replaceAll do not tear surrogate pairs
  assert.deepEqual(evalBoth('length(split("🐱",""))'), { ok: true, value: 1 })
  assert.deepEqual(evalBoth('split("🐱a","")'), { ok: true, value: ['🐱', 'a'] })
  assert.deepEqual(evalBoth('replaceAll("🐱","","x")'), { ok: true, value: 'x🐱x' })
  assert.deepEqual(evalBoth('replaceAll("","","x")'), { ok: true, value: 'x' })
  assert.deepEqual(evalBoth('replaceAll("ab","","-")'), { ok: true, value: '-a-b-' })

  // BOM whitespace trimming
  assert.deepEqual(evalBoth('trim("\uFEFFabc\uFEFF")'), { ok: true, value: 'abc' })

  // Scientific notation formatting parity
  assert.deepEqual(evalBoth('format(0.0000001)'), { ok: true, value: '1e-7' })
  assert.deepEqual(evalBoth('format(-0.0000001)'), { ok: true, value: '-1e-7' })
  assert.deepEqual(evalBoth('format(0.000001)'), { ok: true, value: '0.000001' })
  assert.deepEqual(evalBoth('format(1e21)'), { ok: true, value: '1e+21' })

  // Radix numeric literals
  assert.deepEqual(evalBoth('toNumber("0x10")'), { ok: true, value: 16 })
  assert.deepEqual(evalBoth('toNumber("  0xFF  ")'), { ok: true, value: 255 })
  assert.deepEqual(evalBoth('toNumber("0b1010")'), { ok: true, value: 10 })
  assert.deepEqual(evalBoth('toNumber("0o17")'), { ok: true, value: 15 })
  assert.equal(evalBoth('toNumber("-0x10")').ok, false)
  assert.equal(evalBoth('toNumber("1,234")').ok, false)

  // Strict calendar date validation (no silent rollover across '-' or '/' formats)
  assert.equal(evalBoth('parseDate("2026-02-30")').ok, false)
  assert.equal(evalBoth('parseDate("2026-2-30")').ok, false)
  assert.equal(evalBoth('parseDate("2026/02/30")').ok, false)
  assert.equal(evalBoth('parseDate("2026-02-30T00:00:00Z")').ok, false)
  assert.equal(evalBoth('parseDate("2025-02-29")').ok, false)
  assert.equal(evalBoth('parseDate("2026-04-31")').ok, false)
  assert.deepEqual(evalBoth('parseDate("2024-02-29")'), { ok: true, value: '2024-02-29' })
  assert.deepEqual(evalBoth('parseDate("2026-02-28")'), { ok: true, value: '2026-02-28' })
  assert.deepEqual(evalBoth('parseDate("2026-2-5")'), { ok: true, value: '2026-02-05' })
  assert.deepEqual(evalBoth('parseDate("2026/02/28")'), { ok: true, value: '2026-02-28' })
  assert.equal(evalBoth('parseDate("2026-12-30T13:15.5Z")').ok, false)
  assert.deepEqual(evalBoth('parseDate("0099-12-31T12:00:00Z")'), { ok: true, value: '0099-12-31T12:00:00.000Z' })
  assert.deepEqual(evalBoth('parseDate("0099-12-31")'), { ok: true, value: '0099-12-31' })
  assert.deepEqual(evalBoth('week("0099-01-01")'), { ok: true, value: 1 })
  assert.deepEqual(evalBoth('dateAdd("0000-01-31", 1, "months")'), { ok: true, value: '0000-02-29' })
  assert.deepEqual(evalBoth('parseDate("\uFEFF2026-03-01\u300013:15Z")'), { ok: true, value: '2026-03-01T13:15:00.000Z' })
  assert.equal(evalBoth('parseDate(8640000000000001)').ok, false)

  // Round-trip large integer formatting, big hex literals, and U+0085 NEL preservation
  assert.deepEqual(evalBoth('format(1000000000000000100)'), { ok: true, value: '1000000000000000100' })
  assert.deepEqual(evalBoth('format(12345678901234567000)'), { ok: true, value: '12345678901234567000' })
  assert.deepEqual(evalBoth('toNumber("0x100000000000000000000000000000000")'), { ok: true, value: 3.402823669209385e38 })
  assert.deepEqual(evalBoth('trim("\u0085abc")'), { ok: true, value: '\u0085abc' })
})
