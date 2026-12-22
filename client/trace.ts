import { S, title } from '../public/state.js'
import { div, h, icon, span } from '../public/ui.js'
import type { Data } from './net'
import { cfg } from './ai-config'
import { face } from './agent-ui'
import { quiet, sub } from './widgets'

const symbols: Record<string, string> = {
  start: 'bulb',
  sources: 'book',
  search: 'search',
  read: 'page',
  query: 'table',
  draft: 'pen',
  review: 'checkSquare',
  checklist: 'checkSquare',
  correction: 'search',
  retry: 'refresh',
  research: 'search',
}

type Visit = (page: Data, options?: Data) => void
function detail(event: Data, visit: Visit) {
  const links = div('bl-trace-links')
  const add = (page: Data, label: string, glyph = 'page') => {
    if (page && !page.trash) links.append(quiet(label, () => visit(page), glyph))
  }
  for (const id of [event.database, ...(event.dbs || [])]) {
    const db = S.doc.dbs[id]
    if (db && !db.trash) add(S.doc.pages[db.page], db.title, 'table')
  }
  for (const pid of event.pages || []) {
    const page = S.doc.pages[pid]
    if (page && !S.team.info.aiBlocked[pid]) add(page, title(page))
  }
  if (event.kind === 'start' && (event.count || event.databases))
    links.append(sub('可用内容 · ' + event.count + ' 页，' + event.databases + ' 个数据库'))
  if (event.kind === 'query' && event.total > event.count)
    links.append(sub('本次读取 ' + event.count + ' 条，匹配 ' + event.total + ' 条'))
  return links
}

function describe(event: Data, op?: Data) {
  if (event.kind === 'search') return '找到 ' + event.count + ' 个相关片段'
  if (event.kind === 'sources') return '整理 ' + event.count + ' 个来源'
  if (event.kind === 'draft') {
    const args = op?.arguments || {}
    const name =
      args.title ||
      args.name ||
      args.column?.name ||
      (S.doc.pages[args.page_id] ? title(S.doc.pages[args.page_id]) : '')
    return event.label + (name ? ' · ' + name : '')
  }
  if (event.kind === 'query') return '读取 ' + event.count + ' 条记录'
  if (event.kind === 'review') return '核对 ' + event.count + ' 项修改的权限与版本'
  if (event.kind === 'read') {
    const page = S.doc.pages[event.pages?.[0]]
    if (page && !page.trash && !S.team.info.aiBlocked[page.id]) return event.label + ' · ' + title(page)
  }
  return event.label
}

export function trace(agent?: string, operations?: Data[], visit: Visit = S.navigate) {
  const profile = cfg.agents.find((entry: Data) => entry.id === agent)
  const style = profile ? profile.avatar || 'classic' : 'dawn'
  const list = div('bl-trace-list')
  const caption = span({ class: 'truncate', role: 'status' }, '正在连接模型…')
  const head = h('summary', '', face(style, 24), caption, icon('right', 13))
  const root = h('details', { class: 'bl-trace working', open: true }, head, list)
  const entries: Data[] = []
  let checklist: HTMLElement | undefined
  const updatePlan = (evt: Data) => {
    if (!checklist) {
      checklist = div('bl-trace-agenda') as HTMLElement
      list.before(checklist)
    }
    const rows = evt.items.map((item: Data) => {
      const done = item.status === 'completed'
      const active = item.status === 'in_progress'
      return h(
        'li',
        { class: done ? 'done' : active ? 'current' : '' },
        span(
          { class: 'bl-trace-dot', 'aria-label': done ? '已完成' : active ? '正在进行' : '待处理' },
          done ? icon('check', 12) : null,
        ),
        span('', item.name),
      )
    })
    checklist.replaceChildren(h('ul', { 'aria-label': '本次任务计划' }, ...rows))
    caption.textContent = evt.label
  }
  let overrides = false
  head.onclick = () => {
    overrides = true
  }
  const step = (evt: Data) => {
    if (evt.kind === 'checklist' && evt.items?.length) {
      if (!checklist) entries.push(evt)
      updatePlan(evt)
      return
    }
    entries.push(evt)
    const info = detail(evt, visit)
    const action = describe(evt, evt.draft || operations?.[evt.index])
    const line = div(
      'bl-trace-row',
      icon(symbols[evt.kind] || 'clock', 15),
      div('bl-trace-item', div('truncate', action), info),
    )
    line.title = action
    list.append(line)
    caption.textContent = action
    if (!overrides && list.children.length > 4) list.scrollTop = list.scrollHeight
  }
  const finish = (error = false) => {
    root.classList.remove('working')
    if (!overrides) root.open = false
    const stats = entries.filter((x) => x.kind === 'search' || x.kind === 'query')
    const total = stats.reduce((n, x) => n + x.count, 0)
    const count = entries.filter((x) => x.kind === 'draft').length
    const text = error
      ? '任务已中断'
      : count
        ? '已整理 ' + count + ' 项修改'
        : stats.length
          ? '查到 ' + total + ' 项结果'
          : '已完成'
    caption.textContent = text + ' · ' + entries.length + ' 步'
    if (!entries.length) root.hidden = true
  }
  return { root, step, finish }
}

export function previousTrace(message: Data, visit: Visit) {
  if (!message.activity?.length) return null
  const ops = message.plan?.operations
  const draftCount = message.activity.filter((x: Data) => x.kind === 'draft').length
  const log = trace(message.agent, ops?.length === draftCount ? ops : undefined, visit)
  for (const event of message.activity) log.step(event)
  log.finish()
  return log.root
}
