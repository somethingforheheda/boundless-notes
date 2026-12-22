import { S } from '../public/state.js'
import { div } from '../public/ui.js'
import { richAnswer } from './answer'
import type { Data } from './net'
import type { Draft } from './draft'

export function appendTarget(ops: Data[]) {
  const first = ops[0]?.target
  return first &&
    ops.every((op) => op.tool === 'append_markdown' && op.target === first && !op.arguments.after_block_id)
    ? String(first)
    : ''
}

function blocks(pid: string) {
  const page = Array.from(document.querySelectorAll<HTMLElement>('.doc[data-doc]'))
    .reverse()
    .find((el) => el.dataset.doc === pid)
  return page?.querySelector<HTMLElement>(':scope > .page-content > .blocks')
}

function scrollTo(node: HTMLElement) {
  node.scrollIntoView({
    block: 'nearest',
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  })
}

// Preview nodes live beside the rendered blocks. They never enter the editable document,
// undo stack, collaboration stream or the page text that is sent to the model.
export function inlineAppend(pane: HTMLElement) {
  let current: Draft | undefined
  let observer: MutationObserver | undefined
  let host: HTMLElement | undefined
  let animation = 0
  let shown = 0
  function clear() {
    observer?.disconnect()
    observer = undefined
    if (animation) cancelAnimationFrame(animation)
    animation = 0
    host?.remove()
    host = undefined
    current = undefined
    shown = 0
  }
  function draw(reveal: boolean) {
    const draft = current
    if (!draft || !pane.isConnected) return clear()
    const pid = appendTarget(draft.operations)
    const page = S.doc.pages[pid]
    const root = blocks(pid)
    if (!root || !page || page.trash || draft.plan?.status || pane.classList.contains('bl-chat-page'))
      return clear()
    if (draft.operations.some((op) => page.blocks.some((b: Data) => b.id === op.block))) return clear()
    if (host?.parentNode === root && shown === draft.operations.length) {
      if (reveal) scrollTo(host)
      return
    }
    host?.remove()
    const preview = document.createElement('div')
    preview.className = 'bl-inline-append'
    preview.setAttribute('aria-label', 'AI 新增内容，待确认')
    preview.contentEditable = 'false'
    const marker = div('bl-insert-content')
    for (const op of draft.operations) marker.append(richAnswer(op.arguments.markdown || ''))
    preview.append(marker)
    const last = page.blocks.at(-1)
    const empty = last?.type === 'text' && !last.html && !last.columns
    const anchor =
      empty && root.lastElementChild?.getAttribute('data-bid') === last.id ? root.lastElementChild : null
    root.insertBefore(preview, anchor)
    shown = draft.operations.length
    host = preview
    if (reveal) {
      animation = requestAnimationFrame(() => {
        animation = 0
        if (preview.isConnected) scrollTo(preview)
      })
    }
  }
  function show(draft: Draft, manual: boolean) {
    const pid = appendTarget(draft.operations)
    if (!pid || !blocks(pid) || pane.classList.contains('bl-chat-page')) return false
    const first = current !== draft
    if (first) {
      clear()
      current = draft
      const container = blocks(pid)?.closest('.scroller, #scroll, #main')
      if (container) {
        observer = new MutationObserver(() => {
          if (host && !host.isConnected) draw(false)
        })
        observer.observe(container, { childList: true, subtree: true })
      }
    }
    draw(first || manual || shown !== draft.operations.length)
    return true
  }
  function saved(draft: Draft, reveal = false) {
    if (current === draft) clear()
    const pid = appendTarget(draft.operations)
    if (!pid || pane.classList.contains('bl-chat-page')) return false
    const root = blocks(pid)
    if (!root) return false
    const ids = new Set(draft.operations.flatMap((op) => (op.blocks?.length ? op.blocks : [op.block])))
    const rows = Array.from(root.querySelectorAll<HTMLElement>('.block[data-bid]')).filter((el) =>
      ids.has(el.dataset.bid),
    )
    if (!rows.length) return false
    for (const el of rows) {
      el.classList.add('bl-insert-saved')
      setTimeout(() => el.classList.remove('bl-insert-saved'), 1600)
    }
    if (reveal) scrollTo(rows[0])
    return true
  }
  return { show, clear, saved, active: (draft?: Draft) => !!current && (!draft || current === draft) }
}
