import { div, grow, closeModal, stop } from '../public/ui.js'
import { wrapRange, cleanHTML } from '../public/rich.js'
import { action, box, quiet, elText, sub } from './widgets'

// Only pages with equations need the renderer. Keep the source as the sole
// editable text; DOM snapshots and the collaboration service never store generated HTML.
let engine: Promise<{ renderFormula: (value: string) => string }> | undefined
function renderer() {
  return (engine ??= import('/math.js').catch((e) => {
    engine = undefined
    throw e
  }))
}
function markup(value: string) {
  const template = document.createElement('template')
  template.innerHTML = value
  const math = template.content.querySelector('math')
  if (!math) throw Error('公式渲染失败')
  return math
}
export function paintMath(el: HTMLElement) {
  for (const span of el.querySelectorAll<HTMLElement>('span[data-bl-equation="1"]')) {
    if (span.shadowRoot) continue
    const source = span.textContent || ''
    const dom = span.attachShadow({ mode: 'open' })
    dom.append(document.createElement('slot'))
    void renderer()
      .then(({ renderFormula }) => {
        if (span.textContent === source) dom.replaceChildren(markup(renderFormula(source)))
      })
      .catch(() => {})
    span.addEventListener('click', (e) => {
      if (!el.isContentEditable) return
      stop(e)
      const range = new Range()
      range.selectNode(span)
      equation(el, range, span.textContent || source, span)
    })
  }
}
export function equation(el: HTMLElement, range: Range, source: string, span?: HTMLElement) {
  const original = cleanHTML(el.innerHTML)
  const input = elText(source, '输入 LaTeX，例如 \\sqrt{x^2+y^2}', 3)
  input.spellcheck = false
  const preview = div('bl-math-preview'),
    status = sub()
  const verify = () => {
    if (
      !el.isConnected ||
      !el.isContentEditable ||
      !range.startContainer.isConnected ||
      original !== cleanHTML(el.innerHTML)
    )
      throw Error('原文已变化，请重新选择公式')
  }
  let version = 0,
    confirmed = ''
  const insert = action(span ? '更新公式' : '插入公式', () => {
    verify()
    if (input.value.trim() !== confirmed || !confirmed) throw Error('请先检查公式')
    closeModal()
    wrapRange(el, range, 'span', { 'data-bl-equation': '1', contenteditable: 'false' }, confirmed)
    paintMath(el)
  })
  const show = async () => {
    const n = ++version
    insert.disabled = true
    confirmed = ''
    const value = input.value.trim()
    preview.replaceChildren()
    status.textContent = ''
    if (!value) {
      status.textContent = '输入公式可预览。按 ⌘ 或 Ctrl 加回车保存。'
      return
    }
    try {
      const math = await renderer()
      if (n !== version) return
      preview.replaceChildren(markup(math.renderFormula(value)))
      confirmed = value
      insert.disabled = false
    } catch (err: any) {
      if (n === version) {
        const msg = String(err?.message || '').replace(/^KaTeX parse error:\s*/i, '').slice(0, 120)
        status.textContent = msg ? '公式语法有误：' + msg : '请检查公式语法和长度。'
      }
    }
  }
  input.oninput = show
  input.onkeydown = (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && !e.isComposing && e.key === 'Enter') {
      stop(e)
      insert.click()
    }
  }
  const remove = span
    ? quiet('还原为文本', () => {
        verify()
        closeModal()
        span.replaceWith(document.createTextNode(span.textContent || source))
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'format' }))
      })
    : null
  box('行内公式', [preview, input, status], [remove, grow(), quiet('取消', closeModal), insert], 435, input)
  void show()
}
