import { S, change, editing, title } from '../public/state.js'
import { newPage, pages, query, trashed, uid } from '../public/model.js'
import { attachFilters, filteredView } from '../public/view-filters.js'
import { markSectionToggle, renderSidebar, search } from '../public/navigation.js'
import {
  append, btn, confirmAction, div, fail, grow, h, ib, icon, item, line, pageIcon, pop, pref, preferences,
  prettyTime, promptText, span, stop, submenu, toast,
} from '../public/ui.js'
import { send, type Block, type Data, type Page, type Space } from './net'
import { clean, write } from './widgets'
import { members, share, makePrivate } from './members'
import { inbox, reminder, unread, refresh as refreshSocial } from './social'
import { cfg } from './ai-config'
import './sidebar.css'

type Group = 'shortcuts' | 'sections'
type Options = {
  limit?: number
  sort?: 'default' | 'edited' | 'title'
  source?: 'all' | 'mine' | 'others'
}
type Tab = {
  id: string
  name: string
  shortcuts: string[]
  sections: string[]
  options: Record<string, Options>
}
type Layout = { version: number; tabs: Tab[] }
type Navigation = {
  recent: Page[]
  favorites: Page[]
  tree: Page[]
  sidePage: (page: Page, section: string, depth?: number, tree?: boolean) => HTMLElement | HTMLElement[]
  trashView: () => void
}
type Choice = { name: string; glyph: string | HTMLElement; run: () => void }
type Section = {
  name: string
  glyph: string
  pages?: Page[]
  entries?: (() => HTMLElement)[]
  empty?: string
  emptyAction?: () => void
  open?: () => void
  add?: () => void
  tree?: boolean
}
const defaultTab = (id: string, name: string, shortcuts: string[], sections: string[]): Tab =>
  ({ id, name, shortcuts, sections, options: {} })
const presets: Record<string, Tab> = {
  home: defaultTab('home', '主页', ['add', 'chat', 'library', 'database', 'meeting'], ['recent', 'favorite', 'shared', 'private', 'spaces']),
  chat: defaultTab('chat', '对话', ['chat', 'agent'], ['chats', 'agents']),
  agenda: defaultTab('agenda', '日程', ['meeting', 'remind'], ['upcoming', 'meetings']),
}
const tabIcons: Record<string, string> = { home: 'home', chat: 'comment', agenda: 'calendar' }
const labels: Record<string, [string, string]> = {
  recent: ['最近访问', 'history'], favorite: ['收藏', 'star'], shared: ['共享', 'people'],
  private: ['私人', 'lock'], spaces: ['团队空间', 'group'], chats: ['对话历史', 'comment'],
  agents: ['代理', 'bulb'], upcoming: ['即将开始的活动', 'calendar'], meetings: ['会议记录', 'audio'],
}
const memberItems = new Set(['add', 'database', 'private', 'spaces'])
const available = (key: string) => S.team.info.canCreate || !memberItems.has(key)
const unlimitedSections = new Set(['private', 'shared', 'favorite', 'spaces'])
export const defaultSectionLimit = (key: string) => (unlimitedSections.has(key) ? 0 : 10)
const limitOptions = [5, 10, 15, 20, 0]
const limitText = (n: number) => n ? n + ' 项' : '全部'
let draft: Tab[] | undefined
let pending: Tab[] | undefined
let saving = false
let dirty = false
let version = 0

function currentTabs(): Tab[] {
  return draft || pending || S.team.info.sidebar?.tabs || Object.values(presets)
}
function currentTab(tabs: Tab[]) {
  return tabs.find((tab) => tab.id === pref.sidebarTab) || tabs[0]
}
function chooseTab(id: string) {
  pref.sidebarTab = id
  preferences()
  renderSidebar()
}
function customize() {
  if (saving) return toast('正在保存，请稍后再试')
  if (!draft) {
    version = S.team.info.sidebar?.version || 0
    draft = structuredClone(currentTabs())
  }
  renderSidebar()
}
export function customizeSidebar() {
  customize()
}
export function sidebarOverview() {
  const tabs = currentTabs()
  const active = currentTab(tabs)
  return { tabs: tabs.length, names: tabs.map((t) => t.name), sections: active.sections.length }
}

// Keep edits local until Done. Direct menu actions save without blocking navigation.
async function save(tabs: Tab[]) {
  const queued = saving
  saving = true
  pending = tabs
  renderSidebar()
  if (queued) return
  let redraw = !!draft
  try {
    while (pending) {
      const next: Tab[] = pending
      const base = draft ? Math.max(version, S.team.info.sidebar?.version || 0) : S.team.info.sidebar?.version || 0
      const saved = await send<Layout>('sidebar-save', { version: base, tabs: next })
      S.team.info.sidebar = saved
      version = saved.version
      if (next === pending) pending = undefined
      if (next === draft) {
        draft = undefined
        dirty = false
      }
    }
  } catch (error: any) {
    pending = undefined
    redraw = true
    if (error?.status === 409) {
      void S.team.refresh().then(() => {
        version = Math.max(version, S.team.info.sidebar?.version || 0)
      })
    }
    fail(error)
  } finally {
    saving = false
    if (redraw) renderSidebar()
  }
}
function edit(update: (tab: Tab, tabs: Tab[]) => void) {
  if (draft && saving) return
  const tabs = draft || structuredClone(currentTabs())
  update(currentTab(tabs), tabs)
  if (draft) {
    dirty = true
    renderSidebar()
  } else {
    void save(tabs)
  }
}
function finish() {
  if (saving || !draft) return
  if (dirty) void save(draft)
  else {
    draft = undefined
    renderSidebar()
  }
}
function home() {
  const p = S.doc.pages[S.doc.home]
  S.navigate(trashed(S.doc, p) ? pages(S.doc, false)[0] : p)
}
function setReminder() {
  if (editing()) reminder(editing())
  else toast('请先打开一个页面')
}
function shortcuts(): Record<string, Choice> {
  const ai = S.team.ai
  return {
    add: { name: '新建页面', glyph: 'edit', run: () => S.newPage() },
    chat: { name: '新建对话', glyph: 'comment', run: () => ai.chatPage() },
    library: { name: '页面库', glyph: 'library', run: () => search('', { library: true }) },
    database: { name: '新建数据库', glyph: 'table', run: () => S.newPage(null, true) },
    history: { name: '对话历史', glyph: 'history', run: () => ai.historyChat() },
    meeting: { name: '会议速记', glyph: 'audio', run: () =>
      editing() && S.team.canEdit(editing()) ? ai.meeting(editing()) : toast('请先打开可编辑的页面') },
    agent: { name: '新建代理', glyph: 'bulb', run: () => ai.agentEditor() },
    remind: { name: '添加提醒', glyph: 'clock', run: setReminder },
    home: { name: '打开主页', glyph: 'home', run: home },
    favorites: { name: '查看收藏', glyph: 'star', run: () => search('', { kind: 'fav' }) },
    templates: { name: '模板中心', glyph: 'book', run: () => S.templates?.() },
  }
}
function shortcut(key: string, choices: Record<string, Choice>): Choice | undefined {
  if (!available(key)) return
  if (key.startsWith('page:')) {
    const id = key.slice(5), p = S.doc.pages[id]
    if (!trashed(S.doc, p)) return { name: title(p), glyph: pageIcon(p, 18), run: () => S.navigate(S.doc.pages[id]) }
  } else return choices[key]
}
function shortcutRow(key: string, choice: Choice) {
  const action = btn(choice.glyph, choice.name, choice.run, 'nav-btn' + (key === 'chat' ? ' bl-new-chat' : ''), '', 18)
  const extra = key === 'chat' ? ib('history', '对话历史', () => S.team.ai.historyChat(), 'tiny')
    : key === 'database' ? btn('sparkles', 'AI', () => S.team.ai.build(), 'btn small bl-ai-new', 'AI 创建数据库', 14) : null
  return div('bl-row bl-shortcut', action, extra)
}
function savedView(key: string) {
  const [, pid, bid, vid] = key.split(':')
  const p: Page = S.doc.pages[pid]
  if (trashed(S.doc, p)) return
  const b = p.blocks.find((block) => block.id === bid && block.type === 'database')
  const v = b?.views.find((view: Data) => view.id === vid)
  const db = b && S.doc.dbs[b.db]
  if (!b || !v || !db) return
  return { p, b, v, db }
}
function sectionInfo(key: string): [string, string] | undefined {
  if (!available(key)) return
  if (key.startsWith('view:')) {
    const ctx = savedView(key)
    if (ctx) return [(ctx.db.title || title(ctx.p)) + ' · ' + ctx.v.name, 'table']
    return
  }
  return labels[key]
}
function addKey(group: Group, key: string) {
  const tab = currentTab(currentTabs())
  if (tab[group].includes(key)) return toast('当前选项卡已包含这一项')
  if (tab[group].length >= 25) return toast('每个选项卡最多放置 25 个快捷方式或版块')
  if (key.startsWith('view:') && tab.sections.filter(k => k.startsWith('view:')).length >= 3)
    return toast('每个选项卡最多固定三个数据库视图')
  edit(tab => tab[group].push(key))
}
function removeKey(tab: Tab, group: Group, key: string) {
  tab[group] = tab[group].filter(k => k !== key)
  if (group === 'sections') delete tab.options[key]
}
export function pinViewItem(p: Page, b: Block, v: Data) {
  const key = ['view', p.id, b.id, v.id].join(':')
  const tab = currentTab(currentTabs())
  return tab.sections.includes(key)
    ? item('x', '从侧边栏移除视图', () => edit(tab => removeKey(tab, 'sections', key)))
    : item('pin', '固定到侧边栏', () => addKey('sections', key))
}
function chooseView() {
  S.pickPage('选择数据库所在页面', (p: Page) => {
    const options = p.blocks.filter(b => b.type === 'database' && S.doc.dbs[b.db])
    const views = options.flatMap(b => b.views.map((v: Data) => {
      const key = ['view', p.id, b.id, v.id].join(':')
      const label = (S.doc.dbs[b.db].title || title(p)) + ' · ' + v.name
      return item('table', label, () => addKey('sections', key))
    }))
    pop(null, views, { width: 270, sheet: true })
  }, (p: Page) => p.blocks.some(b => b.type === 'database' && S.doc.dbs[b.db]))
}
function addMenu(target: HTMLElement, tab: Tab, group: Group) {
  const actions = shortcuts()
  const shortcutsGroup = group === 'shortcuts'
  const options = Object.keys(shortcutsGroup ? actions : labels)
    .filter(key => available(key) && !tab[group].includes(key))
    .map(key => {
      const [name, glyph] = shortcutsGroup ? [actions[key].name, actions[key].glyph] : labels[key]
      return item(glyph, name, () => addKey(group, key))
    })
  const pin = shortcutsGroup
    ? item('pageRef', '添加页面快捷方式', () =>
        S.pickPage('选择要固定的页面', (p: Page) => addKey('shortcuts', 'page:' + p.id),
          (p: Page) => !tab.shortcuts.includes('page:' + p.id)))
    : item('table', '固定数据库视图', chooseView)
  pop(target, [options, options.length ? line() : null, pin], { width: 220, sheet: true })
}

function move(group: Group, key: string, to: number) {
  edit(tab => {
    const list = tab[group]
    const index = list.indexOf(key)
    if (index < 0 || to < 0 || to >= list.length) return
    list.splice(index, 1)
    list.splice(to, 0, key)
  })
}
function moveToTab(group: Group, key: string, destination: Tab) {
  if (destination[group].length >= 25 && !destination[group].includes(key)) return toast('目标选项卡已满')
  if (key.startsWith('view:') && !destination.sections.includes(key) &&
      destination.sections.filter(k => k.startsWith('view:')).length >= 3) return toast('目标选项卡已固定三个视图')
  edit((current, tabs) => {
    const next = tabs.find(t => t.id === destination.id)!
    if (!next[group].includes(key)) {
      next[group].push(key)
      if (group === 'sections' && current.options[key]) next.options[key] = current.options[key]
    }
    removeKey(current, group, key)
  })
}
function positionMenu(group: Group, key: string, tab: Tab) {
  const index = tab[group].indexOf(key)
  const others = currentTabs().filter(t => t.id !== tab.id)
  const entry = (direction: number) => {
    const button = item(direction < 0 ? 'up' : 'down', direction < 0 ? '向上移动' : '向下移动',
      () => move(group, key, index + direction))
    button.disabled = !tab[group][index + direction]
    return button
  }
  return [
    entry(-1), entry(1),
    others.length ? submenu('corner', '移至选项卡', () =>
      others.map(dest => item(tabIcons[dest.id] || 'folder', dest.name, () => moveToTab(group, key, dest)))) : null,
    item('x', group === 'sections' ? '移除版块' : '移除快捷方式', () => edit(tab => removeKey(tab, group, key))),
  ]
}
function sectionMenu(target: HTMLElement, tab: Tab, key: string) {
  const options = tab.options[key] || {}
  const set = (next: Options) => edit(t => { t.options[key] = { ...(t.options[key] || {}), ...next } })
  const checked = (on: boolean) => on ? icon('check', 15) : null
  const limit = options.limit ?? defaultSectionLimit(key)
  const count = submenu('hash', '显示', () =>
    limitOptions.map(n => item(null, limitText(n), () => set({ limit: n }), checked(limit === n))))
  count.insertBefore(span('meta', limit ? String(limit) : '全部'), count.lastChild)
  const order = [['default', '默认顺序'], ['edited', '最后编辑时间'], ['title', '按名称']] as const
  const source = [['all', '全部共享'], ['mine', '我共享的'], ['others', '与我共享']] as const
  pop(target, [
    count,
    ['shared', 'private', 'favorite', 'meetings'].includes(key) ?
      submenu('sort', '排序', () => order.map(([sort, name]) =>
        item(null, name, () => set({ sort }), checked((options.sort || 'default') === sort)))) : null,
    key === 'shared' ? submenu('people', '共享来源', () => source.map(([source, name]) =>
      item(null, name, () => set({ source }), checked((options.source || 'all') === source)))) : null,
    line(), positionMenu('sections', key, tab),
    line(), item('settings', '自定义侧边栏', customize),
  ], { width: 218, sheet: true })
}

// A handle owns just its own gesture. The rest of the list still scrolls on touch.
function grip(group: Group, key: string, name: string, tab: Tab) {
  const handle: HTMLButtonElement = ib('grip', '调整「' + name + '」顺序', null, 'tiny bl-sort-grip')
  handle.onkeydown = event => {
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return
    stop(event)
    const index = tab[group].indexOf(key)
    move(group, key, index + (event.key === 'ArrowUp' ? -1 : 1))
    document.querySelector<HTMLElement>('#sidebar [data-sort-key="' + key + '"] .bl-sort-grip')?.focus()
  }
  handle.onpointerdown = event => {
    if (event.button !== 0 || !event.isPrimary) return
    const row = handle.closest<HTMLElement>('[data-sort-key]')!
    const list = row.parentElement!
    let dest: HTMLElement | undefined
    const clear = () => {
      dest?.classList.remove('drop-before', 'drop-after')
      dest = undefined
      row.classList.remove('bl-dragging')
      handle.onpointermove = handle.onpointerup = handle.onpointercancel = handle.onlostpointercapture = null
    }
    handle.setPointerCapture(event.pointerId)
    handle.onpointermove = e => {
      if (Math.abs(e.clientY - event.clientY) < 4 && !dest) return
      row.classList.add('bl-dragging')
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-sort-key]')
      dest?.classList.remove('drop-before', 'drop-after')
      dest = target && target.parentElement === list && target !== row ? target : undefined
      if (dest) dest.classList.add(tab[group].indexOf(dest.dataset.sortKey!) < tab[group].indexOf(key) ? 'drop-before' : 'drop-after')
    }
    handle.onpointercancel = clear
    handle.onlostpointercapture = clear
    handle.onpointerup = () => {
      const targetDest = dest
      clear()
      if (targetDest) move(group, key, tab[group].indexOf(targetDest.dataset.sortKey!))
    }
  }
  return handle
}
function editGroup(tab: Tab, group: Group) {
  const choices = shortcuts()
  const children = tab[group].map(key => {
    const meta = group === 'sections' ? sectionInfo(key) : null
    const choice = group === 'shortcuts' ? shortcut(key, choices) : null
    if (!meta && !choice) return null
    const name = choice?.name || meta![0]
    const glyph = choice?.glyph || meta![1]
    return h('div', { class: 'bl-sort-row', 'data-sort-key': key },
      grip(group, key, name, tab), typeof glyph === 'string' ? icon(glyph, 17) : glyph, span('truncate', name),
      grow(), ib('more', '管理「' + name + '」', (_: Event, t: HTMLElement) =>
        pop(t, positionMenu(group, key, tab), { width: 205, sheet: true }), 'tiny'),
      ib('minus', '移除「' + name + '」', () => edit(t => removeKey(t, group, key)), 'tiny'))
  })
  return div('bl-edit-group', children, btn('plus', group === 'sections' ? '添加版块' : '添加快捷方式',
    (_: Event, t: HTMLElement) => addMenu(t, tab, group), 'nav-btn dim-text'))
}

function addTab(target: HTMLElement) {
  const tabs = currentTabs()
  if (tabs.length >= 6) return toast('最多可以添加六个选项卡')
  const create = (next: Tab) => {
    edit((_, tabs) => tabs.push(structuredClone(next)))
    chooseTab(next.id)
  }
  pop(target, [
    ...Object.values(presets).filter(p => !tabs.some(tab => tab.id === p.id))
      .map(p => item(tabIcons[p.id], p.name, () => create(p))),
    item('plus', '新建选项卡', () => promptText('新建选项卡', '', (name: string) => {
      if (name.trim()) create(defaultTab(uid(), name.trim().slice(0, 32), [], []))
    }, '选项卡名称')),
  ], { width: 200, sheet: true })
}
function tabMenu(tab: Tab, target: HTMLElement | MouseEvent) {
  const tabs = currentTabs()
  const index = tabs.indexOf(tab)
  const shift = (direction: number) => edit((_, tabs) => {
    tabs.splice(index + direction, 0, ...tabs.splice(index, 1))
  })
  pop(target, [
    tab.id === 'home' ? item('home', '打开主页', home) : null,
    !draft ? item('settings', '自定义侧边栏', customize) : null,
    item('pen', '重命名选项卡', () => promptText('重命名选项卡', tab.name, (name: string) => {
      if (name.trim()) edit(t => { t.name = name.trim().slice(0, 32) })
    })),
    index > 0 ? item('left', '向左移动', () => shift(-1)) : null,
    index < tabs.length - 1 ? item('right', '向右移动', () => shift(1)) : null,
    line(),
    item('refresh', '重置选项卡', () => confirmAction('重置「' + tab.name + '」？',
      '快捷方式和版块将恢复为初始设置。', () => edit((t, all) => {
        all[index] = structuredClone(presets[t.id] || defaultTab(t.id, t.name, [], []))
      }), '重置')),
    tabs.length > 1 ? item('trash', '删除选项卡', () =>
      confirmAction('删除「' + tab.name + '」？', '只移除该选项卡的布局，所有笔记仍可从页面库打开。',
        () => edit((_, all) => all.splice(index, 1)), '删除选项卡', true), null, 'danger') : null,
  ], { width: 219, sheet: true })
}
function tabStrip(tab: Tab) {
  const tabs = currentTabs()
  const buttons = tabs.map(t => {
    const active = t === tab
    const node = btn(tabIcons[t.id] || 'folder', active ? t.name : null,
      (_: Event, trigger: HTMLElement) => active ? tabMenu(t, trigger) : chooseTab(t.id),
      'bl-nav-tab' + (active ? ' active' : ''), t.name, 17)
    node.setAttribute('aria-label', t.name)
    node.setAttribute('aria-pressed', String(active))
    node.oncontextmenu = (e: MouseEvent) => {
      stop(e)
      if (!active) chooseTab(t.id)
      tabMenu(t, e)
    }
    return node
  })
  return div('bl-side-tabs' + (tabs.length > 4 ? ' crowded' : ''), buttons,
    draft && tabs.length < 6 ? ib('plus', '添加选项卡', (_: Event, b: HTMLElement) => addTab(b), 'tiny') : null)
}

async function newTeamPage(space: Space) {
  try {
    await clean()
    const p = newPage('')
    if (pref.defaultFull) p.full = true
    if (pref.defaultSmall) p.small = true
    change('新建团队页面', () => (S.doc.pages[p.id] = p), false, null)
    await clean()
    await write('move-space', { page: p.id, space: space.id })
    S.navigate(S.doc.pages[p.id], { focus: true })
  } catch (error) { fail(error) }
}
function markPublished(box: HTMLElement) {
  const published = S.team.info.published
  if (!published) return
  const now = Date.now()
  for (const entry of box.querySelectorAll<HTMLElement>('.side-page[data-page]')) {
    if (published[entry.dataset.page!] > now) {
      entry.querySelector('.page-open')?.append(h('span', { class: 'bl-share-mark', 'data-tip': '已发布到网络',
        'aria-label': '已发布到网络' }, icon('globe', 13)))
    }
  }
}
function teamSpace(space: Space, nav: Navigation) {
  const key = 'team-' + space.id
  const closed = pref.sections[key]
  const contents = nav.tree.filter(p => S.team.info.areas[p.id] === space.id)
  const toggle = btn(closed ? 'right' : 'down', space.name, () => {
    markSectionToggle('space', space.id, !!closed)
    pref.sections[key] = !closed
    preferences()
    renderSidebar()
  }, 'nav-btn', '', 14)
  toggle.setAttribute('aria-expanded', String(!closed))
  const box = h('div', { class: 'bl-space', 'data-space': space.id }, div('bl-row', toggle,
    space.role >= 4 ? ib('plus', '在 ' + space.name + ' 新建页面', () => newTeamPage(space), 'tiny') : null),
    closed ? null : contents.length ? contents.map(p => nav.sidePage(p, key, 0, true)) : div('side-empty', '暂无共享页面'))
  if (!closed && contents.length) markPublished(box)
  return box
}
function sharedPages(nav: Navigation, options: Options) {
  const { owners, areas } = S.team.info
  return nav.tree.filter(p => {
    if (areas[p.id] !== 'shared') return false
    if (options.source === 'mine') return owners[p.id]
    if (options.source === 'others') return !owners[p.id]
    return true
  })
}
function openView(ctx: { p: Page; b: Block; v: Data }) {
  pref.views[ctx.b.id] = ctx.v.id
  preferences()
  S.navigate(ctx.p, { block: ctx.b.id })
}
function sectionData(key: string, nav: Navigation, options: Options): Section | undefined {
  const info = sectionInfo(key)
  if (!info) return
  const [name, glyph] = info
  const section: Section = { name, glyph }
  const ai = S.team.ai
  const state = S.team.info
  switch (key) {
    case 'recent':
      section.pages = nav.recent
      break
    case 'favorite':
      section.pages = nav.favorites
      section.empty = '点击页面右上角的星标即可收藏'
      break
    case 'shared': {
      section.pages = sharedPages(nav, options)
      section.tree = true
      const current = editing()
      const canShare =
        options.source !== 'others' &&
        !S.team.public &&
        !!current &&
        !current.trash &&
        !ai.inChatPage() &&
        S.team.role(current) === 5 &&
        state.canCreate
      if (canShare) {
        section.empty = '共享当前页面'
        section.emptyAction = () => void share(current).catch(fail)
      } else {
        section.empty = '暂无共享页面'
      }
      break
    }
    case 'private':
      section.pages = nav.tree.filter(p => !state.areas[p.id] || state.areas[p.id] === 'mine')
      section.tree = true
      section.add = () => S.newPage()
      break
    case 'spaces':
      section.open = () => members('团队与群组')
      section.entries = state.spaces.filter((space: Space) => space.kind === 'space' && space.role)
        .map((space: Space) => () => teamSpace(space, nav))
      section.empty = '加入或创建团队空间'
      break
    case 'chats':
      section.open = () => ai.historyChat()
      section.add = () => ai.chatPage()
      section.entries = cfg.chats.map((c: Data) => () =>
        btn(c.pinned ? 'star' : 'comment', c.name || '新对话', () => ai.chatPage(c.id), 'nav-btn'))
      break
    case 'agents':
      section.open = () => ai.agents()
      section.add = () => ai.agentEditor()
      section.entries = cfg.agents.map((a: Data) => () => btn('bulb', a.name, () => ai.agentChat(a.id), 'nav-btn'))
      break
    case 'upcoming':
      section.add = setReminder
      section.entries = (state.upcoming || []).filter((a: Data) => a.due > Date.now() && !trashed(S.doc, S.doc.pages[a.pid]))
        .map((a: Data) => () => {
          const cancel = async () => {
            if (!a.id) return
            try {
              await send('inbox', { id: a.id, archive: true })
              await refreshSocial()
              toast('已取消提醒')
            } catch (err) {
              fail(err)
            }
          }
          const openBtn = btn('clock', div('bl-agenda-copy', div('truncate', a.msg || title(S.doc.pages[a.pid])),
            div('truncate', prettyTime(a.due, true))), () => S.navigate(S.doc.pages[a.pid]), 'nav-btn bl-agenda-row')
          const wrap = div('bl-agenda-item', openBtn,
            a.id ? ib('x', '取消提醒', () => void cancel(), 'tiny bl-agenda-cancel', 14) : null)
          wrap.oncontextmenu = (e: MouseEvent) => {
            stop(e)
            pop(e, [
              item('arrowUpRight', '打开页面', () => S.navigate(S.doc.pages[a.pid])),
              a.id ? item('trash', '取消提醒', () => void cancel(), null, 'danger') : null,
            ], { width: 170 })
          }
          return wrap
        })
      section.empty = '在当前页面添加提醒'
      break
    case 'meetings':
      section.pages = pages(S.doc, false).filter((p: Page) =>
        /会议记录|会议纪要|会议速记/.test(p.title) || p.blocks.some(b => b.type === 'h2' && /会议纪要|会议速记/.test(b.html)))
      section.add = state.canCreate ? () => S.newPage(null, false, 'meeting') : undefined
      break
    default: {
      const ctx = savedView(key)
      if (!ctx) return
      const view = { ...ctx, configLocked: !!state.schemaLocked[ctx.db.id] }
      attachFilters(view, state.user.id)
      section.pages = query(S.doc, ctx.db, filteredView(view))
      section.open = () => openView(ctx)
    }
  }
  if (section.pages && options.sort === 'edited') section.pages = [...section.pages].sort((a, b) => b.updated - a.updated)
  if (section.pages && options.sort === 'title') section.pages = [...section.pages].sort((a, b) => title(a).localeCompare(title(b), 'zh'))
  if (section.pages && !section.open) {
    section.open = () => {
      const ids = new Set(section.pages!.map(p => p.id))
      search('', { title: section.name, allow: (p: Page) => ids.has(p.id) })
    }
  }
  return section
}
function sectionDrop(header: HTMLElement, key: string) {
  const source = () => {
    const p = S.drag?.type === 'page' && S.doc.pages[S.drag.id]
    if (!p || p.parent || p.db || !S.team.info.owners[p.id]) return
    const area = S.team.info.areas[p.id]
    if (key === 'private' && area === 'shared' || key === 'shared' && area === 'mine') return p
  }
  header.ondragover = e => {
    if (!source()) return
    stop(e)
    header.classList.add('drop-over')
  }
  header.ondragleave = () => header.classList.remove('drop-over')
  header.ondrop = e => {
    header.classList.remove('drop-over')
    const p = source()
    if (!p) return
    stop(e)
    S.drag = null
    if (key === 'private') makePrivate(p)
    else void share(p).catch(fail)
  }
}
function showSection(tab: Tab, key: string, nav: Navigation) {
  const options = tab.options[key] || {}
  const data = sectionData(key, nav, options)
  if (!data) return
  const { name, open, add } = data
  const limit = options.limit ?? defaultSectionLimit(key)
  const fold = tab.id === 'home' ? key : tab.id + ':' + key
  const closed = pref.sections[fold] || false
  const toggle = btn(null, [span('truncate', name), icon(closed ? 'right' : 'down', 13)], () => {
    markSectionToggle('section', key, !!closed)
    pref.sections[fold] = !closed
    preferences()
    renderSidebar()
  }, 'section-text')
  toggle.setAttribute('aria-label', name)
  toggle.setAttribute('aria-expanded', String(!closed))
  const head = div('side-section-head', toggle, grow(),
    open ? ib('arrowUpRight', '打开「' + name + '」', open, 'tiny', 15) : null,
    ib('more', name + '选项', (_: Event, t: HTMLElement) => sectionMenu(t, tab, key), 'tiny', 16),
    add ? ib('plus', '添加到「' + name + '」', add, 'tiny', 16) : null)
  if (key === 'private' || key === 'shared') sectionDrop(head, key)
  const node = h('section', { class: 'side-section', 'data-section': key, 'aria-label': name }, head)
  if (closed) return node
  const count = data.pages?.length ?? data.entries?.length ?? 0
  if (!count) {
    const action = data.emptyAction || add || (key === 'spaces' ? open : undefined)
    if (data.empty && action) node.append(btn('plus', data.empty, action, 'nav-btn dim-text', '', 15))
    else node.append(div('side-empty', data.empty || '暂无' + name))
    return node
  }
  const body = div(key === 'recent' ? 'recent-pages' : 'bl-section-rows')
  if (data.pages) {
    for (const p of data.pages.slice(0, limit || count)) {
      const row = nav.sidePage(p, key, 0, !!data.tree)
      if (key === 'shared') {
        const entry = Array.isArray(row) ? row[0] : row
        const owner = S.team.info.owners[p.id]
        const published = S.team.info.published?.[p.id] > Date.now()
        const label = owner ? (published ? '已发布到网络' : '我共享的') : '与我共享'
        entry.querySelector('.page-open')?.append(h('span', { class: 'bl-share-mark', 'data-tip': label,
          'aria-label': label }, icon(published ? 'globe' : owner ? 'people' : 'arrowUpRight', 13)))
      }
      append(body, row)
    }
  } else for (const row of data.entries!.slice(0, limit || count)) body.append(row())
  node.append(body)
  if (limit && count > limit) {
    const expandInline = unlimitedSections.has(key)
    node.append(btn('more', (expandInline ? '展开全部 ' : '查看全部 ') + count + ' 项',
      expandInline
        ? () => { edit(tab => { tab.options[key] = { ...options, limit: 0 } }) }
        : (open || (() => { edit(tab => { tab.options[key] = { ...options, limit: 0 } }) })),
      'nav-btn dim-text', '', 15))
  }
  return node
}

export function refreshSidebar(...keys: string[]) {
  if (!draft && S.doc && keys.some(key => document.querySelector('#sidebar [data-section="' + key + '"]')))
    renderSidebar()
}
export function sidebar(nav: Navigation) {
  const tab = currentTab(currentTabs())
  const list: HTMLElement = div('side-list bl-side-list')
  list.dataset.tab = tab.id + (draft ? ':edit' : '')
  let footer
  if (draft) {
    list.append(editGroup(tab, 'shortcuts'), editGroup(tab, 'sections'))
    const done = btn(null, saving ? '正在保存…' : '完成', finish, 'btn primary')
    done.disabled = saving
    footer = div('bl-custom-end', btn(null, '取消', () => {
      if (saving) return
      draft = undefined
      dirty = false
      renderSidebar()
    }, 'btn subtle'), done)
  } else {
    const choices = shortcuts()
    for (const key of tab.shortcuts) {
      const choice = shortcut(key, choices)
      if (choice) list.append(shortcutRow(key, choice))
    }
    for (const key of tab.sections) {
      const section = showSection(tab, key, nav)
      if (section) list.append(section)
    }
    if (!list.children.length) list.append(btn('plus', '添加快捷方式或版块', customize, 'nav-btn dim-text'))
    list.append(h('div', { class: 'bl-side-utility', 'data-section': '__utility' },
      btn('book', '模板中心', () => S.templates?.(), 'nav-btn bl-side-templates', '', 18),
      btn('settings', '设置', () => members(), 'nav-btn bl-side-settings', '设置 · ⌘,', 18),
      S.team.info.canCreate ? btn('trash', '回收站', nav.trashView, 'nav-btn bl-side-trash') : null,
      btn('panel', '自定义侧边栏', customize, 'nav-btn bl-customize', '', 17)))
    list.oncontextmenu = e => {
      if (e.defaultPrevented || (e.target as Element).closest('button,.side-page')) return
      stop(e)
      pop(e, [item('settings', '自定义侧边栏', customize)], { width: 200 })
    }
  }
  return {
    tabs: tabStrip(tab), list, footer,
    inbox: btn('inbox', h('span', { id: 'bl-unread' }, unread()), () => inbox(), 'icon-btn bl-inbox', '收件箱', 18),
  }
}
