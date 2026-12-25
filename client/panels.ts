import { animateUI, moving, surfaceEase, surfaceFrames } from '../public/motion.js'

type Rect = { left: number; top: number; width: number; height: number }
type Part = { el: HTMLElement; rect: Rect; parent?: string; align: 'frame' | 'left' | 'center' | 'bottom' }
type Running = { animations: Animation[]; disconnect: () => void; targets?: Map<string, Part> }
const sessions = new WeakMap<HTMLElement, Running>()
// The exit layer can still be painted for a few frames after closing.
// Requests completing in that interval must not navigate or reopen a draft.
export const paneLive = (pane: HTMLElement) => pane.isConnected && pane.hasAttribute('data-pane')
const measuring = new WeakSet<HTMLElement>()
const shapes = new Set<HTMLElement>()
const read = (el: Element) => el.getBoundingClientRect()
const valid = (r: Rect) => r.width > 0 && r.height > 0
const enabled = () => moving() && innerHeight > 1 && innerWidth > 1
const still = () => !enabled() || typeof Element.prototype.animate !== 'function'

// Keep the same DOM node, IME, file queue and stream. Capture only a fixed
// number of layout boundaries, independent of how long the conversation is.
function surfaces(pane: HTMLElement) {
  const rects = new Map<string, Part>()
  function add(el: Element | null, key: string, parent?: string, align: Part['align'] = 'frame') {
    if (!(el instanceof HTMLElement)) return
    const rect = read(el)
    if (valid(rect)) rects.set(key, { el, rect, parent, align })
  }
  add(pane, 'pane')
  const head = pane.firstElementChild
  const body = pane.querySelector(':scope > .bl-pane-body')
  const foot = pane.querySelector(':scope > .bl-pane-foot')
  add(head, 'head', 'pane')
  const bodyPinned =
    body instanceof HTMLElement &&
    (!!body.querySelector('.bl-hello') || body.scrollHeight - body.clientHeight - body.scrollTop < 36)
  add(body, 'feed', 'pane', bodyPinned ? 'bottom' : 'center')
  add(foot, 'foot', 'pane')
  function tools(el: Element, key: string) {
    for (const [i, child] of Array.from(el.children).entries()) {
      const label = child.getAttribute('aria-label') || child.tagName + i
      const id = child.matches('.bl-dock')
        ? 'dock'
        : child.matches('h3')
          ? 'heading'
          : child.matches('.bl-submit,.bl-stop')
            ? 'send'
            : child.matches('.bl-review')
              ? 'approval'
              : label
      if (child.matches('.grow')) continue
      if (child.matches('.bl-mode-row')) {
        add(child, 'mode', key, 'left')
      } else add(child, key + '-' + id, key, child.matches('h3,.bl-review') ? 'left' : 'center')
    }
  }
  if (head) tools(head, 'head')
  if (foot)
    for (const [i, child] of Array.from(foot.children).entries()) {
      if (!child.matches('.bl-askbox')) {
        add(child, 'extra-' + (child.classList[0] || i), 'foot', 'center')
        continue
      }
      add(child, 'composer', 'foot')
      for (const el of child.children) {
        if (el.matches('.bl-compose-actions')) {
          add(el, 'actions', 'composer')
          tools(el, 'actions')
        } else if (el.matches('.bl-mode-row')) {
          add(el, 'mode', 'composer', 'left')
        } else add(el, 'composer-' + (el.classList[0] || el.tagName), 'composer', 'left')
      }
    }
  return rects
}
function anchor(now: Part, prior: Rect | undefined, parent: Rect, parentTo: Rect): Rect {
  const dest = now.rect
  if (prior && now.align === 'frame') return prior
  const ratio = now.align === 'left' ? 0 : 0.5
  if (prior)
    return {
      left: prior.left + (prior.width - dest.width) * ratio,
      top:
        now.align === 'bottom'
          ? prior.top + prior.height - dest.height
          : prior.top + (now.align === 'center' && dest.height < 64 ? (prior.height - dest.height) * 0.5 : 0),
      width: dest.width,
      height: dest.height,
    }
  const local = dest.left + dest.width / 2 - parentTo.left
  return {
    left: parent.left + (local * parent.width) / parentTo.width - dest.width / 2,
    top:
      parent.top +
      ((dest.top + dest.height / 2 - parentTo.top) * parent.height) / parentTo.height -
      dest.height / 2,
    width: dest.width,
    height: dest.height,
  }
}

export function endPanelMotion(pane: HTMLElement) {
  const running = sessions.get(pane)
  if (!running) return
  sessions.delete(pane)
  running.disconnect()
  for (const animation of running.animations) animation.cancel()
  pane.classList.remove('bl-moving-pane')
}

// A fast reply may replace the stop button with the send button in the
// middle of a dock animation. Transfer the same timeline to the new controls.
export function refreshPanelContent(pane: HTMLElement) {
  const session = sessions.get(pane)
  if (!session?.targets) return
  const previous = session.targets
  const next = surfaces(pane)
  for (const [key, part] of previous) {
    const replacement = next.get(key)
    if (!replacement || part.el === replacement.el) continue
    for (const animation of session.animations) {
      const effect = animation.effect
      if (effect instanceof KeyframeEffect && effect.target === part.el) effect.target = replacement.el
    }
  }
  session.targets = next
}

function readingPosition(pane: HTMLElement) {
  const list = pane.querySelector<HTMLElement>(':scope > .bl-pane-body')
  if (!list?.clientHeight) return
  const top = list.scrollTop
  const pinned = list.scrollHeight - list.clientHeight - top < 36
  const box = read(list)
  let row: Element | undefined
  if (!pinned && top > 1) {
    // Binary search the visible message. No reads on every animation frame.
    let lo = 0,
      hi = list.children.length
    while (lo < hi) {
      const i = (lo + hi) >>> 1
      if (read(list.children[i]).bottom <= box.top) lo = i + 1
      else hi = i
    }
    row = list.children[lo]
  }
  const offset = row ? read(row).top - box.top : 0
  return () => {
    if (!list.isConnected || !list.clientHeight) return
    if (pinned) list.scrollTop = list.scrollHeight
    else if (row?.parentElement === list) list.scrollTop += read(row).top - read(list).top - offset
    else list.scrollTop = top
  }
}

function noteAnchor() {
  const scroll = document.querySelector<HTMLElement>('#main > #scroll')
  if (!scroll?.clientWidth || scroll.parentElement?.classList.contains('bl-note-behind')) return
  const page = scroll.firstElementChild
  const title = page?.querySelector('.page-header,.page-title,.db-toolbar')
  return { scroll, page, x: read(title || scroll).left, width: scroll.offsetWidth, top: scroll.scrollTop }
}
type NoteAnchor = ReturnType<typeof noteAnchor>
let noteMotion: Animation | undefined
let dockExit: Animation | undefined
function keepSource(note: NonNullable<NoteAnchor>, lifetime: AbortController) {
  const main = note.scroll.parentElement!
  const layers = [main.querySelector<HTMLElement>('#bar')!, note.scroll]
  const state = layers.map((layer) => layer.inert)
  for (const layer of layers) layer.inert = true
  main.style.setProperty('--under-width', note.width + 'px')
  main.classList.add('bl-note-behind')
  note.scroll.scrollTop = note.top
  lifetime.signal.addEventListener(
    'abort',
    () => {
      main.classList.remove('bl-note-behind')
      main.style.removeProperty('--under-width')
      layers.forEach((layer, i) => (layer.inert = state[i]))
    },
    { once: true },
  )
}
function shiftNote(before: NoteAnchor, duration: number) {
  noteMotion?.cancel()
  const after = noteAnchor()
  if (!after) return
  const dx = before?.page === after.page && before ? before.x - after.x : 0
  if (before && Math.abs(dx) < 1) return
  const from = before
    ? { transform: 'translateX(' + dx + 'px)' }
    : { transform: 'translateX(-25px)', opacity: 0.35 }
  noteMotion = animateUI(after.scroll, [from, { transform: 'none', opacity: 1 }], duration, surfaceEase)
}

export function changePane(pane: HTMLElement, change: () => void) {
  if (measuring.has(pane) || !pane.isConnected) return change()
  measuring.add(pane)
  try {
    const before = still() ? null : surfaces(pane)
    const note = before && noteAnchor()
    const wasFull = pane.classList.contains('bl-chat-page')
    const restore = readingPosition(pane)
    endPanelMotion(pane)
    change()
    pane.dispatchEvent?.(new Event('bl:geometry'))
    restore?.()
    const from = before?.get('pane')?.rect
    if (!from || !before || !pane.isConnected || still()) return
    const next = surfaces(pane)
    const to = next.get('pane')?.rect
    if (!to) return
    const delta = Math.max(
      Math.abs(from.left - to.left),
      Math.abs(from.width - to.width),
      Math.abs(from.height - to.height),
    )
    const duration = delta < 2 ? 360 : Math.min(465, 340 + delta * 0.12)
    const animations: Animation[] = []
    const lifetime = new AbortController()
    // An expanding composer can temporarily exceed its final layout. A
    // transient scrollbar steals height and makes the input jump up a line.
    const footer = next.get('foot')?.el
    if (footer && footer.scrollHeight <= footer.clientHeight + 1 && footer.scrollTop === 0) {
      footer.classList.add('bl-clip-resize')
      lifetime.signal.addEventListener('abort', () => footer.classList.remove('bl-clip-resize'), { once: true })
    }
    if (note && !wasFull && pane.classList.contains('bl-chat-page')) keepSource(note, lifetime)
    const session = { animations, targets: next, disconnect: () => lifetime.abort() }
    const finish = () => {
      if (sessions.get(pane) !== session) return
      sessions.delete(pane)
      pane.classList.remove('bl-moving-pane')
      session.disconnect()
    }
    sessions.set(pane, session)
    const width = innerWidth,
      height = innerHeight
    let viewportFrame = 0
    lifetime.signal.addEventListener('abort', () => cancelAnimationFrame(viewportFrame), { once: true })
    window.addEventListener(
      'resize',
      () => {
        cancelAnimationFrame(viewportFrame)
        // Some mobile toolbars and Chromium captures send a transient resize
        // without changing the layout. Only settle on a real viewport change.
        viewportFrame = requestAnimationFrame(() => {
          if (
            innerWidth > 1 &&
            innerHeight > 1 &&
            (Math.abs(innerWidth - width) > 2 || Math.abs(innerHeight - height) > 80)
          ) {
            endPanelMotion(pane)
          }
        })
      },
      { signal: lifetime.signal },
    )
    pane.classList.add('bl-moving-pane')
    const starts = new Map<string, Rect>([['pane', from]])
    const run = (el: HTMLElement, frames: Keyframe[], ms = duration, done?: () => void) => {
      const a = animateUI(el, frames, ms, surfaceEase, done)
      if (a) animations.push(a)
    }
    for (const [key, part] of next) {
      if (!part.parent) continue
      const outerA = starts.get(part.parent)
      const outerB = next.get(part.parent)?.rect
      if (!outerA || !outerB) continue
      const initial = before.get(key)?.rect
      const start = anchor(part, initial, outerA, outerB)
      const priorBox = before.get('composer')?.rect
      const nextBox = next.get('composer')?.rect
      // Welcome and quick prompts keep their gap to the composer even when
      // the footer changes from a compact strip to the full welcome page.
      if (!initial && part.parent === 'foot' && priorBox && nextBox && key.startsWith('extra-')) {
        const above = part.rect.top < nextBox.top
        start.left = priorBox.left + (priorBox.width - part.rect.width) / 2
        start.top = above
          ? priorBox.top - (nextBox.top - part.rect.top)
          : priorBox.top + priorBox.height + part.rect.top - nextBox.top - nextBox.height
      }
      const toolbar = part.parent === 'head' || part.parent === 'actions'
      if (!initial && toolbar) {
        // A control that only exists in one layout appears in its final
        // slot after its neighbor has moved out of the way.
        const right = part.rect.left - outerB.left > outerB.width / 2
        start.left = part.rect.left - outerB.left + outerA.left + (right ? outerA.width - outerB.width : 0)
        start.top = part.rect.top - outerB.top + outerA.top
      }
      starts.set(key, start)
      const frames = surfaceFrames(start, part.rect, outerA, outerB)
      // Counter-transform child controls; no text is stretched by a parent.
      if (frames.length > 2 || frames[0].transform !== frames.at(-1).transform) run(part.el, frames)
      if (!initial) {
        if (toolbar)
          run(part.el, [
            { opacity: 0, visibility: 'hidden' },
            { opacity: 0, visibility: 'hidden', offset: 0.75 },
            { opacity: 1, visibility: 'visible' },
          ])
        else run(part.el, [{ opacity: 0 }, { opacity: 1 }], Math.min(250, duration))
      }
    }
    const panelFrames = surfaceFrames(from, to)
    run(pane, panelFrames, duration, finish)
    shiftNote(note || undefined, duration)
  } finally {
    measuring.delete(pane)
  }
}

export function enterPane(pane: HTMLElement, mount: () => void) {
  const note = still() ? undefined : noteAnchor()
  mount()
  pane.dispatchEvent(new Event('bl:geometry'))
  if (still() || !pane.isConnected) return
  const full = pane.classList.contains('bl-chat-page')
  const overlay = !full && matchMedia('(max-width:980px)').matches
  const floating = !overlay && pane.classList.contains('bl-floating')
  const docked = !full && !overlay && !floating
  const transform = full
    ? 'translateY(12px)'
    : floating
      ? 'translate(8px,28px) scale(.965)'
      : 'translateX(90%)'
  let a: Animation | undefined
  a = animateUI(
    pane,
    // One flex item controls both the slide and the space reserved for it.
    docked
      ? [{ marginRight: -pane.offsetWidth + 'px' }, { marginRight: '0px' }]
      : [
          { opacity: overlay ? 0.7 : 0.05, transform, transformOrigin: '100% 100%' },
          { opacity: 1, transform: 'none', transformOrigin: '100% 100%' },
        ],
    full ? 310 : 365,
    surfaceEase,
    () => {
      if (sessions.get(pane)?.animations[0] === a) sessions.delete(pane)
    },
  )
  if (a) sessions.set(pane, { animations: [a], disconnect: () => {} })
  if (!full && !docked) shiftNote(note, 365)
}

export function enterDraft(stage: HTMLElement, overlay: boolean) {
  const transform = overlay ? 'translateX(84%)' : 'translateX(-32px)'
  animateUI(
    stage,
    [
      { opacity: overlay ? 0.78 : 0, transform },
      { opacity: 1, transform: 'none' },
    ],
    overlay ? 355 : 388,
    surfaceEase,
  )
}

// Outgoing content is detached from layout and made inert immediately. No
// cloned inputs, duplicate IDs, media reloads, or delayed network cancellation.
export function clearDepartures() {
  dockExit?.cancel()
  dockExit = undefined
  for (const el of shapes) el.remove()
  shapes.clear()
}
const dockExitDuration = 270
const exitEase = 'cubic-bezier(.3,.03,.3,1)'
function leave(el: HTMLElement, rect: Rect, mode: 'overlay' | 'draft' | 'full' | 'side' | 'float', dockWidth = 0) {
  const exit = document.createElement('div')
  exit.className = 'bl-panel-exit'
  exit.inert = true
  exit.setAttribute('aria-hidden', 'true')
  Object.assign(exit.style, {
    left: rect.left + 'px',
    top: rect.top + 'px',
    width: rect.width + 'px',
    height: rect.height + 'px',
  })
  const draft = mode === 'draft'
  if (draft) exit.classList.add('is-undocked')
  const parent = draft ? document.querySelector('#main')! : document.body
  parent.append(exit)
  exit.append(el)
  shapes.add(exit)
  const offset =
    mode === 'overlay'
      ? 'translateX(103%)'
      : mode === 'float'
        ? 'translateY(23px) scale(.97)'
        : draft
          ? 'translateX(-30px)'
          : mode === 'full'
            ? 'translateY(12px)'
            : 'translateX(' + dockWidth + 'px)'
  animateUI(
    exit,
    [
      { opacity: 1, transform: 'none' },
      { opacity: mode === 'side' ? 1 : 0, transform: offset },
    ],
    mode === 'side' ? dockExitDuration : mode === 'overlay' ? 280 : draft ? 375 : 220,
    exitEase,
    () => {
      exit.remove()
      shapes.delete(exit)
    },
  )
}
export function exitDraft(el: HTMLElement, instant: boolean) {
  if (!el.isConnected) return
  if (instant || still() || el.parentElement?.classList.contains('bl-panel-exit')) {
    el.remove()
    return
  }
  const mode = el.parentElement?.id === 'main' ? 'draft' : 'overlay'
  const r = read(el)
  el.getAnimations().forEach((animation) => animation.cancel())
  leave(el, r, mode)
}
export function exitPane(pane: HTMLElement, instant = false) {
  const full = pane.classList.contains('bl-chat-page')
  const overlay = matchMedia('(max-width:980px)').matches
  const floating = !overlay && pane.classList.contains('bl-floating')
  const animated = !instant && !still()
  const note = animated ? noteAnchor() : undefined
  const rect = read(pane)
  const main = animated && !full && !overlay && !floating ? document.querySelector<HTMLElement>('#main') : null
  const mainWidth = main ? read(main).width : 0
  const dockWidth = main && pane.parentElement ? Math.max(0, read(pane.parentElement).right - rect.left) : 0
  endPanelMotion(pane)
  const paneKind = pane.getAttribute?.('data-pane')
  if (paneKind) pane.setAttribute?.('data-exiting-pane', paneKind)
  pane.removeAttribute('data-pane')
  pane.dispatchEvent(new Event('bl:closing'))
  if (!animated || !valid(rect) || pane.querySelector('iframe, video, audio')) {
    pane.remove()
    return
  }
  leave(pane, rect, full ? 'full' : floating ? 'float' : overlay ? 'overlay' : 'side', dockWidth)
  if (main) {
    const width = Math.max(0, read(main).width - mainWidth)
    dockExit = animateUI(main, [{ marginRight: width + 'px' }, { marginRight: '0px' }], dockExitDuration, exitEase)
  } else shiftNote(note, 335)
}
// A positive pointer delta moves the left edge right, shrinking a right pane.
// Keep a readable document on the left even with the navigation expanded.
export function paneLimits(room: number, split = false, overlay = false) {
  const min = split ? 354 : 322
  const left = overlay ? 52 : Math.min(420, Math.max(305, Math.round(room * 0.39)))
  return { min, max: Math.max(min, Math.floor(room - left)) }
}

export function installPaneResize(pane: HTMLElement, prefs: Record<string, any>, save: () => void) {
  const workspace = document.getElementById('workspace')!
  const sidebar = document.getElementById('sidebar')!
  const main = document.getElementById('main')!
  const floating = () => pane.classList.contains('bl-floating')
  const widthBounds = () => {
    const split = pane.classList.contains('bl-chat-page')
    const overlay = !split && (floating() || innerWidth <= 980)
    const room = overlay
      ? innerWidth
      : split
        ? main.clientWidth
        : workspace.clientWidth - (workspace.classList.contains('closed') ? 0 : sidebar.offsetWidth)
    return paneLimits(room, split, overlay)
  }
  const axes = (['width', 'height'] as const).map((dimension) => {
    const vertical = dimension === 'height'
    const grow = vertical ? 'ArrowUp' : 'ArrowLeft'
    const shrink = vertical ? 'ArrowDown' : 'ArrowRight'
    const label = 'AI 面板' + (vertical ? '高度' : '宽度')
    const handle = document.createElement('div')
    handle.className = 'bl-ai-resize' + (vertical ? ' bl-ai-resize-height' : '')
    handle.tabIndex = 0
    handle.hidden = true
    handle.setAttribute('role', 'separator')
    handle.setAttribute('aria-label', '调整 ' + label)
    handle.setAttribute('aria-orientation', vertical ? 'horizontal' : 'vertical')
    handle.setAttribute('aria-keyshortcuts', `${grow} ${shrink} Home End Enter`)
    handle.dataset.tip = '拖动调整' + label + '，双击恢复默认'
    pane.append(handle)
    return {
      handle,
      vertical,
      grow,
      shrink,
      property: '--bl-user-' + dimension,
      key: () => (vertical ? 'aiFloatHeight' : floating() ? 'aiFloatWidth' : 'aiPaneWidth'),
      size: () => (vertical ? pane.offsetHeight : pane.offsetWidth),
      coordinate: (e: PointerEvent) => (vertical ? e.clientY : e.clientX),
      bounds: vertical
        ? () => {
            // Leave the same top and bottom margins as the floating panel CSS.
            const max = Math.max(1, innerHeight - 38)
            return { min: Math.min(360, max), max }
          }
        : widthBounds,
    }
  })
  type Axis = (typeof axes)[number]
  let drag:
    | {
        axis: Axis
        id: number
        start: number
        size: number
        key: string
        next: number
        anchor?: () => void
        events: AbortController
      }
    | undefined
  let request = 0
  const clampSize = (size: number, { min, max }: { min: number; max: number }) =>
    Math.min(max, Math.max(min, Math.round(size)))
  function measure() {
    if (!paneLive(pane)) return
    const split = pane.classList.contains('bl-chat-page')
    const enabled =
      innerWidth > 620 &&
      (!split || !!main.querySelector(':scope > .bl-draft-stage')) &&
      !pane.querySelector(':scope > .bl-draft-stage')
    for (const axis of axes) {
      const { handle, vertical, property } = axis
      handle.hidden = !enabled || (vertical && (!floating() || innerWidth <= 980))
      if (handle.hidden) {
        pane.style.removeProperty(property)
        if (drag?.axis === axis) return finish(false)
        continue
      }
      const limits = axis.bounds()
      const wanted = drag?.axis === axis ? drag.next : prefs[axis.key()]
      if (Number.isFinite(wanted)) {
        const next = clampSize(wanted, limits) + 'px'
        if (pane.style.getPropertyValue(property) !== next) pane.style.setProperty(property, next)
      } else pane.style.removeProperty(property)
      handle.setAttribute('aria-valuemin', String(limits.min))
      handle.setAttribute('aria-valuemax', String(limits.max))
      const size = axis.size()
      handle.setAttribute('aria-valuenow', String(size))
      handle.setAttribute('aria-valuetext', size + ' 像素')
    }
  }
  function commit(axis: Axis, size?: number) {
    if (drag) return
    changePane(pane, () => {
      if (size == null) delete prefs[axis.key()]
      else prefs[axis.key()] = clampSize(size, axis.bounds())
      measure()
    })
    save()
  }
  function finish(keep: boolean) {
    if (!drag) return
    const previous = drag
    drag = undefined
    cancelAnimationFrame(request)
    request = 0
    previous.events.abort()
    const { handle } = previous.axis
    if (handle.hasPointerCapture(previous.id)) handle.releasePointerCapture(previous.id)
    document.body.classList.remove('resizing', 'bl-ai-resizing-height')
    handle.classList.remove('active')
    if (keep && previous.next !== previous.size) {
      prefs[previous.key] = previous.next
      save()
    }
    measure()
    previous.anchor?.()
  }
  function move(e: PointerEvent) {
    if (!drag) return
    drag.next = clampSize(drag.size + drag.start - drag.axis.coordinate(e), drag.axis.bounds())
    if (request) return
    request = requestAnimationFrame(() => {
      request = 0
      if (!drag) return
      pane.style.setProperty(drag.axis.property, drag.next + 'px')
      drag.anchor?.()
    })
  }
  for (const axis of axes) {
    const { handle } = axis
    handle.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0 || drag || handle.hidden) return
      e.preventDefault()
      e.stopPropagation()
      endPanelMotion(pane)
      const size = axis.size()
      const events = new AbortController()
      drag = {
        axis,
        start: axis.coordinate(e),
        id: e.pointerId,
        size,
        key: axis.key(),
        next: size,
        anchor: readingPosition(pane),
        events,
      }
      handle.setPointerCapture(e.pointerId)
      document.body.classList.add('resizing')
      document.body.classList.toggle('bl-ai-resizing-height', axis.vertical)
      handle.classList.add('active')
      window.addEventListener('blur', () => finish(false), { signal: events.signal })
      window.addEventListener(
        'keydown',
        (key) => {
          if (key.key === 'Escape') {
            key.preventDefault()
            key.stopImmediatePropagation()
            finish(false)
          }
        },
        { capture: true, signal: events.signal },
      )
    })
    handle.addEventListener('pointermove', (e) => {
      if (e.pointerId === drag?.id) move(e)
    })
    handle.addEventListener('pointerup', (e) => {
      if (drag?.id !== e.pointerId) return
      move(e)
      finish(true)
    })
    for (const type of ['lostpointercapture', 'pointercancel'] as const)
      handle.addEventListener(type, (e) => {
        if (drag?.id === e.pointerId) finish(false)
      })
    handle.addEventListener('dblclick', (e) => {
      e.preventDefault()
      e.stopPropagation()
      commit(axis)
    })
    handle.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return
      const step = e.shiftKey ? 60 : 16
      switch (e.key) {
        case axis.grow:
          commit(axis, axis.size() + step)
          break
        case axis.shrink:
          commit(axis, axis.size() - step)
          break
        case 'Home':
          commit(axis, axis.bounds().min)
          break
        case 'End':
          commit(axis, axis.bounds().max)
          break
        case 'Enter':
          commit(axis)
          break
        default:
          return
      }
      e.preventDefault()
      e.stopPropagation()
    })
  }
  const watcher = new ResizeObserver(measure)
  for (const node of [workspace, sidebar, main, pane]) watcher.observe(node)
  pane.addEventListener('bl:geometry', measure)
  pane.addEventListener(
    'bl:closing',
    () => {
      watcher.disconnect()
      finish(false)
      for (const { handle } of axes) handle.remove()
    },
    { once: true },
  )
}
