import {
  h,
  div,
  span,
  icon,
  btn,
  input,
  line,
  prettyTime,
  preferences,
  confirmAction,
  toast,
  copyText,
} from '../public/ui.js'
import { send, type Data } from './net'
import { action, badge, box, button, check, clip, flex, quiet, row, stack, sub, write } from './widgets'
import { codexPrompt, type CodexTarget } from './codex-prompt'
import './connections.css'

const rights: Record<string, string> = {
  read: '读取内容',
  search: '搜索笔记',
  create: '新建页面与记录',
  update: '编辑已有内容',
  upload: '上传附件',
  delete: '删除和恢复',
}
const states: Record<string, string> = {
  pending: '待确认',
  applied: '已执行',
  undone: '已撤销',
  rejected: '已拒绝',
  expired: '已过期',
  read: '已读取',
}
const pretty = (x: number) => prettyTime(x, true)
function scopeForm(items: Data[], previous?: Data) {
  const active = new Set<string>(previous?.rights || ['read', 'search'])
  const enabled = (r: string) => !previous || previous.rights.includes(r)
  const selected = new Set<string>()
  for (const kind of ['pages', 'dbs']) for (const id of previous?.[kind] || []) selected.add(kind + '/' + id)
  let all = previous?.all === true,
    children = previous?.children === true,
    ask = previous?.approval === 'ask'
  const buttons = div('mc-segment'),
    list = div('mc-targets'),
    count = span('bl-sub'),
    source = stack()
  const query = input('', '搜索页面或数据库', () => render(), { 'aria-label': '搜索页面或数据库' })
  const search = div('mc-search', icon('search', 16), query)
  function render() {
    count.textContent = '已选 ' + selected.size + ' 项'
    const term = query.value.trim().toLowerCase()
    const visible = items.filter(
      (x) =>
        (!previous || previous.all || previous[x.kind].includes(x.id)) &&
        (!term || x.title.toLowerCase().includes(term) || x.id.includes(term)),
    )
    list.replaceChildren()
    let at = 0
    function more() {
      for (const x of visible.slice(at, at + 60)) {
        const key = x.kind + '/' + x.id,
          db = x.kind === 'dbs'
        const el = check('', selected.has(key), (yes: boolean) => {
          if (yes) selected.add(key)
          else selected.delete(key)
          count.textContent = '已选 ' + selected.size + ' 项'
        })
        el.append(
          icon(db ? 'table' : 'file', 16),
          span('truncate', x.title),
          span('mc-meta', db ? '数据库' : '页面'),
        )
        el.title = x.title + ' · ' + x.id
        list.append(el)
      }
      at += 60
      if (at < visible.length)
        list.append(
          quiet('加载更多', (b: HTMLElement) => {
            b.remove()
            more()
          }),
        )
    }
    more()
    if (!visible.length) list.append(sub('没有可授权的匹配项'))
  }
  const kids = check('包含子页面及其自有数据库', children, (yes: boolean) => {
    children = yes
  })
  if (previous && !previous.all && !previous.children) kids.hidden = true
  source.append(search, list, row(flex(kids), count))
  const allHint = sub('允许访问账号当前及以后可访问的内容，仍受页面 AI 限制。')
  function choose(value: boolean) {
    all = value
    source.hidden = all
    allHint.hidden = !all
    for (const [i, b] of Array.from<HTMLButtonElement>(buttons.querySelectorAll('button')).entries())
      b.setAttribute('aria-pressed', String(!!i === all))
  }
  buttons.append(btn(null, '指定页面或数据库', () => choose(false), 'btn'))
  if (!previous || previous.all) buttons.append(btn(null, '全部可访问内容', () => choose(true), 'btn'))
  choose(all)
  render()
  const perms = div('mc-perms')
  const approval = check('每次写入前都由我确认', ask, (yes: boolean) => {
    ask = yes
  })
  if (ask) approval.querySelector('input').disabled = true
  function update() {
    approval.hidden = ![...active].some((x) => !['read', 'search'].includes(x))
  }
  for (const [key, label] of Object.entries(rights)) {
    const field = check(label, active.has(key), (yes: boolean) => {
      if (yes) active.add(key)
      else active.delete(key)
      update()
    })
    field.querySelector('input').disabled = key === 'read' || !enabled(key)
    perms.append(field)
  }
  update()
  const el = div(
    'mc-form',
    h('strong', '', '访问范围'),
    buttons,
    source,
    allHint,
    line(),
    h('strong', '', '允许的操作'),
    perms,
    approval,
    sub('删除、批量操作等高风险修改仍需确认。可以随时在「设置与成员 → MCP」里撤销授权。'),
  )
  return {
    el,
    value() {
      if (!all && !selected.size) throw Error('请先选择一个页面或数据库')
      const ids = (kind: string) =>
        all ? [] : [...selected].filter((x) => x.startsWith(kind + '/')).map((x) => x.split('/')[1])
      return {
        all,
        children: !all && children,
        pages: ids('pages'),
        dbs: ids('dbs'),
        rights: [...active],
        approval: ask ? 'ask' : 'review',
      }
    },
  }
}

export async function consent(actor: Data, id: string) {
  preferences()
  const card = div('mc-consent'),
    main = div('mc-screen', card)
  document.title = '授权连接 · 无界笔记'
  document.querySelector('#boot')?.replaceWith(main)
  const back = btn(null, '返回无界笔记', () => location.replace('/'), 'btn border')
  try {
    const [app, catalog] = await Promise.all([send('oauth-info', { id }), send('mcp-options')])
    const form = scopeForm(catalog.items),
      error = div('bl-error')
    const decide = async (allow: boolean) => {
      try {
        error.textContent = ''
        const reply = await send('oauth-decide', { id, allow, grant: allow ? form.value() : undefined })
        location.replace(reply.redirect)
      } catch (e) {
        error.textContent = (e as Error).message
      }
    }
    card.append(
      row(
        h('img', { src: '/boundless.svg', width: 32, height: 32, alt: '' }),
        flex(h('strong', '', '无界笔记')),
        badge(actor.name),
      ),
      h('h1', '', app.name + ' 请求访问你的笔记'),
      sub('应用名称由客户端提供。请核对回调地址，仅允许你刚刚发起的连接。'),
      h('code', 'mc-uri', app.redirect),
      form.el,
      error,
      div(
        'mc-footer',
        button('取消', () => decide(false)),
        action('允许访问', () => decide(true)),
      ),
    )
  } catch (e) {
    card.append(h('h2', '', '无法授权'), sub((e as Error).message), back)
  }
}

function codexSetup(endpoint: string) {
  const selector = h('div', { class: 'mc-segment', role: 'group', 'aria-label': '选择 Codex 使用方式' })
  const hint = h('div', { class: 'bl-sub', 'aria-live': 'polite' })
  let selected: CodexTarget = 'desktop'
  const copy = action('复制配置提示词', () => copyText(codexPrompt(selected, endpoint)), 'duplicate')
  const labels = { desktop: '桌面端', cli: '命令行' }
  const choose = (mode: CodexTarget) => {
    for (const b of selector.querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(b.dataset.mode === mode))
    selected = mode
    hint.textContent =
      mode === 'desktop' ? '把提示词粘贴到电脑上的 Codex 聊天窗口。' : '把提示词粘贴到终端里的 Codex 对话中。'
    copy.setAttribute('aria-label', '复制配置提示词 · ' + labels[mode])
  }
  for (const mode of ['desktop', 'cli'] as const) {
    const option = btn(mode === 'desktop' ? 'monitor' : 'code', labels[mode], () => choose(mode))
    option.dataset.mode = mode
    selector.append(option)
  }
  choose('desktop')
  return div(
    'mc-setup',
    h('strong', '', '连接 Codex'),
    selector,
    div('mc-instructions', flex(hint, sub('首次连接时，在浏览器确认权限。')), copy),
  )
}

export function connections(
  root: HTMLElement,
  data: Data,
  reload: () => Promise<void>,
  refresh: () => Promise<void>,
) {
  const open = async (prev?: Data) => {
    const form = scopeForm((await send('mcp-options')).items, prev?.grant)
    const name = input('', '例如自动记录日报', null, { maxLength: 50, 'aria-label': '令牌名称' })
    const save = async () => {
      const grant = form.value()
      if (prev) {
        await send('mcp-restrict', { id: prev.id, grant })
        toast('已更新授权范围')
        await reload()
      } else {
        if (!name.value.trim()) throw Error('请填写令牌名称')
        const created = await send('api-create', { name: name.value.trim(), grant })
        box(
          '妥善保存个人令牌',
          [
            sub('仅显示这一次，90 天后过期。只用于本机回环或 SSH 的 MCP 桥接。'),
            clip(created.token, '复制令牌'),
            sub('用 BOUNDLESS_TEAM_PORT 和 BOUNDLESS_TEAM_TOKEN 配置桥接，端口与 --port 一致。'),
          ],
          action('完成', reload),
        )
      }
    }
    box(
      prev ? '调整授权 · ' + prev.name : '创建个人令牌',
      [prev ? sub('现有连接只能缩小权限。需要扩大范围时，请重新授权。') : name, form.el],
      row(button('返回', reload), action(prev ? '保存' : '创建令牌', save)),
      540,
    )
  }
  const disconnect = (a: Data, legacy = false) =>
    confirmAction(
      '断开连接？',
      a.name + ' 将无法继续访问笔记。',
      async () => {
        await send(legacy ? 'api-delete' : 'mcp-disconnect', { id: a.id })
        await reload()
      },
      '断开',
      true,
    )
  const queue = div('mc-log')
  const review = async (id: string, decision: string) => {
    await write('mcp-review', { id, decision })
    toast(decision === 'approve' ? '已写入笔记' : decision === 'undo' ? '已撤销修改' : '已拒绝')
    await refresh()
  }
  const describe = (a: Data) => {
    const item = h('details', 'mc-detail'),
      pending = a.status === 'pending'
    item.append(
      h(
        'summary',
        '',
        flex(div('truncate', a.summary), sub(a.connection + ' · ' + pretty(a.created))),
        badge(states[a.status] || a.status),
      ),
    )
    const body = stack()
    for (const t of a.targets) body.append(row(icon('page', 15), span('truncate', t.title)))
    if (pending) {
      const marker = '\n\n操作参数\n'
      const split = a.details.lastIndexOf(marker)
      const preview = split < 0 ? a.details : a.details.slice(0, split)
      body.append(h('div', 'mc-preview', preview))
      if (split >= 0)
        body.append(
          h(
            'details',
            'mc-args',
            h('summary', '', '操作参数 · ' + a.tool),
            h('pre', 'mc-preview', a.details.slice(split + marker.length)),
          ),
        )
      body.append(
        sub('确认截止 ' + pretty(a.expires)),
        row(
          button('拒绝', () => review(a.id, 'reject')),
          action('确认写入', () => review(a.id, 'approve')),
        ),
      )
    } else if (a.undoUntil > Date.now())
      body.append(button('撤销修改', () => review(a.id, 'undo'), 'btn border', 'undo'))
    item.append(body)
    return item
  }
  const pending = data.activity.filter((a: Data) => a.status === 'pending')
  if (pending.length)
    root.append(h('strong', '', '待确认 · ' + pending.length), ...pending.map(describe), line())
  if (data.endpoint) root.append(codexSetup(data.endpoint))
  const tokens = stack(
    sub('连接 Codex 无需创建令牌。个人令牌供本机脚本和 SSH 桥接使用。'),
    row(quiet('创建个人令牌', () => open(), 'plus')),
  )
  const tokenCount = data.legacy.length + data.connections.filter((a: Data) => a.kind === 'pat').length
  if (data.endpoint) root.append(row(flex(h('strong', '', '我的连接')), quiet('刷新', refresh)))
  else root.append(row(flex(h('strong', '', '个人令牌')), quiet('刷新', refresh)))
  for (const a of data.connections) {
    const g = a.grant
    const where = g.all ? '全部可访问内容' : g.pages.length + ' 页 · ' + g.dbs.length + ' 个数据库'
    const destination = a.kind === 'pat' ? tokens : root
    destination.append(
      div(
        'mc-link',
        row(flex(h('strong', 'truncate', a.name)), badge(a.kind === 'pat' ? '个人令牌' : 'OAuth')),
        sub(where + ' · ' + g.rights.map((x: string) => rights[x]).join('、')),
        sub(
          (a.used ? '最近使用 ' + pretty(a.used) : '尚未使用') +
            (a.expires ? ' · 到期 ' + pretty(a.expires) : ''),
        ),
        row(
          quiet('调整权限', () => open(a)),
          button('断开', () => disconnect(a), 'btn small danger'),
        ),
      ),
    )
  }
  for (const a of data.legacy)
    tokens.append(
      row(
        flex(a.name, sub('旧版令牌 · ' + (a.write ? '读写' : '只读') + ' · 到期 ' + pretty(a.expires))),
        quiet('撤销', () => disconnect(a, true)),
      ),
    )
  if (data.endpoint && !data.connections.some((a: Data) => a.kind !== 'pat'))
    root.append(sub('还没有连接应用。'))
  root.append(
    data.endpoint
      ? h(
          'details',
          'mc-disclosure mc-advanced',
          h(
            'summary',
            '',
            icon('right', 14),
            '高级选项 · 个人令牌' + (tokenCount ? '（' + tokenCount + '）' : ''),
          ),
          tokens,
        )
      : tokens,
  )
  for (const a of data.activity) if (a.status !== 'pending') queue.append(describe(a))
  if (queue.childElementCount) root.append(line(), h('strong', '', '最近操作'), queue)
}
