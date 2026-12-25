import { S, title } from '../public/state.js'
import {
  h,
  div,
  span,
  grow,
  ib,
  btn,
  item,
  pop,
  pref,
  icon,
  toast,
  fail,
  dismiss,
  closeModal,
  confirmAction,
  promptText,
  prettyTime,
} from '../public/ui.js'
import { send, type Page, type Block, type Data, type Person } from './net'
import {
  row,
  stack,
  sub,
  flex,
  button,
  action,
  quiet,
  badge,
  avatar,
  reactions,
  reactionButton,
  box,
  chooser,
  elText,
  clean,
  layout,
  hide,
} from './widgets'
import { paneLive } from './panels'
import { share } from './members'
import { cfg } from './ai-config'
const notices: Data = {
  request: '申请访问',
  shared: '向你分享了页面',
  edited: '更新了页面',
  mention: '提到了你',
  comment: '发布了评论',
  reply: '回复了你',
  accepted: '接受了建议',
  rejected: '拒绝了建议',
  suggestion: '提出了建议',
  reminder: '提醒',
  agent: '已完成',
  assigned: '将记录分配给你',
}
export const counts = new Map<string, number>()
let liveRefresh: (() => Promise<void>) | undefined
export async function refresh() {
  if (!S.team.public) {
    const data = await send('feed')
    S.team.info.inbox = data.inbox
    S.team.info.upcoming = data.upcoming
    S.team.refreshSidebar('upcoming')
    const el = document.querySelector('#bl-unread')
    if (el) el.textContent = unread()
  }
  await liveRefresh?.()
}
export function unread() {
  const count = S.team.info.inbox.filter((n: Data) => !n.seen && !n.archived).length
  return count > 0 ? String(count) : ''
}
export async function inbox() {
  const view = layout('inbox', '收件箱', [
    quiet('全部已读', async () => {
      await send('inbox', { id: 'all' })
      await refresh()
    }),
    quiet('归档已读', async () => {
      await send('inbox', { archiveRead: true })
      await refresh()
      toast('已归档所有已读通知')
    }),
    ib('settings', '通知设置', () => S.team.settings('通知')),
  ])
  const filter = chooser(
    [
      ['all', '全部动态', { icon: 'inbox' }],
      ['mine', '提及、分配和回复', { icon: 'at' }],
      ['new', '未读', { icon: 'mail' }],
      ['archived', '已归档', { icon: 'archive' }],
    ],
    'all',
    draw,
    '收件箱筛选',
  )
  const list = stack()
  function draw() {
    const rows = S.team.info.inbox.filter((n: Data) =>
      filter.value === 'archived'
        ? n.archived
        : !n.archived &&
          (filter.value === 'new'
            ? !n.seen
            : filter.value === 'mine'
              ? ['mention', 'reply', 'assigned'].includes(n.kind)
              : true),
    )
    list.replaceChildren()
    for (const n of rows) {
      const p = n.pid ? S.doc.pages[n.pid] : undefined
      if (!p && !n.chat) continue
      const open = async () => {
        await send('inbox', { id: n.id })
        if (n.chat) {
          S.team.ai.chatPage(n.chat)
          await refresh()
          return
        }
        if (!p) return
        S.navigate(p)
        if (n.kind === 'request') await share(p)
        else if (n.cid) await comments(p, undefined, '', n.cid)
        else hide()
        await refresh()
      }
      list.append(
        div(
          'bl-entry',
          row(
            n.seen ? null : span('bl-dot'),
            flex(sub(n.name + ' ' + (notices[n.kind] || '有新动态'))),
            ib(n.seen ? 'mail' : 'check', n.seen ? '标为未读' : '标为已读', async () => {
              await send('inbox', { id: n.id, seen: !n.seen })
              await refresh()
            }),
            ib(n.archived ? 'undo' : 'archive', n.archived ? '取消归档' : '归档', async () => {
              await send('inbox', { id: n.id, archive: !n.archived })
              await refresh()
            }),
          ),
          btn(
            null,
            stack(
              h('strong', '', p ? title(p) : 'AI 对话通知'),
              n.msg ? div('bl-clamp', n.msg) : null,
              sub(prettyTime(n.due || n.created, true)),
            ),
            open,
            'bl-feed-link',
          ),
        ),
      )
    }
    if (!list.childElementCount) list.append(div('bl-empty', icon('inbox', 28), sub('暂无新通知')))
  }
  view.content.append(filter, list)
  draw()
  liveRefresh = async () => draw()
  view.pane.addEventListener('bl:closing', () => (liveRefresh = undefined))
  await refresh()
}
export function reminder(p: Page) {
  const due = h('input', { class: 'input', type: 'datetime-local' }),
    text = elText('', '提醒内容', 3)
  const toLocal = (dt: Date) => new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  const setDate = (dt: Date) => {
    due.value = toLocal(dt)
  }
  setDate(new Date(Date.now() + 3600000))
  const atHour = (daysAhead: number, hour: number) => {
    const dt = new Date()
    dt.setDate(dt.getDate() + daysAhead)
    dt.setHours(hour, 0, 0, 0)
    if (dt.getTime() <= Date.now()) dt.setDate(dt.getDate() + 1)
    return dt
  }
  const nextMonday = () => {
    const dt = new Date()
    const diff = ((8 - dt.getDay()) % 7) || 7
    dt.setDate(dt.getDate() + diff)
    dt.setHours(9, 0, 0, 0)
    return dt
  }
  const presets = div(
    'cluster',
    btn(null, '1 小时后', () => setDate(new Date(Date.now() + 3600000)), 'btn small border'),
    btn(null, '今天 18:00', () => setDate(atHour(0, 18)), 'btn small border'),
    btn(null, '明天 9:00', () => setDate(atHour(1, 9)), 'btn small border'),
    btn(null, '下周一 9:00', () => setDate(nextMonday()), 'btn small border'),
  )
  box(
    '提醒我',
    [presets, due, text, sub('到时会出现在收件箱中，也可在侧边栏「日程」查看或取消。')],
    action('设置提醒', async () => {
      if (!(Date.parse(due.value) > Date.now())) throw Error('请选择将来的时间')
      await send('reminder', { page: p.id, due: Date.parse(due.value), text: text.value || title(p) })
      closeModal()
      await refresh()
      toast('提醒已设置')
    }),
  )
}
function quoteRange(block: Element, quote: string, offset?: number | null) {
  if (!quote || offset === null) return
  const rich = block.querySelector('.rich')
  if (!rich) return
  const nodes: { node: Text; pos: number }[] = []
  const walk = document.createTreeWalker(rich, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  let source = '',
    node
  while ((node = walk.nextNode())) {
    if (node.nodeType === Node.TEXT_NODE) {
      nodes.push({ node: node as Text, pos: source.length })
      source += node.textContent || ''
    } else if (node.nodeName === 'BR') source += '\n'
  }
  let start = offset === undefined ? -1 : Array.from(source).slice(0, offset).join('').length
  if (start < 0 || source.slice(start, start + quote.length) !== quote) {
    start = source.indexOf(quote)
    if (start < 0 || source.lastIndexOf(quote) !== start) return
  }
  const end = start + quote.length
  const first = nodes.find(({ node, pos }) => start >= pos && start < pos + node.length)
  const last = nodes.find(({ node, pos }) => end > pos && end <= pos + node.length)
  if (!first || !last) return
  const range = new Range()
  range.setStart(first.node, start - first.pos)
  range.setEnd(last.node, end - last.pos)
  return range
}
export function paintQuotes(p: Page, items: Data[]) {
  if (!('highlights' in CSS) || typeof Highlight === 'undefined') return
  const active = new Highlight()
  for (const thread of items) {
    if (thread.resolved || !thread.quote || thread.parent) continue
    const block = document.querySelector('[data-doc="' + p.id + '"] [data-bid="' + thread.bid + '"]')
    const range = block && quoteRange(block, thread.quote, thread.offset)
    if (range) active.add(range)
  }
  if (active.size) CSS.highlights.set('bl-discussion', active)
  else CSS.highlights.delete('bl-discussion')
}
function jump(p: Page, id: string, quote = '', offset?: number | null) {
  if (!id) return
  const block = document.querySelector<HTMLElement>('[data-doc="' + p.id + '"] [data-bid="' + id + '"]')
  if (block) {
    block.scrollIntoView({ behavior: pref.reduceMotion ? 'instant' : 'smooth', block: 'center' })
    if (quote && 'highlights' in CSS && typeof Highlight !== 'undefined') {
      const range = quoteRange(block, quote, offset)
      if (range) {
        const saved = new Highlight(range)
        saved.priority = 1
        CSS.highlights.set('bl-quote', saved)
        window.setTimeout(() => {
          if (CSS.highlights.get('bl-quote') === saved) CSS.highlights.delete('bl-quote')
        }, 3000)
      }
    }
    if (!pref.reduceMotion)
      block.animate([{ background: 'var(--focus)' }, { background: 'transparent' }], { duration: 1300 })
  }
}
export async function comments(
  p: Page,
  b?: Block,
  quote = '',
  focusId = '',
  suggest = false,
  offset?: number,
) {
  await clean()
  if (!p || !S.doc.pages[p.id]) return
  const role = S.team.role(p)
  const view = layout('comments', '讨论')
  let parent = '',
    state = 'open',
    data: Data = {}
  const list = div('bl-comments')
  const message = elText('', '添加评论，输入 @ 提及协作者', 3)
  const replacement = elText(quote, '建议替换为…', 3)
  const picked = div('bl-quote', quote)
  const header = div('bl-tabs')
  const batch = div('bl-actions')
  const tools = div('bl-row')
  const id = p.id
  function draft() {
    picked.hidden = !picked.textContent
    replacement.hidden = !suggest
    message.placeholder = suggest ? '说明修改理由（可选）' : '添加评论，输入 @ 提及协作者'
    view.bottom.replaceChildren()
    if (role < 2) return view.bottom.append(sub('你可以阅读此页的讨论'))
    const post = action(suggest ? '提交建议' : '发送', async () => {
      if (!message.value.trim() && !suggest) return
      const body = message.value.trim() || '建议修改'
      await send('comment', {
        page: id,
        body,
        block: b?.id,
        quote,
        offset,
        parent,
        replacement: suggest ? replacement.value : undefined,
      })
      parent = ''
      suggest = false
      message.value = ''
      quote = ''
      b = undefined
      state = 'open'
      picked.textContent = ''
      draft()
      await draw()
      view.content.scrollTop = view.content.scrollHeight
    })
    message.onkeydown = (e: KeyboardEvent) => {
      if (e.isComposing || e.key !== 'Enter') return
      const sendKey = pref.enterNewline ? (e.ctrlKey || e.metaKey) : (!e.shiftKey || e.ctrlKey || e.metaKey)
      if (sendKey) {
        e.preventDefault()
        post.click()
      }
    }
    const mention = () => {
      const pick = (name: string) => {
        message.value = message.value.replace(/@$/, '') + '@' + name + ' '
        message.focus()
      }
      const options = [
        ...(data.people || []).map((u: Person) => item(avatar(u), u.name, () => pick(u.name))),
        ...cfg.agents
          .filter(
            (a: Data) =>
              a.owner &&
              a.enabled &&
              (a.trigger === 'mention' || a.events?.includes('mention')) &&
              a.pages?.includes(id),
          )
          .map((a: Data) => item('bulb', a.name, () => pick(a.name), '运行代理')),
      ]
      pop(message, options.length ? options : sub('暂无其他协作者'), { above: true, width: 222 })
    }
    message.oninput = () => {
      const before = message.value.slice(0, message.selectionEnd ?? message.value.length)
      if (!S.team.public && /(?:^|[^A-Za-z0-9._%+-])[@＠]$/.test(before)) mention()
    }
    const reset = () => {
      parent = ''
      quote = ''
      b = undefined
      suggest = false
      picked.textContent = ''
      draft()
    }
    tools.replaceChildren()
    if (!S.team.public) tools.append(ib('at', '提及成员', mention))
    if (quote && !parent && !S.team.public)
      tools.append(
        quiet(suggest ? '改为评论' : '建议编辑', () => {
          suggest = !suggest
          draft()
        }),
      )
    if (parent || b) tools.append(quiet('取消引用', reset))
    tools.append(grow(), post)
    if (S.team.public || (parent && data.items?.some((c: Data) => c.id === parent && c.published)))
      view.bottom.append(sub('此讨论对持有当前公开链接的人可见。'))
    view.bottom.append(picked, replacement, message, tools)
  }
  async function apply(action: string, c: Data, options: Data = {}) {
    await send(action, { page: id, id: c.id, ...options })
    if (action === 'review') await S.team.refresh()
    await draw()
  }
  function entry(c: Data) {
    const own = c.author === S.team.info.user.id
    const actions: any[] = []
    if (own)
      actions.push(
        item('pen', '编辑评论', () =>
          promptText('编辑评论', c.body, (body: string) => apply('edit-comment', c, { body }), '内容', true),
        ),
      )
    if (own || role === 5)
      actions.push(
        item('trash', '删除评论', () =>
          confirmAction('删除评论？', '此操作会移除评论。', () => apply('delete-comment', c), '删除', true),
        ),
      )
    const container = div(
      'bl-entry' + (c.parent ? ' bl-reply' : ''),
      row(
        avatar({ id: c.author, name: c.name, kind: '', portrait: c.portrait }),
        flex(h('strong', '', c.name), sub(prettyTime(c.created, true))),
        actions.length
          ? ib('more', '评论操作', (_: unknown, t: HTMLElement) => pop(t, actions, { width: 180 }))
          : null,
        !c.parent && (own || (!S.team.public && S.team.canEdit(p))) && role >= 2
          ? ib(c.resolved ? 'undo' : 'check', c.resolved ? '重新打开' : '解决讨论', () =>
              apply('resolve', c, { done: !c.resolved }),
            )
          : null,
      ),
      c.published && !S.team.public ? badge('公开链接讨论') : null,
      c.quote
        ? btn(
            null,
            c.quote,
            () => jump(p, c.bid, c.quote, c.offset),
            'bl-quote' + (c.proposal ? ' bl-before' : ''),
          )
        : null,
      c.quote && c.offset === null && !c.resolved ? sub('原选区已更新，请核对正文') : null,
      div('bl-text', c.body),
    )
    container.dataset.comment = c.id
    if (c.proposal) {
      const status = c.proposal.status
      container.append(div('bl-preview', c.proposal.text || '删除这段文字'))
      if (status !== 'pending') container.append(badge(status === 'accepted' ? '已接受' : '已拒绝'))
      else if (!S.team.public && S.team.canEdit(p))
        container.append(
          row(
            c.offset === null ? null : button('接受', () => apply('review', c, { accept: true })),
            quiet('拒绝', () => apply('review', c, { accept: false })),
          ),
        )
    }
    if (role >= 2) {
      const tools = row()
      for (const [key, value] of Object.entries<any>(c.reactions))
        tools.append(reactionButton(key, () => apply('reaction', c, { emoji: key }), value.count, value.mine))
      tools.append(
        ib('smile', '回应', (_: unknown, t: HTMLElement) =>
          pop(
            t,
            div(
              'bl-row',
              reactions.map((x) =>
                reactionButton(x, () => {
                  dismiss()
                  return apply('reaction', c, { emoji: x })
                }),
              ),
            ),
            { width: 304 },
          ),
        ),
      )
      const threadResolved = c.resolved || (c.parent && data.items?.some((x: Data) => x.id === c.parent && x.resolved))
      if (!threadResolved)
        tools.append(
          quiet('回复', () => {
            parent = c.parent || c.id
            quote = ''
            b = undefined
            suggest = false
            picked.textContent = '回复 ' + c.name
            draft()
            message.focus()
          }),
        )
      container.append(tools)
    }
    return container
  }
  async function draw() {
    const result = await send('discussion', { page: id })
    if (!paneLive(view.pane)) return
    data = result
    if (focusId) {
      const target = data.items.find((c: Data) => c.id === focusId)
      if (
        target?.resolved ||
        (target?.parent && data.items.find((item: Data) => item.id === target.parent)?.resolved)
      )
        state = 'done'
      if (target?.bid) jump(p, target.bid, target.quote, target.offset)
    }
    header.replaceChildren(
      ...[
        ['open', '进行中'],
        ['done', '已解决'],
      ].map(([key, txt]) =>
        button(
          txt,
          () => {
            state = key
            return draw()
          },
          'btn small ' + (state === key ? 'active' : ''),
        ),
      ),
    )
    if (!S.team.public)
      header.append(
        grow(),
        chooser(
          [
            ['mentions', '提及与回复', { icon: 'at' }],
            ['comments', '全部评论', { icon: 'comment' }],
            ['all', '所有动态', { icon: 'inbox' }],
            ['off', '不关注', { icon: 'hidden' }],
          ],
          data.watch,
          (mode: string) => send('watch', { page: id, mode }),
          '通知我',
        ),
      )
    list.replaceChildren()
    const current = data.items.filter((x: Data) => !x.parent && !x.resolved)
    batch.replaceChildren()
    const pending = current.filter((x: Data) => x.proposal?.status === 'pending' && x.offset !== null)
    if (!S.team.public && S.team.canEdit(p) && pending.length > 1 && state === 'open') {
      const ids = pending.slice(0, 100).map((c: Data) => c.id)
      const decide = (accept: boolean) =>
        confirmAction(
          accept ? '接受这些建议？' : '拒绝这些建议？',
          '将处理 ' + ids.length + ' 条建议。' + (accept ? '如有原文变化或建议互相重叠，本次不写入。' : ''),
          () => apply('review', {}, { accept, ids }).catch(fail),
          '确认',
        )
      batch.append(
        sub(ids.length + ' 条待处理建议'),
        quiet('全部接受', () => decide(true)),
        quiet('全部拒绝', () => decide(false)),
      )
    }
    for (const block of p.blocks) {
      const count = current.filter((c: Data) => c.bid === block.id).length
      counts.set(p.id + '/' + block.id, count)
    }
    for (const c of data.items.filter((x: Data) => !x.parent && !!x.resolved === (state === 'done'))) {
      list.append(entry(c))
      for (const reply of data.items.filter((x: Data) => x.parent === c.id)) list.append(entry(reply))
    }
    if (!list.children.length)
      list.append(
        div(
          'bl-empty',
          icon('comment', 30),
          sub(state === 'done' ? '还没有解决的讨论' : '在这里开始第一条讨论'),
        ),
      )
    if (focusId) {
      list.querySelector('[data-comment="' + focusId + '"]')?.scrollIntoView({ block: 'center' })
      focusId = ''
    }
  }
  view.content.append(header, batch, list)
  draft()
  liveRefresh = draw
  view.pane.addEventListener('bl:closing', () => {
    liveRefresh = undefined
  })
  await draw()
  if (role >= 2) (suggest ? replacement : message).focus()
}
