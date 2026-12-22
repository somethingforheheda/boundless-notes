import { S, title } from '../public/state.js'
import { pages } from '../public/model.js'
import { div, icon, input, item, label, pop, span } from '../public/ui.js'
import { sub } from './widgets'
import type { Data } from './net'

// A chip is the actual source of truth. Text containing an @ never grants access.
export function mention(
  field: HTMLTextAreaElement,
  existing: Set<string>,
  add: (id: string) => void,
  fromTyping = false,
) {
  const end = field.selectionEnd
  const typed = field.value.slice(0, end)
  if (fromTyping && (!/[@＠]$/.test(typed) || /[a-zA-Z0-9._%+-][@＠]$/.test(typed))) return
  const before = field.value
  const entries = pages(S.doc)
    .filter((p: Data) => !p.trash && !S.team.info.aiBlocked[p.id] && !existing.has(p.id))
    .map((p: Data) => ({ id: p.id, label: title(p), symbol: p.icon }))
  const list = div('bl-options')
  let popup: HTMLElement & { reposition?: () => void }
  const draw = (q = '') => {
    const term = q.trim().toLocaleLowerCase()
    const available = entries.filter((p: Data) => p.label.toLocaleLowerCase().includes(term))
    list.replaceChildren()
    for (const p of available.slice(0, 60)) {
      const entry = item(p.symbol ? span('bl-ref-icon', p.symbol) : icon('page', 16), p.label, () => {
        if (!field.isConnected || field.disabled || !S.doc.pages[p.id] || S.team.info.aiBlocked[p.id]) return
        if (fromTyping && field.value === before) field.setRangeText('', end - 1, end, 'end')
        add(p.id)
        field.focus({ preventScroll: true })
        field.dispatchEvent(new Event('input'))
      })
      list.append(entry)
    }
    if (!list.children.length) list.append(sub(term ? '没有匹配的页面' : '没有其他可用页面'))
    else list.firstElementChild.classList.add('current')
    if (available.length > 60) list.append(sub('还有 ' + (available.length - 60) + ' 页，输入更多关键词缩小范围'))
    list.scrollTop = 0
    popup?.reposition?.()
  }
  const query = input('', '搜索参考页面', draw)
  draw()
  popup = pop(field, [label('添加参考页面'), query, list], {
    focus: query,
    width: 320,
    cls: 'bl-mention-menu',
    sheet: true,
    close: (reason: string) => {
      if (field.isConnected && !field.disabled && reason !== 'replace' && reason !== 'scroll')
        field.focus({ preventScroll: true })
    },
  })
}
