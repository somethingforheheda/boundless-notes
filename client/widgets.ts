import { S, editing } from '../public/state.js'
import { flashCopied } from '../public/motion.js'
import { portraitUrl } from './portraits'
import {
  h,
  icon,
  div,
  span,
  grow,
  ib,
  btn,
  modal,
  modalHead,
  append,
  select,
  input,
  fail,
  copyText,
} from '../public/ui.js'
import { sidebarClosed } from '../public/navigation.js'
import { clearDepartures, enterPane, exitPane } from './panels'
import { send, type Person, type Data } from './net'
export const labels = ['无权限', '仅查看', '可评论', '可编辑内容', '可编辑', '完全访问']
export const kinds: Record<string, string> = {
  owner: '所有者',
  admin: '管理员',
  guest: '访客',
  member: '成员',
  anonymous: '匿名访客',
}
export const row = (...nodes: any[]) => div('bl-row', ...nodes)
export const stack = (...nodes: any[]) => div('bl-stack', ...nodes)
export const sub = (...nodes: any[]) => div('bl-sub', ...nodes)
export const flex = (...nodes: any[]) => div('bl-grow', ...nodes)
export const quiet = (txt: string, run: Function, ic?: string) => button(txt, run, 'btn small', ic)
export const action = (txt: string, run: Function, ic?: string) => button(txt, run, 'btn primary', ic)
export const badge = (txt: string) => span('bl-badge', txt)
export function button(txt: string, run: Function, cls = 'btn border', ic?: string) {
  return btn(
    ic || null,
    txt,
    async (e: Event, b: HTMLButtonElement) => {
      b.disabled = true
      try {
        await run(b, e)
      } catch (e) {
        fail(e)
      } finally {
        b.disabled = false
      }
    },
    cls,
  )
}
export function person(u: Person) {
  return row(
    avatar(u),
    flex(div('truncate', u.name), sub(u.username ? u.username + ' · ' : '', kinds[u.kind] || '')),
  )
}
export function tone(id: string) {
  let n = 0
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) % 360
  return 'hsl(' + n + ' 47% 49%)'
}
const photoCache = new Map<string, Promise<string>>()
function photoFor(u: Person) {
  const key = [S.team.info.user.id, u.id, u.portrait].join('/')
  const hit = photoCache.get(key)
  if (hit) {
    photoCache.delete(key)
    photoCache.set(key, hit)
    return hit
  }
  const load = send('portrait-photo', { user: u.id, portrait: u.portrait, page: editing()?.id })
    .then(({ png }) => 'data:image/png;base64,' + png)
    .catch(() => {
      photoCache.delete(key)
      return ''
    })
  if (photoCache.size >= 16) photoCache.delete(photoCache.keys().next().value!)
  photoCache.set(key, load)
  return load
}

export function avatar(u: Person) {
  const mark = u.portrait || ''
  const label = u.name || '访客'
  const host = h('span', {
    class: 'bl-avatar',
    style: { '--avatar': tone(u.id) },
    'data-tip': label,
    role: 'img',
    'aria-label': label,
  })
  if (mark === 'collaborator') {
    host.classList.add('bl-peer-icon')
    host.append(icon('collaboration', 18))
    return host
  }
  const art = portraitUrl(mark)
  const image = (src: string) => {
    host.classList.add('bl-avatar-image')
    host.replaceChildren(h('img', { src, alt: '', draggable: 'false' }))
  }
  if (art) image(art)
  else if (u.kind === 'anonymous') {
    host.classList.add('bl-peer-icon')
    host.append(icon('person', 17))
  } else {
    host.textContent = Array.from(label.trim())[0] || ''
    if (/^photo:[a-f0-9]{24}$/.test(mark) && S.team && !S.team.public) {
      void photoFor(u).then((src) => {
        if (src) image(src)
      })
    }
  }
  return host
}

export function box(
  name: string,
  content: any,
  footer: any = null,
  width = 480,
  focus: any = false,
  close?: () => void,
) {
  return modal([modalHead(name), div('modal-body bl-stack', content), footer && div('modal-foot', footer)], {
    title: name,
    cls: 'bl-modal',
    width,
    focus,
    close,
  })
}

// Keep a read for the lifetime of one dialog. A failed read can be retried.
export function dialogRead<T>(load: () => Promise<T>) {
  let cached: Promise<T> | undefined
  return (refresh = false) => {
    if (refresh || !cached) {
      const pending = load()
      cached = pending
      void pending.catch(() => {
        if (cached === pending) cached = undefined
      })
    }
    return cached
  }
}

export type TabPanel = { content: any; footer?: any }
export type TabRefresh = (fresh?: boolean) => Promise<void>

export function tabBox(
  names: string[],
  initial: string,
  title: (tab: string) => string,
  render: (tab: string, refresh: TabRefresh, fresh: boolean) => TabPanel | Promise<TabPanel>,
  className = '',
) {
  let selected = initial,
    revision = 0,
    closed = false
  const head = modalHead(title(initial))
  const content = div('bl-stack bl-tab-content')
  const footer = div('modal-foot')
  footer.hidden = true
  const buttons = names.map((name) =>
    btn(
      null,
      name,
      () => {
        if (selected !== name) void show(name)
      },
      'btn',
    ),
  )
  const dialog = modal([head, div('modal-body bl-stack', div('bl-tabs', buttons), content), footer], {
    title: title(initial),
    cls: 'bl-modal bl-tab-modal ' + className,
    focus: false,
    close: () => (closed = true),
  })

  async function show(tab: string, fresh = false) {
    if (closed) return
    selected = tab
    const current = ++revision
    const caption = title(tab)
    head.querySelector('h2').textContent = caption
    dialog.setAttribute('aria-label', caption)
    buttons.forEach((b, i) => {
      b.classList.toggle('active', names[i] === tab)
      b.setAttribute('aria-pressed', String(names[i] === tab))
    })
    footer.hidden = true
    footer.replaceChildren()
    content.scrollTop = 0
    const refresh: TabRefresh = async (force = false) => {
      if (!closed && selected === tab) await show(tab, force)
    }
    try {
      const result = render(tab, refresh, fresh)
      if (result instanceof Promise) content.replaceChildren(sub('正在加载…'))
      const panel = await result
      if (closed || current !== revision) return
      content.replaceChildren()
      append(content, panel.content)
      append(footer, panel.footer)
      footer.hidden = !footer.children.length
    } catch (error) {
      if (closed || current !== revision) return
      content.replaceChildren(
        sub(error instanceof Error ? error.message : String(error)),
        button('重试', () => show(tab, true)),
      )
    }
  }
  return show(initial)
}
export function personChoice(u: Person, group?: string) {
  return [
    u.id,
    u.name,
    {
      avatar: () => avatar(u),
      tone: tone(u.id),
      group,
      description: [u.username, kinds[u.kind]].filter(Boolean).join(' · '),
    },
  ] as const
}
export function chooser(opts: any[], value: any, fn: Function, desc = '选择权限', search?: string) {
  let previous = String(value)
  const node = select(
    opts,
    String(value),
    async (v: string) => {
      const focused = document.activeElement === node
      try {
        const result = fn(v)
        if (result?.then) {
          node.disabled = true
          await result
        }
        previous = node.value
      } catch (e) {
        node.value = previous
        fail(e)
      } finally {
        node.disabled = false
        if (focused && node.isConnected && document.activeElement === document.body)
          node.focus({ preventScroll: true })
      }
    },
    'input bl-select',
    { label: desc, search },
  )
  return node
}
const access = [
  ['hidden', '移除这项授权，其他授权仍然有效'],
  ['eye', '可以阅读内容，不能评论或修改'],
  ['comment', '可以阅读、评论和回复'],
  ['table', '可以编辑记录，不能修改数据库结构'],
  ['pen', '可以修改内容和调整顺序'],
  ['shield', '可以编辑内容和管理访问权限'],
]
export const levels = (arr: number[]) =>
  arr.map((i) => [String(i), labels[i], { icon: access[i][0], description: access[i][1] }])
export function check(txt: string, value: boolean, run: Function = () => {}) {
  const field = h('input', { type: 'checkbox', checked: value })
  field.onchange = async () => {
    try {
      await run(field.checked)
    } catch (e) {
      field.checked = !field.checked
      fail(e)
    }
  }
  return h('label', 'bl-inline', field, txt)
}
export function clip(value: string, caption = '复制链接') {
  const out = input(value, caption, null, { readOnly: true })
  out.onclick = () => out.select()
  return row(
    flex(out),
    button(caption, (b: HTMLElement) => { copyText(value); flashCopied(b) }, 'btn border', 'link'),
  )
}
export async function clean() {
  await S.team.flush()
  if (S.status !== 'saved') throw Error('请等待更改保存完毕')
}
export async function write(cmd: string, data: Data = {}) {
  await clean()
  const result = await send(cmd, data)
  await S.team.refresh()
  return result
}
export const elText = (s: string, hint: string, rows = 4) =>
  h('textarea', { class: 'input bl-area', rows, placeholder: hint, 'aria-label': hint, value: s })
export function layout(track: string, caption: string, tools: any[] = []) {
  hide(true)
  sidebarClosedIfNeeded()
  const heading = h('h3', '', caption)
  const content = div('bl-pane-body')
  const bottom = div('bl-pane-foot')
  const pane = h(
    'aside',
    { class: 'bl-pane', 'data-pane': track },
    row(heading, grow(), ...tools, ib('x', '关闭面板', hide)),
    content,
    bottom,
  )
  enterPane(pane, () => document.querySelector('#workspace')!.append(pane))
  return { pane, content, bottom, heading }
}
export const hide = (instant: boolean | Event = false) => {
  clearDepartures()
  const previous = document.querySelector<HTMLElement>('#workspace .bl-pane')
  if (previous) exitPane(previous, instant === true)
}
export function sidebarClosedIfNeeded() {
  if (matchMedia('(max-width:760px)').matches) sidebarClosed(true)
}

const responses: Record<string, [string, string]> = {
  '👍': ['thumbs', '赞同'],
  '❤️': ['heart', '喜欢'],
  '🎉': ['cheer', '庆祝'],
  '👀': ['lens', '关注'],
  '👏': ['clap', '鼓掌'],
  '😊': ['smile', '微笑'],
  '✅': ['checkSquare', '完成'],
}
export const reactions = Object.keys(responses)
export function reactionButton(value: string, run: Function, count?: number, mine = false) {
  const [glyph, label] = responses[value] || ['smile', '回应']
  const control = button(
    count ? String(count) : '',
    run,
    count ? 'btn small border bl-response' : 'btn bl-response',
    glyph,
  )
  control.setAttribute('aria-label', count ? label + ' · ' + count : label)
  control.dataset.tip = label
  if (count) control.setAttribute('aria-pressed', String(mine))
  return control
}
