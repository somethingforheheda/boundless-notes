import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cell,
  display,
  col,
  column,
  empty,
  stringify,
  dayKey,
  plusDays,
  activeFilters,
  trashed,
  query,
  setCell,
  row,
  newPage,
  createDB,
  workspace,
  trashPage,
  restorePage,
  setRecordParent,
  groupBy,
  groupByNested,
  calculateColumn,
  invalidateDB,
  moveTo,
} from '../public/model.js'
import { QuerySession, getTableIndex } from '../public/db-query.js'
import { queryDatabase, evaluateFilterMatch, groupRows, localDayKey } from '../public/db-query.js'

function makeFixtureDoc(count = 400) {
  const doc = workspace()
  const home = newPage('BenchHome', null, { database: true, full: true })
  const relPage = newPage('RelHome', null, { database: true, full: true })
  doc.pages[home.id] = home
  doc.pages[relPage.id] = relPage
  const relBlock = createDB(doc, relPage, 'Projects', [
    col('title', '项目'),
    col('number', '权重', 100, { id: 'rel_score' }),
  ])
  relPage.blocks = [relBlock]
  const relDb = doc.dbs[relBlock.db]
  const relIds = []
  for (let i = 0; i < 8; i++) {
    relIds.push(row(doc, relDb, '项目 ' + (i + 1), { rel_score: (i + 1) * 10 }).id)
  }

  const statuses = ['未开始', '进行中', '评审中', '已完成'].map((name) => ({ name, color: 'blue' }))
  const priorities = ['P0 紧急', 'P1 高', 'P2 中', 'P3 低'].map((name) => ({ name, color: 'orange' }))
  const tags = ['核心引擎', '前端性能', '移动端', '公式系统'].map((name) => ({ name, color: 'green' }))

  const mainBlock = createDB(doc, home, 'Main', [
    col('title', '任务名称'),
    col('status', '状态', 120, { id: 'c_status', options: statuses }),
    col('select', '优先级', 120, { id: 'c_priority', options: priorities }),
    col('multi', '标签', 160, { id: 'c_tags', options: tags }),
    col('number', '工时', 100, { id: 'c_qty' }),
    col('number', '单价', 100, { id: 'c_price' }),
    col('formula', '预算总额', 120, { id: 'c_total', formula: 'prop("工时") * prop("单价")' }),
    col('date', '截止日期', 140, { id: 'c_due' }),
    col('check', '完成', 80, { id: 'c_done' }),
    col('relation', '所属项目', 140, { id: 'c_rel', target: relDb.id }),
    col('rollup', '项目权重汇总', 120, { id: 'c_rollup', rel: 'c_rel', prop: 'rel_score', aggregation: 'sum' }),
    col('text', '详细说明', 200, { id: 'c_note' }),
    col('formula', '综合评分', 120, { id: 'c_score_f', formula: 'round(prop("预算总额") / 100 + prop("项目权重汇总"), 2)' }),
  ])
  home.blocks = [mainBlock]
  doc.home = home.id
  const db = doc.dbs[mainBlock.db]
  db.subitems = true
  const created = []
  for (let i = 0; i < count; i++) {
    const emptyRow = i % 19 === 0
    const m = String((i % 12) + 1).padStart(2, '0')
    const d = String((i % 26) + 1).padStart(2, '0')
    const due = i % 5 === 0 ? { start: `2025-${m}-${d}`, end: `2025-${m}-${String(Math.min(28, (i % 26) + 3)).padStart(2, '0')}` } : `2025-${m}-${d}`
    const r = row(doc, db, `任务 ${i + 1} ${i % 4 === 0 ? '双向虚拟滚动' : '公式计算'}`, emptyRow ? { c_status: '' } : {
      c_status: statuses[i % statuses.length].name,
      c_priority: priorities[i % priorities.length].name,
      c_tags: [tags[i % tags.length].name, tags[(i + 1) % tags.length].name],
      c_qty: (i % 40) + 1,
      c_price: 50 + (i % 10) * 25,
      c_due: due,
      c_done: i % 3 === 0,
      c_rel: [relIds[i % relIds.length]],
      c_note: i % 6 === 0 ? '' : `说明文本 #${i + 1} 虚拟滚动`,
    })
    created.push(r)
    if (i > 0 && i % 10 === 1) setRecordParent(doc, r, created[i - 1])
  }
  return { doc, db, view: mainBlock.views[0] }
}

// Legacy reference implementation (exact logic from baseline 942c6f1) for differential testing
const legacyCollator = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' })
const legacyRelDay = (k) => (k === 'today' ? dayKey() : k === 'tomorrow' ? plusDays(1) : k === 'yesterday' ? plusDays(-1) : k)

function legacyMatches(doc, p, c, f) {
  if (!c) return true
  const raw = cell(doc, p, c)
  const arr = Array.isArray(raw)
  let a = typeof raw === 'object' && raw?.start ? raw.start : stringify(raw).toLowerCase()
  let b = stringify(f.value).toLowerCase()
  const date = ['date', 'created', 'updated'].includes(c.type)
  if (date) {
    if (a) a = c.type === 'date' ? a.slice(0, 10) : dayKey(new Date(a))
    b = legacyRelDay(b)
  }
  if (f.op === 'empty') return empty(raw)
  if (f.op === 'notEmpty') return !empty(raw)
  if (f.op === 'checked') return !!raw
  if (f.op === 'unchecked') return !raw
  if (f.op === 'next7') return a >= dayKey() && a <= plusDays(7)
  if (f.op === 'last7') return a <= dayKey() && a >= plusDays(-7)
  if (f.op === 'thisMonth') return a.slice(0, 7) === dayKey().slice(0, 7)
  if (f.op === 'lastMonth') {
    const d = new Date()
    return a.slice(0, 7) === dayKey(new Date(d.getFullYear(), d.getMonth() - 1, 1)).slice(0, 7)
  }
  if (f.op === 'thisWeek') {
    const day = new Date().getDay() || 7
    return a >= plusDays(1 - day) && a <= plusDays(7 - day)
  }
  if (empty(b)) return true
  if (!empty(raw) && (c.type === 'number' || typeof raw === 'number')) {
    a = Number(raw)
    b = Number(b)
  }
  const eq = arr ? raw.some((x) => stringify(x).toLowerCase() === b) : a === b
  switch (f.op) {
    case 'eq': return eq
    case 'neq': return !eq
    case 'contains': return arr && c.type !== 'file' ? eq : String(a).includes(b)
    case 'excludes': return arr && c.type !== 'file' ? !eq : !String(a).includes(b)
    case 'starts': return String(a).startsWith(b)
    case 'ends': return String(a).endsWith(b)
    case 'gt': return !empty(raw) && a > b
    case 'gte': return !empty(raw) && a >= b
    case 'lt': return !empty(raw) && a < b
    case 'lte': return !empty(raw) && a <= b
    default: return true
  }
}

function legacyFilterRow(doc, db, p, group) {
  return (
    !group.filters.length ||
    group.filters[group.logic === 'or' ? 'some' : 'every']((rule) =>
      rule.filters ? legacyFilterRow(doc, db, p, rule) : legacyMatches(doc, p, column(db, rule.col), rule),
    )
  )
}

function legacyQuery(doc, db, v, search = '') {
  const q = search.trim().toLowerCase()
  const conditions = { logic: v.logic, filters: activeFilters(v.filters) }
  const out = db.order
    .map((id) => doc.pages[id])
    .filter(
      (p) =>
        p &&
        !p.trash &&
        !p.template &&
        (p.parent === db.page || !trashed(doc, p)) &&
        (v.subitems === 'parents' ? p.parent === db.page : v.subitems === 'children' ? p.parent !== db.page : true),
    )
    .filter((p) => legacyFilterRow(doc, db, p, conditions))
    .filter((p) => !q || db.columns.some((c) => display(doc, p, c).toLowerCase().includes(q)))
  if (v.sorts.length) {
    out.sort((a, b) => {
      for (const s of v.sorts) {
        const c = column(db, s.col)
        if (!c) continue
        let x = cell(doc, a, c),
          y = cell(doc, b, c)
        if (empty(x) || empty(y)) {
          if (empty(x) !== empty(y)) return empty(x) ? 1 : -1
          continue
        }
        if (['select', 'status'].includes(c.type)) {
          x = c.options.findIndex((o) => o.name === x)
          y = c.options.findIndex((o) => o.name === y)
        }
        if (c.type === 'relation') {
          x = display(doc, a, c)
          y = display(doc, b, c)
        }
        const result = typeof x === 'number' || typeof x === 'boolean' ? Number(x) - Number(y) : legacyCollator.compare(stringify(x), stringify(y))
        if (result) return s.desc ? -result : result
      }
      return 0
    })
  }
  return out
}

test('differential test: new query engine matches legacy engine across complex nested filters, sorts, search and subitems', () => {
  const { doc, db, view: baseView } = makeFixtureDoc(420)

  const cases = [
    { filters: [], sorts: [], search: '' },
    { filters: [{ col: 'c_status', op: 'eq', value: '进行中' }], sorts: [{ col: 'c_qty', desc: true }], search: '' },
    {
      logic: 'and',
      filters: [
        { col: 'c_status', op: 'eq', value: '进行中' },
        {
          logic: 'or',
          filters: [
            { col: 'c_priority', op: 'eq', value: 'P0 紧急' },
            { col: 'c_qty', op: 'gte', value: '25' },
          ],
        },
      ],
      sorts: [
        { col: 'c_priority', desc: false },
        { col: 'c_total', desc: true },
        { col: 'title', desc: false },
      ],
      search: '',
    },
    {
      logic: 'or',
      filters: [
        { col: 'c_tags', op: 'contains', value: '核心引擎' },
        { col: 'c_done', op: 'checked' },
      ],
      sorts: [{ col: 'c_due', desc: false }],
      search: '虚拟滚动',
    },
    {
      filters: [{ col: 'c_status', op: 'empty' }],
      sorts: [{ col: 'c_rel', desc: false }],
      search: '',
    },
    {
      filters: [{ col: 'c_note', op: 'notEmpty' }],
      sorts: [{ col: 'c_rollup', desc: true }],
      search: '任务',
      subitems: 'parents',
    },
    {
      filters: [],
      sorts: [{ col: 'c_status', desc: false }],
      search: '',
      subitems: 'children',
    },
    {
      filters: [{ col: 'c_tags', op: 'excludes', value: '移动端' }],
      sorts: [{ col: 'c_score_f', desc: true }],
      search: '公式',
    },
  ]

  for (const [idx, c] of cases.entries()) {
    const view = { ...baseView, ...c }
    const expected = legacyQuery(doc, db, view, c.search).map((p) => p.id)
    const actual = query(doc, db, view, c.search).map((p) => p.id)
    assert.deepEqual(actual, expected, `differential case #${idx} diverged`)
  }
})

test('incremental index updates stay consistent after cell edits, row creation, trashing and restore', () => {
  const { doc, db, view: baseView } = makeFixtureDoc(320)
  const view = {
    ...baseView,
    filters: [{ col: 'c_status', op: 'eq', value: '进行中' }],
    sorts: [{ col: 'c_qty', desc: true }],
  }

  // Prime field & search indexes
  const before = query(doc, db, view)
  const searchBefore = query(doc, db, { ...view, filters: [] }, '独一无二关键词')
  assert.equal(searchBefore.length, 0)

  // Mutate single record via setCell
  const target = doc.pages[db.order[0]]
  setCell(doc, target, column(db, 'c_status'), '进行中')
  setCell(doc, target, column(db, 'c_qty'), 9999)
  setCell(doc, target, column(db, 'title'), '独一无二关键词-更新后')

  const afterEdit = query(doc, db, view)
  assert.equal(afterEdit[0].id, target.id)
  assert.deepEqual(
    afterEdit.map((p) => p.id),
    legacyQuery(doc, db, view).map((p) => p.id),
  )
  const searchAfter = query(doc, db, { ...view, filters: [] }, '独一无二关键词')
  assert.deepEqual(searchAfter.map((p) => p.id), [target.id])

  // Insert a new row
  const created = row(doc, db, '新增独一无二关键词记录', { c_status: '进行中', c_qty: 10000 })
  const afterInsert = query(doc, db, view)
  assert.equal(afterInsert[0].id, created.id)
  assert.equal(query(doc, db, { ...view, filters: [] }, '独一无二关键词').length, 2)

  // Trash & restore consistency
  trashPage(doc, created)
  assert.equal(query(doc, db, view)[0].id, target.id)
  restorePage(doc, created)
  assert.equal(query(doc, db, view)[0].id, created.id)

  // Explicit full invalidation still matches
  invalidateDB(db)
  assert.deepEqual(
    query(doc, db, view).map((p) => p.id),
    legacyQuery(doc, db, view).map((p) => p.id),
  )
  assert.ok(before.length >= 0)
})

test('custom sort order, nested grouping, date range between, cached aggregation and cancellable QuerySession', () => {
  const { doc, db, view: baseView } = makeFixtureDoc(300)

  // Custom sort order reverses default status order
  const customOrder = ['已完成', '进行中', '未开始']
  const sorted = query(doc, db, { ...baseView, sorts: [{ col: 'c_status', customOrder }] })
  const firstDone = sorted.findIndex((p) => p.props.c_status === '已完成')
  const firstProg = sorted.findIndex((p) => p.props.c_status === '进行中')
  assert.ok(firstDone >= 0 && firstProg > firstDone)

  // Nested grouping (primary: status, subGroup: priority)
  const nested = groupByNested(doc, sorted, column(db, 'c_status'), column(db, 'c_priority'), false)
  assert.ok(nested.length > 0)
  assert.ok(nested.every((g) => Array.isArray(g.subGroups) && g.subGroups.length > 0))
  assert.equal(
    nested.reduce((acc, g) => acc + g.rows.length, 0),
    groupBy(doc, sorted, column(db, 'c_status'), false).reduce((acc, [, r]) => acc + r.length, 0),
  )

  // Date range 'between' filter
  const betweenView = {
    ...baseView,
    filters: [{ col: 'c_due', op: 'between', value: '2025-03-01', valueEnd: '2025-06-30' }],
  }
  const betweenRows = query(doc, db, betweenView)
  assert.ok(betweenRows.length > 0)
  for (const r of betweenRows) {
    const raw = r.props.c_due
    const start = typeof raw === 'object' ? raw.start : raw
    const end = typeof raw === 'object' && raw.end ? raw.end : start
    assert.ok(end >= '2025-03-01' && start <= '2025-06-30')
  }

  // Cached column aggregation
  const sumA = calculateColumn(doc, db, sorted, column(db, 'c_qty'), 'sum')
  const sumB = calculateColumn(doc, db, sorted, column(db, 'c_qty'), 'sum')
  assert.equal(sumA, sumB)
  assert.ok(typeof sumA === 'number' && sumA > 0)

  // QuerySession cancels stale tokens cleanly
  const session = new QuerySession()
  const t1 = session.nextToken()
  const t2 = session.nextToken()
  assert.equal(session.isCurrent(t1), false)
  assert.equal(session.isCurrent(t2), true)
  const res = session.runSync(doc, db, baseView, { cell, display, trashed }, '虚拟滚动')
  assert.equal(res.stale, false)
  assert.ok(res.rows.length > 0)
  assert.ok(getTableIndex(db).version > 0)
})

test('linked rollups refresh downstream formulas, queries, summaries, trash and restore across tables', () => {
  const doc = workspace(), page = newPage('linked')
  doc.pages[page.id] = page
  const table = (...cols) => doc.dbs[createDB(doc,page,'db',[col('title'), ...cols]).db]
  const n = col('number','N'), source = table(n)
  const item = row(doc,source,'item',{[n.id]:10})
  function linked(target,prop,origin) {
    const rel = col('relation','来源',100,{target:target.id})
    const sum = col('rollup','合计',100,{rel:rel.id,prop:prop.id,aggregation:'sum'})
    const plus = col('formula','加一',100,{formula:'prop("合计")+1'})
    const db = table(rel,sum,plus)
    return {db, sum, plus, record:row(doc,db,'o',{[rel.id]:[origin.id]})}
  }
  const {db,sum,plus,record} = linked(source,n,item)
  const downstream = linked(db,plus,record)
  const view = {filters:[{col:sum.id,op:'gt',value:'15'}]}
  const read = () => [cell(doc,record,sum),cell(doc,record,plus),query(doc,db,view).length,
    calculateColumn(doc,db,[record],sum,'sum'),cell(doc,downstream.record,downstream.sum)]
  assert.deepEqual(read(),[10,11,0,10,11])
  setCell(doc,item,n,25)
  assert.deepEqual(read(),[25,26,1,25,26])
  trashPage(doc,item)
  assert.deepEqual(read(),[0,1,0,0,1])
  restorePage(doc,item)
  assert.deepEqual(read(),[25,26,1,25,26])
  sum.aggregation = 'count'
  assert.equal(cell(doc,record,sum),1)
  assert.equal(cell(doc,record,plus),2)
})

test('middle-only board reorders survive warm queries and stable sorts', () => {
  const doc = workspace(), page = newPage('board')
  doc.pages[page.id] = page
  const status = col('status')
  const db = doc.dbs[createDB(doc,page,'Board',[col('title'),status]).db]
  const rows = Array.from({length:10},(_,i)=>row(doc,db,String(i)))
  const view = {sorts:[{col:status.id}]}
  const order = () => query(doc,db,view).map(p=>p.title).join('')
  assert.equal(order(),'0123456789')
  setCell(doc,rows[1],status,'未开始')
  moveTo(db.order,rows[1].id,rows[3].id,true)
  assert.equal(order(),'0231456789')
  moveTo(db.order,rows[1].id,rows[2].id)
  assert.equal(order(),'0123456789')
})

test('direct title edits invalidate empty and prefix searches even within the same millisecond', () => {
  const doc = workspace(), page = newPage('search')
  doc.pages[page.id] = page
  const db = doc.dbs[createDB(doc,page,'Search',[col('title')]).db]
  const p = row(doc,db,'old')
  const hits = q => query(doc,db,{},q).length
  assert.equal(hits('新'),0)
  p.title = '新标题'
  assert.equal(hits('新标'),1)
  assert.equal(hits('新'),1)
  p.title = 'other'
  assert.equal(hits('新标'),0)
})

test('search respects boolean formulas, Unicode case, ID suffixes and displayed compound values', () => {
  const doc = workspace(), page = newPage('search')
  doc.pages[page.id] = page
  const f = col('formula','test',120,{formula:'2 > 1'})
  const tags = col('multi'), date = col('date')
  const db = doc.dbs[createDB(doc,page,'Search',[col('title'),f,tags,date,col('id','ID',100,{prefix:'PROJ'})]).db]
  const p = row(doc,db,'ΔΟΚΙΜΗ',{[tags.id]:['甲','乙'], [date.id]:{start:'2026-01-10',end:'2026-01-11'}})
  for(const q of ['true','δοκι','j-1','甲, 乙','10 → 2026']){
    assert.equal(query(doc,db,{},q)[0]?.id,p.id,q)
  }
  f.formula = '1 == 2'
  assert.equal(query(doc,db,{},'false').length,1)
})

test('Iter 2 (Wave 9): person sort uses display names, date-range filters check span overlap, created groups use local day & debounce clears prior timer', async () => {
  const names: Record<string, string> = { z_id: 'Alice', a_id: 'Zack' }
  const db: any = {
    id: 'db_iter2',
    page: 'p0',
    title: 'Iter2',
    order: ['r1', 'r2'],
    columns: [
      { id: 'title', type: 'title', name: 'Title' },
      { id: 'owner', type: 'person', name: 'Owner' },
      { id: 'due', type: 'date', name: 'Due' },
      { id: 'created', type: 'created', name: 'Created' },
    ],
  }
  const lateNightUtc = Date.UTC(2026, 11, 24, 17, 0, 0)
  const doc: any = {
    dbs: { db_iter2: db },
    pages: {
      r1: { id: 'r1', parent: 'p0', db: 'db_iter2', title: 'SpanTask', created: lateNightUtc, updated: lateNightUtc, props: { owner: ['z_id'], due: { start: '2026-12-01', end: '2026-12-31' } } },
      r2: { id: 'r2', parent: 'p0', db: 'db_iter2', title: 'SingleTask', created: Date.UTC(2026, 11, 25, 1, 0, 0), updated: 0, props: { owner: ['a_id'], due: '2026-12-25' } },
    },
  }
  const evaluator: any = {
    cell: (_d: any, p: any, c: any) => c.type === 'title' ? p.title : c.type === 'created' ? new Date(p.created).toISOString() : p.props[c.id],
    display: (_d: any, p: any, c: any) => c.type === 'person' ? (p.props[c.id] || []).map((id: string) => names[id] || id).join(', ') : String(p.props[c.id] || ''),
  }

  // 1. Sort by person sorts by display name (Alice before Zack), not hex ID (a_id before z_id)
  const sorted = queryDatabase(doc, db, { id: 'v1', sorts: [{ col: 'owner', desc: false }] }, evaluator)
  assert.deepEqual(sorted.map((r: any) => names[r.props.owner[0]]), ['Alice', 'Zack'])

  // 2. Date-range span 2026-12-01..2026-12-31 matches eq 2026-12-25 in both queryDatabase and evaluateFilterMatch
  const matched = queryDatabase(doc, db, { id: 'v2', filters: [{ col: 'due', op: 'eq', value: '2026-12-25' }] }, evaluator)
  assert.deepEqual(matched.map((r: any) => r.id), ['r1', 'r2'])
  assert.equal(evaluateFilterMatch({ start: '2026-12-01', end: '2026-12-31' }, db.columns[2], { col: 'due', op: 'eq', value: '2026-12-25' }), true)
  assert.equal(evaluateFilterMatch({ start: '2026-12-01', end: '2026-12-31' }, db.columns[2], { col: 'due', op: 'neq', value: '2026-12-25' }), false)
  assert.equal(evaluateFilterMatch({ start: '2026-12-01', end: '2026-12-31' }, db.columns[2], { col: 'due', op: 'eq', value: '2027-01-01' }), false)

  // 3. Grouping by created uses localDayKey, matching filter timezone semantics
  const groups = groupRows(doc, [doc.pages.r1], db.columns[3], evaluator)
  assert.equal(groups[0][0], localDayKey(new Date(lateNightUtc)))

  // 4. QuerySession.runDebounced cancels previous timers cleanly on rapid calls & cancel()
  const session = new QuerySession()
  let ran = 0
  session.runDebounced(30, () => { ran++ })
  session.runDebounced(30, () => { ran++ })
  session.cancel()
  await new Promise((r) => setTimeout(r, 50))
  assert.equal(ran, 0)
})

test('inverted column index & filtered prefix search match legacy engine across 600+ rows and incremental edits', () => {
  const { doc, db, view: baseView } = makeFixtureDoc(640)
  const cases = [
    { name: 'status eq AND priority eq', v: { ...baseView, logic: 'and', filters: [{ col: 'c_status', op: 'eq', value: '进行中' }, { col: 'c_priority', op: 'eq', value: 'P1 高' }] } },
    { name: 'status eq AND qty gte (hybrid indexed+residual)', v: { ...baseView, logic: 'and', filters: [{ col: 'c_status', op: 'eq', value: '进行中' }, { col: 'c_qty', op: 'gte', value: '20' }] } },
    { name: 'status OR multi-choice', v: { ...baseView, logic: 'or', filters: [{ col: 'c_status', op: 'eq', value: '进行中' }, { col: 'c_status', op: 'eq', value: '已完成' }] } },
    { name: 'nested OR quick filter + check', v: { ...baseView, logic: 'and', filters: [{ logic: 'or', filters: [{ col: 'c_status', op: 'eq', value: '进行中' }, { col: 'c_status', op: 'eq', value: '评审中' }] }, { col: 'c_done', op: 'checked', value: '' }] } },
    { name: 'multi contains + empty status', v: { ...baseView, logic: 'and', filters: [{ col: 'c_tags', op: 'contains', value: '核心引擎' }, { col: 'c_done', op: 'unchecked', value: '' }] } },
    { name: 'empty status indexed', v: { ...baseView, logic: 'and', filters: [{ col: 'c_status', op: 'empty', value: '' }] } },
    { name: 'relation contains indexed', v: { ...baseView, logic: 'and', filters: [{ col: 'c_rel', op: 'contains', value: doc.pages[db.order[1]].props.c_rel[0] }] } },
  ]
  for (const tc of cases) {
    const fast = query(doc, db, tc.v, '', { bypassCache: true })
    const leg = legacyQuery(doc, db, tc.v, '')
    assert.deepEqual(fast.map((r) => r.id), leg.map((r) => r.id), `Indexed filter mismatch on ${tc.name}`)
  }

  // Filtered prefix-narrowing search matches legacy across sequential typing
  const filteredV = cases[1].v
  const s1 = query(doc, db, filteredV, '双向')
  const s2 = query(doc, db, filteredV, '双向虚拟滚动')
  assert.deepEqual(s1.map((r) => r.id), legacyQuery(doc, db, filteredV, '双向').map((r) => r.id))
  assert.deepEqual(s2.map((r) => r.id), legacyQuery(doc, db, filteredV, '双向虚拟滚动').map((r) => r.id))

  // Incremental setCell updates inverted index accurately
  const targetRec = doc.pages[db.order[1]]
  setCell(doc, targetRec, column(db, 'c_status'), '已完成')
  const afterEdit = query(doc, db, cases[0].v, '', { bypassCache: true })
  assert.deepEqual(afterEdit.map((r) => r.id), legacyQuery(doc, db, cases[0].v, '').map((r) => r.id))
  assert.ok(!afterEdit.some((r) => r.id === targetRec.id))
})
