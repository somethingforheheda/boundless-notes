import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { generateWorkspace, SCENARIOS } from '../../bench/dataset.mjs'

// Bundle only the production Sync and state modules. Stub the browser and transport.
globalThis.window = globalThis
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null } })
globalThis.location = { pathname: '/' }
globalThis.document = { dispatchEvent() {}, querySelector: () => null }
const built = await build({
  stdin: {
    contents: `export {Sync} from './client/sync.ts'
      export {S, change} from './public/state.js'
      export {setCell, query, cell} from './public/model.js'`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: 'esm',
})
const { Sync, S, change, setCell, query, cell } = await import(
  'data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].contents).toString('base64')
)

function sample(size = 'daily') {
  const { doc } = generateWorkspace(SCENARIOS[size])
  const team = new Sync()
  Object.assign(S, { team, doc, base: structuredClone(doc), pageId: doc.home, render: () => {} })
  team.info = {
    roles: {},
    records: {},
    readOnly: {},
    areas: {},
    owners: {},
    dbRoles: {},
    rules: {},
    schemaLocked: {},
    aiBlocked: {},
  }
  const db = doc.dbs.bench_main_db,
    record = doc.pages.r_1
  const col = (id) => db.columns.find((c) => c.id === id)
  const edit = (p, c, val, delta = true) =>
    change(
      c.name,
      () => setCell(doc, p, c, val),
      { type: 'db', db: db.id, kind: 'cell', rows: [p], colId: c.id, delta },
      p,
    )
  return { doc, team, db, record, col, edit }
}

test('10k team cell changes keep separate undo steps and send only modified records', async () => {
  const { doc, team, record, col, edit } = sample('medium')
  const before = record.props.c_qty
  const requests = []
  globalThis.fetch = async (_, init) => {
    const body = JSON.parse(init.body)
    requests.push(body)
    return Response.json({
      rev: 2,
      full: false,
      versions: { pages: {}, dbs: {} },
      doc: { ...body.delta, dbs: {}, home: doc.home, name: doc.name, favorites: doc.favorites },
    })
  }
  let unrelatedReads = 0
  const other = doc.pages.r_9000
  Object.defineProperty(doc.pages, 'r_9000', {
    enumerable: true,
    get() {
      unrelatedReads++
      return other
    },
  })
  edit(record, col('c_qty'), 99)
  edit(record, col('c_qty'), 100)
  edit(doc.pages.r_2, col('title'), 'renamed')
  try {
    await team.flush()
    assert.equal(S.status, 'saved')
  } finally {
    team.ended = true
    clearTimeout(team.timer)
  }
  assert.equal(requests.length, 1)
  assert.deepEqual(Object.keys(requests[0].delta.pages), ['r_1', 'r_2'])
  assert.equal(requests[0].delta.pages.r_1.props.c_qty, 100)
  assert.equal(team.undoStack.length, 3)
  assert.equal(team.undoStack[0].a.pages.r_1.props.c_qty, before)
  assert.equal(team.undoStack[1].a.pages.r_1.props.c_qty, 99)
  assert.equal(unrelatedReads, 0, 'single cell editing must not traverse unrelated pages')
})

test('relation and schema changes still capture other records and schema', () => {
  const { db, team, record, col, edit } = sample()
  edit(record, col('c_rel'), [])
  assert.equal(team.fullCheck, true)
  change(
    'add option',
    () => {
      col('c_status').options.push({ name: 'X' })
      record.props.c_status = 'X'
    },
    { type: 'db', db: db.id, kind: 'cell', rows: [record], colId: 'c_status', delta: false },
    record,
  )
  assert.ok(team.undoStack.at(-1).b.dbs[db.id])
  clearTimeout(team.timer)
})

test('a remote edit refreshes dependent formulas and filtered rows', () => {
  const { doc, team, record, col, db } = sample()
  const target = doc.pages[record.props.c_rel[0]]
  const view = { filters: [{ col: 'c_rollup', op: 'gt', value: 5000 }] }
  const before = cell(doc, record, col('c_score_f'))
  assert.equal(query(doc, db, view).length, 0)
  const next = structuredClone(target)
  next.props.rel_score = 9999
  team.apply({
    full: false,
    rev: 3,
    versions: { pages: {}, dbs: {} },
    doc: { pages: { [next.id]: next }, dbs: {}, home: doc.home, name: doc.name, favorites: doc.favorites },
  })
  assert.ok(query(doc, db, view).includes(record))
  assert.notEqual(cell(doc, record, col('c_score_f')), before)
})
