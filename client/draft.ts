import { S, title } from '../public/state.js'
import { layouts, types, colors, dayKey } from '../public/model.js'
import { div, h, btn, ib, icon, span, grow } from '../public/ui.js'
import { plain } from '../public/rich.js'
import { previewModel, databaseKey } from './draft-model'
import { paneLive, changePane, enterDraft, exitDraft } from './panels'
import { richAnswer } from './answer'
import { appendTarget, inlineAppend } from './append-preview'
import { layoutDescription, layoutOperation, layoutModel, fontNames } from './page-context'
import { reveal } from '../public/motion.js'
import { badge, sub, row, quiet } from './widgets'
import type { Data } from './net'

export const tools: Record<string, string> = {
  create_page: '新建页面',
  update_page: '更新页面',
  rewrite_page: '重写整页正文',
  append_markdown: '追加内容',
  edit_block: '编辑段落',
  edit_blocks: '调整页面区块',
  update_block: '修改区块属性',
  update_table: '编辑简单表格',
  format_page: '调整页面排版',
  reorder_blocks: '调整区块顺序',
  replace_text: '替换文字',
  create_database: '新建数据库',
  create_record: '新增记录',
  update_record: '修改记录',
  create_view: '创建视图',
  update_view: '调整视图',
  trash_page: '移入回收站',
  add_property: '新增属性',
}
function tablePreview(
  did: string,
  ops: Data[],
  tabs: Map<string, number>,
  update: () => void,
  selected?: Set<string>,
) {
  const model = previewModel(S.doc, did, ops, tabs.get(did))
  const { columns, schema, views, idx, active, group, rows, name, total, changes, withContext } = model
  type Item = (typeof rows)[number]
  const omit = (item: Item) => item.op && selected && !selected.has(item.key)
  const bar = div('bl-draft-tabs')
  views.forEach((v, index) => {
    const kind = v.layout || 'table'
    const choice = btn(
      kind,
      v.name || layouts[kind]?.[0] || '视图',
      () => {
        tabs.set(did, index)
        update()
      },
      'btn small' + (idx === index ? ' current' : ''),
      '',
      15,
    )
    choice.setAttribute('aria-pressed', String(idx === index))
    bar.append(choice)
  })
  const heading = h('h2', '', icon('table', 22), name)
  const result = div('bl-draft-db', heading, bar)
  const replaced = ops.find((op) => op.tool === 'create_database')?.replaced
  if (replaced != null) result.prepend(sub('将替换原有 ' + replaced + ' 个区块，旧正文可从版本历史恢复。'))
  function property(c: Data, value: string, raw?: any): any {
    if (c.type === 'title') return div('bl-draft-title', icon('page', 16), span('', value || '无标题'))
    if (c.type === 'check' && typeof raw === 'boolean') return icon(raw ? 'checkSquare' : 'square', 16)
    if (c.type === 'multi' && Array.isArray(raw))
      return div(
        'bl-row',
        raw.map((v) => property(c, String(v))),
      )
    if (!value || !['status', 'select', 'multi'].includes(c.type)) return value
    const ref = (c.options || []).findIndex((v: Data) => v.name === value)
    const tint = c.options?.[ref]?.color
    const color = colors.includes(tint)
      ? tint
      : ['blue', 'yellow', 'green', 'purple', 'orange', 'gray'][Math.max(0, ref) % 6]
    return span('bl-draft-tag color-' + color, value)
  }
  function card(item: Item) {
    return div(
      { class: 'bl-draft-record' + (omit(item) ? ' omitted' : ''), dataset: { draftId: item.key } },
      columns
        .filter((c) => c !== group || active.layout !== 'board' || c.type === 'title')
        .map((c) => property(c, item.fields[c.id], item.raw[c.id])),
    )
  }
  function grouped() {
    const groups = new Map<string, Item[]>()
    if (group) for (const opt of group.options || []) groups.set(opt.name, [])
    for (const item of rows) {
      const raw = group ? item.raw[group.id] : null
      const keys = Array.isArray(raw) && raw.length ? raw : [group ? item.fields[group.id] : '']
      for (const key of keys) {
        const value = key || '未分组'
        if (!groups.has(value)) groups.set(value, [])
        groups.get(value)!.push(item)
      }
    }
    if (!groups.size) groups.set('未分组', [])
    return Array.from(groups)
  }
  const idTitle = columns.find((c) => c.type === 'title')?.id || 'title'
  if (active.layout === 'board') {
    result.append(
      div(
        'bl-draft-board',
        grouped().map(([value, cards]) =>
          div(
            'bl-draft-lane',
            row(group ? property(group, value) : value, sub(String(cards.length))),
            cards.map(card),
          ),
        ),
      ),
    )
  } else if (active.layout === 'gallery' || active.layout === 'list') {
    result.append(div('bl-draft-' + active.layout, rows.map(card)))
  } else if (active.layout === 'calendar' || active.layout === 'timeline') {
    const dates = rows.map((item) => ({ item, date: String(item.fields[active.date] || '').slice(0, 10) }))
    const sorted = dates
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date))
      .sort((a, b) => a.date.localeCompare(b.date))
    if (active.layout === 'calendar') {
      const month = (sorted[0]?.date || dayKey()).slice(0, 7)
      const [year, m] = month.split('-').map(Number)
      const offset = (new Date(year, m - 1, 1).getDay() + 6) % 7
      const count = new Date(year, m, 0).getDate()
      const days = div(
        'bl-draft-month',
        Array.from('一二三四五六日', (s) => sub(s)),
      )
      for (let pos = 0; pos < offset; pos++) days.append(div(''))
      for (let d = 1; d <= count; d++) {
        const key = month + '-' + String(d).padStart(2, '0')
        const match = sorted.filter((x) => x.date === key)
        days.append(
          div(
            '',
            sub(String(d)),
            match.map(({ item }) => span('truncate', item.fields[idTitle])),
          ),
        )
      }
      result.append(h('h3', '', year + ' 年 ' + m + ' 月'), div('bl-draft-scroll', days))
      const other = sorted.filter((x) => !x.date.startsWith(month))
      if (other.length) result.append(sub('其他月份 · ' + other.length + ' 条'))
    } else {
      const begin = Date.parse(sorted[0]?.date || dayKey())
      const end = Date.parse(sorted.at(-1)?.date || dayKey())
      const line = div('bl-draft-timeline')
      for (const { item, date } of sorted) {
        const offset = (65 * (Date.parse(date) - begin)) / Math.max(86400000, end - begin)
        line.append(
          row(
            sub(date),
            div(
              'bl-draft-line',
              span({ class: 'truncate', style: { marginLeft: offset + '%' } }, item.fields[idTitle]),
            ),
          ),
        )
      }
      result.append(line)
    }
    if (dates.length > sorted.length)
      result.append(sub('未安排日期 · ' + (dates.length - sorted.length) + ' 条'))
  } else if (active.layout === 'chart') {
    const chartLabel =
      ({ bar: '条形图', column: '柱状图', line: '折线图', donut: '环形图' } as Record<string, string>)[
        active.chart || 'bar'
      ] || '图表'
    const items = grouped().map(([title, cards]) => ({
      title,
      value: active.chartValue
        ? cards.reduce((n, c) => n + (Number(c.raw[active.chartValue]) || 0), 0)
        : cards.length,
    }))
    const max = Math.max(...items.map((x) => Math.abs(x.value)), 1)
    result.append(
      sub(
        chartLabel +
          ' · ' +
          (schema.find((c) => c.id === active.chartValue)?.name || '计数') +
          (group ? ' · 按' + group.name : ''),
      ),
      active.chart === 'column'
        ? div(
            'bl-draft-columns',
            items.map(({ title, value }) =>
              div(
                'bl-draft-col',
                span('bl-sub', String(value)),
                div(
                  'bl-draft-col-bar',
                  span({ style: { height: Math.max(4, (100 * Math.abs(value)) / max) + '%' } }),
                ),
                span('truncate', title),
              ),
            ),
          )
        : div(
            'bl-draft-chart',
            items.map(({ title, value }) =>
              row(
                span('truncate', title),
                div('bl-draft-line', span({ style: { width: (100 * Math.abs(value)) / max + '%' } })),
                String(value),
              ),
            ),
          ),
    )
  } else if (active.layout === 'form') {
    result.append(
      div(
        'bl-draft-form',
        columns.map((c) =>
          div(
            '',
            sub(c.name),
            div('bl-input-ghost', icon(types[c.type]?.[2] || 'text', 16), types[c.type]?.[0] || '输入内容'),
          ),
        ),
      ),
    )
  } else {
    const table = h(
      'table',
      '',
      h(
        'thead',
        '',
        h(
          'tr',
          '',
          columns.map((c) => h('th', '', row(icon(types[c.type]?.[2] || 'text', 15), c.name))),
        ),
      ),
    )
    const body = h('tbody')
    for (const item of rows) {
      body.append(
        h(
          'tr',
          { class: omit(item) ? 'omitted' : '', dataset: { draftId: item.key } },
          columns.map((c) => h('td', '', property(c, item.fields[c.id], item.raw[c.id]))),
        ),
      )
    }
    table.append(body)
    result.append(div('bl-draft-scroll', table))
  }
  const note = withContext
    ? '此视图有 ' + total + ' 条记录'
    : changes
      ? '本次涉及 ' + changes + ' 条记录'
      : '预览表结构 · ' + columns.length + ' 列'
  result.append(
    sub(
      note +
        (selected ? ' · 选中 ' + selected.size + ' 条' : '') +
        (total > rows.length ? ' · 预览前 ' + rows.length + ' 条' : '') +
        (active.filters?.length ? ' · 已筛选' : '') +
        (active.sorts?.length ? ' · 已排序' : ''),
    ),
  )
  return result
}

function designPreview(p: Data, ops: Data[], compare: boolean) {
  const result = div('bl-draft-note bl-design')
  const proposed = layoutModel(p, ops)
  const frame = div('bl-design-body')
  const switcher = div('bl-draft-tabs')
  const change = btn(null, '调整后', () => draw(true), 'btn small')
  const original = btn(null, '原页面', () => draw(false), 'btn small')
  if (compare) switcher.append(change, original)
  switcher.append(grow(), sub(ops.flatMap(layoutDescription).join(' · ')))
  result.append(switcher, frame)
  function piece(b: Data) {
    const type = b.type
    const kind = [
      'text',
      'h1',
      'h2',
      'h3',
      'quote',
      'todo',
      'bullet',
      'number',
      'toggle',
      'code',
      'callout',
      'page',
      'link',
      'database',
      'divider',
    ].includes(type)
      ? type
      : 'object'
    const tint = colors.includes(b.color) ? ' color-' + b.color + (b.bg ? ' bg-mark' : ' fg-mark') : ''
    const node = div('bl-design-line layout-' + kind + tint)
    if (b.depth) node.style.paddingInlineStart = Math.min(5, b.depth) * 16 + 'px'
    if (kind === 'divider') return node
    if (kind === 'link' || kind === 'page') {
      const dest = S.doc.pages[b.page]
      node.append(dest?.icon || icon('page', 16), span('', dest ? title(dest) : '页面链接'))
    } else if (kind === 'database') {
      const table = S.doc.dbs[b.db]
      node.append(
        icon('table', 17),
        span('', table?.title || '数据库'),
        grow(),
        sub(b.views?.[0]?.name || ''),
      )
    } else if (kind === 'object') {
      node.append(
        icon('page', 16),
        span('', b.caption || b.name || b.media?.name || (type === 'table' ? '表格' : '内容块')),
      )
    } else {
      const mark: Data = {
        callout: b.emoji || icon('bulb', 17),
        todo: icon(b.checked ? 'checkSquare' : 'square', 15),
        toggle: icon('right', 15),
        bullet: icon('bullet', 15),
        number: '1.',
      }
      if (mark[kind]) node.append(span('', mark[kind]))
      node.append(span('', plain(b.html || '')))
    }
    return node
  }
  function draw(after: boolean) {
    const next = after ? proposed : p
    for (const el of [original, change]) {
      el.classList.toggle('current', el === (after ? change : original))
      el.setAttribute('aria-pressed', String(el === (after ? change : original)))
    }
    frame.className =
      'bl-design-body' +
      (next.full ? ' wide' : '') +
      (next.small ? ' small' : '') +
      ' font-' +
      (Object.hasOwn(fontNames, next.font) ? next.font : 'default')
    frame.replaceChildren(h('h2', '', next.icon || icon('page', 22), title(next)))
    let group = '',
      pair: HTMLElement[] = []
    for (const block of next.blocks) {
      if (block.columns) {
        if (group !== block.columns) {
          pair = [div(''), div('')]
          frame.append(div('bl-design-columns', pair))
          group = block.columns
        }
        pair[block.side === 1 ? 1 : 0].append(piece(block))
      } else {
        group = ''
        frame.append(piece(block))
      }
    }
    if (frame.isConnected) reveal(frame, 0, 4, 188)
  }
  draw(true)
  return result
}
export function blockAction(op: Data) {
  const actions: Record<string, string> = {
    before: '在上方插入',
    after: '在下方插入',
    replace: '替换区块',
    delete: '删除区块',
    move_before: '移到目标上方',
    move_after: '移到目标下方',
  }
  return actions[op.arguments.action] || tools[op.tool]
}

export function blockName(op: Data, id: string) {
  const b = S.doc.pages[op.target]?.blocks.find((b: Data) => b.id === id)
  if (!b) return '原区块'
  return (
    plain(b.html || '') ||
    b.caption ||
    b.media?.name ||
    (S.doc.pages[b.page] && title(S.doc.pages[b.page])) ||
    b.type
  ).slice(0, 120)
}

function pagePreview(op: Data) {
  const args = op.arguments
  const p = S.doc.pages[op.target || args.page_id]
  const el = div('bl-draft-note')
  const name = op.tool === 'create_page' ? args.title : p ? title(p) : args.title
  el.append(h('h2', '', args.icon || p?.icon || icon('page', 22), name || '页面'))
  if (op.tool === 'update_page') {
    if (args.title != null) el.append(h('ins', '', args.title))
    if (args.icon != null) el.append(sub(args.icon ? '图标 · ' + args.icon : '移除图标'))
  }
  if (op.tool === 'append_markdown' && p) {
    const near = args.after_block_id
      ? p.blocks.find((b: Data) => b.id === args.after_block_id)
      : p.blocks.findLast((b: Data) => b.html)
    if (near?.html) el.append(div('bl-nearby', plain(near.html).slice(-220)))
    el.append(sub(args.after_block_id ? '插入下方' : '追加到页尾'))
  }
  if (op.tool === 'edit_blocks') {
    el.append(sub(blockAction(op) + ' · ' + args.block_ids.length + ' 个区块'))
    for (const id of args.block_ids) {
      const name = blockName(op, id)
      el.append(['delete', 'replace'].includes(args.action) ? h('del', '', name) : div('bl-nearby', name))
    }
    if (args.anchor_id) el.append(sub('移动目标 · ' + blockName(op, args.anchor_id)))
  }
  if (op.tool === 'update_block') {
    el.append(div('bl-nearby', blockName(op, args.block_id)))
    for (const key of ['caption', 'alt', 'language', 'emoji', 'closed']) {
      if (args[key] != null)
        el.append(h('ins', '', key === 'closed' ? (args.closed ? '收起' : '展开') : args[key] || '（清空）'))
    }
  }
  if (op.replaced != null)
    el.append(sub('将替换原有 ' + op.replaced + ' 个区块，旧正文可从版本历史恢复。'))
  if (args.markdown) el.append(div('bl-proposed', richAnswer(args.markdown)))
  if (op.tool === 'update_table') {
    const table = p?.blocks.find((b: Data) => b.id === args.block_id)
    for (const cell of args.cells || []) {
      el.append(sub('第 ' + (cell.row + 1) + ' 行 · 第 ' + (cell.column + 1) + ' 列'))
      const old = table?.cells?.[cell.row]?.[cell.column]
      if (old) el.append(h('del', '', plain(old)))
      el.append(h('ins', '', cell.text || '（清空）'))
    }
    if (args.append_rows?.length) {
      el.append(sub('在表格末尾新增 ' + args.append_rows.length + ' 行'))
      for (const row of args.append_rows) el.append(h('ins', '', row.join('  |  ')))
    }
  }
  if (op.tool === 'edit_block' || op.tool === 'replace_text') {
    const old = p?.blocks.find((b: Data) => b.id === args.block_id)
    const before = args.old ?? (old ? plain(old.html) : '')
    if (op.matches) el.append(sub('替换 ' + op.matches + ' 处 · 涉及 ' + op.blocks.length + ' 个区块'))
    if (before && (args.new != null || args.text != null)) el.append(h('del', '', before))
    if (args.new != null || args.text != null) el.append(h('ins', '', args.new ?? args.text))
    if (args.checked != null) el.append(sub(args.checked ? '标记为已完成' : '标记为未完成'))
    if (args.type) el.append(sub('段落类型 · ' + args.type))
  }
  if (op.tool === 'trash_page') el.append(div('danger', '确认后此页及其子页面会移入回收站'))
  return el
}

export type Draft = {
  operations: Data[]
  status?: string
  selected?: Set<string>
  control?: HTMLElement
  plan?: Data
}

export function previewStage(pane: HTMLElement, visit: (page: Data, options?: Data) => void) {
  const main = document.querySelector<HTMLElement>('#main')!
  const isFull = () => pane.classList.contains('bl-chat-page')
  const stage: HTMLElement = h('section', { class: 'bl-draft-stage', 'aria-label': 'AI 修改预览' })
  const body: HTMLElement = div('bl-draft-body scroller')
  const label = span('bl-draft-label')
  const inline = inlineAppend(pane)
  const modes = new Map<string, number>()
  const footer = div('bl-draft-footer')
  let current: Draft | undefined
  let dismissed: Draft | undefined
  let frame = 0
  let returnFocus: HTMLElement | undefined
  const disabled = new Set<HTMLElement>()
  function enableChat() {
    for (const el of disabled) el.inert = false
    disabled.clear()
  }
  const isOpen = () => stage.isConnected && (stage.parentElement === pane || stage.parentElement === main)
  const single = () =>
    main.clientWidth < (isFull() ? 820 : 316) ||
    (!isFull() && (matchMedia('(max-width:980px)').matches || pane.classList.contains('bl-floating')))
  const close = (instant = false) => {
    inline.clear()
    dismissed = current
    cancelAnimationFrame(frame)
    frame = 0
    const detach = () => {
      exitDraft(stage, instant)
      enableChat()
      pane.classList.remove('bl-preview-open')
      pane.dispatchEvent(new Event('bl:geometry'))
    }
    if (!isOpen()) {
      if (instant) detach()
      return
    }
    if (instant || stage.parentElement === pane) detach()
    else changePane(pane, detach)
  }
  function returnToChat() {
    close()
    if (current?.control?.isConnected) {
      current.control.scrollIntoView({ block: 'nearest', behavior: 'instant' })
      ;(current.control.querySelector<HTMLButtonElement>('button:not([hidden])') || current.control).focus({
        preventScroll: true,
      })
    } else if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true })
    else pane.querySelector<HTMLElement>('.bl-prompt')?.focus({ preventScroll: true })
    returnFocus = undefined
  }
  stage.append(
    div('bl-draft-head', icon('eye', 17), label, grow(), ib('x', '关闭预览', returnToChat)),
    body,
    footer,
  )
  function place() {
    const parent = single() ? pane : main
    if (stage.parentElement === parent) return
    const first = !isOpen()
    const attach = () => {
      if (parent === pane) {
        if (document.activeElement instanceof HTMLElement && pane.contains(document.activeElement))
          returnFocus = document.activeElement
        for (const el of pane.children)
          if (el instanceof HTMLElement && !el.inert) {
            el.inert = true
            disabled.add(el)
          }
      } else enableChat()
      parent.append(stage)
      pane.classList.add('bl-preview-open')
      pane.dispatchEvent(new Event('bl:geometry'))
      if (first) enterDraft(stage, parent === pane)
      if (parent === pane) stage.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
    }
    if (!first || parent === pane) attach()
    else changePane(pane, attach)
  }
  function render() {
    if (!current || !isOpen()) return
    const ops = current.operations
    const offset = body.scrollTop
    const left = Array.from(body.querySelectorAll<HTMLElement>('.bl-draft-scroll,.bl-draft-board')).map(
      (el) => el.scrollLeft,
    )
    const previous = new Set(
      Array.from(body.querySelectorAll<HTMLElement>('[data-draft-id]')).map((x) => x.dataset.draftId),
    )
    const doc = div('bl-draft-doc')
    const tables = new Set<string>()
    const designs = new Set<string>()
    const status = current.plan?.status || current.status || '正在生成'
    label.textContent =
      status === '已执行' ? '已写入 · 修改记录' : status === '正在生成' ? '正在生成预览…' : status + ' · 预览'
    for (const op of ops) {
      if (layoutOperation(op)) {
        if (designs.has(op.target)) continue
        designs.add(op.target)
        const p = S.doc.pages[op.target]
        if (!p || p.trash) doc.append(sub('页面不存在或不可见'))
        else
          doc.append(
            designPreview(
              p,
              ops.filter((x) => layoutOperation(x) && x.target === op.target),
              status === '等待确认',
            ),
          )
        continue
      }
      const did = databaseKey(op)
      if (
        did &&
        [
          'create_database',
          'create_record',
          'update_record',
          'create_view',
          'update_view',
          'add_property',
        ].includes(op.tool)
      ) {
        if (tables.has(did)) continue
        tables.add(did)
        doc.append(
          tablePreview(
            did,
            ops.filter((item) => databaseKey(item) === did),
            modes,
            render,
            current.selected,
          ),
        )
      } else doc.append(pagePreview(op))
    }
    body.replaceChildren(doc)
    body.scrollTop = offset
    body
      .querySelectorAll<HTMLElement>('.bl-draft-scroll,.bl-draft-board')
      .forEach((el, i) => (el.scrollLeft = left[i] || 0))
    for (const el of body.querySelectorAll<HTMLElement>('[data-draft-id]')) {
      if (!previous.has(el.dataset.draftId)) el.classList.add('new')
    }
    const hint =
      status === '已执行' ? '已保存到笔记' : status === '已撤销' ? '已撤销本次修改' : '尚未写入笔记'
    footer.replaceChildren(badge(hint), grow())
    if (status === '已执行') {
      const first = ops[0]
      const pid = S.doc.dbs[first.database]?.page || first.target || first.arguments.page_id
      if (S.doc.pages[pid] && !S.doc.pages[pid].trash)
        footer.append(quiet('打开页面', () => visit(S.doc.pages[pid]), 'arrowUpRight'))
    }
    footer.append(quiet(status === '等待确认' ? '核对操作' : '返回对话', returnToChat, 'comment'))
  }
  function show(draft: Draft, manual = false) {
    if (!paneLive(pane) || !draft.operations.length) return
    if (!manual && (dismissed === draft || (!isOpen() && single()))) return
    const pid = appendTarget(draft.operations)
    if (pid && draft.plan?.status === '已执行') {
      if (manual && !inline.saved(draft, true) && S.doc.pages[pid])
        visit(S.doc.pages[pid], { block: draft.operations[0].block })
      return
    }
    if (current !== draft) {
      if (pid && isOpen() && !isFull() && !single()) close(true)
      inline.clear()
      modes.clear()
      body.replaceChildren()
      current = draft
    }
    if (manual) dismissed = undefined
    if (pid && !isFull() && !single() && inline.show(draft, manual)) return
    inline.clear()
    place()
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0
        render()
      })
  }
  const resize = new ResizeObserver(() => {
    if (isOpen() && innerWidth > 1 && innerHeight > 1 && main.clientWidth > 1) place()
  })
  resize.observe(main)
  resize.observe(pane)
  pane.addEventListener(
    'bl:closing',
    () => {
      resize.disconnect()
      close(true)
    },
    { once: true },
  )
  pane.addEventListener('bl:page-change', () => close(true))
  return {
    show,
    close,
    isOpen: () => isOpen() || inline.active(),
    visit,
    settle: (draft: Draft) => {
      const added = appendTarget(draft.operations)
      const present = inline.active(draft)
      if (current === draft) close(true)
      if (added) inline.saved(draft, !present)
    },
    update: (draft: Draft) => {
      if (current === draft && (isOpen() || inline.active(draft))) show(draft)
    },
    cancel: (draft: Draft) => {
      if (current === draft) close()
    },
  }
}
export type Stage = ReturnType<typeof previewStage>
