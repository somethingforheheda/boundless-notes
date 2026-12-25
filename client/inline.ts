import { S, change, title } from '../public/state.js'
import {
  h,
  div,
  span,
  btn,
  ib,
  icon,
  grow,
  item,
  label,
  line,
  pop,
  submenu,
  stop,
  toast,
  copyText,
  modal,
  closeModal,
} from '../public/ui.js'
import { cleanHTML, plain, inlineMarkdown, parseMarkdown, restoreRange } from '../public/rich.js'
import { block } from '../public/model.js'
import { send, type Block, type Page, type Data, checkAiWrite } from './net'
import {
  row,
  reactions,
  reactionButton,
  sub,
  flex,
  quiet,
  button,
  action,
  box,
  clean,
  elText,
  chooser,
} from './widgets'
import { active, picker, skills, cfg, stream, settings, effortPicker } from './ai-config'
import { comments } from './social'
import { textDifference } from './changes'
import { face } from './agent-ui'
import { mention } from './mentions'
import { equation } from './equations'

export type Selection = {
  page: string
  blocks: string[]
  html: string[]
  text: string
  offset?: number
  prefix?: string
  suffix?: string
  all?: boolean
  empty?: boolean
  ai?: string
  marks?: string[]
}
const ranges = new WeakMap<Selection, Range>()
const supported = ['text', 'todo', 'h1', 'h2', 'h3', 'bullet', 'number', 'quote', 'callout', 'toggle', 'code']
export function selected(p: Page, blocks?: Block[], el?: HTMLElement, range?: Range): Selection {
  const all = blocks === undefined
  const items = (blocks ?? p.blocks).filter((b) => supported.includes(b.type))
  const info: Selection = {
    page: p.id,
    blocks: items.map((b) => b.id),
    html: items.map((b) => b.html || ''),
    text: items.map((b) => plain(b.html)).join('\n'),
    all,
  }
  if (el && range) {
    ranges.set(info, range.cloneRange())
    const a = range.cloneRange(),
      b = range.cloneRange()
    a.selectNodeContents(el)
    a.setEnd(range.startContainer, range.startOffset)
    b.selectNodeContents(el)
    b.setStart(range.endContainer, range.endOffset)
    const html = (r: Range) => {
      const node = div('')
      node.append(r.cloneContents())
      return cleanHTML(node.innerHTML)
    }
    info.prefix = html(a)
    info.suffix = html(b)
    info.text = plain(html(range))
    info.offset = Array.from(plain(info.prefix)).length
    const ancestor = range.commonAncestorContainer
    let node = ancestor instanceof HTMLElement ? ancestor : ancestor.parentElement
    info.marks = []
    while (node && node !== el && el.contains(node)) {
      if (
        ['B', 'I', 'U', 'S', 'STRONG', 'EM', 'CODE', 'MARK', 'SPAN', 'SUP', 'SUB', 'A', 'DEL'].includes(
          node.tagName,
        ) &&
        !node.dataset.person &&
        !node.dataset.ref &&
        !node.dataset.blEquation &&
        !node.dataset.blPrivate
      ) {
        const shell = node.cloneNode(false) as HTMLElement
        shell.textContent = 'BL_TEXT'
        info.marks.unshift(cleanHTML(shell.outerHTML))
      }
      node = node.parentElement
    }
  }
  info.empty = items.length === 1 && !info.text
  return info
}
function extract(p: Page, sel: Selection) {
  return sel.blocks.map((id, i) => {
    const b = p.blocks.find((b) => b.id === id)
    if (!b || (b.html || '') !== sel.html[i]) throw Error('原文已更新，请重新选择后再试。')
    return b
  })
}
export async function applyResult(
  sel: Selection,
  result: string,
  mode: string,
  dismissWriter: () => void = () => {},
) {
  await clean()
  if (mode !== 'suggest') await checkAiWrite(sel.page)
  const p: Page = S.doc.pages[sel.page]
  if (!p || !(mode === 'suggest' ? S.team.role(p) >= 2 : S.team.canEdit(p))) throw Error('这页当前不可编辑')
  const items = extract(p, sel)
  if (!items.length) throw Error('未找到可编辑的文本')
  const first = items[0],
    last = items.at(-1)!
  const start = p.blocks.indexOf(first)
  const formatted = parseMarkdown(result)
  if (!formatted.length) throw Error('生成结果为空')
  if (mode === 'replace' && items.length > 1 && !items.every((b, i) => b === p.blocks[start + i]))
    throw Error('选区内还有其他内容，请改为插入下方')
  if (mode === 'suggest') {
    const body = 'AI 修改建议'
    await (
      await import('./net')
    ).send('comment', {
      page: p.id,
      quote: sel.text,
      block: first.id,
      body,
      replacement: result,
      offset: sel.offset,
    })
    dismissWriter()
    toast('已提交修改建议')
    return
  }
  dismissWriter()
  change(
    'AI · ' + (mode === 'replace' ? '替换选区' : '插入内容'),
    () => {
      if (mode === 'replace' && sel.prefix !== undefined) {
        let html = inlineMarkdown(result).replaceAll('\n', '<br>')
        for (const mark of [...(sel.marks || [])].reverse()) html = mark.replace('BL_TEXT', () => html)
        first.html = cleanHTML(sel.prefix + html + sel.suffix)
      } else if (mode === 'replace' && items.length === 1 && formatted.length === 1 && !sel.empty && formatted[0].type === 'text') {
        first.html = formatted[0].html
      } else if (mode === 'replace') {
        Object.assign(formatted[0], { id: first.id })
        if (first.columnRatio !== undefined) formatted[0].columnRatio = first.columnRatio
        if (first.columnCount !== undefined) formatted[0].columnCount = first.columnCount
        for (const b of formatted) {
          if (first.columns) {
            b.columns = first.columns
            b.side = first.side
          }
          b.depth = (first.depth || 0) + (b.depth || 0)
        }
        p.blocks.splice(start, items.length, ...formatted)
      } else if (mode === 'refresh' && sel.ai) {
        const target = p.blocks.find((b) => b.id === sel.ai)
        if (target) target.html = inlineMarkdown(result).replaceAll('\n', '<br>')
      } else {
        for (const b of formatted) {
          if (last.columns) {
            b.columns = last.columns
            b.side = last.side
          }
          if (last.depth) b.depth = (last.depth || 0) + (b.depth || 0)
        }
        p.blocks.splice(p.blocks.indexOf(last) + 1, 0, ...formatted)
      }
    },
    true,
    p,
  )
  await clean()
  toast('内容已保存', '撤销', () => S.team.undo())
}
function skillName(id: string) {
  return cfg.skills.find((x: Data) => x.id === id)?.name || '使用 AI 编辑'
}

let inlineSession: ((restore: boolean) => void) | undefined
export function closeInlineWriter(restore = false) {
  if (!inlineSession) return false
  inlineSession(restore)
  return true
}
function anchorFor(sel: Selection) {
  if (sel.all || !sel.blocks.length) return null
  const expr =
    '[data-doc="' + CSS.escape(sel.page) + '"] .block[data-bid="' + CSS.escape(sel.blocks.at(-1)!) + '"]'
  return document.querySelector<HTMLElement>('#peek ' + expr) || document.querySelector<HTMLElement>(expr)
}
function showInline(
  sel: Selection,
  panel: HTMLElement,
  ask: HTMLTextAreaElement,
  initial: HTMLElement,
  abort: () => void,
) {
  let anchor = initial
  const touched = new Set<HTMLElement>()
  function clearHighlight() {
    CSS.highlights?.delete('bl-writing')
    for (const node of touched) node.classList.remove('bl-writing-source')
    touched.clear()
  }
  function mount() {
    clearHighlight()
    anchor.after(panel)
    panel.style.setProperty('--ai-indent', anchor.style.getPropertyValue('--indent') || '0px')
    const range = ranges.get(sel)
    if (
      range &&
      !range.collapsed &&
      range.commonAncestorContainer.isConnected &&
      'highlights' in CSS &&
      typeof Highlight !== 'undefined'
    )
      CSS.highlights.set('bl-writing', new Highlight(range))
    else if (sel.text) {
      const page = anchor.closest('[data-doc]')
      for (const bid of sel.blocks) {
        const node = page?.querySelector<HTMLElement>('.block[data-bid="' + CSS.escape(bid) + '"]')
        if (node) {
          node.classList.add('bl-writing-source')
          touched.add(node)
        }
      }
    }
  }
  const observer = new MutationObserver(() => {
    if (panel.isConnected) return
    const next = anchorFor(sel)
    if (!next || !S.doc.pages[sel.page] || S.team.info.aiBlocked[sel.page]) return dispose(false)
    anchor = next
    mount()
  })
  function dispose(restore = false) {
    if (inlineSession !== dispose) return
    inlineSession = undefined
    observer.disconnect()
    abort()
    clearHighlight()
    panel.remove()
    if (restore && anchor.isConnected) {
      const range = ranges.get(sel)
      const rich = anchor.querySelector<HTMLElement>('.rich')
      if (range && !range.collapsed && range.commonAncestorContainer.isConnected) {
        const cursor = range.cloneRange()
        cursor.collapse(false)
        rich?.focus({ preventScroll: true })
        restoreRange(cursor)
      } else rich?.focus({ preventScroll: true })
    }
  }
  inlineSession = dispose
  mount()
  document.querySelector('#format')?.replaceChildren()
  document.getSelection()?.removeAllRanges()
  const root = document.querySelector('#workspace')!
  observer.observe(root, { childList: true, subtree: true })
  if (!root.contains(panel) && document.querySelector('#peek'))
    observer.observe(document.querySelector('#peek')!, { childList: true, subtree: true })
  ask.focus({ preventScroll: true })
  requestAnimationFrame(() => {
    if (panel.isConnected) panel.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  })
  return dispose
}

export function writer(sel: Selection, skill = '', instruction = '', auto = false) {
  const p: Page = S.doc.pages[sel.page]
  if (!p) return
  if (S.team.info.aiBlocked[p.id]) return toast('此页已关闭向第三方模型发送内容')
  if (!active('writing')) return void settings()
  closeInlineWriter()
  const anchor = anchorFor(sel)
  const original = div('bl-quote', sel.text)
  original.hidden = !sel.text
  const preview = div('bl-preview bl-answer')
  preview.hidden = true
  const ask: HTMLTextAreaElement = elText(
    instruction,
    sel.empty
      ? '你想写什么？'
      : anchor
        ? skill
          ? skillName(skill) + ' · 添加要求，或直接发送'
          : '让 AI 编辑选区，输入 @ 引用页面'
        : '描述想怎样修改，或选择一项技能',
    anchor ? 1 : 2,
  )
  const scope = sel.empty
    ? '只发送你的指令'
    : '仅发送' + (sel.all ? '本页所选文本' : '选区') + ' · ' + Array.from(sel.text).length + ' 字'
  const status = sub(scope)
  status.setAttribute('role', 'status')
  const panel = h('section', { class: 'bl-inline-writer', 'aria-label': '使用 AI 编辑' })
  let dismissWriter: (restore?: boolean) => void = () => closeModal()
  const openChat = () => {
    if (controller) return
    const prompt = (output ? '根据这份草稿继续修改：\n' + output + '\n' : '') + ask.value
    dismissWriter()
    void S.team.ai.chat(sel, {
      prompt,
      pages: [...references],
    })
  }
  const choices = div('bl-chiprow'),
    actions = div('bl-actions'),
    toolbar = row()
  let controller: AbortController | undefined,
    output = '',
    model = active('writing'),
    done = false,
    current = skill,
    previous = ''

  function resizeField() {
    if (!anchor) return
    ask.style.height = 'auto'
    ask.style.height = Math.min(148, Math.max(26, ask.scrollHeight)) + 'px'
  }
  const references = new Set<string>()
  const refBar = div('bl-chiprow bl-writer-refs')
  function showRefs(refresh = true) {
    refBar.replaceChildren()
    for (const id of references) {
      const chip = btn(
        'page',
        title(S.doc.pages[id]),
        () => {
          if (controller) return
          references.delete(id)
          showRefs()
          ask.focus()
        },
        'btn small bl-chip',
        '移除参考页面',
      )
      chip.append(icon('x', 13))
      chip.setAttribute('aria-label', '移除参考页面 · ' + title(S.doc.pages[id]))
      chip.disabled = !!controller
      refBar.append(chip)
    }
    if (refresh && !done && !controller)
      status.textContent = references.size
        ? (sel.empty ? '你的指令' : '选区 ' + Array.from(sel.text).length + ' 字') +
          ' · ' +
          references.size +
          ' 个参考页面'
        : scope
  }
  function addReference(typed = false) {
    if (controller) return
    mention(
      ask,
      references,
      (id) => {
        if (references.size >= 40) return toast('最多引用 40 个页面')
        references.add(id)
        showRefs()
      },
      typed,
    )
  }
  function showSkills(target: HTMLElement) {
    if (controller) return
    const commands = presets.map((s) =>
      item('bulb', s.name, () => {
        ask.value = ask.value.replace(/[\/／]$/, '')
        void generate(s.id, Boolean(output))
      }),
    )
    if (sel.text)
      commands.push(
        ...[
          ['translate', '翻译', '翻译成英文'],
          ['tone', '调整语气', '改为简练、自然的口吻'],
        ].map(([id, name, cmd]) =>
          item('language', name, () => {
            current = id
            ask.value = cmd
            ask.focus()
            resizeField()
          }),
        ),
      )
    else
      for (const text of ['起草一份项目计划', '帮我列一份大纲', '根据参考页面提炼重点'])
        commands.push(
          item('pen', text, () => {
            ask.value = text
            ask.focus()
            resizeField()
          }),
        )
    pop(target, [label('技能'), commands, line(), item('settings', '管理技能', () => settings('技能'))], {
      width: 226,
      sheet: true,
    })
  }
  const inlineControls = (select: HTMLButtonElement, busy: boolean, effort: HTMLButtonElement | null) => {
    const reference = ib('at', '添加参考页面', () => addReference())
    const commands = ib('grid', '选择写作技能', (_: Event, t: HTMLElement) => showSkills(t))
    const more = ib('more', '更多写作选项', (_: Event, t: HTMLElement) => {
      pop(
        t,
        [
          label('写作模型'),
          select,
          ...(effort ? [label('思考强度'), effort] : []),
          line(),
          item('panelRight', '在对话中打开', openChat),
          item('x', '放弃', () => dismissWriter(true)),
        ],
        { width: 228, sheet: true, cls: 'bl-writer-options' },
      )
    })
    const submit = busy
      ? ib('x', '停止生成', () => controller?.abort(), 'bl-stop')
      : ib(
          'arrow',
          output ? '继续修改' : '发送写作指令',
          () => void generate(current, Boolean(output)),
          'bl-submit',
        )
    for (const el of [reference, commands, more]) el.disabled = busy
    toolbar.replaceChildren(reference, commands, more, submit)
    ask.disabled = busy
    showRefs(false)
  }

  function controls(busy = false) {
    const chooseModel = (v: Data) => {
      model = v
      controls()
    }
    const select = picker('writing', model, chooseModel)
    const effort = effortPicker('writing', model, chooseModel)
    if (effort) effort.disabled = busy
    select.disabled = busy
    select.setAttribute('aria-label', '写作模型 · ' + (model?.model || '未配置'))
    if (anchor) inlineControls(select, busy, effort)
    else
      toolbar.replaceChildren(
        select,
        ...(effort ? [effort] : []),
        grow(),
        busy
          ? button('停止', () => controller?.abort(), 'btn border', 'x')
          : action(output ? '继续修改' : '发送', () => generate(current, Boolean(output)), 'arrow'),
      )
    actions.replaceChildren()
    if (done && output && !busy) {
      const editable = S.team.canEdit(p)
      if (sel.text && current !== 'explain' && output !== sel.text) {
        let showing = false
        const diff = quiet('查看差异', () => {
          showing = !showing
          diff.querySelector('span').textContent = showing ? '只看结果' : '查看差异'
          preview.classList.toggle('bl-diff', showing)
          if (showing)
            preview.replaceChildren(
              ...textDifference(sel.text, output).map((part) =>
                part.style === 'same' ? document.createTextNode(part.text) : h(part.style, '', part.text),
              ),
            )
          else preview.textContent = output
          preview.scrollTop = 0
        })
        actions.append(diff)
      }
      if (editable) {
        if (current !== 'explain' && (!sel.all || sel.blocks.length === p.blocks.length))
          actions.append(
            action(
              sel.empty ? '插入' : '替换选区',
              () => applyResult(sel, output, 'replace', dismissWriter),
              'check',
            ),
          )
        if (!sel.empty)
          actions.append(
            button('插入下方', () => applyResult(sel, output, 'below', dismissWriter), 'btn border', 'down'),
          )
      }
      if (S.team.role(p) >= 2 && sel.text && sel.blocks.length === 1)
        actions.append(quiet('作为建议', () => applyResult(sel, output, 'suggest', dismissWriter)))
      actions.append(
        quiet('复制', () => copyText(output), 'duplicate'),
        quiet('重试', () => generate(current, false, true), 'refresh'),
        quiet('放弃', () => dismissWriter(true)),
      )
    }
    choices.hidden = busy || done
  }
  async function generate(which: string, follow = false, retry = false) {
    if (controller) return
    if ((!which || (follow && which === current)) && !ask.value.trim() && !retry) {
      ask.focus()
      return
    }
    const question = retry ? previous : ask.value.trim()
    const prompt =
      follow && !retry ? '根据上一次的草稿继续修改：\n' + output + '\n新要求：' + question : question
    if (!prompt && !sel.text) {
      ask.focus()
      return
    }
    const saved = { output, previous, current }
    previous = prompt
    current = which
    done = false
    output = ''
    controller = new AbortController()
    controls(true)
    status.textContent = '正在生成…'
    preview.hidden = false
    preview.textContent = ''
    preview.classList.remove('bl-diff')
    preview.classList.add('bl-thinking')
    ask.value = ''
    resizeField()
    try {
      const response = await stream(
        {
          ...model,
          originPage: p.id,
          mode: 'writing',
          skill: which,
          prompt,
          selected: sel.text,
          pages: [...references],
        },
        controller.signal,
        (full) => {
          preview.classList.remove('bl-thinking')
          preview.textContent = full
          preview.scrollTop = preview.scrollHeight
        },
      )
      output = response.answer
      preview.textContent = output
      preview.scrollTop = 0
      done = true
      status.textContent = skillName(which) + ' · ' + Array.from(output).length + ' 字'
      ask.placeholder = '继续修改或提出新要求'
    } catch (e: any) {
      status.textContent = e.name === 'AbortError' ? '已停止，未修改原文' : e.message
      output = saved.output
      previous = saved.previous
      current = saved.current
      done = !!output
      preview.hidden = !done
      preview.textContent = output
      ask.value = retry ? '' : question
    } finally {
      preview.classList.remove('bl-thinking')
      controller = undefined
      controls()
      resizeField()
      if (anchor && panel.isConnected) {
        if (
          !document.activeElement ||
          document.activeElement === document.body ||
          panel.contains(document.activeElement)
        )
          ask.focus({ preventScroll: true })
        if (done && panel.getBoundingClientRect().top >= 0)
          panel.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }
    }
  }
  const presets = sel.text
    ? [
        ...skills(),
        ...cfg.skills.filter((s: Data) =>
          ['summary', 'shorten', 'longer', 'todos', 'continue'].includes(s.id),
        ),
      ]
    : []
  choices.append(...presets.map((s) => button(s.name, () => generate(s.id), 'btn border small')))
  if (sel.text)
    choices.append(
      quiet('翻译', () => {
        ask.value = '翻译成英文'
        current = 'translate'
        ask.focus()
      }),
      quiet('调整语气', () => {
        ask.value = '改为简练、自然的口吻'
        current = 'tone'
        ask.focus()
      }),
    )
  if (anchor)
    ask.oninput = (e: Event) => {
      const event = e as InputEvent
      resizeField()
      if (event.isComposing) return
      if (event.data === '@' || event.data === '＠') addReference(true)
      if (ask.value === '/' || ask.value === '／') showSkills(ask)
    }
  ask.onkeydown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      stop(e)
      void generate(current, Boolean(output))
    }
  }
  controls()
  if (anchor) {
    const cancel = ib('x', '关闭写作框', () => dismissWriter(true), 'bl-writer-close')
    const prompt = div(
      'bl-inline-input',
      btn(null, face('dawn', 24), openChat, 'bl-inline-face', '在对话中打开'),
      ask,
      toolbar,
    )
    panel.append(refBar, preview, actions, prompt, div('bl-inline-status', status, grow(), cancel))
    dismissWriter = showInline(sel, panel, ask, anchor, () => controller?.abort())
    resizeField()
    if (auto) void generate(skill)
    return
  }
  const head = row(
    span('bl-spark', icon('sparkles', 21)),
    flex(h('strong', '', skillName(skill))),
    ib('panelRight', '在对话中打开', openChat),
    ib('x', '放弃', closeModal),
  )
  modal([div('bl-stack bl-writer', head, original, preview, status, actions, choices, ask, toolbar)], {
    width: 560,
    cls: 'bl-modal',
    focus: ask,
    title: '使用 AI 编辑',
    close: () => controller?.abort(),
  })
  if (auto) void generate(skill)
}
export function selection({ root, bar, p, b, el, range, rect }: Data) {
  if (!p || !b || !supported.includes(b.type)) return false
  if (!el.isContentEditable) {
    const canComment = S.team.role(p) >= 2
    const sel = selected(p, [b], el, range)
    const open = (suggest = false) => {
      root.replaceChildren()
      comments(p, b, sel.text, '', suggest, sel.offset)
    }
    const node = div(
      'format-bar',
      ib('duplicate', '复制选区', () => copyText(sel.text)),
      canComment ? btn('comment', '评论', () => open(), 'btn small') : null,
      canComment ? btn('pen', '建议编辑', () => open(true), 'btn small') : null,
      S.team.public
        ? null
        : btn(
            'bulb',
            '询问 AI',
            () => {
              root.replaceChildren()
              writer(sel)
            },
            'btn small',
          ),
      ib('more', '区块操作', (_: unknown, target: HTMLElement) => S.blockMenu(p, b, target, { selection: sel })),
    )
    node.onmousedown = (e: MouseEvent) => e.preventDefault()
    root.append(node)
    Object.assign(node.style, {
      left: Math.max(6, Math.min(innerWidth - 8 - node.offsetWidth, rect.left)) + 'px',
      top: (rect.top > 50 ? rect.top - 42 : rect.bottom + 9) + 'px',
    })
    return true
  }
  const sel = selected(p, [b], el, range)
  if (!sel.text) return false
  const buttons = Array.from(bar.children) as HTMLElement[]
  const first = buttons.shift()!
  const [bold, italic, underline, strike, code, link, color] = buttons
  const reset = () => root.replaceChildren()
  const cmd = (name: string) => {
    reset()
    if (!el.isConnected) return
    el.focus({ preventScroll: true })
    if (restoreRange(range)) document.execCommand(name)
  }
  color.replaceChildren(icon('font', 17))
  color.classList.add('bl-font')
  const more = ib('more', '区块操作', (_: unknown, target: HTMLElement) =>
    S.blockMenu(p, b, target, {
      selection: sel,
      close: (reason: string) => {
        if (reason === 'escape' && el.isConnected) {
          el.focus({ preventScroll: true })
          restoreRange(range)
        }
      },
      format: [
        item('duplicate', '复制选区', () => copyText(sel.text)),
        item('superscript', '上标', () => cmd('superscript')),
        item('subscript', '下标', () => cmd('subscript')),
        item('unlink', '移除链接', () => cmd('unlink')),
      ],
    }),
  )
  const format = div(
    'bl-format-row',
    color,
    bold,
    italic,
    underline,
    ib('clearFormat', '清除格式', () => cmd('removeFormat')),
    link,
    strike,
    code,
    ib('equation', '行内公式', () => {
      reset()
      equation(el, range, sel.text)
    }),
    more,
  )
  const skillList = div(
    'bl-skill-menu',
    skills().map((s) =>
      div(
        'bl-skill-option',
        btn(
          null,
          s.name,
          () => {
            reset()
            writer(sel, s.id, '', true)
          },
          'item',
        ),
        ib(
          'pen',
          '自定义要求 · ' + s.name,
          () => {
            reset()
            writer(sel, s.id)
          },
          'tiny',
          15,
        ),
      ),
    ),
  )
  const bt = btn(
    null,
    [span('bl-mini-ai', icon('sparkles', 14)), span('', '使用 AI 编辑')],
    () => {
      reset()
      writer(sel)
    },
    'item bl-ai-edit',
    '使用 AI 编辑',
  )
  const reaction = ib('smile', '添加表情回应', (_: unknown, t: HTMLElement) =>
    pop(
      t,
      row(
        ...reactions.slice(0, 6).map((key) =>
          reactionButton(key, async () => {
            reset()
            await clean()
            await send('comment', { page: p.id, block: b.id, quote: sel.text, offset: sel.offset, body: key })
            toast('已添加回应')
          }),
        ),
      ),
      { width: 262 },
    ),
  )
  const tools = div(
    'bl-format',
    row(first),
    line(),
    format,
    line(),
    row(
      btn(
        'comment',
        '评论',
        () => {
          reset()
          comments(p, b, sel.text, '', false, sel.offset)
        },
        'btn small',
      ),
      grow(),
      reaction,
      ib('pen', '建议编辑', () => {
        reset()
        comments(p, b, sel.text, '', true, sel.offset)
      }),
    ),
    line(),
    row(
      sub('技能'),
      grow(),
      ib('settings', '管理技能', () => settings('技能'), 'tiny'),
    ),
    skillList,
    bt,
  )
  const name = first.querySelector('.truncate')
  first.removeAttribute('data-tip')
  first.className = 'btn bl-text-type'
  first.append(grow(), icon('right', 16))
  if (name)
    name.textContent =
      (
        {
          text: '普通文本',
          h1: '一级标题',
          h2: '二级标题',
          h3: '三级标题',
          bullet: '无序列表',
          number: '有序列表',
          callout: '标注',
          todo: '待办',
        } as Data
      )[b.type] || '转换'
  tools.onmousedown = (e: MouseEvent) => e.preventDefault()
  root.append(tools)
  const w = tools.offsetWidth,
    height = tools.offsetHeight
  const right = rect.left + Math.min(rect.width * 0.66, 230),
    top = rect.bottom + 8
  Object.assign(tools.style, {
    left: Math.max(6, Math.min(innerWidth - w - 8, right)) + 'px',
    top:
      Math.max(
        8,
        Math.min(
          innerHeight - height - 8,
          top + height < innerHeight ? top : rect.top > height + 10 ? rect.top - height - 7 : top,
        ),
      ) + 'px',
  })
  return true
}
export function blockItems(p: Page, b: Block, selection?: Selection) {
  if (!supported.includes(b.type) || S.team.info.aiBlocked[p.id]) return []
  const source = selection ?? selected(p, [b])
  const availableSkills = skills()
  return [
    item('boundlessAI', '问无界 AI', () => S.team.ai.chat(source)),
    item('pen', '使用 AI 编辑', () => writer(source)),
    availableSkills.length
      ? submenu('grid', '技能', () =>
          availableSkills.map((s) => item('bulb', s.name, () => writer(source, s.id, '', true))),
        )
      : null,
  ].filter(Boolean)
}
export function multi(p: Page, items: Block[]) {
  if (!items.some((b) => supported.includes(b.type))) return toast('请选择文字内容')
  const sel = selected(p, items)
  S.releaseBlocks()
  writer(sel)
}
export function pageItems(p: Page) {
  return [
    item('bulb', '用 AI 总结本页', () => writer(selected(p), 'summary', '', false)),
    item('language', '翻译此页面', () => writer(selected(p), 'translate', '翻译成英文')),
    !S.team.info.aiBlocked[p.id]
      ? item('panelRight', '向 AI 询问此页', () =>
          S.team.ai.chat(undefined, { wholePage: p.id, pages: [p.id] }),
        )
      : null,
    !S.team.info.aiBlocked[p.id] &&
    S.team.canEdit(p) &&
    S.team.info.canCreate &&
    cfg.defaults.approval !== 'readonly'
      ? item('palette', '美化整页', () =>
          S.team.ai.chat(undefined, { wholePage: p.id, pages: [p.id], layoutOnly: true }),
        )
      : null,
    S.team.canEdit(p) ? item('plus', '添加 AI 区块', () => aiBlock(p)) : null,
  ]
}
function aiBlock(p: Page, b?: Block, initial = 'summary') {
  const kind = chooser(
    [
      ['summary', '本页摘要', { icon: 'text' }],
      ['todos', '提取待办', { icon: 'checkSquare' }],
      ['custom', '自定义', { icon: 'pen' }],
    ],
    initial,
    () => {},
    'AI 区块类型',
  )
  const prompt = elText('', '自定义生成要求', 3)
  box(
    '添加 AI 区块',
    [kind, prompt, sub('每次点击生成时会展示要发送的页面文本，可先预览再更新。')],
    action('插入区块', () => {
      const target = block('callout', '点击「生成」更新内容', {
        emoji: '✦',
        aiSpec: { kind: kind.value, prompt: prompt.value },
      })
      closeModal()
      change(
        '添加 AI 区块',
        () => {
          if (b && !plain(b.html)) p.blocks.splice(p.blocks.indexOf(b), 1, target)
          else p.blocks.splice(b ? p.blocks.indexOf(b) + 1 : p.blocks.length, 0, target)
        },
        true,
        p,
      )
    }),
  )
}
export function decoration(p: Page, b: Block) {
  if (!b.aiSpec && !b.agentId) return null
  if (S.team.public) return null
  if (b.agentId)
    return button('与嵌入的代理对话', () => S.team.ai.agentChat(b.agentId), 'btn border small', 'comment')
  if (!S.team.canEdit(p)) return null
  return button(
    '生成',
    async () => {
      if (S.team.info.aiBlocked[p.id]) return toast('此页已关闭向第三方模型发送内容')
      if (!active('writing')) return settings()
      const sel = selected(
        p,
        p.blocks.filter((x) => !x.aiSpec && !x.agentId),
      )
      const before = b.html
      const content = div('bl-preview')
      content.hidden = true
      const spec = b.aiSpec
      const prompt = elText(spec.prompt || '', '说明想提取的内容', 2)
      let ctrl: AbortController | undefined
      const cancel = quiet('停止', () => ctrl?.abort())
      cancel.hidden = true
      prompt.oninput = () => (submit.disabled = true)
      const run = action('生成预览', async () => {
        if (ctrl) return
        if (!sel.text.trim() && !prompt.value.trim())
          throw Error(spec.kind === 'custom' ? '请填写生成要求' : '当前页面还没有可供 AI 处理的正文内容')
        ctrl = new AbortController()
        submit.disabled = true
        cancel.hidden = false
        prompt.disabled = true
        content.hidden = false
        content.textContent = ''
        try {
          const result = await stream(
            {
              ...active('writing'),
              mode: 'writing',
              originPage: p.id,
              selected: sel.text,
              prompt: prompt.value,
              skill: spec.kind === 'custom' ? '' : spec.kind,
            },
            ctrl.signal,
            (full) => (content.textContent = full),
          )
          submit.disabled = false
          content.textContent = result.answer
        } catch (err: any) {
          if (err.name !== 'AbortError') throw err
          content.textContent = '已停止生成，原区块保持不变'
        } finally {
          ctrl = undefined
          cancel.hidden = true
          prompt.disabled = false
        }
      })
      const submit = button('更新区块', async () => {
        await clean()
        await checkAiWrite(p.id)
        const live = S.doc.pages[p.id]
        if (!live || !S.team.canEdit(live)) throw Error('页面不可编辑')
        extract(live, sel)
        const target = live.blocks.find((x: Block) => x.id === b.id)
        if (!target || target.html !== before) throw Error('区块已变化，请重新生成')
        closeModal()
        change(
          '更新 AI 区块',
          () => {
            target.aiSpec.prompt = prompt.value
            target.html = inlineMarkdown(content.textContent).replaceAll('\n', '<br>')
          },
          true,
          live,
        )
      })
      submit.disabled = true
      box(
        '更新 AI 区块',
        [sub('将发送以下内容 · ' + sel.text.length + ' 字'), div('bl-quote', sel.text), prompt, content],
        [cancel, grow(), submit, run],
        480,
        false,
        () => ctrl?.abort(),
      )
    },
    'btn small bl-block-action',
    'refresh',
  )
}
export function onKey(e: KeyboardEvent, p: Page, b: Block, el: HTMLElement) {
  if (e.isComposing || e.keyCode === 229 || !S.team.canEdit(p) || b.type === 'code') return false
  if (
    e.key === ' ' &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !e.shiftKey &&
    !(el.textContent || '').length
  ) {
    stop(e)
    writer(selected(p, [b]))
    return true
  }
  return false
}
export function onText(p: Page, b: Block, el: HTMLElement) {
  const raw = el.textContent || ''
  if (!raw.match(/.+[\/／](skill|技能)$/i)) return false
  const cut = raw.endsWith('技能') ? 3 : 6
  pop(
    el,
    skills().map((s) =>
      item('bulb', s.name, () => {
        removeCommand(p, b, el, cut)
        writer(selected(p, [b]), s.id, '', true)
      }),
    ),
    { width: 222, above: true },
  )
  return true
}
function removeCommand(p: Page, b: Block, el: HTMLElement, cut: number) {
  const tmp = div('')
  tmp.innerHTML = cleanHTML(el.innerHTML)
  const walk = document.createTreeWalker(tmp, NodeFilter.SHOW_TEXT)
  const nodes: Node[] = []
  while (walk.nextNode()) nodes.push(walk.currentNode)
  for (const n of nodes.reverse()) {
    const s = n.textContent || ''
    n.textContent = s.slice(0, Math.max(0, s.length - cut))
    cut -= s.length
    if (cut <= 0) break
  }
  change('移除命令', () => (b.html = cleanHTML(tmp.innerHTML)), false, p)
  el.innerHTML = b.html
}
const commands = [
  ['ai', '使用 AI 写作'],
  ['summarize', 'AI 摘要区块'],
  ['todos', '提取待办区块'],
  ['block', '自定义 AI 区块'],
  ['agent', '添加代理对话'],
  ['meeting', 'AI 会议速记'],
  ['build', '用 AI 创建数据库'],
]
const mathCommands = [['equation', '行内公式', 'formula latex math 数学 公式']]
const matching = (q: string) =>
  commands.filter((c) => !q || c.join(' ').toLowerCase().includes(q.trim().toLowerCase()))
const matchingMath = (q: string) =>
  mathCommands.filter((c) => !q || c.join(' ').toLowerCase().includes(q.trim().toLowerCase()))
export const matchSlash = (q: string) => !!(matching(q).length || matchingMath(q).length)
export function slash(list: HTMLElement, p: Page, b: Block, q: string, typed: boolean) {
  const mathItems = matchingMath(q)
  if (mathItems.length) {
    list.append(label('公式与数学'))
    for (const [, name] of mathItems) {
      list.append(
        item('equation', name, () => {
          if (typed) {
            change('插入公式', () => (b.html = ''), true, p)
          }
          queueMicrotask(() => {
            const el = document.querySelector<HTMLElement>(
              '[data-doc="' + p.id + '"] .block[data-bid="' + b.id + '"] .rich',
            )
            if (!el || !el.isContentEditable) return
            el.focus()
            const range = document.createRange()
            range.selectNodeContents(el)
            range.collapse(false)
            equation(el, range, '')
          })
        }),
      )
    }
  }
  const items = matching(q)
  if (!items.length) return
  list.append(label('AI'))
  for (const [id, name] of items)
    list.append(
      item('bulb', name, () => {
        if (typed) {
          change('输入 AI 命令', () => (b.html = ''), true, p)
        }
        if (id === 'ai') writer(selected(p, [b]))
        else if (id === 'agent') S.team.ai.embed(p, b)
        else if (id === 'meeting') S.team.ai.meeting(p)
        else if (id === 'build') S.team.ai.build(p)
        else aiBlock(p, b, id === 'todos' ? 'todos' : id === 'block' ? 'custom' : 'summary')
      }),
    )
}
export const emptyChoices = (p: Page) => [
  ['bulb', '使用 AI 写作', () => writer(selected(p, [p.blocks[0]]))],
  ['table', '用 AI 创建数据库', () => S.team.ai.build(p)],
]
