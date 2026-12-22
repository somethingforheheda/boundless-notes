import { icon } from './icons.js'
import { panelViewport, lockPanel } from './panels.js'
import { animateUI, bindSheet } from './motion.js'

// A single choice control for the editor, team workspace and offline build.
// Navigation and filtering only move the cursor. Only commit() writes a value.
let active,
  serial = 0,
  opening = 0

export function choiceItems(options) {
  return options.map((option, index) => {
    const [value, text, meta = {}] = Array.isArray(option) ? option : [option, option]
    return { index, value: String(value), text: String(text ?? ''), meta }
  })
}
function fold(value) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}
export function matchChoices(items, query, selected) {
  const tokens = fold(query).trim().split(/\s+/).filter(Boolean)
  return items.filter((item) => {
    const { meta } = item
    if (meta.placeholder) return !tokens.length && selected !== item.index
    if (!tokens.length) return true
    item.search ??= fold([item.text, meta.group, meta.description, meta.keywords].join(' '))
    return tokens.every((token) => item.search.includes(token))
  })
}

// All coordinates include the visual viewport offset, including while zoomed.
export function pickerPosition(r, view, width, height, above, surface) {
  const pad = 9,
    gap = 6,
    minX = view.left + pad,
    minY = view.top + pad
  const right = view.left + view.width - pad,
    bottom = view.top + view.height - pad
  width = Math.min(width, Math.max(0, right - minX))
  const below = bottom - r.bottom - gap,
    over = r.top - minY - gap
  const up = above ?? (below < height && over > below)
  // A long list may fit beside the field without obscuring it or scrolling.
  if (height > Math.max(over, below) && (r.left - minX >= width + gap || right - r.right >= width + gap)) {
    const left = right - r.right >= width + gap ? r.right + gap : r.left - gap - width
    const maxHeight = Math.max(0, bottom - minY)
    const top = Math.max(minY, Math.min(r.top, bottom - Math.min(height, maxHeight)))
    return { left, top, width, maxHeight, above: up }
  }
  const maxHeight = Math.max(0, Math.min(bottom - minY, Math.max(100, up ? over : below)))
  const bounds = surface || view
  const end =
    r.left + width > right ||
    (r.left + width > bounds.left + bounds.width && r.right - width >= bounds.left) ||
    r.left + r.width / 2 > bounds.left + bounds.width * 0.6
  const left = Math.max(minX, Math.min(end ? r.right - width : r.left, right - width))
  const size = Math.min(height, maxHeight)
  const top = Math.max(minY, Math.min(up ? r.top - gap - size : r.bottom + gap, bottom - size))
  return { left, top, width, maxHeight, above: up }
}

export function closePicker() {
  active?.close(false)
}

export function makePicker(h, L, options, value, change, cls, config) {
  const items = choiceItems(options)
  let index = items.findIndex((x) => x.value === String(value))
  if (index < 0 && items.length) index = 0
  const key = 'choice-' + ++serial
  const caption = h('span', { class: 'pick-caption truncate', id: key + '-value' })
  const mark = h('span', { class: 'pick-mark', 'aria-hidden': 'true' })
  const button = h(
    'button',
    {
      type: 'button',
      class: cls + ' picker',
      role: 'combobox',
      'aria-haspopup': 'listbox',
      'aria-expanded': 'false',
      'aria-label': config.label,
      'aria-describedby': caption.id,
      disabled: !items.length,
    },
    mark,
    caption,
    icon('down', 14),
  )

  function glyph(item, small) {
    if (!item) return
    const { meta } = item
    if (typeof meta.avatar === 'function') return meta.avatar()
    if (meta.avatar) return h('span', { class: 'pick-avatar', style: { backgroundColor: meta.tone } }, meta.avatar)
    if (meta.color && /^[a-z]+$/.test(meta.color)) return h('span', 'pick-color color-' + meta.color)
    if (meta.icon && (!small || !meta.menuOnly)) return icon(meta.icon, small ? 16 : 18)
  }
  function update(next) {
    index = items[next]?.index ?? -1
    const item = items[index]
    const visual = glyph(item, true)
    mark.replaceChildren(...(visual ? [visual] : []))
    caption.textContent = item?.text || config.empty || L('暂无选项', 'No options')
    button.classList.toggle('is-placeholder', !item || !!item.meta.placeholder)
  }
  // Consumers use numeric IDs, empty-string resets, rollback after a failed
  // save and the selected option's text. A programmatic reset emits no change.
  Object.defineProperties(button, {
    value: {
      get: () => items[index]?.value ?? '',
      set: (v) => update(items.findIndex((o) => o.value === String(v))),
    },
    selectedIndex: { get: () => index, set: (v) => update(Number(v)) },
    options: { value: items },
  })
  update(index)
  button.addEventListener('change', () => change?.(button.value))
  button.addEventListener('click', (e) => {
    e.stopPropagation()
    if (active?.trigger === button) return active.close()
    open()
  })
  button.addEventListener('keydown', (e) => {
    if (e.isComposing || e.metaKey || e.ctrlKey || e.defaultPrevented || e.key === 'Tab') return
    const key = e.key
    if (['ArrowDown', 'ArrowUp', 'Enter', ' ', 'Home', 'End'].includes(key) || (!e.altKey && key.length === 1)) {
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) open(key)
    }
  })
  function open(firstKey) {
    if (button.disabled || !items.length || !button.isConnected) return
    closePicker()
    const title = button.getAttribute('aria-label') || L('选择一项', 'Choose an option')
    const mobile = matchMedia('(max-width:680px)').matches
    const searchable = config.search || items.length >= 8
    const detailed = items.some((x) => x.meta.description)
    const listId = key + '-list-' + ++opening
    const list = h('div', { id: listId, class: 'pick-list', role: 'listbox', 'aria-label': title })
    const empty = h('div', { class: 'pick-empty', role: 'status', hidden: true })
    const dismiss = h(
      'button',
      {
        type: 'button',
        class: 'pick-dismiss',
        'aria-label': L('关闭选择', 'Close options'),
        onclick: () => close(),
      },
      icon('x', 18),
    )
    const heading = mobile ? h('div', 'pick-heading', h('span', 'truncate', title), dismiss) : null
    const search = searchable
      ? h('input', {
          class: 'pick-search',
          type: 'text',
          role: 'combobox',
          autocomplete: 'off',
          autocapitalize: 'off',
          spellcheck: 'false',
          'aria-label': L('搜索', 'Search') + ' · ' + title,
          placeholder: config.search || L('搜索选项…', 'Find an option…'),
          'aria-expanded': 'true',
          'aria-controls': listId,
          'aria-autocomplete': 'list',
        })
      : null
    const clear = search
      ? h(
          'button',
          {
            type: 'button',
            class: 'pick-clear',
            hidden: true,
            'aria-label': L('清除搜索', 'Clear search'),
            onmousedown: (e) => e.preventDefault(),
            onclick: () => {
              search.value = ''
              filter()
              search.focus({ preventScroll: true })
            },
          },
          icon('x', 14),
        )
      : null
    const panel = h(
      'div',
      { class: 'pick-panel' + (detailed ? ' has-detail' : '') + (search ? ' has-search' : '') },
      heading,
      search ? h('div', 'pick-find', icon('search', 17), search, clear) : null,
      list,
      empty,
    )
    // A second layer keeps a nested filter or property editor fully intact.
    const layer = h('div', 'pick-layer' + (mobile ? ' pick-mobile' : ''), panel)
    const owner = button.closest('.modal')
    if (owner && layer.showPopover) {
      layer.setAttribute('popover', 'manual')
      owner.append(layer)
      layer.showPopover()
    } else document.body.append(layer)
    const unlock = lockPanel(panel)
    const controller = new AbortController()
    const listen = (obj, event, fn, capture = false) =>
      obj?.addEventListener(event, fn, { capture, signal: controller.signal })
    let matches = [],
      cursor = -1,
      start = 0,
      end = 0,
      highlight,
      query = '',
      typed = '',
      lastTyped = 0
    let above,
      frame = 0,
      lockedWidth = 0
    const observer = new MutationObserver(() => {
      if (!button.isConnected || button.disabled || button.closest('[inert]') || !layer.isConnected)
        close(false, false)
    })
    observer.observe(document.body, { subtree: true, childList: true })
    observer.observe(button, { attributes: true, attributeFilter: ['disabled'] })
    active = { trigger: button, close }
    button.setAttribute('aria-controls', listId)
    button.setAttribute('aria-expanded', 'true')
    const restore = () => button.isConnected && !button.disabled && button.focus({ preventScroll: true })
    function close(focus = true, animate = true) {
      if (controller.signal.aborted) return
      active = null
      unlock()
      controller.abort()
      observer.disconnect()
      cancelAnimationFrame(frame)
      button.removeAttribute('aria-activedescendant')
      button.removeAttribute('aria-controls')
      button.setAttribute('aria-expanded', 'false')
      if (focus) restore()
      layer.inert = true
      layer.setAttribute('aria-hidden', 'true')
      layer.classList.add('pick-leaving')
      list.removeAttribute('id')
      if (!animate || !layer.isConnected) return layer.remove()
      const transform = getComputedStyle(panel).transform
      panel.getAnimations().forEach((a) => a.cancel())
      const duration = mobile ? 180 : 105
      animateUI(
        panel,
        [{ transform }, { transform: mobile ? 'translateY(100%)' : 'scale(.98)' }],
        duration,
        'ease-in',
      )
      animateUI(layer, [{ opacity: 1 }, { opacity: 0 }], duration, 'ease-out', () => layer.remove())
    }
    function commit(item) {
      if (!button.isConnected || button.disabled || !item || controller.signal.aborted) return
      close()
      if (item.index === index) return
      update(item.index)
      button.dispatchEvent(new Event('input', { bubbles: true }))
      button.dispatchEvent(new Event('change', { bubbles: true }))
    }
    function position() {
      frame = 0
      // Chromium briefly reports a 1x1 layout while suspending or capturing
      // a tab. Wait for real geometry before deciding to close or re-anchor.
      if (innerWidth <= 1 || innerHeight <= 1) return
      if (!button.getClientRects().length || button.disabled || mobile !== matchMedia('(max-width:680px)').matches)
        return close(false, false)
      const view = panelViewport()
      const r = button.getBoundingClientRect()
      if (mobile) {
        Object.assign(layer.style, {
          left: view.left + 'px',
          top: view.top + 'px',
          height: view.height + 'px',
          width: view.width + 'px',
        })
        return
      }
      if (
        r.bottom <= view.top ||
        r.top >= view.top + view.height ||
        r.right <= view.left ||
        r.left >= view.left + view.width
      )
        return close(false, false)
      if (!lockedWidth) {
        panel.style.minWidth =
          Math.min(view.width - 18, Math.max(r.width, detailed ? 294 : search ? 254 : 176)) + 'px'
        lockedWidth = panel.offsetWidth
        panel.style.minWidth = '0'
      }
      const natural = panel.offsetHeight + Math.max(0, list.scrollHeight - list.clientHeight)
      const surface = button.closest('.modal,.popover,.bl-pane')?.getBoundingClientRect()
      const p = pickerPosition(
        r,
        view,
        Math.max(lockedWidth, r.width),
        natural,
        query ? above : undefined,
        surface,
      )
      above = p.above
      Object.assign(panel.style, {
        left: Math.round(p.left) + 'px',
        top: Math.round(p.top) + 'px',
        width: p.width + 'px',
        maxHeight: p.maxHeight + 'px',
        transformOrigin:
          Math.max(0, Math.min(p.width, r.left + r.width / 2 - p.left)) + 'px ' + (above ? '100%' : '0%'),
      })
    }
    function reposition() {
      if (!frame) frame = requestAnimationFrame(position)
    }
    function row(i) {
      const item = matches[i],
        { meta } = item
      const label = meta.placeholder ? L('清除选择', 'Clear selection') : item.text
      const visual = meta.placeholder ? icon('x', 16) : glyph(item, false)
      const entry = h(
        'div',
        {
          role: 'option',
          id: listId + '-opt-' + item.index,
          class: 'pick-option',
          dataset: { pos: i },
          'aria-posinset': i + 1,
          'aria-setsize': matches.length,
          'aria-selected': item.index === index,
        },
        visual ? h('span', { class: 'pick-mark', 'aria-hidden': 'true' }, visual) : null,
        h(
          'div',
          'pick-copy',
          h('span', 'pick-name', label),
          meta.description ? h('span', 'pick-desc', meta.description) : null,
        ),
        item.index === index ? icon('check', 17) : null,
      )
      return meta.group && meta.group !== matches[i - 1]?.meta.group
        ? [h('div', { class: 'pick-group', role: 'presentation' }, meta.group), entry]
        : [entry]
    }
    // Avoid building thousands of DOM nodes for relations and member lists.
    function paint(from, to) {
      const fragment = document.createDocumentFragment()
      for (let i = from; i < to; i++) fragment.append(...row(i))
      return fragment
    }
    function resetWindow(at) {
      start = Math.max(0, at - 40)
      end = Math.min(matches.length, start + 80)
      list.replaceChildren(paint(start, end))
    }
    function grow() {
      if (list.scrollTop < 72 && start > 0) {
        const before = list.scrollHeight,
          from = Math.max(0, start - 60)
        list.prepend(paint(from, start))
        start = from
        list.scrollTop += list.scrollHeight - before
      }
      if (list.scrollTop + list.clientHeight >= list.scrollHeight - 72 && end < matches.length) {
        const to = Math.min(matches.length, end + 60)
        list.append(paint(end, to))
        end = to
      }
    }
    function highlightAt(next, reveal = true) {
      cursor = Math.max(0, Math.min(matches.length - 1, next))
      highlight?.classList.remove('is-current')
      if (matches.length && (cursor < start || cursor >= end)) resetWindow(cursor)
      highlight = list.querySelector('[data-pos="' + cursor + '"]')
      if (!highlight) {
        button.removeAttribute('aria-activedescendant')
        search?.removeAttribute('aria-activedescendant')
        return
      }
      highlight.classList.add('is-current')
      button.setAttribute('aria-activedescendant', highlight.id)
      search?.setAttribute('aria-activedescendant', highlight.id)
      if (!reveal) return
      const y = highlight.offsetTop,
        bottom = y + highlight.offsetHeight
      if (cursor === 0) list.scrollTop = 0
      else if (y < list.scrollTop) list.scrollTop = y
      else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight
    }
    function filter() {
      query = search?.value.trim() || ''
      if (clear) clear.hidden = !search.value
      matches = matchChoices(items, query, index)
      const current = query ? 0 : Math.max(0, matches.indexOf(items[index]))
      resetWindow(current)
      empty.hidden = !!matches.length
      empty.textContent = matches.length
        ? ''
        : query
          ? L('没有匹配的选项', 'No matching options')
          : L('暂无选项', 'No options')
      list.scrollTop = 0
      position()
      highlightAt(current)
    }
    function typeAhead(key) {
      const now = performance.now()
      typed = (now - lastTyped < 650 ? typed : '') + fold(key)
      lastTyped = now
      const find = (term) =>
        matches.findIndex((_, i) => fold(matches[(cursor + 1 + i) % matches.length].text).startsWith(term))
      let next = find(typed)
      if (next < 0 && typed.length > 1) {
        typed = fold(key)
        next = find(typed)
      }
      if (next >= 0) highlightAt((cursor + 1 + next) % matches.length)
    }
    function keydown(e) {
      if (e.isComposing || e.keyCode === 229) {
        e.stopPropagation()
        return
      }
      const k = e.key,
        editing = search && e.target === search
      if (k === 'Tab') {
        close()
        return
      }
      e.stopPropagation()
      if (k === 'Escape' || (k === 'ArrowUp' && e.altKey)) {
        e.preventDefault()
        close()
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.target === dismiss || e.target === clear) return
      if (k === 'Enter' || (k === ' ' && !editing)) {
        e.preventDefault()
        if (!e.repeat) commit(matches[cursor])
        return
      }
      const page = Math.max(1, Math.floor(list.clientHeight / (highlight?.offsetHeight || 36)) - 1)
      const moves = {
        ArrowDown: cursor + 1,
        ArrowUp: cursor - 1,
        PageUp: cursor - page,
        PageDown: cursor + page,
        Home: 0,
        End: matches.length - 1,
      }
      if (Object.hasOwn(moves, k) && !(editing && search.value && (k === 'Home' || k === 'End'))) {
        e.preventDefault()
        highlightAt(moves[k])
      } else if (!editing && k.length === 1) {
        e.preventDefault()
        if (search) {
          search.focus({ preventScroll: true })
          search.value += k
          filter()
        } else typeAhead(k)
      }
    }
    if (mobile) bindSheet(panel, () => close(), 'pick-tray')
    listen(window, 'keydown', keydown, true)
    listen(window, 'resize', reposition)
    listen(window.visualViewport, 'resize', reposition)
    listen(window.visualViewport, 'scroll', reposition)
    listen(
      window,
      'scroll',
      (e) => {
        if (!layer.contains(e.target)) reposition()
      },
      true,
    )
    listen(
      window,
      'focusin',
      (e) => {
        if (e.target !== button && !layer.contains(e.target)) close(false)
      },
      true,
    )
    listen(window, 'hashchange', () => close(false, false))
    listen(layer, 'mousedown', (e) => {
      if (e.target !== search) e.preventDefault()
    })
    listen(layer, 'click', (e) => {
      e.stopPropagation()
      if (e.target !== layer) return
      // Allow direct switching between adjacent fields in the same surface.
      // Never forward a dismissal to a submit button or through a dialog.
      const surface = '.modal,.popover,.bl-pane,.bl-chat-page,form'
      const next =
        !mobile &&
        e.detail &&
        document
          .elementsFromPoint(e.clientX, e.clientY)
          .find((node) => !layer.contains(node))
          ?.closest('button.picker:not(:disabled)')
      if (next && next !== button && next.closest(surface) === button.closest(surface)) {
        close(false, false)
        next.click()
      } else close()
    })
    listen(list, 'scroll', grow)
    listen(list, 'pointermove', (e) => {
      if (e.pointerType === 'touch' || (!e.movementX && !e.movementY)) return
      const option = e.target.closest('[role=option]')
      if (option && option !== highlight) highlightAt(+option.dataset.pos, false)
    })
    listen(list, 'click', (e) => {
      const option = e.target.closest('[role=option]')
      if (option) commit(matches[+option.dataset.pos])
    })
    listen(search, 'input', filter)
    const typedFirst = firstKey?.length === 1 && firstKey !== ' '
    if (search && typedFirst) search.value = firstKey
    filter()
    if (controller.signal.aborted) return
    if (firstKey === 'Home') highlightAt(0)
    else if (firstKey === 'End') highlightAt(matches.length - 1)
    else if (!search && typedFirst) typeAhead(firstKey)
    if (search && (!mobile || typedFirst)) search.focus({ preventScroll: true })
    else restore()
    if (mobile) animateUI(layer, [{ backgroundColor: 'transparent' }, { backgroundColor: 'var(--veil)' }], 190)
    animateUI(
      panel,
      [
        {
          opacity: mobile ? 0.8 : 0.18,
          transform: mobile ? 'translateY(65%)' : 'translateY(' + (above ? 4 : -4) + 'px) scale(.975)',
        },
        { opacity: 1, transform: 'none' },
      ],
      mobile ? 275 : 165,
    )
  }
  return button
}
