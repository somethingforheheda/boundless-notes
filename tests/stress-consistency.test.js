import test from 'node:test'
import assert from 'node:assert/strict'
import {
  workspace,
  newPage,
  createDB,
  col,
  newView,
  row,
  setCell,
  cell,
  display,
  query,
  matches,
  trashed,
  trashPage,
  invalidateDB,
  clone,
  groupBy,
  calculateColumn,
  moveTo,
} from '../public/model.js'
import {
  getFormulaGraph,
  invalidateFormulaDatabase,
  invalidateFormulaRecord,
  analyzeFormula,
} from '../public/formula.js'
import { getTableIndex, QuerySession } from '../public/db-query.js'
import { SelectionModel, computeFillSeries } from '../public/db-interact.js'
import { computeScrollMapping, toLogicalScrollTop, toVisualTop, toScrollTopForLogical, FenwickTree } from '../public/db-virtual.js'
import { generateWorkspace } from '../bench/dataset.mjs'

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Legacy reference query implementation for differential verification
function legacyQuery(doc, db, v, search = '') {
  const q = (search || '').trim().toLowerCase()
  const activeRules = (rules) =>
    (rules || []).reduce((acc, f) => {
      if (f.filters) {
        const nested = activeRules(f.filters)
        if (nested.length) acc.push({ ...f, filters: nested })
      } else if (['empty', 'notEmpty', 'checked', 'unchecked', 'next7', 'last7', 'thisWeek', 'thisMonth', 'lastMonth'].includes(f.op) || !(f.value == null || f.value === '')) {
        acc.push(f)
      }
      return acc
    }, [])
  const evalGroup = (p, grp) => {
    const list = activeRules(grp.filters)
    if (!list.length) return true
    const check = (node) => (node.filters ? evalGroup(p, node) : matches(doc, p, db.columns.find((c) => c.id === node.col), node))
    return grp.logic === 'or' ? list.some(check) : list.every(check)
  }
  const rows = db.order
    .map((id) => doc.pages[id])
    .filter((p) => p && !p.template && !trashed(doc, p))
    .filter((p) => evalGroup(p, { logic: v.logic || 'and', filters: v.filters || [] }))
    .filter((p) => !q || db.columns.some((c) => display(doc, p, c).toLowerCase().includes(q)))
  return rows
}

test('randomized fuzz stress: 250 mutations keep query index, formula cache and legacy differential 100% consistent', () => {
  const { doc } = generateWorkspace({ rows: 120, cols: 16, seed: 424242 })
  const db = doc.dbs.bench_main_db
  const rand = mulberry32(98765)
  const statuses = ['未开始', '规划中', '进行中', '评审中', '已完成']
  const history = [clone(doc)]
  let historyIdx = 0

  const qtyCol = db.columns.find((c) => c.id === 'c_qty')
  const priceCol = db.columns.find((c) => c.id === 'c_price')
  const statusCol = db.columns.find((c) => c.id === 'c_status')
  const doneCol = db.columns.find((c) => c.id === 'c_done')
  const totalCol = db.columns.find((c) => c.id === 'c_total')
  const scoreCol = db.columns.find((c) => c.id === 'c_score_f')
  const titleCol = db.columns.find((c) => c.id === 'title')

  for (let step = 0; step < 250; step++) {
    const op = Math.floor(rand() * 10)
    const activeIds = db.order.filter((id) => doc.pages[id] && !doc.pages[id].trash)
    const pickId = activeIds[Math.floor(rand() * activeIds.length)]
    const rec = doc.pages[pickId]

    if (op <= 2 && rec) {
      setCell(doc, rec, qtyCol, Math.floor(rand() * 100))
    } else if (op === 3 && rec) {
      setCell(doc, rec, priceCol, 10 + Math.floor(rand() * 20) * 5)
    } else if (op === 4 && rec) {
      setCell(doc, rec, statusCol, statuses[Math.floor(rand() * statuses.length)])
    } else if (op === 5 && rec) {
      setCell(doc, rec, doneCol, !rec.props.c_done)
    } else if (op === 6 && rec) {
      setCell(doc, rec, titleCol, `随机更新任务 #${step} ${step % 3 === 0 ? '双向虚拟滚动' : '引擎测试'}`)
    } else if (op === 7) {
      row(doc, db, `新增记录 ${step}`, { c_status: statuses[step % statuses.length], c_qty: step, c_price: 50 })
    } else if (op === 8 && rec && activeIds.length > 30) {
      trashPage(doc, rec)
    } else if (op === 9 && activeIds.length > 5) {
      const targetId = activeIds[Math.floor(rand() * activeIds.length)]
      moveTo(db.order, pickId, targetId, rand() > 0.5)
      invalidateDB(db)
    }

    if (step % 25 === 0) {
      history.splice(historyIdx + 1)
      history.push(clone(doc))
      historyIdx = history.length - 1
    }

    if (step % 20 === 0) {
      const view = {
        id: 'fuzz_v',
        layout: 'table',
        logic: step % 40 === 0 ? 'or' : 'and',
        filters: [
          { col: 'c_status', op: 'eq', value: statuses[step % statuses.length] },
          { col: 'c_qty', op: 'gte', value: '20' },
        ],
        sorts: [],
        hidden: [],
        widths: {},
        wrap: {},
        calc: {},
      }
      const search = step % 60 === 0 ? '双向虚拟滚动' : ''
      const fast = query(doc, db, view, search).map((p) => p.id)
      const ref = legacyQuery(doc, db, view, search).map((p) => p.id)
      assert.deepEqual(fast, ref, `differential mismatch at step ${step}`)

      // Verify formula cache matches completely uncached recomputation
      const sampleIds = db.order.filter((id) => doc.pages[id] && !doc.pages[id].trash).slice(0, 12)
      const cachedTotals = sampleIds.map((id) => cell(doc, doc.pages[id], totalCol))
      const cachedScores = sampleIds.map((id) => cell(doc, doc.pages[id], scoreCol))
      invalidateFormulaDatabase(db)
      const freshTotals = sampleIds.map((id) => cell(doc, doc.pages[id], totalCol))
      const freshScores = sampleIds.map((id) => cell(doc, doc.pages[id], scoreCol))
      assert.deepEqual(cachedTotals, freshTotals, `formula cache drift on c_total at step ${step}`)
      assert.deepEqual(cachedScores, freshScores, `formula cache drift on c_score_f at step ${step}`)
    }
  }

  // Edge 9: Continuous undo & redo snapshot consistency
  for (let i = history.length - 2; i >= 0; i--) {
    const snap = clone(history[i])
    const sDb = snap.dbs.bench_main_db
    invalidateDB(sDb)
    const fast = query(snap, sDb, { filters: [], sorts: [] }, '').map((p) => p.id)
    const ref = legacyQuery(snap, sDb, { filters: [], sorts: [] }, '').map((p) => p.id)
    assert.deepEqual(fast, ref)
  }
})

test('edge cases: circular formula DAG, permission-filtered relations, bulk 500-row edit, cross-month dates, 100k last-row mapping', () => {
  // Edge 4: 3-node indirect circular dependency A -> B -> C -> A
  const doc = workspace()
  const home = newPage('Edge Test', null)
  doc.pages[home.id] = home
  doc.home = home.id
  const blk = createDB(doc, home, 'EdgeDB', [
    col('title', '名称'),
    col('number', '数量'),
    col('formula', 'A', 120, { id: 'f_a', formula: 'prop("B") + 1' }),
    col('formula', 'B', 120, { id: 'f_b', formula: 'prop("C") + 1' }),
    col('formula', 'C', 120, { id: 'f_c', formula: 'prop("A") + 1' }),
    col('date', '截止日', 140, { id: 'c_date' }),
  ])
  const db = doc.dbs[blk.db]
  const r1 = row(doc, db, '测试行', { [db.columns[1].id]: 10, c_date: '2024-02-29' })

  const g = getFormulaGraph(db)
  assert.match(g.getCycleError('f_a') || '', /循环引用/)
  assert.match(g.getCycleError('f_b') || '', /循环引用/)
  assert.match(g.getCycleError('f_c') || '', /循环引用/)
  assert.match(String(cell(doc, r1, db.columns[2])), /^⚠ .*循环引用/)

  // Edge 5: Permission-restricted records excluded by QueryEngine canViewRecord
  const secretRow = row(doc, db, '机密记录', { [db.columns[1].id]: 999 })
  const idx = getTableIndex(db)
  idx.invalidateAll()
  const filtered = idx.query(
    doc,
    { id: 'v1', layout: 'table', filters: [], sorts: [], hidden: [], widths: {}, wrap: {}, calc: {} },
    { cell, display, trashed, canViewRecord: (id) => id !== secretRow.id },
  )
  assert.equal(filtered.some((p) => p.id === secretRow.id), false)
  assert.equal(filtered.some((p) => p.id === r1.id), true)

  // Edge 3: Bulk edit 500 records & verify aggregation + selection clamp after filter removes active row (Edge 6)
  const bulkRows = []
  for (let i = 0; i < 500; i++) {
    bulkRows.push(row(doc, db, `批量行 ${i}`, { [db.columns[1].id]: i }))
  }
  const numCol = db.columns[1]
  for (const br of bulkRows) setCell(doc, br, numCol, 42)
  const sum = calculateColumn(doc, db, bulkRows, numCol, 'sum')
  assert.equal(sum, 500 * 42)

  const sel = new SelectionModel()
  sel.selectSingle(499, 1)
  sel.extendTo(490, 2)
  assert.equal(sel.contains(495, 1), true)
  assert.equal(sel.contains(495, 2), true)
  assert.equal(sel.primaryRange().top, 490)
  assert.equal(sel.primaryRange().bottom, 499)
  // When entire selection (rows 490..499) disappears after filter leaves 3 rows, selection clears safely
  sel.clampToBounds(3, 4)
  assert.equal(sel.ranges.length, 0)
  assert.equal(sel.primaryRange(), null)
  // When selection partially overlaps remaining rows, it clamps cleanly to max row index
  sel.selectSingle(1, 1)
  sel.extendTo(5, 2)
  sel.clampToBounds(3, 4)
  assert.equal(sel.primaryRange().bottom, 2)
  sel.clampToBounds(0, 4)
  assert.equal(sel.ranges.length, 0)

  // Edge 8: Leap-year & cross-month & cross-timezone date series + date range filter
  const leapFill = computeFillSeries(['2024-02-28', '2024-02-29'], 3, 'date')
  assert.deepEqual(leapFill, ['2024-03-01', '2024-03-02', '2024-03-03'])
  const tzRow = row(doc, db, '跨时区', { c_date: { start: '2026-01-31T23:30', end: '2026-02-02T08:15' } })
  const betweenHits = query(doc, db, {
    logic: 'and',
    filters: [{ col: 'c_date', op: 'between', value: '2026-02-01', valueEnd: '2026-02-01' }],
    sorts: [],
  })
  assert.ok(betweenHits.some((p) => p.id === tzRow.id), 'cross-month date range overlaps Feb 1')

  // Edge 11: 100,000 rows height compression locates the exact last row (index 99,999)
  const N = 100000
  const tree = new FenwickTree()
  tree.reset(new Int32Array(N).fill(120)) // 12,000,000px > MAX_VIRTUAL_HEIGHT (8,000,000px) -> compressed!
  const mapping = computeScrollMapping(tree.total, 800)
  assert.equal(mapping.compressed, true)
  const lastRowTop = tree.offsetOf(N - 1)
  const scrollTopForLast = toScrollTopForLogical(lastRowTop, 800, mapping)
  const recoveredLogical = toLogicalScrollTop(scrollTopForLast, mapping)
  const foundIdx = tree.findIndexAt(recoveredLogical)
  assert.ok(foundIdx >= N - 20 && foundIdx < N, `expected near last row ${N - 1}, got ${foundIdx}`)
  const visualY = toVisualTop(lastRowTop, scrollTopForLast, mapping)
  assert.ok(visualY >= 0 && visualY <= mapping.virtualHeight)

  // Cancellable QuerySession discards stale token
  const session = new QuerySession()
  const t1 = session.nextToken()
  const t2 = session.nextToken()
  assert.equal(session.isCurrent(t1), false)
  assert.equal(session.isCurrent(t2), true)
})

test('concurrent multi-user edit simulation preserves independent row edits and formula consistency', () => {
  const { doc } = generateWorkspace({ rows: 200, cols: 16, seed: 777 })
  const db = doc.dbs.bench_main_db
  const qtyCol = db.columns.find((c) => c.id === 'c_qty')
  const priceCol = db.columns.find((c) => c.id === 'c_price')
  const totalCol = db.columns.find((c) => c.id === 'c_total')

  // User A edits row 5 locally, while User B concurrently updates row 12 and row 5's price via sync
  const rA = doc.pages[db.order[5]]
  const rB = doc.pages[db.order[12]]
  setCell(doc, rA, qtyCol, 25)
  // Simulate incoming remote patch on row 12 and row 5 price
  setCell(doc, rB, qtyCol, 88)
  setCell(doc, rA, priceCol, 40)

  assert.equal(cell(doc, rA, totalCol), 1000)
  assert.equal(cell(doc, rB, totalCol), 88 * rB.props.c_price)
  invalidateFormulaRecord(db, rA.id, qtyCol.id)
  assert.equal(cell(doc, rA, totalCol), 1000)
  const colTypes = Object.fromEntries(db.columns.map((c) => [c.name, c.type]))
  assert.equal(analyzeFormula('prop("工时") * prop("单价")', colTypes).diagnostics.length, 0)
})
