import { S, title } from '../public/state.js'
import { h, div, span, icon, pop, dismiss, stop, toast, pref } from '../public/ui.js'
import { pages } from '../public/model.js'
import type { Data } from './net'
import { sub } from './widgets'

type Ref = { id: string; name: string }
type Parts = (string | Ref)[]
type PromptField = HTMLDivElement & {
  value: string
  disabled: boolean
  snapshot: () => Parts
  restore: (parts: Parts) => void
  capture: () => () => void
  insertMention: () => void
  atEnd: () => void
  appendText: (value: string) => void
  replaceLead: (old: string, next: string) => void
  removeSlash: () => void
  closeMenu: () => void
}

export function pageQuery(text: string) {
  const match = /(?:^|[^A-Za-z0-9._%+\-])([@＠]([^@＠\n]{0,70}))$/u.exec(text)
  return match ? { length: match[1].length, term: match[2].trim().toLocaleLowerCase() } : null
}

// Only elements created from this session's page picker can authorize a
// reference. Plain text, pasted DOM and similar-looking strings cannot.
export function promptField(value: string, placeholder: string, visit: (p: Data) => void) {
  const field = h('div', {
    class: 'input bl-area bl-prompt',
    role: 'textbox',
    contenteditable: 'true',
    spellcheck: true,
    'aria-autocomplete': 'list',
    'aria-multiline': 'true',
    'aria-label': placeholder,
    'data-placeholder': placeholder,
    dir: 'auto',
  }) as PromptField
  const tokens = new WeakMap<Node, Ref>()
  let menu: (HTMLElement & { reposition?: () => void }) | undefined
  let choices: HTMLButtonElement[] = [],
    index = 0,
    composing = false
  function close() {
    if (menu?.isConnected) dismiss()
    menu = undefined
    choices = []
    field.removeAttribute('aria-activedescendant')
    field.removeAttribute('aria-controls')
  }
  function at(node: Node, offset: number) {
    const sel = getSelection()
    sel?.collapse(node, offset)
  }
  function atEnd() {
    const range = document.createRange()
    range.selectNodeContents(field)
    range.collapse(false)
    getSelection()?.removeAllRanges()
    getSelection()?.addRange(range)
  }
  function capture() {
    const s = getSelection()
    if (!s?.rangeCount || !field.contains(s.anchorNode) || !field.contains(s.focusNode)) return atEnd
    const { anchorNode, anchorOffset, focusNode, focusOffset } = s
    return () => {
      if (!anchorNode || !focusNode || !field.contains(anchorNode) || !field.contains(focusNode)) return atEnd()
      try {
        getSelection()?.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset)
      } catch {
        atEnd()
      }
    }
  }
  function token(ref: Ref) {
    const node = h(
      'span',
      {
        class: 'bl-page-ref',
        contenteditable: 'false',
        role: 'link',
        tabindex: 0,
        'aria-label': '打开引用 · ' + ref.name,
        'data-tip': '在左侧打开「' + ref.name + '」',
      },
      icon('pageRef', 16),
      span('bl-ref-name', ref.name),
    )
    tokens.set(node, ref)
    const open = () => {
      const p = S.doc.pages[ref.id]
      if (!p || p.trash) return toast('此引用已不可用')
      close()
      visit(p)
    }
    node.onpointerdown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') e.preventDefault()
    }
    node.onclick = (e: MouseEvent) => {
      stop(e)
      open()
    }
    node.onkeydown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        stop(e)
        open()
      }
    }
    return node
  }
  function snapshot() {
    const out: Parts = []
    function text(value: string) {
      if (!value) return
      if (typeof out.at(-1) === 'string') out[out.length - 1] += value
      else out.push(value)
    }
    function visitNode(node: Node) {
      const ref = tokens.get(node)
      if (ref) {
        out.push(ref)
        return
      }
      if (node.nodeType === Node.TEXT_NODE) {
        text(node.textContent || '')
        return
      }
      if (node.nodeName === 'BR') {
        if (node.nextSibling || node.previousSibling) text('\n')
        return
      }
      if (node !== field && node.previousSibling && (node.nodeName === 'DIV' || node.nodeName === 'P')) text('\n')
      for (const child of node.childNodes) visitNode(child)
    }
    visitNode(field)
    return out
  }
  const stringValue = () =>
    snapshot()
      .map((x) => (typeof x === 'string' ? x : '@' + x.name))
      .join('')
  // Some IMEs commit the last candidate through compositionend without
  // another non-composing input event. Visibility must follow the actual DOM.
  function syncPlaceholder() {
    field.toggleAttribute('data-empty', !composing && !field.textContent && !stringValue())
  }
  new MutationObserver(syncPlaceholder).observe(field, { childList: true, subtree: true, characterData: true })
  function restore(parts: Parts) {
    close()
    field.replaceChildren(
      ...parts.filter(Boolean).map((v) => (typeof v === 'string' ? document.createTextNode(v) : token(v))),
    )
    syncPlaceholder()
  }
  Object.defineProperties(field, {
    value: { get: stringValue, set: (v: string) => restore([v]) },
    disabled: {
      get: () => field.contentEditable === 'false',
      set: (v: boolean) => {
        if (v) close()
        field.contentEditable = v ? 'false' : 'true'
        field.setAttribute('aria-disabled', String(v))
      },
    },
  })
  const changed = () => field.dispatchEvent(new Event('input', { bubbles: true }))
  function insertText(text: string) {
    if (!text || field.disabled) return
    if (!field.contains(getSelection()?.anchorNode || null)) {
      field.focus({ preventScroll: true })
      atEnd()
    }
    if (document.execCommand('insertText', false, text)) return
    const s = getSelection()
    if (!s?.rangeCount) return
    const range = s.getRangeAt(0)
    if (!field.contains(range.commonAncestorContainer)) return
    range.deleteContents()
    const node = document.createTextNode(text)
    range.insertNode(node)
    at(node, text.length)
    changed()
  }
  function choose(range: Range, p: Data) {
    if (field.disabled || !field.isConnected || !field.contains(range.commonAncestorContainer)) return close()
    if (!S.doc.pages[p.id] || S.doc.pages[p.id].trash || S.team.info.aiBlocked[p.id]) {
      close()
      return toast('此页不允许引用')
    }
    close()
    field.focus({ preventScroll: true })
    const ending = document.createTextNode('\u00a0')
    const ref = token({ id: p.id, name: title(p) })
    range.deleteContents()
    range.insertNode(ending)
    ending.before(ref)
    at(ending, 1)
    changed()
  }
  function setActive(next: number, scroll: boolean) {
    if (!choices.length) return
    choices[index]?.classList.remove('current')
    choices[index]?.setAttribute('aria-selected', 'false')
    index = (next + choices.length) % choices.length
    const control = choices[index]
    control.classList.add('current')
    control.setAttribute('aria-selected', 'true')
    field.setAttribute('aria-activedescendant', control.id)
    if (scroll) control.scrollIntoView({ block: 'nearest' })
  }
  function search() {
    if (composing || field.disabled) return
    const sel = getSelection()
    if (
      !sel?.isCollapsed ||
      !sel.anchorNode ||
      sel.anchorNode.nodeType !== Node.TEXT_NODE ||
      !field.contains(sel.anchorNode)
    )
      return close()
    const first = sel.anchorNode
    const query = pageQuery((first.textContent || '').slice(0, sel.anchorOffset))
    if (!query) return close()
    const range = sel.getRangeAt(0).cloneRange()
    range.setStart(first, sel.anchorOffset - query.length)
    const recent = new Map<string, number>((pref.recent || []).map((id: string, i: number) => [id, i]))
    const ranked = (pages(S.doc) as Data[])
      .filter((p) => !p.trash && !S.team.info.aiBlocked[p.id])
      .map((p) => ({
        p,
        name: title(p),
        pos: title(p).toLocaleLowerCase().indexOf(query.term),
        recent: recent.get(p.id) ?? 1000,
      }))
      .filter((item) => item.pos !== -1)
      .sort((a, b) => a.pos - b.pos || a.recent - b.recent)
    const list = div('bl-options')
    const header = div('menu-label', query.term ? '引用页面' : '最近与其他页面')
    index = 0
    field.removeAttribute('aria-activedescendant')
    choices = ranked.slice(0, 50).map(({ p, name }, i) => {
      const control = h(
        'button',
        {
          type: 'button',
          class: 'item bl-match',
          role: 'option',
          tabindex: -1,
          id: 'bl-ref-choice-' + i,
          'aria-label': name,
          'aria-selected': 'false',
        },
        p.icon ? span('bl-ref-icon', p.icon) : icon('page', 17),
        span('truncate', name),
      )
      control.onmousedown = (e: MouseEvent) => e.preventDefault()
      control.onclick = (e: MouseEvent) => {
        stop(e)
        choose(range, p)
      }
      control.onpointermove = () => setActive(i, false)
      list.append(control)
      return control
    })
    if (!choices.length) list.append(sub('没有匹配的页面'))
    if (menu?.isConnected) {
      menu.replaceChildren(header, list)
      menu.reposition?.()
    } else {
      menu = pop(field, [header, list], {
        above: true,
        width: 320,
        arrows: false,
        cls: 'bl-mention-menu bl-typeahead',
        role: 'listbox',
        close: () => {
          menu = undefined
          field.removeAttribute('aria-activedescendant')
          field.removeAttribute('aria-controls')
        },
      })
      if (!menu) return
      menu.id = 'bl-page-suggestions'
      field.setAttribute('aria-controls', menu.id)
    }
    setActive(0, false)
  }
  let pendingCommit = false
  field.addEventListener('compositionstart', () => {
    composing = true
    pendingCommit = false
    field.removeAttribute('data-empty')
    close()
  })
  field.addEventListener('compositionend', () => {
    composing = false
    syncPlaceholder()
    pendingCommit = true
    queueMicrotask(() => {
      if (pendingCommit && !composing && field.isConnected) changed()
    })
  })
  field.addEventListener('input', (e) => {
    syncPlaceholder()
    if (composing || (e as InputEvent).isComposing) return
    pendingCommit = false
    search()
  })
  field.addEventListener(
    'keydown',
    (e) => {
      if (e.isComposing || composing || e.keyCode === 229) {
        e.stopImmediatePropagation()
        return
      }
      if (menu?.isConnected) {
        if (['Escape', 'ArrowDown', 'ArrowUp', 'Enter', 'Tab'].includes(e.key)) {
          e.preventDefault()
          e.stopImmediatePropagation()
          if (e.key === 'Escape' || !choices.length) close()
          else if (e.key === 'Enter' || e.key === 'Tab') choices[index].click()
          else setActive(index + (e.key === 'ArrowDown' ? 1 : -1), true)
          return
        }
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) close()
      }
      if (e.key === 'Enter' && e.shiftKey) {
        e.preventDefault()
        e.stopImmediatePropagation()
        insertText('\n')
      }
    },
    true,
  )
  field.addEventListener('paste', (e) => {
    if (e.clipboardData?.files.length) return
    e.preventDefault()
    insertText(e.clipboardData?.getData('text/plain') || '')
  })
  field.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files.length) {
      e.preventDefault()
      insertText(e.dataTransfer?.getData('text/plain') || '')
    }
  })
  field.addEventListener('beforeinput', (e) => {
    const type = (e as InputEvent).inputType
    if (type?.startsWith('format') || type === 'insertFromDrop') e.preventDefault()
  })
  field.insertMention = () => {
    field.focus({ preventScroll: true })
    atEnd()
    insertText((field.value && !/\s$/.test(field.value) ? ' ' : '') + '@')
  }
  field.atEnd = atEnd
  field.capture = capture
  field.snapshot = snapshot
  field.restore = restore
  field.closeMenu = close
  field.appendText = (text: string) => {
    if (!text) return
    field.append(document.createTextNode(text))
    syncPlaceholder()
    if (document.activeElement === field) atEnd()
  }
  field.replaceLead = (old: string, next: string) => {
    const parts = snapshot()
    if (old && typeof parts[0] === 'string' && parts[0].startsWith(old)) parts[0] = parts[0].slice(old.length)
    restore([next, ...parts])
  }
  field.removeSlash = () => {
    const parts = snapshot()
    const last = parts.at(-1)
    if (typeof last === 'string') parts[parts.length - 1] = last.replace(/\/$/, '')
    restore(parts)
  }
  field.value = value
  return field
}
