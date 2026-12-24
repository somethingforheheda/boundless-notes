import { Sync } from './sync'
import { paintMath } from './equations'
import { privateCopy } from './changes'
import { S, title, editing, pageURL, locationFor, change } from '../public/state.js'
import {
  h,
  div,
  span,
  grow,
  ib,
  icon,
  btn,
  item,
  pop,
  line,
  promptText,
  toast,
  fail,
  copyText,
  preferences,
  pref,
  $,
  $$,
} from '../public/ui.js'
import { sidebarClosed } from '../public/navigation.js'
import { newPage, uid } from '../public/model.js'
import { send, config, type Page, type Person, type Block, type Data } from './net'
import { avatar, tone, row, sub, labels, button, box, hide, clean, write } from './widgets'
import { share, members, historyPage } from './members'
import { comments, inbox, reminder, refresh, unread, counts, paintQuotes } from './social'
import { assistant } from './assistant'
import { cfg } from './ai-config'
import { label } from '../public/ui.js'
import { plain } from '../public/rich.js'
import type { Selection } from './inline'

function cursorRects(field: HTMLElement, start: number, end: number) {
  const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT)
  const point = (offset: number): [Node, number] => {
    walker.currentNode = field
    let last: [Node, number] = [field, 0]
    let found: Node | null
    while ((found = walker.nextNode())) {
      const text = found as Text
      if (offset <= text.length) return [text, offset]
      offset -= text.length
      last = [text, text.length]
    }
    return last
  }
  const range = document.createRange()
  const from = point(Math.min(start, end))
  const to = point(Math.max(start, end))
  range.setStart(...from)
  range.setEnd(...to)
  const selection = start === end ? [] : Array.from(range.getClientRects()).filter(rect => rect.height && rect.width)
  range.collapse(end <= start)
  const caret = range.getClientRects()[0]
  if (caret?.height) return { caret, selection }

  const bounds = field.getBoundingClientRect()
  const css = getComputedStyle(field)
  const left = css.direction === 'rtl'
    ? bounds.right - (parseFloat(css.paddingRight) || 0)
    : bounds.left + (parseFloat(css.paddingLeft) || 0)
  const top = bounds.top + (parseFloat(css.paddingTop) || 0)
  const height = Math.min(bounds.bottom - top, parseFloat(css.lineHeight) || parseFloat(css.fontSize) * 1.2)
  return { caret: new DOMRect(left, top, 0, Math.max(0, height)), selection }
}

class Team extends Sync {
  history = historyPage
  paintMath = paintMath
  async importCopy(doc: Data) {
    if (!this.info.canCreate) throw Error('需要成员权限才能导入工作区')
    const copy = privateCopy(doc, uid)
    await clean()
    change(
      '导入工作区副本',
      () => {
        Object.assign(S.doc.pages, copy.pages)
        Object.assign(S.doc.dbs, copy.dbs)
      },
      true,
      null,
    )
    await clean()
    if (copy.home && S.doc.pages[copy.home]) S.navigate(S.doc.pages[copy.home])
    toast('已将备份导入为个人副本')
  }
  private collaborators = new Map<string, Person[]>()
  private following = ''
  private followedBlock = ''
  private rosters = new WeakMap<HTMLElement, string>()
  private lastEditCache?: { page: string; revision: number; request: Promise<Data | undefined> }
  private blockEditCache?: { page: string; block: string; revision: number; request: Promise<Data | undefined> }
  mentionItems(p: Page, q: string, select: (who: Data) => void) {
    if (this.public) return []
    const match = (s: string) => s.toLowerCase().includes(q)
    const people = (this.collaborators.get(p.id) || []).filter((u) => match(u.name)).slice(0, 7)
    const agents = cfg.agents.filter((a: Data) => match(a.name)).slice(0, 5)
    const extra = []
    if (people.length)
      extra.push(label('页面协作者'), ...people.map((u) => item(avatar(u), u.name, () => select(u))))
    if (q && this.role(p) === 5 && this.info.canCreate) {
      const unshared = this.info.people
        .filter(
          (u) =>
            !u.disabled &&
            u.kind !== 'guest' &&
            u.id !== this.info.user.id &&
            match(u.name) &&
            !people.some((peer) => peer.id === u.id),
        )
        .slice(0, 4)
      if (unshared.length)
        extra.push(
          label('需要先分享页面'),
          ...unshared.map((u) =>
            item(avatar(u), u.name, () => select({ run: () => share(p, u.id) }), '分享…'),
          ),
        )
    }
    const tools = [
      ...agents.map((a: Data) => item('bulb', a.name, () => select({ run: () => this.ai.agentChat(a.id) }))),
      match('ai 询问助手') ? item('bulb', '询问 AI', () => select({ run: () => this.ai.chat() })) : null,
      match('提醒 reminder') ? item('clock', '提醒我', () => select({ run: () => reminder(p) })) : null,
    ].filter(Boolean)
    if (tools.length) extra.push(label('代理与提醒'), ...tools)
    return extra
  }
  comments = comments
  ai = assistant
  accountItems() {
    if (this.public) return []
    return [
      item(avatar(this.info.user), this.info.user.name, () => members('账号')),
      item('settings', '设置与成员', () => members()),
      item('bulb', 'AI 与模型', () => this.ai.settings()),
      line(),
    ]
  }
  async logout() {
    await clean()
    if (S.uploads) throw Error('请先等待附件上传完成')
    await send('logout')
    this.ended = true
    this.socket?.close()
    location.replace('/')
  }
  ready(requested = '') {
    if (this.public) sidebarClosed(true, true)
    this.connect()
    const stopFollowing = () => {
      if (!this.following) return
      this.following = ''
      this.followedBlock = ''
      this.paint()
    }
    for (const event of ['wheel', 'touchmove', 'beforeinput'])
      document.addEventListener(event, stopFollowing, { passive: true })
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') stopFollowing()
    })
    window.addEventListener('resize', () => this.paint())
    if (!this.public) this.ai.ready()
    if (
      /^[\w-]+$/.test(requested) &&
      !Object.hasOwn(S.doc.pages, requested) &&
      !this.public &&
      !this.ai.inChatPage()
    ) {
      toast(
        '没有此页权限，或页面已被移除',
        '申请访问',
        async () => {
          await send('request', { page: requested })
          toast('如果页面存在，所有者将收到申请')
        },
        7000,
      )
    }
    this.countCurrent()
  }
  updated() {
    document.body.classList.toggle('bl-limited', !this.info.canCreate)
    this.signal()
    this.countCurrent()
  }
  visit(p: Page) {
    this.following = ''
    this.followedBlock = ''
    this.online = []
    this.signal()
    if (document.querySelector('[data-pane="comments"]')) hide()
    this.ai.onVisit?.(p)
    queueMicrotask(() => this.countCurrent())
  }
  resetUI() {
    hide(true)
    counts.clear()
    CSS.highlights?.delete('bl-discussion')
    this.collaborators.clear()
    this.online = []
    this.ai.reset?.()
  }
  async countCurrent() {
    const p = editing()
    if (!p || !this.info || !this.info.roles[p.id] || this.ended) return
    const data = await send('discussion', { page: p.id }).catch(() => null)
    if (!data || editing()?.id !== p.id) return
    this.collaborators.set(p.id, data.people)
    paintQuotes(p, data.items)
    for (const b of p.blocks) {
      const n = data.items.filter((x: Data) => x.bid === b.id && !x.resolved && !x.parent).length
      counts.set(p.id + '/' + b.id, n)
      const node = $('[data-doc="' + p.id + '"] [data-bid="' + b.id + '"]')
      if (node) {
        const old = $('.block-comment', node)
        if (old) old.remove()
        if (n) node.append(btn('comment', String(n), () => comments(p, b), 'btn small block-comment'))
      }
    }
  }
  commentCount(p: Page, b: Block) {
    return counts.get(p.id + '/' + b.id)
  }
  socialEvent() {
    if (this.ended) return
    void refresh().catch(fail)
    void this.countCurrent()
  }
  navigation() {
    if (this.public) return []
    return [
      btn(
        'inbox',
        [span('', '收件箱'), grow(), h('span', { id: 'bl-unread' }, unread())],
        () => inbox(),
        'nav-btn',
        '收件箱',
        19,
      ),
      row(
        btn('comment', '新建对话', () => this.ai.chatPage(), 'nav-btn bl-new-chat', '', 19),
        ib('history', '对话历史', () => this.ai.historyChat(), 'tiny'),
      ),
      btn(
        'audio',
        '会议速记',
        () =>
          editing() && this.canEdit(editing()) ? this.ai.meeting(editing()) : toast('请先打开可编辑的页面'),
        'nav-btn',
        '',
        19,
      ),
    ]
  }
  profileButton() {
    const self = this.info.user
    return btn(avatar(self), self.name, () => this.profile(), 'btn small bl-self', '账号与头像')
  }
  profile() {
    return members('账号')
  }
  settingsLinks() {
    if (this.public) return []
    return [
      btn('settings', '设置与成员', () => members(), 'nav-btn', '', 19),
      btn('bulb', 'AI 与模型', () => this.ai.settings(), 'nav-btn', '', 19),
    ]
  }
  tree(tree: Page[], section: Function, side: Function) {
    const pages = (id: string) =>
      tree.filter((p) => (this.info.areas[p.id] || 'mine') === id).map((p) => side(p, 'tree'))
    const list = []
    if (this.info.canCreate)
      list.push(
        section('private', '个人', pages('mine'), [ib('plus', '新建个人页面', () => S.newPage(), 'tiny')]),
      )
    if (pages('shared').length) list.push(section('shared', '与我共享', pages('shared')))
    for (const space of this.info.spaces) {
      if (space.kind !== 'space' || !space.role) continue
      const add = ib(
        'plus',
        '在 ' + space.name + ' 新建页面',
        async () => {
          await clean()
          const p = newPage('')
          change('新建团队页面', () => (S.doc.pages[p.id] = p), false, null)
          await clean()
          await write('move-space', { page: p.id, space: space.id })
          S.navigate(S.doc.pages[p.id], { focus: true })
        },
        'tiny',
      )
      const contents = pages(space.id)
      if (!contents.length)
        contents.push(
          space.role >= 4
            ? btn('plus', '新建团队页面', () => add.click(), 'nav-btn dim-text')
            : div('side-empty', '暂无共享页面'),
        )
      list.push(section('team-' + space.id, space.name, contents, space.role >= 4 ? [add] : []))
    }
    if (this.info.canCreate)
      list.push(btn('plus', '团队空间与群组', () => members('团队与群组'), 'nav-btn dim-text'))
    return list
  }
  bar(p: Page, menu: Function, fav: Function) {
    this.signal()
    const r = this.role(p)
    const elements = [div('bl-avatars')]
    if (config.lab)
      elements.unshift(
        btn(
          null,
          '示例',
          () =>
            box('本机示例', [
              sub('这是临时演示数据，使用模拟模型。重启示例服务会清空内容。请勿输入个人资料。'),
              sub(this.public ? '你正在以匿名访客身份访问分享页面。' : '当前账号 · ' + this.info.user.name),
              this.public ? null : button('退出登录', () => this.logout()),
            ]),
          'btn small bl-sample',
          '仅供本地验收',
        ),
      )
    if (r < 4) elements.push(span('bl-permission', labels[r]))
    if (!this.public && r === 5 && this.info.canCreate)
      elements.push(btn(null, '分享', () => share(p), 'btn bl-share'))
    elements.push(ib('comment', '评论', () => comments(p)))
    elements.push(ib('link', '复制链接', () => copyText(pageURL(p)), 'desktop'))
    if (!this.public)
      elements.push(
        ib(
          'star',
          S.doc.favorites.includes(p.id) ? '取消收藏' : '添加到收藏',
          fav,
          'favorite-action' + (S.doc.favorites.includes(p.id) ? ' fav' : ''),
          19,
        ),
      )
    if (p.locked && r === 5)
      elements.push(ib('lock', '解锁页面', () => change(title(p), () => (p.locked = false), true, p)))
    if (this.public)
      elements.push(
        btn(
          'login',
          '用我的账号打开',
          () => this.openAsAccount(p),
          'btn small bl-open-account',
          '在个人工作区打开，使用账号已有的页面权限和 AI 配置',
          16,
        ),
        btn(
          null,
          avatar(this.info.user),
          () => this.nickname(),
          'btn small bl-guest-badge',
          '设置访客昵称 · ' + this.info.user.name,
        ),
      )
    elements.push(ib('more', '更多操作', (_: unknown, t: HTMLElement) => menu(t)))
    return elements
  }
  openAsAccount(p: Page) {
    // Open a separate, authenticated workspace. Never forward the link code,
    // anonymous session, draft contents, or any model settings to the new tab.
    window.open('/' + locationFor(p, { from: 'share' }), '_blank', 'noopener,noreferrer')
  }
  nickname() {
    promptText('访客昵称', this.info.user.name.replace(/^访客·?/, ''), async (name: string) => {
      await send('nickname', { name })
      Object.assign(this.info, await send('me'))
      S.render('nav')
      this.signal()
    })
  }
  paint() {
    const p = editing()
    if (!p || !this.info) return
    const bar = $((S.peekId ? '#peek' : '#bar') + ' .bl-avatars')
    if (!bar) return
    const peers = new Map<string, Data>()
    for (const user of this.online) {
      if (user.id !== this.info.user.id && (user.block || !peers.get(user.id)?.block)) peers.set(user.id, user)
    }
    const users = [...peers.values()]
    if (!users.some((user) => user.id === this.following)) {
      this.following = ''
      this.followedBlock = ''
    }
    // Pointer and text selection packets can arrive many times per second.
    // Keep the buttons, focus and decoded portraits while only cursors move.
    const key = JSON.stringify([
      this.following,
      users.length,
      ...users.slice(0, 10).map((u) => [u.id, u.name, u.portrait]),
    ])
    const updateBar = this.rosters.get(bar) !== key
    if (updateBar) {
      this.rosters.set(bar, key)
      bar.replaceChildren()
    }
    $$('.bl-location').forEach((node: HTMLElement) => node.remove())
    const viewport: HTMLElement | null = $(S.peekId ? '#peek .peek-scroll' : '#scroll')
    const doc = viewport?.querySelector('[data-doc="' + p.id + '"]')
    for (const user of users.slice(0, 10)) {
      const selected = this.following === user.id
      if (updateBar) {
        const follow = () => {
          this.following = selected ? '' : user.id
          this.followedBlock = ''
          if (!selected) toast(user.block
            ? '正在跟随 ' + user.name + ' 的编辑位置，滚动或按 Esc 结束'
            : '已跟随 ' + user.name + '，对方开始编辑时会显示光标')
          this.paint()
        }
        const a = avatar(user as Person)
        const target = btn(
          null,
          a,
          follow,
          'btn bl-follow' + (selected ? ' bl-follow-on' : ''),
          user.name + (selected ? ' · 停止跟随' : ' · 跟随编辑'),
        )
        target.setAttribute('aria-label', (selected ? '停止跟随 ' : '跟随 ') + user.name)
        target.setAttribute('aria-pressed', String(selected))
        bar.append(target)
      }
      if (!doc || !user.block || typeof user.start !== 'number') {
        if (selected) this.followedBlock = ''
        continue
      }
      const isTitle = user.block === '_title'
      const marker = doc.querySelector<HTMLElement>(isTitle ? '.page-header' : '[data-bid="' + user.block + '"]')
      const field = marker?.querySelector<HTMLElement>(isTitle ? '.page-title' : '.rich')
      if (!marker || !field) continue
      const { caret, selection } = cursorRects(field, user.start, user.end ?? user.start)
      if (!caret.height) continue
      const origin = marker.getBoundingClientRect()
      const color = tone(user.id)
      const paintRect = (rect: DOMRect, cls: string, name?: string) => marker.append(
        h('span', {
          class: 'bl-location bl-cursor ' + cls,
          'aria-hidden': 'true',
          style: {
            '--peer': color,
            top: rect.top - origin.top + 'px',
            left: rect.left - origin.left + 'px',
            width: Math.max(rect.width, 2) + 'px',
            height: rect.height + 'px',
          },
        }, name ? span('bl-cursor-name', name) : null),
      )
      for (const rect of selection) paintRect(rect, 'bl-selection-range')
      paintRect(caret, 'bl-caret', user.name)
      if (selected && viewport) {
        const view = viewport.getBoundingClientRect()
        if (this.followedBlock !== user.block || caret.top < view.top + 20 || caret.bottom > view.bottom - 20) {
          this.followedBlock = user.block
          viewport.scrollTo({
            top: viewport.scrollTop + caret.top - view.top - (view.height - caret.height) / 2,
            behavior: pref.reduceMotion ? 'instant' : 'smooth',
          })
        }
      }
    }
    if (updateBar && users.length > 10) bar.append(span('bl-badge', '+' + (users.length - 10)))
  }
  async lastEdit(p: Page) {
    if (this.public || this.role(p) !== 5 || S.status !== 'saved') return
    const revision = this.versions.pages[p.id]
    if (!revision) return
    if (this.lastEditCache?.page === p.id && this.lastEditCache.revision === revision)
      return this.lastEditCache.request
    const request: Promise<Data | undefined> = send('history', { page: p.id, latest: true })
      .then(({ history }) => (history[0]?.rev === revision ? history[0] : undefined))
      .catch(() => {
        if (this.lastEditCache?.request === request) this.lastEditCache = undefined
        return undefined
      })
    this.lastEditCache = { page: p.id, revision, request }
    return request
  }
  async blockLastEdit(p: Page, b: Block) {
    if (this.public || this.role(p) !== 5 || S.status !== 'saved') return
    const revision = this.versions.pages[p.id]
    if (!revision) return
    const cached = this.blockEditCache
    if (cached?.page === p.id && cached.block === b.id && cached.revision === revision) return cached.request
    const request: Promise<Data | undefined> = send('history', { page: p.id, block: b.id })
      .then(({ edit }) => (edit?.pageRev === revision && this.versions.pages[p.id] === revision ? edit : undefined))
      .catch(() => {
        if (this.blockEditCache?.request === request) this.blockEditCache = undefined
        return undefined
      })
    this.blockEditCache = { page: p.id, block: b.id, revision, request }
    return request
  }
  restrictedMenu(p: Page, t: HTMLElement, footer: HTMLElement) {
    if (!this.public && this.role(p) >= 4) return false
    pop(
      t,
      [
        item('link', '复制链接', () => copyText(pageURL(p))),
        this.public ? item('person', '用我的账号打开', () => this.openAsAccount(p)) : null,
        item('comment', '查看讨论', () => comments(p)),
        this.public ? item('pen', '设置访客昵称', () => this.nickname()) : this.pageItems(p, false),
        item('monitor', '切换明暗外观', () => {
          pref.theme = pref.theme === 'dark' ? 'light' : 'dark'
          preferences()
        }),
        line(),
        footer,
      ],
      { width: 230, sheet: true },
    )
    return true
  }
  pageItems(p: Page, short: boolean) {
    if (this.public) return []
    return [
      this.role(p) === 5 && this.info.canCreate ? item('group', '分享与权限', () => share(p)) : null,
      item('comment', '讨论与通知', () => comments(p)),
      item('clock', '提醒我', () => reminder(p)),
      !short && this.ai.pageItems(p),
      line(),
    ]
  }
  configureDB(ctx: Data) {
    const role = this.info.dbRoles[ctx.db.id] ?? 5
    if (role === 3 && !ctx.db.locked) ctx.locked = false
    if (role < 3) ctx.locked = true
    if (role < 4 || this.public || this.info.schemaLocked[ctx.db.id]) ctx.configLocked = true
  }
  columnLocked(ctx: Data, c: Data) {
    return !!this.info.readOnly[ctx.db.id]?.includes(c.id)
  }
  personPicker(rows: Page[], c: Data, r: DOMRect, cb: Function) {
    const selected = rows[0].props[c.id] || []
    pop(
      r,
      [
        ...this.info.people
          .filter((u) => !u.disabled)
          .map((u) =>
            item(
              avatar(u),
              u.name,
              () =>
                cb(
                  selected.includes(u.id) ? selected.filter((x: string) => x !== u.id) : [...selected, u.id],
                ),
              selected.includes(u.id) ? icon('check', 15) : null,
            ),
          ),
        item('x', '清空', () => cb([])),
      ],
      { sheet: true, width: 236 },
    )
  }
  blockItems(p: Page, b: Block, selection?: Selection) {
    const text = selection?.text || ''
    const quote = text || (typeof b.html === 'string' ? plain(b.html) : '')
    const collaboration = this.role(p) < 2 ? [] : [
      item('comment', '评论', () => comments(p, b, text, '', false, selection?.offset)),
      ...(quote ? [item('pen', '编辑建议', () => comments(p, b, quote, '', true, selection?.offset ?? 0))] : []),
    ]
    return { collaboration, ai: this.public ? [] : this.ai.blockItems(p, b, selection) }
  }
  onText(...args: any[]) {
    return !this.public && this.ai.onText(...args)
  }
  onKey(...args: any[]) {
    return !this.public && this.ai.onKey(...args)
  }
  emptyChoices(p: Page) {
    return this.public ? [] : this.ai.emptyChoices(p)
  }
  selectionMenu(args: Data) {
    return (!this.public || !args.el.isContentEditable) && this.ai.selection(args)
  }
  matchSlash(q: string) {
    return !this.public && this.ai.matchSlash(q)
  }
  slash(...args: any[]) {
    if (!this.public) this.ai.slash(...args)
  }
}
export const team = new Team()
