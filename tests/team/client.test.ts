import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { exampleWorkspace } from '../../public/seed.js'
import { validateDoc, types, layouts } from '../../public/model.js'
import { icon, iconNames } from '../../public/icons.js'

const bundled = await build({ entryPoints: ['client/changes.ts'], bundle: true, format: 'esm', write: false })
const { softUndo, privateCopy, textDifference, describePageScope } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].contents).toString('base64')
)

test('a restored backup is a private independent copy with new IDs', () => {
  const original = exampleWorkspace(),
    snap = JSON.stringify(original)
  let n = 0
  const copied = privateCopy(original, () => 'new' + ++n)
  assert.equal(JSON.stringify(original), snap)
  validateDoc({ ...original, ...copied })
  assert.equal(Object.keys(copied.pages).length, Object.keys(original.pages).length)
  for (const p of Object.values<any>(copied.pages)) {
    assert.ok(!original.pages[p.id])
    if (p.parent) assert.ok(copied.pages[p.parent])
    if (p.db) assert.ok(copied.dbs[p.db])
    for (const b of p.blocks) {
      if (b.page) assert.ok(copied.pages[b.page])
      if (b.db) assert.ok(copied.dbs[b.db])
    }
  }
  for (const db of Object.values<any>(copied.dbs)) {
    assert.ok(!original.dbs[db.id] && copied.pages[db.page])
    for (const id of db.order) assert.equal(copied.pages[id].db, db.id)
  }
})
test('undo a saved insertion keeps record identities and sequence numbers for redo', () => {
  const before: any = { pages: {}, dbs: { d: { seq: 8, order: [] } } }
  const after: any = { pages: { p: { id: 'p', db: 'd' } }, dbs: { d: { seq: 9, order: ['p'] } } }
  softUndo(after, before, { pages: { p: null } }, () => true)
  assert.ok(before.pages.p.trash > 0)
  assert.deepEqual(before.dbs.d, after.dbs.d)
  assert.equal(after.pages.p.trash, undefined)
})
test('undo before persistence removes only the local creation', () => {
  const before = { pages: {}, dbs: {} }
  const after = { pages: { p: { id: 'p' } }, dbs: {} }
  softUndo(after, before, { pages: { p: null } }, () => false)
  assert.deepEqual(before, { pages: {}, dbs: {} })
})
test('diff preview preserves both texts including CJK and Unicode emoji', () => {
  for (const [a, b] of [
    ['', '新增'],
    ['蓝鸟计划完成', '白鹭计划完成了'],
    ['🦉☕咖啡', '🦉🌱咖啡馆'],
    ['不变', '不变'],
    ['x'.repeat(4500), 'y'.repeat(9000)],
  ]) {
    const parts = textDifference(a, b)
    assert.equal(
      parts
        .filter((p) => p.style !== 'ins')
        .map((p) => p.text)
        .join(''),
      a,
    )
    assert.equal(
      parts
        .filter((p) => p.style !== 'del')
        .map((p) => p.text)
        .join(''),
      b,
    )
  }
})
test('import remaps links in simple tables and detaches identity and agent bindings', () => {
  let id = 0
  const mention =
    '<span data-person="u1" contenteditable="false">@甲</span> <span data-bl-private="0">无权限的页面</span>'
  const source = {
    pages: {
      a: {
        id: 'a',
        blocks: [
          { type: 'callout', html: mention, agentId: 'agent-1' },
          { type: 'table', cells: [['<a href="#/b">目标</a>', mention]] },
        ],
      },
      b: { id: 'b', blocks: [] },
    },
    dbs: {},
  }
  const copy = privateCopy(source, () => String(++id))
  assert.equal(copy.pages['1'].blocks[1].cells[0][0], '<a href="#/2">目标</a>')
  assert.doesNotMatch(JSON.stringify(copy), /agent-1|data-person|data-bl-private|contenteditable/)
  assert.match(JSON.stringify(copy), /@甲/)
})
test('math is a separate on-demand native MathML renderer', async () => {
  const result = await build({ entryPoints: ['client/math.ts'], bundle: true, format: 'esm', write: false })
  const { renderFormula } = await import(
    'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64')
  )
  const html = renderFormula(String.raw`\sqrt{2}+\frac{1}{3}`)
  assert.match(html, /<math /)
  assert.match(html, /<msqrt>/)
  assert.match(html, /<mfrac>/)
  assert.throws(() => renderFormula('x'.repeat(2049)))
  assert.throws(() => renderFormula('x^{'))
  let blocked = ''
  try {
    blocked = renderFormula(String.raw`\href{https://demo.example}{test}`)
  } catch {}
  assert.doesNotMatch(blocked, /<a |href=|<img /)
})
const previewBundle = await build({
  entryPoints: ['client/draft-model.ts'],
  bundle: true,
  format: 'esm',
  write: false,
})
const { previewModel } = await import(
  'data:text/javascript;base64,' + Buffer.from(previewBundle.outputFiles[0].contents).toString('base64')
)

test('inline list preview uses the real first view ID and updates it in place', () => {
  const doc = { pages: {}, dbs: {} }
  const view = { id: 'first', layout: 'list', name: '列表' }
  const creation = { tool: 'create_database', target: 'page', database: 'd', arguments: { title: '问题' }, view }
  const preview = previewModel(doc, 'd', [creation])
  assert.equal(preview.active.layout, 'list')
  const update = { tool: 'update_view', database: 'd', arguments: { view_id: 'first' }, view: { ...view, name: '待处理' } }
  const next = previewModel(doc, 'd', [creation, update])
  assert.equal(next.views.length, 1)
  assert.equal(next.active.name, '待处理')
})

test('draft uses database filters, order, hidden columns and status defaults without mutating the document', () => {
  const doc = { pages: {}, dbs: {} }
  const ops: any[] = [
    {
      tool: 'create_database',
      target: 'page',
      database: 'd',
      arguments: { title: '项目' },
      columns: [
        { id: 'title', name: '名称', type: 'title' },
        { id: 'score', name: '分值', type: 'number' },
        {
          id: 'progress',
          name: '进度',
          type: 'status',
          options: [
            { name: '待办', color: 'blue' },
            { name: '完成', color: 'green' },
          ],
        },
      ],
    },
    {
      tool: 'create_view',
      database: 'd',
      arguments: { name: '优先级' },
      view: {
        id: 'v',
        name: '优先级',
        layout: 'board',
        group: 'progress',
        hidden: ['score'],
        sorts: [{ col: 'score', desc: true }],
        filters: [{ col: 'score', op: 'gt', value: '3' }],
      },
    },
    ...[2, 8, 12].map((n) => ({
      tool: 'create_record',
      target: 'r' + n,
      database: 'd',
      arguments: { title: '第' + n + '项', properties: { 分值: n } },
    })),
  ]
  const before = JSON.stringify({ doc, ops })
  const initial = previewModel(doc, 'd', ops)
  assert.equal(initial.rows[0].fields.progress, '待办')
  assert.deepEqual(
    initial.rows.map((x) => x.key),
    ['r2', 'r8', 'r12'],
  )
  const board = previewModel(doc, 'd', ops, 1)
  assert.equal(board.group.name, '进度')
  assert.deepEqual(
    board.columns.map((x) => x.id),
    ['title', 'progress'],
  )
  assert.deepEqual(
    board.rows.map((x) => x.key),
    ['r12', 'r8'],
  )
  assert.equal(JSON.stringify({ doc, ops }), before)
})
test('editing a row in a draft preserves existing values and references, even for multiple partial updates', () => {
  const doc = {
    dbs: {
      d: {
        id: 'd',
        page: 'host',
        title: '任务',
        columns: [
          { id: 'title', name: '标题', type: 'title' },
          { id: 'memo', name: '说明', type: 'text' },
          { id: 'done', name: '完成', type: 'check' },
        ],
        order: ['p', 'q'],
      },
    },
    pages: {
      host: {
        id: 'host',
        blocks: [{ type: 'database', db: 'd', views: [{ id: 'v', layout: 'list', name: '全表' }] }],
      },
      p: { id: 'p', db: 'd', parent: 'host', title: '第一行', props: { memo: '旧值' } },
      q: { id: 'q', db: 'd', parent: 'host', title: '第二行', props: { memo: '保留' } },
    },
  }
  const ops: any[] = [
    { tool: 'update_record', arguments: { page_id: 'p', properties: { memo: '新值' } } },
    { tool: 'update_record', arguments: { page_id: 'p', properties: { 完成: true } } },
  ]
  const original = JSON.stringify(doc)
  let model = previewModel(doc, 'd', ops)
  assert.equal(model.rows.length, 1)
  assert.equal(model.rows[0].fields.title, '第一行')
  assert.equal(model.rows[0].fields.memo, '新值')
  assert.equal(model.rows[0].raw.done, true)
  ops.push({ tool: 'update_view', arguments: { view_id: 'v', name: '列表' } })
  model = previewModel(doc, 'd', ops, 1)
  assert.equal(model.active.layout, 'list')
  assert.equal(model.rows.length, 2)
  assert.equal(model.rows[1].fields.memo, '保留')
  assert.equal(JSON.stringify(doc), original)
})
test('the historical preview accepts former plans with only page and record ids', () => {
  const model = previewModel(
    { dbs: {}, pages: {} },
    'd',
    [{ tool: 'create_record', record: 'new', arguments: { database_id: 'd', title: '草稿' } }],
    9,
  )
  assert.equal(model.rows[0].fields.title, '草稿')
  assert.equal(model.idx, 0)
  assert.equal(model.changes, 1)
})
const panelBundle = await build({
  entryPoints: ['client/panels.ts'],
  bundle: true,
  format: 'esm',
  write: false,
})
const { paneLive, changePane, exitPane } = await import(
  'data:text/javascript;base64,' + Buffer.from(panelBundle.outputFiles[0].contents).toString('base64')
)

test('resizing long chat history preserves the first visible message without scanning every row', (t) => {
  const old = globalThis.document
  ;(globalThis as any).document = { hidden: true }
  t.after(() => {
    if (old === undefined) delete globalThis.document
    else globalThis.document = old
  })
  let height = 80,
    reads = 0
  const feed = {
    isConnected: true,
    clientHeight: 600,
    scrollTop: 130 * height + 31,
    get scrollHeight() {
      return this.children.length * height
    },
    getBoundingClientRect: () => ({ top: 50 }),
    children: [],
  }
  feed.children = Array.from({ length: 5000 }, (_, i) => ({
    parentElement: feed,
    getBoundingClientRect() {
      reads++
      const top = 50 + i * height - feed.scrollTop
      return { top, bottom: top + height }
    },
  }))
  const pane = { isConnected: true, classList: { contains: () => false }, querySelector: () => feed }
  changePane(pane, () => {
    height = 155
  })
  assert.equal(feed.scrollTop, 130 * 155 + 31)
  assert.ok(reads < 20)
  feed.scrollTop = feed.scrollHeight - feed.clientHeight - 5
  changePane(pane, () => {
    height = 80
  })
  assert.ok(feed.scrollTop >= feed.scrollHeight - feed.clientHeight)
})

test('a closing chat cannot accept responses even while the exit element is still connected', (t) => {
  const old = globalThis.matchMedia
  ;(globalThis as any).matchMedia = () => ({ matches: false })
  t.after(() => {
    if (old === undefined) delete globalThis.matchMedia
    else globalThis.matchMedia = old
  })
  let active = true,
    closing = 0
  const pane = {
    isConnected: true,
    classList: { contains: () => false },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 414, height: 720 }),
    hasAttribute: (name) => name === 'data-pane' && active,
    removeAttribute: (name) => {
      if (name === 'data-pane') active = false
    },
    dispatchEvent(event) {
      assert.equal(event.type, 'bl:closing')
      assert.equal(this.isConnected, true)
      assert.equal(paneLive(this), false)
      closing++
    },
    remove() {
      this.isConnected = false
    },
  }
  assert.equal(paneLive(pane), true)
  exitPane(pane, true)
  assert.equal(closing, 1)
  assert.equal(pane.isConnected, false)
})
const contextBundle = await build({
  entryPoints: ['client/page-context.ts'],
  bundle: true,
  format: 'esm',
  write: false,
})
const { layoutModel, pageIntent, scopeFor, agentTurn, routineTime } = await import(
  'data:text/javascript;base64,' + Buffer.from(contextBundle.outputFiles[0].contents).toString('base64')
)
const { paneLimits } = await import(
  'data:text/javascript;base64,' + Buffer.from(panelBundle.outputFiles[0].contents).toString('base64')
)
test('current-page hints recognize short references without silently expanding the scope', () => {
  for (const prompt of [
    '整个页面啊',
    '直接设计修改就行',
    '总结一下左边的整个页面',
    '美化这个页面',
    '替我优化当前页',
    'summarize this page',
    '左边的页面',
  ])
    assert.equal(pageIntent(prompt).suggest, true, prompt)
  for (const prompt of [
    '你好',
    '请新建一个笔记页面',
    '不要读取当前页面',
    '只写一首诗',
    '帮我查找另一个页面',
    'Create a new page',
  ])
    assert.equal(pageIntent(prompt).suggest, false, prompt)
  assert.equal(pageIntent('把整个页面重新排版').layout, true)
  assert.equal(pageIntent('怎么美化整个页面').edit, false)
  assert.equal(pageIntent('把这些标题和正文重写一下').layout, false)
})
test('previewing a redesign does not mutate text or touch a linked database', () => {
  const page = {
    id: 'p',
    title: '项目',
    blocks: [
      { id: 'a', type: 'text', html: '<strong>标题</strong>' },
      { id: 'b', type: 'link', page: 'child' },
      { id: 'c', type: 'database', db: 'table', views: [{ name: '全部' }] },
    ],
  }
  const before = structuredClone(page)
  const design = layoutModel(page, [
    {
      tool: 'format_page',
      arguments: {
        page_id: 'p',
        font: 'serif',
        full: true,
        blocks: [{ block_id: 'a', type: 'h2', color: 'blue', background: true }],
        columns: [{ left: ['a'], right: ['b'] }],
      },
    },
    { tool: 'format_page', arguments: { page_id: 'other', small: true } },
  ])
  assert.deepEqual(before, page)
  assert.equal(design.blocks[0].html, before.blocks[0].html)
  assert.equal(design.blocks[0].type, 'h2')
  assert.equal(design.blocks[0].bg, true)
  assert.equal(design.blocks[1].side, 1)
  assert.equal(design.blocks[0].columns, design.blocks[1].columns)
  assert.ok(!design.small)
  assert.deepEqual(design.blocks[2], page.blocks[2])
})
test('right-side panel width limits leave space for writing and respect small screens', () => {
  for (const width of [660, 810, 988, 1135, 1394, 1910]) {
    const { min, max } = paneLimits(width)
    assert.equal(min, 322)
    assert.ok(min <= max && width - max >= 305)
    if (width >= 820) assert.ok(width - paneLimits(width, true).max >= 316)
  }
  assert.deepEqual(paneLimits(860, false, true), { min: 322, max: 808 })
})
test('sidebar follows the page and narrows to the drag selection unless the user asks for the whole page', () => {
  const selection = { page: 'one', ids: ['b1', 'b3'] }
  assert.equal(scopeFor('概括要点', 'one', null, 'follow').id, 'one')
  for (const prompt of [
    '润色这两段',
    '只改所选区块',
    '总结选中的内容',
    '把选中部分改成蓝色，整页不动',
    '解释这部分',
  ])
    assert.deepEqual(scopeFor(prompt, 'one', selection, 'follow').ids, selection.ids, prompt)
  for (const prompt of ['重新设计整个页面', '调整全页的布局', '改一下全文', 'format the whole page'])
    assert.deepEqual(scopeFor(prompt, 'one', selection, 'follow').ids, [], prompt)
  assert.deepEqual(scopeFor('改整页', 'one', selection, 'blocks').ids, selection.ids)
  assert.deepEqual(scopeFor('总结', 'two', selection, 'follow').ids, [])
  assert.equal(scopeFor('改选中的区块', 'two', selection, 'follow').missing, true)
  assert.equal(scopeFor('改选中的区块', 'one', null, 'blocks').missing, true)
  assert.equal(scopeFor('改整页', 'one', selection, 'off').id, '')
  assert.equal(scopeFor('不要发送当前页面', 'one', selection, 'follow').id, '')
  for (const task of ['请总结当前页面', '请深度剖析当前页面', '请把当前页面翻译成英语'])
    assert.equal(scopeFor(task, 'one', null, 'follow').missing, false)
})
test('a literal request prefills a local routine, questions and cancellations do not schedule anything', () => {
  const friday = new Date(2026, 11, 25, 17, 12, 31)
  for (const [text, day, h, m, interval, weekdays] of ([
    ['每周一上午九点汇总这页', 28, 9, 0, 10080, false],
    ['每个工作日早上8点半生成摘要', 28, 8, 30, 1440, true],
    ['每天晚上八点整理这页', 25, 20, 0, 1440, false],
    ['每天 00:10 生成汇报', 26, 0, 10, 1440, false],
    ['每小时检查此页', 25, 18, 0, 60, false],
    ['每周五 17:12 复盘', 32, 17, 12, 10080, false],
  ] as any[])) {
    const scheduled = routineTime(text, friday)
    assert.equal(scheduled.requested, true, text)
    assert.deepEqual(
      [scheduled.next, scheduled.interval, scheduled.weekdays],
      [new Date(2026, 11, day, h, m).getTime(), interval, weekdays],
      text,
    )
  }
  for (const text of [
    '怎么安排任务',
    '请暂停每天的提醒',
    '总结一下这页',
    '每天都要写文章吗？',
    '我每周一读书',
    '整理这页',
  ])
    assert.equal(routineTime(text, friday).requested, false, text)
})
test('marquee preserves column boundaries, upward drags and the blank margin', async () => {
  const { blockHits } = await import('../../public/blocks.js')
  const hits = (...rect) =>
    blockHits(
      [
        { id: 'title', left: 50, right: 420, top: 2, bottom: 20 },
        { id: 'left', left: 50, right: 220, top: 22, bottom: 40 },
        { id: 'right', left: 250, right: 420, top: 22, bottom: 40 },
        { id: 'end', left: 50, right: 420, top: 42, bottom: 60 },
      ],
      ...rect,
    ).map((b) => b.id)
  assert.deepEqual(hits(40, 1, 31, 30), ['title', 'left'])
  assert.deepEqual(hits(440, 32, 445, 13), ['title', 'right'])
  assert.deepEqual(hits(44, 21, 430, 41), ['left', 'right'])
  assert.deepEqual(hits(316, 56, 320, 33), ['right', 'end'])
  assert.deepEqual(hits(8, 88, 87, 99), [])
})
test('a layout preview scoped to a few blocks preserves every other column and record position', () => {
  const page = {
    id: 'p',
    blocks: [
      { id: 'a', columns: 'orig', side: 0 },
      { id: 'b', columns: 'orig', side: 1 },
      { id: 'c' },
      { id: 'd' },
      { id: 'e' },
    ],
  }
  const out = layoutModel(page, [
    { tool: 'reorder_blocks', arguments: { page_id: 'p', block_ids: ['d', 'c'] }, selection: ['c', 'd'] },
    {
      tool: 'format_page',
      arguments: { page_id: 'p', columns: [{ left: ['d'], right: ['c'] }] },
      selection: ['c', 'd'],
    },
  ])
  assert.deepEqual(
    out.blocks.map((b) => b.id),
    ['a', 'b', 'd', 'c', 'e'],
  )
  assert.deepEqual(out.blocks.slice(0, 2), page.blocks.slice(0, 2))
  assert.deepEqual(
    out.blocks.slice(2, 4).map((b) => b.side),
    [0, 1],
  )
  assert.equal(page.blocks[2].columns, undefined)
})

test('all requests use one agent, independent of wording, scope and review choice', () => {
  for (const policy of ['ask', 'review', 'page', 'readonly']) {
    assert.equal(agentTurn(policy).mode, 'agent')
    assert.equal(agentTurn(policy).approval, policy)
    assert.equal(agentTurn(policy).transientReadOnly, undefined)
    for (const turn of [
      agentTurn(policy, 'answer'),
      agentTurn(policy, 'research'),
      agentTurn(policy, '', true),
    ]) {
      assert.equal(turn.mode, 'agent')
      assert.equal(turn.approval, 'readonly')
      assert.equal(turn.transientReadOnly, policy === 'readonly' ? undefined : true)
    }
  }
})

test('a casual styling request narrows the tools without changing the target or widening a selection', () => {
  for (const prompt of [
    '把这个页面做的超级美观规整 直接上手改',
    '帮我弄漂亮些',
    '请让这一页更好看',
    '把版式收拾得清爽一点',
    'Make this page look better',
    '按你的想法重新排版',
    '让左边整体更美观一点',
  ]) {
    assert.equal(pageIntent(prompt).layout, true, prompt)
    const src = scopeFor(prompt, 'doc', { page: 'doc', ids: ['a', 'c'] }, 'blocks')
    assert.equal(src.design, true)
    assert.deepEqual(src.ids, ['a', 'c'])
    assert.equal(scopeFor(prompt, 'doc', null, 'off').id, '')
  }
  for (const prompt of [
    '先不要改页面，给点布局建议',
    '怎么排版才好看？',
    '把标题改成“清爽的布局”',
    '请在页尾加一句话',
    '先帮我美化再重写正文',
    '只是问问如何做得更好看',
    'How do I redesign this page?',
  ]) {
    assert.equal(pageIntent(prompt).layout, false, prompt)
  }
})

const portraitsBuild = await build({
  entryPoints: ['client/portraits.ts'],
  bundle: true,
  format: 'esm',
  write: false,
})
const art = await import(
  'data:text/javascript;base64,' + Buffer.from(portraitsBuild.outputFiles[0].contents).toString('base64')
)

test('all four avatar libraries are editable, versioned, safe SVG and retain choices on style changes', () => {
  assert.deepEqual(art.styleKeys, ['a', 'b', 'c', 'd'])
  assert.equal(art.encodeLook(art.preset(0))[0], 'a')
  const library = new Set()
  for (const style of art.styleKeys) {
    assert.equal(art.presets[style].length, 64)
    for (const code of art.presets[style]) {
      library.add(code)
      const look = art.decodeLook(code)
      assert.equal(art.encodeLook(look, style, code.endsWith('1')), code)
      for (const other of art.styleKeys) {
        assert.deepEqual(art.decodeLook(art.encodeLook(look, other, true)), look)
      }
      const src = art.portraitUrl(code)
      assert.ok(src.startsWith('data:image/svg+xml;charset=utf-8,'))
      const svg = decodeURIComponent(src.slice(src.indexOf(',') + 1))
      assert.match(svg, /^<svg /)
      assert.doesNotMatch(svg, /<(?:image|text|script|foreignObject)|\bhref=|\bon\w+=|undefined|NaN/i)
    }
    for (const [key, , options] of art.parts) {
      const palette = art.palettes[style][key]
      if (palette) assert.equal(palette.length, options.length)
      assert.throws(() => art.encodeLook({ ...art.preset(0), [key]: options.length }, style))
    }
    // Count actual distinct drawings while keeping the palette and outfit fixed.
    const drawings = new Set()
    const base = { ...art.preset(0), detail: 0 }
    for (let face = 0; face < 4; face++)
      for (let hair = 0; hair < 12; hair++)
        for (let eyes = 0; eyes < 4; eyes++)
          for (let frames = 0; frames < 3; frames++)
            for (let mouth = 0; mouth < 5; mouth++) {
              drawings.add(art.portraitSvg({ ...base, face, hair, eyes, frames, mouth }, style))
            }
    assert.equal(drawings.size, 2880, style)
  }
  assert.equal(library.size, 256)
  for (const invalid of [
    '',
    'gxx',
    'a1:fffffffffff0',
    'a1:00000000000x',
    '<svg onload="x">',
    'https://example.invalid/test',
  ]) {
    assert.equal(art.portraitUrl(invalid), '')
  }
})

test('guest appearance remains consistent across refreshes and varies even for the same base preset', () => {
  const styles = new Set()
  for (let i = 0; i < 256; i++) {
    const key = 'g' + i.toString(16).padStart(2, '0')
    const first = art.resolvePortrait(key + '000001')
    assert.ok(art.decodeLook(first))
    assert.equal(art.resolvePortrait(key + '000001'), first)
    assert.notEqual(art.resolvePortrait(key + '000002'), first)
    styles.add(first[0])
  }
  assert.equal(styles.size, 4)
})

test('functional icons and dynamic database symbols always use SVG paths or circles', () => {
  const known = new Set(iconNames)
  for (const key of [
    ...Object.keys(layouts),
    ...Object.values(types).map((t) => t[2]),
    'boundlessAI',
    'classicAgent',
    'square',
    'collaboration',
    'person',
    'mirror',
    'shuffle',
  ]) {
    assert.ok(known.has(key), key)
  }
  class Element {
    namespaceURI: any; name: any; attributes: Record<string, any>; children: any[];
    constructor(namespaceURI: any, name: any) {
      this.namespaceURI = namespaceURI
      this.name = name
      this.attributes = {}
      this.children = []
    }
    setAttribute(k, v) {
      this.attributes[k] = v
    }
    append(node) {
      this.children.push(node)
    }
  }
  const oldDocument = globalThis.document,
    oldNode = globalThis.Node
  try {
    ;(globalThis as any).Node = Element
    ;(globalThis as any).document = { createElementNS: (ns, name) => new Element(ns, name) }
    for (const key of known as Set<any>) {
      const el = icon(key, 16)
      assert.equal(el.name, 'svg', String(key))
      assert.equal(el.attributes['aria-hidden'], 'true')
      assert.ok(el.children.length > 0)
      for (const item of el.children)
        assert.ok(item.name === 'circle' || (item.name === 'path' && item.attributes.d), String(key))
    }
    for (const size of [16, 22, 24, 28, 33, 36, 46, 64]) {
      const mark = icon('boundlessAI', size)
      assert.equal(mark.attributes['data-mark'], 'dawn')
      assert.equal(mark.attributes.viewBox, '0 0 120 120')
      assert.equal(mark.attributes.width, size)
      assert.equal(mark.attributes.height, size)
      assert.equal(mark.children[0].attributes.d.match(/M/g).length, 13)
      assert.equal(mark.children.filter((node) => node.name === 'circle').length, 3)
      assert.doesNotMatch(JSON.stringify(mark), /NaN|undefined|<image|foreignObject|portraitUrl/)
    }
    const classic = icon('classicAgent', 22)
    assert.equal(classic.attributes.viewBox, '0 0 24 24')
    assert.equal(classic.attributes['data-mark'], undefined)
    assert.equal(classic.children.length, 1)
  } finally {
    if (oldDocument === undefined) delete globalThis.document
    else globalThis.document = oldDocument
    if (oldNode === undefined) delete globalThis.Node
    else globalThis.Node = oldNode
  }
})

test('whole-page roots include owned embedded databases within permission and record limits', async () => {
  const ctxBundle = await build({
    entryPoints: ['client/page-context.ts'],
    bundle: true,
    format: 'esm',
    write: false,
  })
  const { ownedDatabasesForPages, expandPageSubtrees } = await import(
    'data:text/javascript;base64,' + Buffer.from(ctxBundle.outputFiles[0].contents).toString('base64')
  )
  const doc = {
    pages: {
      root: {
        id: 'root',
        blocks: [
          { type: 'page', page: 'library' },
          { type: 'page', page: 'blocked' },
        ],
      },
      library: {
        id: 'library',
        parent: 'root',
        blocks: [
          { type: 'text', html: 'intro' },
          { type: 'page', page: 'nested' },
          { type: 'database', db: 'db-owned' },
          { type: 'database', db: 'db-linked', linked: true },
          { type: 'database', db: 'db-other-owner' },
          { type: 'database', db: 'db-huge' },
          { type: 'database', db: 'db-trashed' },
        ],
      },
      nested: {
        id: 'nested',
        parent: 'library',
        blocks: [{ type: 'database', db: 'db-nested' }],
      },
      rec1: { id: 'rec1', parent: 'library', db: 'db-owned', blocks: [] },
      blocked: {
        id: 'blocked',
        parent: 'root',
        blocks: [{ type: 'database', db: 'db-blocked' }],
      },
      other: { id: 'other', blocks: [] },
    },
    dbs: {
      'db-owned': { id: 'db-owned', page: 'library', order: ['rec1'] },
      'db-nested': { id: 'db-nested', page: 'nested', order: ['r2'] },
      'db-linked': { id: 'db-linked', page: 'other', order: ['r3'] },
      'db-other-owner': { id: 'db-other-owner', page: 'other', order: ['r4'] },
      'db-huge': { id: 'db-huge', page: 'library', order: Array.from({ length: 801 }, (_, i) => 'x' + i) },
      'db-trashed': { id: 'db-trashed', page: 'library', trash: true, order: ['r5'] },
      'db-blocked': { id: 'db-blocked', page: 'blocked', order: ['r6'] },
    },
  }
  assert.deepEqual(ownedDatabasesForPages(doc, { blocked: true }, ['library', 'blocked']), ['db-owned'])
  assert.deepEqual(ownedDatabasesForPages(doc, {}, ['library'], ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'], 6), [
    'm1',
    'm2',
    'm3',
    'm4',
    'm5',
    'm6',
  ])
  const expanded = expandPageSubtrees(doc, { blocked: true }, ['root'], ['root'])
  assert.deepEqual(expanded.pages, ['root', 'library', 'nested'])
  assert.deepEqual(expanded.dbs, ['db-owned', 'db-nested'])
})

test('only full page roots expand; manual pages, mentions, blocks and layout never import tables', async () => {
  const out = await build({
    entryPoints: ['client/page-context.ts'],
    bundle: true,
    format: 'esm',
    write: false,
  })
  const { requestScope } = await import(
    'data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].contents).toString('base64')
  )
  const pages = {},
    dbs = {}
  const add = (id: any, parent?: any) => {
    pages[id] = { id, parent, blocks: [{ type: 'database', db: 't' + id }] }
    dbs['t' + id] = { id: 't' + id, page: id, order: [] }
  }
  add('current')
  add('mentioned')
  add('other', 'mentioned')
  const doc = { pages, dbs }
  for (let i = 0; i < 48; i++) add('child' + i, 'current')
  for (const current of ['current', '']) {
    const x = requestScope(doc, {}, current, false, ['mentioned'], [])
    assert.deepEqual(x.dbs, [])
    assert.deepEqual(x.pages, current ? [current, 'mentioned'] : ['mentioned'])
  }
  const x = requestScope(doc, { child1: true }, 'current', true, ['mentioned'], ['tother'])
  assert.deepEqual(x.pages.slice(0, 2), ['current', 'mentioned'])
  assert.ok(!x.pages.includes('other') && !x.pages.includes('child1'))
  assert.deepEqual(x.dbs.slice(0, 2), ['tother', 'tcurrent'])
  assert.ok(!x.dbs.includes('tmentioned'))
  assert.equal(x.pages.length, 40)
  assert.equal(x.dbs.length, 20)
  assert.ok(x.omitted > 0)
  assert.throws(() => requestScope(doc, {}, 'current', true, Object.keys(pages), []), /40/)
  assert.throws(() => requestScope(doc, {}, 'current', true, [], Object.keys(dbs)), /20/)
  assert.throws(() => requestScope(doc, { mentioned: true }, 'current', false, ['mentioned'], []), /不可用/)
})

test('Codex setup prompts use only the chosen store, include no credentials and reuse existing grants', async () => {
  const promptModule = await build({entryPoints:['client/codex-prompt.ts'],bundle:true,format:'esm',write:false})
  const {codexPrompt} = await import('data:text/javascript;base64,'+Buffer.from(promptModule.outputFiles[0].contents).toString('base64'))
  const url='https://notes.example.org:8443/mcp'
  const desktop=codexPrompt('desktop',url)
  const cli=codexPrompt('cli',url)
  assert.match(desktop,/桌面端/)
  assert.match(desktop,/--enable secret_auth_storage/)
  assert.match(cli,/命令行/)
  assert.doesNotMatch(cli,/secret_auth_storage/)
  for(const s of [desktop,cli]){
    assert.ok(s.includes('https://notes.example.org:8443 ') && s.includes('拼接 /mcp'))
    assert.ok(!s.includes(url))
    assert.match(s,/mcp_servers\.boundless/)
    assert.match(s,/workspace_info/)
    assert.match(s,/复用/)
    assert.match(s,/发起一次 OAuth/)
    assert.doesNotMatch(s,/codex mcp (add|login)|&&/)
  }
  for (const bad of ['https://user:pass@host/mcp', url+'?token=123',url+'#token','https://host/s/key/mcp'])
    assert.throws(()=>codexPrompt('cli',bad))
})


test('describePageScope reflects private, shared, team space, and published states accurately', () => {
  const now = 100000
  const info = {
    areas: { p1: 'mine', p2: 'shared', p3: 'sp1', p4: 'mine', p5: 'sp1', p6: 'mine' },
    published: { p4: now + 60000, p5: now + 60000, p6: now - 1000 },
    spaces: [
      { id: 'sp1', name: '研发空间', kind: 'space' },
      { id: 'g1', name: '前端组', kind: 'group' },
    ],
  }
  assert.deepEqual(
    { ...describePageScope(info, 'p1', now) },
    { pillIcon: 'lock', shareIcon: 'lock', text: '私人', tip: '仅自己可见 · 点击共享', published: false },
  )
  assert.deepEqual(
    { ...describePageScope(info, 'p2', now) },
    { pillIcon: 'people', shareIcon: 'people', text: '共享', tip: '已与他人共享 · 点击管理分享', published: false },
  )
  assert.deepEqual(
    { ...describePageScope(info, 'p3', now) },
    { pillIcon: 'home', shareIcon: 'people', text: '研发空间', tip: '所属团队空间：研发空间 · 点击查看权限', published: false },
  )
  const pubPersonal = describePageScope(info, 'p4', now)
  assert.equal(pubPersonal.pillIcon, 'globe')
  assert.equal(pubPersonal.shareIcon, 'globe')
  assert.equal(pubPersonal.text, '已公开')
  assert.equal(pubPersonal.published, true)

  const pubSpace = describePageScope(info, 'p5', now)
  assert.equal(pubSpace.pillIcon, 'globe')
  assert.equal(pubSpace.shareIcon, 'globe')
  assert.equal(pubSpace.text, '已公开')
  assert.equal(pubSpace.published, true)
  assert.match(pubSpace.tip, /研发空间/)

  // Expired public link falls back to private
  const expired = describePageScope(info, 'p6', now)
  assert.equal(expired.pillIcon, 'lock')
  assert.equal(expired.published, false)
})

test('marquee drag does not crash when blurring activeElement inside the document', async () => {
  const { readFileSync } = await import('node:fs')
  const { setupSelection } = await import('../../public/blocks.js')
  const { S } = await import('../../public/state.js')

  const makeTarget = () => {
    const listeners = []
    return {
      listeners,
      addEventListener(type, fn, opts) {
        const capture = typeof opts === 'boolean' ? opts : !!opts?.capture
        const signal = typeof opts === 'object' ? opts?.signal : undefined
        const entry = { type, fn, capture, once: !!opts?.once }
        listeners.push(entry)
        signal?.addEventListener('abort', () => {
          const i = listeners.indexOf(entry)
          if (i >= 0) listeners.splice(i, 1)
        })
      },
      removeEventListener(type, fn, opts) {
        const capture = typeof opts === 'boolean' ? opts : !!opts?.capture
        const i = listeners.findIndex((x) => x.type === type && x.fn === fn && x.capture === capture)
        if (i >= 0) listeners.splice(i, 1)
      },
      dispatch(type, ev, phase = 'both') {
        for (const entry of [...listeners]) {
          if (entry.type !== type) continue
          if (phase === 'capture' && !entry.capture) continue
          if (phase === 'target' && entry.capture) continue
          if (entry.once) this.removeEventListener(entry.type, entry.fn, entry.capture)
          entry.fn(ev)
        }
      },
    }
  }

  const origWin = globalThis.window
  const origDoc = globalThis.document
  const origSel = globalThis.getSelection
  const origRaf = globalThis.requestAnimationFrame
  const origCaf = globalThis.cancelAnimationFrame
  const origTimeout = globalThis.setTimeout
  const timers = []

  const win = makeTarget()
  const docTarget = makeTarget()
  const removedBands = []
  let createdBand = null

  const makeEl = (tag, classes = []): any => {
    const set = new Set(classes)
    const attrs = new Map()
    const target = makeTarget()
    return {
      ...target,
      tagName: tag.toUpperCase(),
      dataset: {},
      style: {},
      children: [],
      isConnected: true,
      scrollTop: 0,
      classList: {
        add: (...c) => c.forEach((x) => set.add(x)),
        remove: (...c) => c.forEach((x) => set.delete(x)),
        contains: (c) => set.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, v),
      getAttribute: (k) => attrs.get(k) ?? null,
      replaceChildren() {},
      append(...nodes) {
        this.children.push(...nodes)
      },
      remove() {
        removedBands.push(this)
      },
      querySelector: () => null,
      querySelectorAll: () => [],
      closest: () => null,
      contains: () => false,
      getBoundingClientRect: () => ({ top: 0, bottom: 300, left: 0, right: 600, width: 600, height: 300 }),
      hasPointerCapture: () => false,
      setPointerCapture() {},
      releasePointerCapture() {},
    }
  }

  const scroller = makeEl('div', ['scroller'])
  const docEl = makeEl('article', ['doc'])
  docEl.dataset.doc = 'p1'
  const blocksEl = makeEl('div', ['blocks'])
  const firstBlock = makeEl('div', ['block'])
  firstBlock.dataset.bid = 'b1'
  firstBlock.getBoundingClientRect = () => ({ top: 100, bottom: 128, left: 40, right: 560, width: 520, height: 28 })
  const richEl = makeEl('div', ['rich'])
  blocksEl.children = [firstBlock]
  docEl.querySelector = (sel) => (sel === '.blocks' ? blocksEl : null)
  docEl.closest = (sel) => (sel === '.scroller' ? scroller : null)
  richEl.closest = (sel) => {
    if (sel === 'article[data-doc]') return docEl
    if (sel === '.block[data-bid]') return firstBlock
    if (sel === '.rich,.caption,.simple-edit') return richEl
    return null
  }
  const activeTitle = makeEl('div', ['page-title'])
  activeTitle.blur = () => {
    // Real browsers fire capture-phase blur listeners on window when a descendant blurs.
    win.dispatch('blur', { target: activeTitle }, 'capture')
  }
  docEl.contains = (node) => node === activeTitle || node === richEl

  const formatEl = makeEl('div')
  const popEl = makeEl('div')
  const dialogEl = makeEl('div')
  const bodyEl = makeEl('body')

  ;(globalThis as any).window = win
  ;(globalThis as any).getSelection = () => ({ removeAllRanges() {} })
  globalThis.requestAnimationFrame = () => 1
  globalThis.cancelAnimationFrame = () => {}
  ;(globalThis as any).setTimeout = (fn: any) => { timers.push(fn); return timers.length }
  ;(globalThis as any).document = {
    ...docTarget,
    activeElement: activeTitle,
    body: bodyEl,
    querySelector: (sel) => {
      if (sel === '#format') return formatEl
      if (sel === '#pop') return popEl
      if (sel === '#dialog') return dialogEl
      return null
    },
    querySelectorAll: () => [],
    elementFromPoint: () => null,
    createElement: (tag) => {
      const el = makeEl(tag)
      createdBand = el
      return el
    },
  }

  const prevDoc = S.doc
  S.doc = { pages: { p1: { id: 'p1', blocks: [{ id: 'b1', type: 'text', html: '' }] } } }
  try {
    setupSelection()
    docTarget.dispatch('pointerdown', {
      isPrimary: true,
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      target: richEl,
      clientX: 120,
      clientY: 112,
    })
    assert.doesNotThrow(() => {
      docTarget.dispatch('pointermove', {
        pointerId: 1,
        buttons: 1,
        clientX: 120,
        clientY: 150,
        cancelable: true,
        isTrusted: false,
        preventDefault() {},
      })
    })
    assert.ok(createdBand, 'marquee band created after blur without aborting')
    assert.ok(docEl.classList.contains('block-sweeping'))
    // Only real window blur (target phase, non-capture) should cancel drag
    win.dispatch('blur', { target: win }, 'target')
    assert.equal(removedBands.length, 1)
    assert.equal(removedBands[0], createdBand)
    while (timers.length) timers.shift()()
  } finally {
    S.doc = prevDoc
    globalThis.window = origWin
    globalThis.document = origDoc
    globalThis.getSelection = origSel
    globalThis.requestAnimationFrame = origRaf
    globalThis.cancelAnimationFrame = origCaf
    globalThis.setTimeout = origTimeout
  }

  // Also ensure sidebar indent & inbox immediate render invariants remain intact
  const sidebarCss = readFileSync('client/sidebar.css', 'utf8')
  assert.match(sidebarCss, /--side-indent:\s*20px/)
  assert.doesNotMatch(sidebarCss, /padding-inline-start:\s*20px\s*!important/)
  const socialTs = readFileSync('client/social.ts', 'utf8')
  assert.match(socialTs, /view\.content\.append\(filter,\s*list\)\s*\n\s*draw\(\)/)
})


test('describePageScope inherits parent area for newly created unsaved subpages', () => {
  const info = {
    areas: { root: 'sp1', sharedRoot: 'shared' },
    published: {},
    spaces: [{ id: 'sp1', name: '产品空间', kind: 'space' }],
  }
  const pages = {
    root: { parent: null },
    child1: { parent: 'root' },
    child2: { parent: 'child1' },
    sharedRoot: { parent: null },
    sharedChild: { parent: 'sharedRoot' },
  }
  const spaceScope = describePageScope(info, 'child2', 1000, pages)
  assert.equal(spaceScope.pillIcon, 'home')
  assert.equal(spaceScope.shareIcon, 'people')
  assert.equal(spaceScope.text, '产品空间')

  const sharedScope = describePageScope(info, 'sharedChild', 1000, pages)
  assert.equal(sharedScope.pillIcon, 'people')
  assert.equal(sharedScope.text, '共享')
})

test('sidebar folds sticky settings bar into unified Notion-style settings modal', async () => {
  const { readFileSync } = await import('node:fs')
  const sidebarTs = readFileSync('client/sidebar.ts', 'utf8')
  assert.doesNotMatch(sidebarTs, /bl-nav-settings/)
  assert.match(sidebarTs, /bl-side-settings/)
  const settingsTs = readFileSync('client/settings.ts', 'utf8')
  for (const section of ["'偏好'", "'通用'", "'成员'", "'AI 与模型'", "'公共页面'"]) {
    assert.ok(settingsTs.includes(section), 'missing settings tab ' + section)
  }
})


test('all icon() calls across web/ and client/ (including ternaries) reference valid icon names', async () => {
  const { readFileSync, readdirSync } = await import('node:fs')
  const valid = new Set<string>(iconNames)
  for (const dir of ['web', 'client']) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts') && x !== 'icons.ts')) {
      const lines = readFileSync(dir + '/' + f, 'utf8').split('\n')
      lines.forEach((ln, i) => {
        const loc = `${dir}/${f}:${i + 1}`
        for (const m of ln.matchAll(/(?<![.\w])icon\s*\(([^)]+)\)/g)) {
          const arg0 = m[1].split(',')[0].replace(/[!=]==?\s*['"][^'"]+['"]/g, '')
          for (const lit of arg0.matchAll(/['"]([a-zA-Z0-9_-]+)['"]/g)) {
            assert.ok(valid.has(lit[1]), `Unknown icon() '${lit[1]}' at ${loc}`)
          }
        }
        for (const m of ln.matchAll(/(?<![.\w])(?:ib|item|submenu)\s*\(\s*['"]([a-zA-Z0-9_-]+)['"]/g)) {
          assert.ok(valid.has(m[1]), `Unknown ui icon '${m[1]}' at ${loc}`)
        }
        for (const m of ln.matchAll(/\b(?:glyph|icon)\s*:\s*['"]([a-zA-Z0-9_-]+)['"]/g)) {
          assert.ok(valid.has(m[1]), `Unknown option icon '${m[1]}' at ${loc}`)
        }
        for (const m of ln.matchAll(/\b(?:quiet|action)\s*\([^)]*,\s*['"]([a-zA-Z0-9_-]+)['"]\s*\)/g)) {
          assert.ok(valid.has(m[1]), `Unknown button icon '${m[1]}' at ${loc}`)
        }
      })
    }
  }
  const sidebarTs = readFileSync('client/sidebar.ts', 'utf8')
  assert.match(sidebarTs, /bl-side-templates/)
  const settingsTs = readFileSync('client/settings.ts', 'utf8')
  for (const label of ['高对比度', '每周开始于周一', '使用 Enter 键开始新的一行', 'MCP 连接目前绑定在默认工作空间']) {
    assert.ok(settingsTs.includes(label), 'missing Notion alignment string: ' + label)
  }
})

test('settings workspace sync, container-safe team history restore, Cmd+K quick actions, and slash equations are wired', async () => {
  const { readFileSync } = await import('node:fs')
  const settingsTs = readFileSync('client/settings.ts', 'utf8')
  assert.doesNotMatch(settingsTs, /\.sync\s*\(/, 'client/settings.ts must use refresh() instead of non-existent sync()')
  assert.ok(settingsTs.includes('侧边栏左上角'), 'workspace icon hint should reference top-left sidebar')
  const membersTs = readFileSync('client/members.ts', 'utf8')
  assert.match(membersTs, /restoreTeamPageSafe/)
  assert.match(membersTs, /history-browser/)
  assert.match(membersTs, /stillPresent/)
  assert.match(membersTs, /append\(\s*footer,/)
  const inlineTs = readFileSync('client/inline.ts', 'utf8')
  assert.match(inlineTs, /mathCommands/)
  assert.match(inlineTs, /行内公式/)
  const teamTs = readFileSync('client/team.ts', 'utf8')
  assert.match(teamTs, /S\.copyMarkdown\(p\)/)
  assert.match(teamTs, /S\.export\(p\)/)
  const navTs = readFileSync('web/navigation.ts', 'utf8')
  assert.match(navTs, /span\('truncate',highlightText\(a\.name,q\)\)/)
  assert.match(navTs, /quickActions/)
  assert.match(navTs, /search-create/)
  assert.match(navTs, /S\.team\.canEdit\(x\)/)
  const editorTs = readFileSync('web/editor.ts', 'utf8')
  assert.match(editorTs, /e\?\.preventDefault\?\.\(\)/)
  assert.match(editorTs, /pref\.defaultFull/)
  const viewsTs = readFileSync('web/views.ts', 'utf8')
  assert.match(viewsTs, /v\.sunday\?\?\(pref\.weekStart===0\)/)
  const tplTs = readFileSync('web/templates.ts', 'utf8')
  assert.match(tplTs, /S\.team\.info\?\.canCreate/)
})


test('Wave 5: reminders presets/cancel, relation bulk-edit safety, multi-block turn-into/move, turn-into-page, and 3-columns', async () => {
  const { readFileSync } = await import('node:fs')
  const socialTs = readFileSync('client/social.ts', 'utf8')
  assert.match(socialTs, /1 小时后/)
  assert.match(socialTs, /await refresh\(\)/)
  const sidebarTs = readFileSync('client/sidebar.ts', 'utf8')
  assert.match(sidebarTs, /bl-agenda-cancel/)
  assert.match(sidebarTs, /archive: true/)
  const propsTs = readFileSync('web/properties.ts', 'utf8')
  assert.match(propsTs, /canCreateInDest/)
  assert.match(propsTs, /const existing=cell\(S\.doc,rec,c\)\|\|\[\]/)
  const dbTs = readFileSync('web/database.ts', 'utf8')
  assert.match(dbTs, /editPropBtn\.disabled=!available\.length/)
  assert.match(dbTs, /复制表格内容/)
  const blocksTs = readFileSync('web/blocks.ts', 'utf8')
  assert.match(blocksTs, /convertBlocks/)
  assert.match(blocksTs, /moveBlocks/)
  assert.match(blocksTs, /turnBlocksType/)
  const editorTs = readFileSync('web/editor.ts', 'utf8')
  assert.match(editorTs, /columns3/)
  assert.match(editorTs, /columns-3/)
  assert.match(editorTs, /turnIntoPage/)
  assert.match(editorTs, /data-ref=/)
})

test('Wave 6: unlimited private/shared/favorite/spaces sidebar defaults, person filter, lightbox keys, grid select-all & safe AI image links', async () => {
  const { readFileSync } = await import('node:fs')
  const sidebarTs = readFileSync('client/sidebar.ts', 'utf8')
  assert.match(sidebarTs, /unlimitedSections = new Set\(\['private', 'shared', 'favorite', 'spaces'\]\)/)
  assert.match(sidebarTs, /defaultSectionLimit/)
  assert.match(sidebarTs, /展开全部 /)

  const tplTs = readFileSync('web/templates.ts', 'utf8')
  assert.match(tplTs, /created=applyTemplate\(S\.doc,null,tpl\.id\)\n\s+\},false,null\)/)

  const viewsTs = readFileSync('web/views.ts', 'utf8')
  assert.match(viewsTs, /\['multi','relation','person'\]/)
  assert.match(viewsTs, /function personChoices/)
  assert.match(viewsTs, /function personName/)
  assert.match(viewsTs, /const isPersonChoice=c\.type==='person'&&!!S\.team\?\.info\?\.people/)
  assert.match(viewsTs, /function updateInPlace/)
  assert.match(viewsTs, /edit\?'':'keep'/)

  const mediaTs = readFileSync('web/media.ts', 'utf8')
  assert.match(mediaTs, /document\.addEventListener\('keydown',onKey\)/)
  assert.match(mediaTs, /document\.removeEventListener\('keydown',onKey\)/)
  assert.match(mediaTs, /onpointercancel=endPan/)
  assert.match(mediaTs, /onlostpointercapture=endPan/)
  assert.match(mediaTs, /\$\{index\+1\} \/ \$\{items\.length\}/)

  const dbTs = readFileSync('web/database.ts', 'utf8')
  assert.match(dbTs, /selectionFor\(ctx\.b\.id\)\.allSelectedCells\(\)/)
  assert.match(dbTs, /selectionFor\(ctx\.b\.id\)\.selectAll\(ctx\.drawn\.length,ctx\.cols\.length\)/)
  assert.match(dbTs, /this\.headCells\.forEach\(cellEl=>cellEl\.classList\.remove\('before','after'\)\)/)
  assert.match(dbTs, /const allIds=ctx\.db\.columns\.map\(colItem=>colItem\.id\)/)

  const simpleTs = readFileSync('web/simple.ts', 'utf8')
  assert.match(simpleTs, /k\.toLowerCase\(\)==='a'/)
  assert.match(simpleTs, /selectCells\(m-1,n-1\)/)

  const answerTs = readFileSync('client/answer.ts', 'utf8')
  assert.match(answerTs, /candidate\.protocol === 'http:' \|\| candidate\.protocol === 'https:'/)
})

test('Wave 7: person board/chart/form/drag support, timeline cancel cleanup, HTML columns/rich tables/equation export, rich link actions & inbox chat notifications', async () => {
  const { readFileSync } = await import('node:fs')
  const modelTs = readFileSync('web/model.ts', 'utf8')
  assert.match(modelTs, /\['multi','relation','person'\]/)
  assert.match(modelTs, /props\[c\.id\]=c\.type==='person'/)

  const dbTs = readFileSync('web/database.ts', 'utf8')
  assert.match(dbTs, /const val=c\.type==='person'\?\(key\?\[String\(key\)\]:\[\]\):parseCell\(S\.doc,c,key\)/)

  const layoutsTs = readFileSync('web/layouts.ts', 'utf8')
  assert.match(layoutsTs, /if\(c\.type==='person'\)return span\('row',icon\('person',15\)/)
  assert.match(layoutsTs, /icon\(key==='true'\?'checkSquare':'square',16\)/)
  assert.match(layoutsTs, /window\.addEventListener\('pointercancel',onCancel\)/)
  assert.match(layoutsTs, /prop\?\.type==='person'/)
  assert.match(layoutsTs, /for\(const reset of resetters\)reset\(\)/)

  const transferTs = readFileSync('web/transfer.ts', 'utf8')
  assert.match(transferTs, /case 'SPAN':return el\.dataset\?\.blEquation==='1'\?'\$'\+content\+'\$':content/)
  assert.match(transferTs, /htmlTable\(b\.cells\|\|\[\],true\)/)
  assert.match(transferTs, /<div class="columns columns-/)
  assert.match(transferTs, /const flushRun=\(\)=>/)

  const richTs = readFileSync('web/rich.ts', 'utf8')
  assert.match(richTs, /const inCode=!!/)
  assert.match(richTs, /item\('duplicate',L\('复制链接','Copy link'\)/)
  assert.match(richTs, /item\('unlink',L\('移除链接','Remove link'\)/)

  const socialTs = readFileSync('client/social.ts', 'utf8')
  assert.match(socialTs, /if \(!p && !n\.chat\) continue/)
  assert.match(socialTs, /p \? title\(p\) : 'AI 对话通知'/)
  assert.match(socialTs, /\(data\.people \|\| \[\]\)\.map/)
})

test('Iter 3 (Wave 10): bulk multi-pickers use commitMulti, datePicker formats timed end-date & personPicker excludes anonymous users', async () => {
  const { readFileSync } = await import('node:fs')
  const propsTs = readFileSync('web/properties.ts', 'utf8')
  assert.match(propsTs, /function commitMulti/)
  assert.match(propsTs, /reorderList\(c\.options,source,o\)/)
  assert.match(propsTs, /dayKey\(\)\+\(timed\?'T09:00':''\)/)
  assert.match(propsTs, /v\.colors=v\.colors\.filter\(f=>f\.col!==c\.id\)/)
  const teamTs = readFileSync('client/team.ts', 'utf8')
  assert.match(teamTs, /!u\.disabled && u\.kind !== 'anonymous'/)
  assert.match(teamTs, /rows\.length > 1 \? \(has \? \{ remove: \[u\.id\] \} : \{ add: \[u\.id\] \}\)/)
})

test('Iter 4 (Wave 11): duplicate respects parent permissions, sidebar drag blocks full-page DB nesting, and history restore preserves editable block', async () => {
  const { readFileSync } = await import('node:fs')
  const navTs = readFileSync('web/navigation.ts', 'utf8')
  assert.match(navTs, /const canPlaceInParent=!!rawParent&&!rawParent\.locked&&!rawParent\.database/)
  assert.match(navTs, /const canNestInto=dest=>!dest\.locked&&!dest\.database/)
  assert.match(navTs, /pageSearchText\(S\.doc,p\)/)
  assert.match(navTs, /if\(!movePage\(S\.doc,source,above\?p\.parent:p\.id,above\?p\.id:null\)\)return/)
  const histTs = readFileSync('web/history.ts', 'utf8')
  assert.match(histTs, /if\(!next\.length\)next\.push\(block\(\)\)/)
})

test('Iter 5 (Wave 12): transfer sanitizes filenames, strips BOM on markdown/CSV import, guards unsafe href/bookmarks & checks team permissions', async () => {
  const { readFileSync } = await import('node:fs')
  const transferTs = readFileSync('web/transfer.ts', 'utf8')
  assert.match(transferTs, /export function safeFilename/)
  assert.match(transferTs, /export function parseImportedNote/)
  assert.match(transferTs, /const href=el\.getAttribute\('href'\);return href\?/)
  assert.match(transferTs, /case 'bookmark':raw=b\.url\?/)
  assert.match(transferTs, /r\.some\(v=>String\(v\|\|''\)\.trim\(\)\)/)
  assert.match(transferTs, /parseCell\(S\.doc,mapping\[i\],v,\{people\}\)/)
  assert.match(transferTs, /if\(!p\.blocks\.length\)p\.blocks=\[block\(\)\]/)
  assert.match(transferTs, /if\(S\.team&&!S\.team\.canNew\(null\)\)/)
})

test('Iter 6 (Wave 13): privateCopy remaps relation view filters/colors, strips foreign person filters & dangling targets; softUndo guards missing indices/blocks', () => {
  let seq = 0
  const src = {
    home: 'p1',
    dbs: {
      d1: {
        id: 'd1', page: 'p1', order: ['r1'], templates: [], seq: 1,
        columns: [
          { id: 'title', type: 'title', name: 'Name', options: [] },
          { id: 'rel', type: 'relation', name: 'Rel', target: 'd1', options: [] },
          { id: 'dangling', type: 'relation', name: 'Gone', target: 'd_missing', mirror: 'm1', options: [] },
          { id: 'per', type: 'person', name: 'Owner', options: [] },
        ],
      },
    },
    pages: {
      p1: {
        id: 'p1', parent: null, title: 'DB', props: {},
        blocks: [{
          id: 'b1', type: 'database', db: 'd1',
          views: [{
            id: 'v1', layout: 'table',
            filters: [
              { col: 'rel', op: 'contains', value: 'r1' },
              { col: 'per', op: 'contains', value: 'foreign_u1' },
              { col: 'per', op: 'empty', value: '' },
              { logic: 'or', filters: [{ col: 'rel', op: 'contains', value: ['r1', 'missing_row'] }] },
            ],
            colors: [
              { col: 'rel', op: 'contains', value: 'r1', color: 'blue' },
              { col: 'per', op: 'contains', value: 'foreign_u1', color: 'red' },
            ],
          }],
        }],
      },
      r1: { id: 'r1', parent: null, db: 'd1', title: 'Row 1', blocks: [], props: { rel: ['r1'], per: ['foreign_u1'] } },
    },
  }
  const copied = privateCopy(src, () => 'cp_' + ++seq)
  const copiedPage: any = Object.values(copied.pages).find((x: any) => x.title === 'DB')
  const copiedRow: any = Object.values(copied.pages).find((x: any) => x.title === 'Row 1')
  const copiedDb: any = Object.values(copied.dbs)[0]
  const v = copiedPage.blocks[0].views[0]
  assert.equal(v.filters.length, 3)
  assert.equal(v.filters[0].value, copiedRow.id)
  assert.equal(v.filters[1].op, 'empty')
  assert.deepEqual(v.filters[2].filters[0].value, [copiedRow.id])
  assert.equal(v.colors.length, 1)
  assert.equal(v.colors[0].value, copiedRow.id)
  assert.equal('target' in copiedDb.columns[2], false)
  assert.equal('mirror' in copiedDb.columns[2], false)

  const after: any = {
    pages: { p1: { id: 'p1', blocks: [] }, r3: { id: 'r3', db: 'd1', blocks: [], props: {} } },
    dbs: { d1: { id: 'd1', page: 'p1', order: ['r1', 'r2'], templates: [], seq: 3 } },
  }
  const before: any = {
    pages: { p1: { id: 'p1', blocks: [] } },
    dbs: { d1: { id: 'd1', page: 'p1', order: ['r1', 'r2'], templates: [], seq: 2 } },
  }
  softUndo(after, before, { pages: { r3: null } }, () => true)
  assert.deepEqual(before.dbs.d1.order, ['r1', 'r2', 'r3'])

  const after2: any = { pages: { p1: { id: 'p1', blocks: [] } }, dbs: { d2: { id: 'd2', page: 'p1', order: [], templates: [] } } }
  const before2: any = { pages: { p1: { id: 'p1', blocks: [] } }, dbs: {} }
  softUndo(after2, before2, { dbs: { d2: null } }, () => true)
  assert.equal(before2.dbs.d2.removed, undefined)
})

test('Iter 7 (Wave 14): sidebar handles 409 version recovery, pointercancel & fresh options; settings hides import for guests & refreshes profile title', async () => {
  const { readFileSync } = await import('node:fs')
  const sbTs = readFileSync('client/sidebar.ts', 'utf8')
  assert.match(sbTs, /Math\.max\(version, S\.team\.info\.sidebar\?\.version \|\| 0\)/)
  assert.match(sbTs, /handle\.onpointercancel = clear/)
  assert.match(sbTs, /t\.options\[key\] = \{ \.\.\.\(t\.options\[key\] \|\| \{\}\), \.\.\.next \}/)
  const setTs = readFileSync('client/settings.ts', 'utf8')
  assert.match(setTs, /id: '导入'[\s\S]{0,260}visible: \(\) => !!t\.info\.canCreate/)
  assert.match(setTs, /if \(e\.isProfile\) e\.title = t\.info\.user\.name/)
})

test('Iter 8 (Wave 15): previewModel handles flat add_property & filters unknown view columns; inline AI preserves structured blocks & columns; assistant validates check/formula cleanly', async () => {
  const { readFileSync } = await import('node:fs')
  const { build } = await import('esbuild')
  const out = await build({
    entryPoints: ['client/draft-model.ts'],
    bundle: true,
    format: 'esm',
    write: false,
  })
  const { previewModel } = await import(
    'data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64')
  )
  const doc = { pages: {}, dbs: {} }
  const flat = previewModel(doc, 'd1', [
    { tool: 'add_property', arguments: { name: 'Score', type: 'number' } },
  ])
  assert.ok(flat.schema.some((c: any) => c.name === 'Score' && c.type === 'number'))

  const viewModel = previewModel(doc, 'd1', [
    { tool: 'create_database', arguments: { title: 'Tasks', columns: [{ name: 'Owner', type: 'person' }] } },
    {
      tool: 'create_view',
      arguments: {
        name: 'Filtered',
        layout: 'table',
        filters: [{ property: 'Ghost', op: 'eq', value: 'x' }],
        sorts: [{ property: 'Ghost', desc: false }],
        hidden: ['Ghost'],
      },
    },
  ], 1)
  assert.deepEqual(viewModel.active.filters, [])
  assert.deepEqual(viewModel.active.sorts, [])
  assert.deepEqual(viewModel.active.hidden, [])
  assert.equal(viewModel.group?.type, 'person')

  const inlineTs = readFileSync('client/inline.ts', 'utf8')
  assert.match(inlineTs, /formatted\[0\]\.type === 'text'/)
  assert.match(inlineTs, /if \(first\.columnRatio !== undefined\) formatted\[0\]\.columnRatio = first\.columnRatio/)
  assert.match(inlineTs, /if \(last\.columns\)/)
  assert.match(inlineTs, /!node\.dataset\.blEquation/)
  const assistantTs = readFileSync('client/assistant.ts', 'utf8')
  assert.match(assistantTs, /yes\|no\|是\|否\|完成\|已完成/)
  assert.match(assistantTs, /公式语法校验未通过/)
})

test('Hotfix: VirtualTableController.buildSummaryCell accepts mode parameter and tsconfig.web.json enforces moduleDetection', async () => {
  const { readFileSync } = await import('node:fs')
  const dbTs = readFileSync('web/database.ts', 'utf8')
  assert.match(dbTs, /buildSummaryCell\(c: any, x: any, rows: any, mode: any\)/)
  const webCfg = JSON.parse(readFileSync('tsconfig.web.json', 'utf8'))
  assert.equal(webCfg.compilerOptions.moduleDetection, 'force')
})

test('Iter 9 (Wave 16): social checks canEdit for resolve, hides reply on resolved threads, supports @/＠ mid-string mentions & fresh equation source', async () => {
  const { readFileSync } = await import('node:fs')
  const socialTs = readFileSync('client/social.ts', 'utf8')
  assert.match(socialTs, /!S\.team\.public && S\.team\.canEdit\(p\)/)
  assert.match(socialTs, /const threadResolved = c\.resolved \|\|/)
  assert.match(socialTs, /\[@＠\]\$/)
  const eqTs = readFileSync('client/equations.ts', 'utf8')
  assert.match(eqTs, /span\.textContent \|\| source/)
  assert.match(eqTs, /公式语法有误：/)
})

test('Iter 10 (Wave 17): UI primitives harden modal focus trap, menu Home/End, promptText async errors, sizeText bounds & panel guard text nodes', async () => {
  const { readFileSync } = await import('node:fs')
  const uiTs = readFileSync('web/ui.ts', 'utf8')
  assert.match(uiTs, /const task=save\(v\);if\(task\?\.catch\)task\.catch\(fail\)/)
  assert.match(uiTs, /if\(!Number\.isFinite\(n\)\|\|n<=0\)return '0 B'/)
  assert.match(uiTs, /a\[href\],input:not\(:disabled\),textarea:not\(:disabled\)/)
  assert.match(uiTs, /if\(!inDialog\)\{stop\(e\);/)
  assert.match(uiTs, /event\.key==='Home'\?0:event\.key==='End'/)
  assert.match(uiTs, /clamp\(above\?rect\.top-b\.height-7:rect\.bottom\+6,5,Math\.max\(5,innerHeight-b\.height-5\)\)/)
  const panelsTs = readFileSync('web/panels.ts', 'utf8')
  assert.match(panelsTs, /const el=target instanceof Element\?target:\(target as any\)\?\.parentElement/)
})

test('Sidebar scroll preservation: renderSidebar captures scrollTop before replaceChildren detaches previous list', async (t) => {
  const saved: Record<string, any> = {
    document: globalThis.document,
    window: globalThis.window,
    matchMedia: globalThis.matchMedia,
    localStorage: globalThis.localStorage,
    location: globalThis.location,
    Node: globalThis.Node,
  }
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete (globalThis as any)[k]
      else (globalThis as any)[k] = v
    }
  })

  class FakeNode {}
  ;(globalThis as any).Node = FakeNode
  function makeEl(tag: string) {
    const el: any = Object.assign(new FakeNode(), {
      tagName: tag.toUpperCase(),
      className: '',
      dataset: {},
      style: { setProperty() {} },
      attributes: {} as Record<string, string>,
      children: [] as any[],
      scrollTop: 0,
      setAttribute(k: string, v: string) {
        this.attributes[k] = String(v)
        if (k === 'class') this.className = String(v)
        if (k.startsWith('data-')) {
          const prop = k.slice(5).replace(/-([a-z])/g, (_: string, c: string) => c.toUpperCase())
          this.dataset[prop] = String(v)
        }
      },
      getAttribute(k: string) { return this.attributes[k] ?? null },
      removeAttribute(k: string) { delete this.attributes[k] },
      hasAttribute(k: string) { return k in this.attributes },
      toggleAttribute(k: string, force?: boolean) {
        if (force === false) delete this.attributes[k]
        else this.attributes[k] = ''
      },
      classList: {
        add() {},
        remove() {},
        toggle() {},
        contains() { return false },
      },
      append(...nodes: any[]) {
        for (const n of nodes.flat(Infinity)) {
          if (n == null || n === false) continue
          if (typeof n === 'object') n.parentElement = el
          this.children.push(n)
        }
      },
      replaceChildren(...nodes: any[]) {
        // Simulate real browser behavior: detaching an element resets its scrollTop to 0!
        for (const child of this.children) {
          if (child && typeof child === 'object') {
            child.parentElement = null
            child.scrollTop = 0
          }
        }
        this.children = []
        this.append(...nodes)
      },
      querySelector(sel: string): any {
        const cls = sel.startsWith('.') ? sel.slice(1) : null
        for (const child of this.children) {
          if (!child || typeof child !== 'object') continue
          if (cls && String(child.className || '').split(/\s+/).includes(cls)) return child
          const hit = child.querySelector?.(sel)
          if (hit) return hit
        }
        return null
      },
      querySelectorAll() { return [] },
      getClientRects() { return [] },
      addEventListener() {},
      removeEventListener() {},
    })
    return el
  }

  const sidebarRoot = makeEl('aside')
  const docEl = makeEl('html')
  ;(globalThis as any).localStorage = { getItem: () => null, setItem() {}, removeItem() {} }
  ;(globalThis as any).matchMedia = () => ({ matches: false })
  ;(globalThis as any).location = { origin: 'http://localhost', pathname: '/', hash: '', href: 'http://localhost/' }
  ;(globalThis as any).window = globalThis
  ;(globalThis as any).document = {
    hidden: false,
    documentElement: docEl,
    body: makeEl('body'),
    createElement: (tag: string) => makeEl(tag),
    createElementNS: (_ns: string, tag: string) => makeEl(tag),
    createTextNode: (text: string) => Object.assign(new FakeNode(), { nodeType: 3, textContent: text }),
    querySelector: (sel: string) => (sel === '#sidebar' ? sidebarRoot : null),
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  }

  const { S } = await import('../../public/state.js')
  const { renderSidebar } = await import('../../public/navigation.js')

  const savedDoc = S.doc
  const savedTeam = S.team
  const savedPageId = S.pageId
  t.after(() => {
    S.doc = savedDoc
    S.team = savedTeam
    S.pageId = savedPageId
  })

  S.doc = {
    version: 1,
    workspace: 'Test',
    home: 'p1',
    favorites: [],
    pages: {
      p1: { id: 'p1', title: 'Page 1', parent: null, blocks: [], order: 0 },
      p2: { id: 'p2', title: 'Page 2', parent: null, blocks: [], order: 1 },
    },
    dbs: {},
  }
  S.pageId = 'p1'

  let activeTab = 'home'
  S.team = {
    public: false,
    info: { areas: { p1: 'private', p2: 'private' }, canCreate: true },
    workspaceButton: () => makeEl('button'),
    profileButton: () => makeEl('button'),
    sidebar: () => {
      const list = makeEl('div')
      list.className = 'side-list bl-side-list'
      list.dataset.tab = activeTab
      return { list, tabs: makeEl('div') }
    },
  }

  // Initial render on 'home' tab
  renderSidebar()
  const firstList = sidebarRoot.querySelector('.side-list')
  assert.ok(firstList)
  firstList.scrollTop = 380

  // Clicking another page re-renders sidebar on the same tab -> must keep scrollTop = 380
  S.pageId = 'p2'
  renderSidebar()
  const secondList = sidebarRoot.querySelector('.side-list')
  assert.ok(secondList)
  assert.notEqual(secondList, firstList)
  assert.equal(firstList.scrollTop, 0) // detached list was zeroed by browser
  assert.equal(secondList.scrollTop, 380)

  // Switching to another tab ('chat') -> must reset scrollTop to 0
  activeTab = 'chat'
  renderSidebar()
  const chatList = sidebarRoot.querySelector('.side-list')
  assert.equal(chatList.scrollTop, 0)

  // Standalone mode (no S.team, undefined dataset.tab) also preserves scrollTop
  S.team = null
  renderSidebar()
  const localFirst = sidebarRoot.querySelector('.side-list')
  localFirst.scrollTop = 240
  renderSidebar()
  const localSecond = sidebarRoot.querySelector('.side-list')
  assert.equal(localFirst.scrollTop, 0)
  assert.equal(localSecond.scrollTop, 240)
})

test('Wave 18 (AI): stream() handles blank NDJSON keepalive lines & unterminated final packet, plus AI client guards', async (t) => {
  const { readFileSync } = await import('node:fs')
  const savedFetch = globalThis.fetch
  const savedLocation = globalThis.location
  const savedDocument = globalThis.document
  t.after(() => {
    globalThis.fetch = savedFetch
    if (savedLocation === undefined) delete (globalThis as any).location
    else (globalThis as any).location = savedLocation
    if (savedDocument === undefined) delete (globalThis as any).document
    else (globalThis as any).document = savedDocument
  })

  ;(globalThis as any).location = { origin: 'http://localhost', pathname: '/', hash: '', href: 'http://localhost/' }
  ;(globalThis as any).document = { querySelector: () => null, querySelectorAll: () => [] }
  const aiBundle = await build({ entryPoints: ['client/ai-config.ts'], bundle: true, format: 'esm', write: false })
  const { stream } = await import(
    'data:text/javascript;base64,' + Buffer.from(aiBundle.outputFiles[0].contents).toString('base64')
  )

  const payload = [
    '\r\n',
    JSON.stringify({ progress: '分析任务', activity: { kind: 'start', label: '分析任务' } }) + '\n',
    '   \n',
    JSON.stringify({ text: '第一段' }) + '\n',
    JSON.stringify({ text: '第二段' }) + '\n',
    // Final packet intentionally lacks trailing newline
    JSON.stringify({ finished: { chat: '0123456789abcdef01234567', sources: [] } }),
  ].join('')

  ;(globalThis as any).fetch = async () =>
    new Response(
      new ReadableStream({
        start(ctrl) {
          ctrl.enqueue(new TextEncoder().encode(payload))
          ctrl.close()
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/x-ndjson', 'X-Boundless-Chat-Id': '0123456789abcdef01234567' } },
    )

  const painted: string[] = []
  const steps: string[] = []
  let seenChatId = ''
  const out = await stream(
    { prompt: 'hi', mode: 'chat' },
    new AbortController().signal,
    (all) => painted.push(all),
    (label) => steps.push(label),
    (id) => (seenChatId = id),
  )
  assert.equal(out.answer, '第一段第二段')
  assert.equal(out.chat, '0123456789abcdef01234567')
  assert.equal(seenChatId, '0123456789abcdef01234567')
  assert.deepEqual(steps, ['分析任务'])
  assert.equal(painted.at(-1), '第一段第二段')

  const aiCfgTs = readFileSync('client/ai-config.ts', 'utf8')
  assert.match(aiCfgTs, /没有匹配的模型/)
  assert.match(aiCfgTs, /请求上限需要是 0 至 100000 的整数/)
  assert.match(aiCfgTs, /请填写技能名称/)

  const composerTs = readFileSync('client/composer.ts', 'utf8')
  assert.match(composerTs, /field\.appendText = \(text: string\) => \{[\s\S]*syncPlaceholder\(\)/)

  const chatTs = readFileSync('client/chat.ts', 'utf8')
  assert.match(chatTs, /consents\.set\(pid, prevConsent\)/)
  assert.match(chatTs, /if \(!s \|\| !paneLive\(view\.pane\)\) return/)

  const inlineTs = readFileSync('client/inline.ts', 'utf8')
  assert.match(inlineTs, /if \(S\.team\.info\.aiBlocked\[p\.id\]\) return toast\('此页已关闭向第三方模型发送内容'\)/)
  assert.match(inlineTs, /if \(!live \|\| !S\.team\.canEdit\(live\)\) throw Error\('页面不可编辑'\)/)

  const tasksTs = readFileSync('client/tasks.ts', 'utf8')
  assert.match(tasksTs, /const audioModel = active\('audio'\)/)
  assert.match(tasksTs, /转写失败，可重试或重录/)
  assert.match(tasksTs, /S\.team\.info\.dbRoles\?\.\[id\] !== 5/)

  const attachTs = readFileSync('client/attachments.ts', 'utf8')
  assert.match(attachTs, /entry\.abort\.abort\(\)\s+entry\.abort = new AbortController\(\)/)
})

test('Wave 19 (AI Native Charts): previewModel maps chart/chart_value/title-group and vertical column chart is supported end-to-end', async () => {
  const { readFileSync } = await import('node:fs')
  const draftModelBundle = await build({
    entryPoints: ['client/draft-model.ts'],
    bundle: true,
    format: 'esm',
    write: false,
  })
  const { previewModel } = await import(
    'data:text/javascript;base64,' + Buffer.from(draftModelBundle.outputFiles[0].contents).toString('base64')
  )
  const doc: any = { pages: {}, dbs: {} }
  const model = previewModel(doc, 'chart_db', [
    {
      tool: 'create_database',
      database: 'chart_db',
      target: 'p1',
      arguments: {
        page_id: 'p1',
        title: '季度营收',
        title_column: '季度',
        layout: 'chart',
        chart: 'column',
        group_by: '季度',
        chart_value: '营收',
        columns: [{ name: '营收', type: 'number' }],
      },
    },
    {
      tool: 'create_record',
      database: 'chart_db',
      target: 'r1',
      arguments: { database_id: 'chart_db', title: 'Q1', properties: { 营收: 120 } },
    },
    {
      tool: 'create_record',
      database: 'chart_db',
      target: 'r2',
      arguments: { database_id: 'chart_db', title: 'Q2', properties: { 营收: 260 } },
    },
  ])
  assert.equal(model.active.layout, 'chart')
  assert.equal(model.active.chart, 'column')
  assert.equal(model.group?.id, 'title')
  assert.equal(model.active.chartValue, 'field-1')
  assert.equal(model.rows.length, 2)

  // Also test create_view streaming preview with chart_value mapping
  const viewModel = previewModel(doc, 'chart_db', [
    {
      tool: 'create_database',
      database: 'chart_db',
      arguments: { title: '季度营收', title_column: '季度', columns: [{ name: '营收', type: 'number' }] },
    },
    {
      tool: 'create_view',
      database: 'chart_db',
      arguments: { database_id: 'chart_db', name: '条形图', layout: 'chart', chart: 'bar', group_by: '季度', chart_value: '营收' },
    },
  ], 1)
  assert.equal(viewModel.active.layout, 'chart')
  assert.equal(viewModel.active.chart, 'bar')
  assert.equal(viewModel.active.chartValue, 'field-1')
  assert.equal(viewModel.group?.id, 'title')

  const layoutsTs = readFileSync('web/layouts.ts', 'utf8')
  assert.match(layoutsTs, /else if\(v\.chart==='column'\)/)
  assert.match(layoutsTs, /div\('column-chart'/)
  const viewsTs = readFileSync('web/views.ts', 'utf8')
  assert.match(viewsTs, /\['bar',L\('条形图','Horizontal bar'\)\],\['column',L\('柱状图','Vertical bar'\)\]/)
  const draftTs = readFileSync('client/draft.ts', 'utf8')
  assert.match(draftTs, /active\.chart === 'column'[\s\S]*bl-draft-columns/)
  const chatTs = readFileSync('client/chat.ts', 'utf8')
  assert.match(chatTs, /column:\s*'柱状图'/)
  assert.match(chatTs, /页面图表视图（条形图、柱状图、折线图或环形图）/)
})

test('Manual chart UX: slash keywords, configureView defaults, inline controls, and empty-state sample seeding', async (t) => {
  const { readFileSync } = await import('node:fs')
  const saved: Record<string, any> = {
    document: globalThis.document,
    window: globalThis.window,
    matchMedia: globalThis.matchMedia,
    localStorage: globalThis.localStorage,
    location: globalThis.location,
    Node: globalThis.Node,
  }
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete (globalThis as any)[k]
      else (globalThis as any)[k] = v
    }
  })

  class FakeNode {}
  ;(globalThis as any).Node = FakeNode
  function makeEl(tag: string) {
    const el: any = Object.assign(new FakeNode(), {
      tagName: tag.toUpperCase(),
      className: '',
      dataset: {},
      style: { setProperty() {} },
      attributes: {} as Record<string, string>,
      children: [] as any[],
      textContent: '',
      disabled: false,
      setAttribute(k: string, v: string) {
        this.attributes[k] = String(v)
        if (k === 'class') this.className = String(v)
        if (k.startsWith('data-')) {
          const prop = k.slice(5).replace(/-([a-z])/g, (_: string, c: string) => c.toUpperCase())
          this.dataset[prop] = String(v)
        }
      },
      getAttribute(k: string) { return this.attributes[k] ?? null },
      removeAttribute(k: string) { delete this.attributes[k] },
      hasAttribute(k: string) { return k in this.attributes },
      toggleAttribute(k: string, force?: boolean) {
        if (force === false) delete this.attributes[k]
        else this.attributes[k] = ''
      },
      classList: {
        add(...cls: string[]) { this._el.className = [this._el.className, ...cls].filter(Boolean).join(' ') },
        remove() {},
        toggle() {},
        contains(c: string) { return this._el.className.split(/\s+/).includes(c) },
        _el: null as any,
      },
      append(...nodes: any[]) {
        for (const n of nodes) {
          if (n == null || n === false) continue
          if (typeof n === 'string' || typeof n === 'number') {
            this.children.push({ nodeType: 3, textContent: String(n) })
          } else {
            this.children.push(n)
          }
        }
      },
      replaceChildren(...nodes: any[]) { this.children = []; this.append(...nodes) },
      listeners: {} as Record<string, any[]>,
      addEventListener(type: string, fn: any) { (this.listeners[type] ||= []).push(fn) },
      removeEventListener() {},
      closest() { return null },
      getBoundingClientRect() { return { left: 0, top: 0, right: 100, bottom: 30, width: 100, height: 30 } },
      querySelector() { return null },
      querySelectorAll() { return [] },
    })
    el.classList._el = el
    return el
  }
  const allNodes = (root: any): any[] => {
    const out: any[] = []
    const walk = (n: any) => {
      if (!n || typeof n !== 'object') return
      out.push(n)
      if (Array.isArray(n.children)) for (const c of n.children) walk(c)
    }
    walk(root)
    return out
  }
  const textOf = (root: any): string =>
    allNodes(root).map((n) => (n.nodeType === 3 ? n.textContent : '')).join('')

  const body = makeEl('body')
  const head = makeEl('head')
  const docEl = makeEl('html')
  const toastEl = makeEl('div')
  ;(globalThis as any).document = {
    documentElement: docEl,
    body,
    head,
    createElement: (tag: string) => makeEl(tag),
    createElementNS: (_ns: string, tag: string) => makeEl(tag),
    createTextNode: (txt: string) => ({ nodeType: 3, textContent: String(txt) }),
    getElementById: (id: string) => id === 'toast' ? toastEl : null,
    querySelector: (sel: string) => sel === '#toast' ? toastEl : null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true },
  }
  ;(globalThis as any).window = { addEventListener() {}, removeEventListener() {}, innerWidth: 1280, innerHeight: 800 }
  ;(globalThis as any).matchMedia = () => ({ matches: false, addEventListener() {} })
  ;(globalThis as any).localStorage = { getItem: () => null, setItem() {}, removeItem() {} }
  ;(globalThis as any).location = { hash: '', origin: 'http://127.0.0.1', href: 'http://127.0.0.1/' }

  const { chartTypeForQuery, configureView } = await import('../../public/editor.js')
  const { renderLayout } = await import('../../public/layouts.js')
  const { S } = await import('../../public/state.js')
  const { col, createDB, newPage } = await import('../../public/model.js')

  assert.equal(chartTypeForQuery('柱状图'), 'column')
  assert.equal(chartTypeForQuery('column'), 'column')
  assert.equal(chartTypeForQuery('图表'), 'column')
  assert.equal(chartTypeForQuery(''), 'column')
  assert.equal(chartTypeForQuery('条形图'), 'bar')
  assert.equal(chartTypeForQuery('bar'), 'bar')
  assert.equal(chartTypeForQuery('折线图'), 'line')
  assert.equal(chartTypeForQuery('line'), 'line')
  assert.equal(chartTypeForQuery('环形图'), 'donut')
  assert.equal(chartTypeForQuery('饼图'), 'donut')
  assert.equal(chartTypeForQuery('pie'), 'donut')

  // configureView on a minimal DB adds a select category column and defaults to column chart
  const minimalDb: any = { id: 'db-min', columns: [col('title', '名称')] }
  const minView = configureView(minimalDb, 'chart')
  assert.equal(minView.layout, 'chart')
  assert.equal(minView.chart, 'column')
  assert.equal(minimalDb.columns.length, 2)
  assert.equal(minimalDb.columns[1].type, 'select')
  assert.equal(minimalDb.columns[1].options.length, 3)
  assert.equal(minView.group, minimalDb.columns[1].id)

  // configureView on an existing DB auto-selects existing select & number columns and respects opts.chart
  const salesCat = col('select', '渠道', undefined, { options: [{ name: '线上', color: 'blue' }] })
  const salesNum = col('number', '销售额')
  const existingDb: any = { id: 'db-sales', columns: [col('title', '项目'), salesCat, salesNum] }
  const donutView = configureView(existingDb, 'chart', '环形图', { chart: 'donut' })
  assert.equal(donutView.chart, 'donut')
  assert.equal(donutView.group, salesCat.id)
  assert.equal(donutView.chartValue, salesNum.id)

  // Behavioral test of renderLayout(ctx) for chart: empty state, sample seeding, filtered empty, populated, and locked
  const savedDoc = S.doc
  const savedRender = S.render
  const savedCommit = S.commit
  const savedTeam = S.team
  t.after(() => {
    S.doc = savedDoc
    S.render = savedRender
    S.commit = savedCommit
    S.team = savedTeam
  })
  S.team = { change(_label: any, fn: any) { fn() } }
  const page = newPage('图表测试页')
  S.doc = { schema: 1, name: '无界笔记', home: page.id, pages: { [page.id]: page }, dbs: {}, favorites: [] }
  S.render = () => {}
  S.commit = () => {}
  const catCol = col('select', '分类', undefined, { options: [{ name: '分类 A', color: 'blue' }, { name: '分类 B', color: 'green' }, { name: '分类 C', color: 'orange' }] })
  const valCol = col('number', '数值')
  const dbBlock = createDB(S.doc, page, '示例图表', [col('title', '名称'), catCol, valCol])
  const db = S.doc.dbs[dbBlock.db]
  const chartView = configureView(db, 'chart', '柱状图', { chart: 'column' })
  dbBlock.views = [chartView, { id: 'v-tbl', name: '数据表', layout: 'table', filters: [], sorts: [], hidden: [], widths: {}, wrap: {}, calc: {} }]

  const makeCtx = (rows: any[], extra: Record<string, any> = {}) => ({
    p: page,
    b: dbBlock,
    v: chartView,
    db,
    rows,
    cols: db.columns,
    locked: false,
    configLocked: false,
    add() {},
    open() {},
    ...extra,
  })

  // 1. Truly empty DB shows inline quick controls + 3 onboarding buttons
  const emptyPanel = renderLayout(makeCtx([]))
  const emptyNodes = allNodes(emptyPanel)
  assert.ok(emptyNodes.some((n) => n.dataset?.chartControl === 'type'))
  assert.ok(emptyNodes.some((n) => n.dataset?.chartControl === 'group'))
  assert.ok(emptyNodes.some((n) => n.dataset?.chartControl === 'measure'))
  const sampleBtn = emptyNodes.find((n) => n.tagName === 'BUTTON' && textOf(n).includes('填入示例数据'))
  assert.ok(sampleBtn, 'Empty chart should expose sample data button')
  assert.ok(emptyNodes.some((n) => n.tagName === 'BUTTON' && textOf(n).includes('切到数据表录入')))

  // 2. Clicking "填入示例数据" seeds 3 records with category & numeric values
  for (const fn of (sampleBtn.listeners.click || [])) fn({ stopPropagation() {} })
  if (typeof sampleBtn.onclick === 'function') sampleBtn.onclick({ stopPropagation() {} })
  assert.equal(db.order.length, 3)
  const seededRows = db.order.map((id: string) => S.doc.pages[id])
  assert.deepEqual(seededRows.map((r: any) => r.props[catCol.id]), ['分类 A', '分类 B', '分类 C'])
  assert.deepEqual(seededRows.map((r: any) => r.props[valCol.id]), [120, 185, 95])

  // 3. Filtered-empty view (db has rows, filtered rows = 0) does NOT offer sample seeding
  const filteredPanel = renderLayout(makeCtx([]))
  const filteredNodes = allNodes(filteredPanel)
  assert.ok(textOf(filteredPanel).includes('没有符合条件的记录'))
  assert.ok(!filteredNodes.some((n) => n.className?.includes('chart-empty-actions')))

  // 4. Populated chart renders .column-chart with 3 bars & inline controls; configLocked hides controls
  const populatedPanel = renderLayout(makeCtx(seededRows))
  const popNodes = allNodes(populatedPanel)
  assert.ok(popNodes.some((n) => n.className?.includes('column-chart')))
  assert.equal(popNodes.filter((n) => n.className?.includes('col-item')).length, 3)

  const lockedPanel = renderLayout(makeCtx(seededRows, { configLocked: true }))
  assert.ok(!allNodes(lockedPanel).some((n) => n.className?.includes('chart-controls')))

  // 5. Verify slash keywords, paired table view, and top-level view settings chart entries
  const editorTs = readFileSync('web/editor.ts', 'utf8')
  assert.match(editorTs, /柱状图 条形图 折线图 环形图 饼图 bar column line donut pie/)
  assert.match(editorTs, /newView\('table',L\('数据表','Table'\)\)/)
  const viewsTs = readFileSync('web/views.ts', 'utf8')
  assert.match(viewsTs, /viewItem\('chart',L\('图表类型','Chart type'\)/)
  assert.match(viewsTs, /viewItem\('hash',L\('统计值','Measure'\)/)
  assert.match(viewsTs, /if\(kind==='chart'\)\{/)
})

test('Motion craft wave: opaque side peek/modals, chart grow/draw animations, settings/template/sidebar transitions', async () => {
  const { readFileSync } = await import('node:fs')
  const motionTs = readFileSync('web/motion.ts', 'utf8')
  const motionCss = readFileSync('public/motion.css', 'utf8')
  const layoutsTs = readFileSync('web/layouts.ts', 'utf8')
  const settingsTs = readFileSync('client/settings.ts', 'utf8')
  const templatesTs = readFileSync('web/templates.ts', 'utf8')
  const navTs = readFileSync('web/navigation.ts', 'utf8')

  // 1. Side peek slides fully opaque (no double-exposure bleed); center peek separates scrim & card opacity
  assert.match(motionTs, /overlay\.style\.opacity='1'[\s\S]*panel\.style\.transform='translateX\('\+\(100\*\(1-p\)\)\+'%\)'/)
  assert.match(motionTs, /panel\.style\.opacity=String\(Math\.min\(1,p\*2\.8\)\)/)
  // 2. Modals animate backdrop backgroundColor independently from solid modal box (enter & exit)
  assert.match(motionTs, /animateUI\(dim,\[\{backgroundColor:'rgba\(0,0,0,0\)'\},\{backgroundColor:veil\}\],175/)
  assert.match(motionTs, /if\(kind==='modal'&&!box\.classList\.contains\('lightbox'\)\)/)
  // 3. Popovers front-load opacity and database view switch avoids dim flash (.74 floor)
  assert.match(motionTs, /\{opacity:0,transform:start\},\{opacity:1,offset:\.36\}/)
  assert.match(motionTs, /animateUI\(root\.querySelector\('\.db-canvas'\),\[\{opacity:\.74/)
  // 4. Complete chart animations: column grow-col, line draw-line + pop-dot, staggered bars/values/legends
  assert.match(layoutsTs, /class:'line-path',pathLength:'100'/)
  assert.match(layoutsTs, /class:'line-dot',style:'--i:'/)
  assert.match(layoutsTs, /setProperty\('--i'/)
  assert.match(motionCss, /@keyframes grow-col\{from\{transform:scaleY\(0\)\}to\{transform:scaleY\(1\)\}\}/)
  assert.match(motionCss, /@keyframes draw-line\{from\{stroke-dashoffset:100\}to\{stroke-dashoffset:0\}\}/)
  assert.match(motionCss, /@keyframes pop-dot\{from\{transform:scale\(0\);opacity:0\}to\{transform:scale\(1\);opacity:1\}\}/)
  // 5. Settings tab switch, template preview switch, and sidebar tree expand animations
  assert.match(settingsTs, /if \(switching\) animateUI\(inner,/)
  assert.match(templatesTs, /if\(renderedId&&renderedId!==tpl\.id\)\{[\s\S]*animateUI\(previewEl,/)
  assert.match(navTs, /if\(arrowSvg\)animateUI\(arrowSvg,/)
  assert.match(navTs, /data-parent-id/)
})

test('Motion craft wave 2: atomic theme swap, AI dock exit/morph geometry, collision-free toggle/group/sidebar reveals, version history & format bar', async () => {
  const { readFileSync } = await import('node:fs')
  const motionCss = readFileSync('public/motion.css', 'utf8')
  const uiTs = readFileSync('web/ui.ts', 'utf8')
  const motionTs = readFileSync('web/motion.ts', 'utf8')
  const editorTs = readFileSync('web/editor.ts', 'utf8')
  const databaseTs = readFileSync('web/database.ts', 'utf8')
  const layoutsTs = readFileSync('web/layouts.ts', 'utf8')
  const navTs = readFileSync('web/navigation.ts', 'utf8')
  const sidebarTs = readFileSync('client/sidebar.ts', 'utf8')
  const panelsTs = readFileSync('client/panels.ts', 'utf8')
  const agentCss = readFileSync('client/agent.css', 'utf8')
  const teamCss = readFileSync('client/team.css', 'utf8')
  const membersTs = readFileSync('client/members.ts', 'utf8')
  const historyTs = readFileSync('web/history.ts', 'utf8')

  // 1. Atomic theme switch suppresses lingering button/card CSS transitions
  assert.match(motionCss, /:root\[data-theme-switching\] \*/)
  assert.match(uiTs, /rootEl\.setAttribute\('data-theme-switching',''\)/)
  assert.match(uiTs, /requestAnimationFrame\(\(\)=>rootEl\.removeAttribute\('data-theme-switching'\)\)/)

  // 2. AI dock close preserves chat layout via data-exiting-pane and disables re-triggered child keyframes
  assert.match(panelsTs, /if \(paneKind\) pane\.setAttribute\?\.\('data-exiting-pane', paneKind\)/)
  assert.match(agentCss, /\.bl-pane:is\(\[data-pane='chat'\], \[data-exiting-pane='chat'\]\):not\(\.bl-chat-page\) \.bl-hello/)
  assert.match(agentCss, /\.bl-panel-exit \*,[\s\S]*animation: none !important;/)

  // 3. AI Dock <-> Float morph bottom-anchors welcome / bottom-pinned feed
  assert.match(panelsTs, /add\(body, 'feed', 'pane', bodyPinned \? 'bottom' : 'center'\)/)
  assert.match(panelsTs, /now\.align === 'bottom'[\s\S]*prior\.top \+ prior\.height - dest\.height/)

  // 4. Toggle & grouped table expand guard against downward-slide overlap + rotate chevrons smoothly
  assert.match(motionTs, /if\(y<-8\)openedDown=true/)
  assert.match(motionTs, /if\(removed\.length===1\)/)
  assert.match(editorTs, /\.toggle-marker svg'\)[\s\S]*animateUI\(svg/)
  assert.match(databaseTs, /if\(dy<-8\)openedDown=true/)
  assert.match(databaseTs, /entry\.item\.kind!=='add'/)
  assert.match(databaseTs, /data-group-key/)
  assert.match(layoutsTs, /data-group-key/)
  assert.doesNotMatch(motionCss, /rotate\(-2deg\)/)

  // 5. Sidebar section/space collapse FLIPs sections & utility block and rotates chevrons
  assert.match(navTs, /export function markSectionToggle/)
  assert.match(navTs, /reorder\(oldSections,root,'\[data-section\]','section',215\)/)
  assert.match(sidebarTs, /markSectionToggle\('section', key, !!closed\)/)
  assert.match(sidebarTs, /markSectionToggle\('space', space\.id, !!closed\)/)
  assert.match(sidebarTs, /'data-section': '__utility'/)

  // 6. Version history keeps prior content dimmed during async revision switch + glides new content in
  assert.match(membersTs, /preview\.style\.opacity = '0\.6'/)
  assert.match(membersTs, /if \(switching\) animateUI\(preview,/)
  assert.match(historyTs, /preview\.style\.opacity='0\.6'/)
  assert.match(historyTs, /if\(switching\)animateUI\(preview,/)

  // 7. Floating format bar front-loads opacity (bl-pop-in) and reveal() avoids washed-out dim start
  assert.match(teamCss, /@keyframes bl-pop-in/)
  assert.match(teamCss, /animation: bl-pop-in 0\.165s/)
  assert.match(motionTs, /opacity:\.55,translate:x\+'px '\+y\+'px'\},\{opacity:1,offset:\.45\}/)
})

test('Button motion craft 10-round suite: tactile physics, asymmetric star, emerald copy check, chevrons, AI FAB/submit, macOS switch, reduced-motion still', async () => {
  const { readFileSync } = await import('node:fs')
  const motionCss = readFileSync('public/motion.css', 'utf8')
  const motionTs = readFileSync('web/motion.ts', 'utf8')
  const navTs = readFileSync('web/navigation.ts', 'utf8')
  const editorTs = readFileSync('web/editor.ts', 'utf8')
  const layoutsTs = readFileSync('web/layouts.ts', 'utf8')
  const appTs = readFileSync('web/app.ts', 'utf8')
  const historyTs = readFileSync('web/history.ts', 'utf8')
  const sidebarCss = readFileSync('client/sidebar.css', 'utf8')
  const teamCss = readFileSync('client/team.css', 'utf8')
  const agentCss = readFileSync('client/agent.css', 'utf8')
  const teamTs = readFileSync('client/team.ts', 'utf8')
  const widgetsTs = readFileSync('client/widgets.ts', 'utf8')
  const membersTs = readFileSync('client/members.ts', 'utf8')

  // R1: universal dropdown chevron (excluding disclosure toggles), primary/danger glow, asymmetric star, flashCopied
  assert.match(motionCss, /:not\(\.section-text,\.group-label,\.toggle-marker\)\[aria-expanded=true\]>\.i-down/)
  assert.match(motionCss, /\.btn\.primary:not\(:disabled\):hover\{box-shadow:/)
  assert.match(motionTs, /export function flashCopied/)
  assert.match(navTs, /const adding=!fav\(p\)/)
  assert.match(teamTs, /flashCopied\(t\)/)

  // R2: sidebar tab directional glide + staggered section hover buttons + .bl-ai-new hover
  assert.match(navTs, /prevTab!==list\.dataset\.tab/)
  assert.match(sidebarCss, /\.bl-ai-new:hover > \.ic/)
  assert.match(motionCss, /@keyframes side-act-in/)

  // R3: editor page-emoji lift, doc-options/block-handle glide, code language chevron + active wrap + copy check, todo ring
  assert.match(editorTs, /code-lang/)
  assert.match(editorTs, /code-copy/)
  assert.match(motionCss, /\.page-emoji:not\(:disabled\):hover/)

  // R4: format bar active blue pill, skill edit pen slide, AI edit sparkle hover, submenu chevron nudge, slash icon lift
  assert.match(teamCss, /\.bl-format-row \.icon-btn\.blue/)
  assert.match(teamCss, /\.bl-format \.bl-ai-edit:hover \.bl-mini-ai/)
  assert.match(motionCss, /\.submenu-trigger:hover>\.i-right/)
  assert.match(motionCss, /\.slash-item:hover \.block-type-icon/)

  // R5: cohesive .new-split press & glow + right-anchored .db-search unfurl
  assert.match(motionCss, /\.new-split:has\(button:not\(:disabled\):active\)/)
  assert.match(motionTs, /sb\.style\.transformOrigin='right center'/)

  // R6: .open-row slide-in, .card-actions slide-in, .record-card micro-lift, reliable chart pop(target)
  assert.match(motionCss, /@keyframes open-row-in/)
  assert.match(layoutsTs, /pop\(target,\[label\(L\('图表类型'/)

  // R7: directional peek stepping with disabled bounds + collision-free inline database collapse
  assert.match(appTs, /prevBtn\.disabled=idx<=0/)
  assert.match(motionTs, /dir<0\?-10:10/)
  assert.match(motionTs, /if\(!expand\)\{[\s\S]*peers\.slice\(0,18\)/)

  // R8: AI FAB float/tilt/glow, welcome mark bounce, composer submit pop/launch & stop pop-in
  assert.match(teamCss, /\.bl-floating-ai:hover \{[\s\S]*translate: 0 -2px/)
  assert.match(agentCss, /\.bl-askbox \.bl-compose-actions \.bl-submit:not\(:disabled\):hover > \.ic/)

  // R9: macOS switch knob elongation, modal close rotate, template icon bounce, clip()/share/history flashCopied
  assert.match(motionCss, /\[role=switch\]:not\(:disabled\):active \.knob\{width:15px\}/)
  assert.match(motionCss, /:is\(\.modal-head,\.bl-set-head\) \.icon-btn:has\(>\.i-x\)/)
  assert.match(widgetsTs, /flashCopied\(b\)/)
  assert.match(membersTs, /flashCopied\(b\)/)
  assert.match(historyTs, /flashCopied\(t\)/)

  // R10: clean standalone settings switch, light-mode emerald contrast, moving() respects data-still
  assert.match(motionCss, /\.bl-set-row-control>\[role=switch\]\{background:transparent!important/)
  assert.match(motionCss, /\[data-theme='light'\] \.copied-ok/)
  assert.match(motionTs, /document\.documentElement\?\.hasAttribute\?\.\('data-still'\)/)
})
