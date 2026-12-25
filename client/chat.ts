import { S, change, title, editing } from '../public/state.js'
import {
  h,
  div,
  span,
  grow,
  line,
  icon,
  input,
  ib,
  btn,
  item,
  pop,
  dismiss,
  toast,
  closeModal,
  confirmAction,
  promptText,
  copyText,
  fail,
  stop,
  pref,
  preferences,
  toggle,
} from '../public/ui.js'
import { pages, types, layouts, uid } from '../public/model.js'
import { parseMarkdown, plain } from '../public/rich.js'
import { ai, type Data, checkAiWrite } from './net'
import { attachFiles } from './attachments'
import { face } from './agent-ui'
import { blockAction, blockName, previewStage, tools as actionNames, type Stage, type Draft } from './draft'
import { appendTarget } from './append-preview'
import { paneLive, changePane, enterPane, refreshPanelContent, installPaneResize } from './panels'
import { previousTrace, trace } from './trace'
import { cfg, update, settings, stream, active, picker, skills, needModel, effortPicker } from './ai-config'
import { row, stack, quiet, badge, action, box, hide, flex, sub, check, clean } from './widgets'
import { promptField } from './composer'
import { type Selection, applyResult, closeInlineWriter } from './inline'

import { sidebarClosed, renderBar } from '../public/navigation.js'
import { sidebarClosedIfNeeded } from './widgets'
import { richAnswer } from './answer'
import {
  layoutOperation,
  layoutDescription,
  scopeFor,
  agentTurn,
  pageIntent,
  type QuickTask,
  routineTime,
  requestScope,
  type ScopeChoice,
  type BlockPick,
} from './page-context'

function agentCanRead(grant: Data | undefined, page: Data) {
  return !grant?.fixed || !!grant.pages?.includes(page.id) || !!(page.db && grant.dbs?.includes(page.db))
}

export function sourceChooser(
  picks: Set<string>,
  dbs: Set<string>,
  save: Function,
  cancel?: () => void,
  ownedOnly = false,
  grant?: Data,
) {
  let saved = false
  const list = div('bl-sources')
  const next = new Set(picks),
    tables = new Set(dbs)
  const choices: Data[] = []
  for (const d of Object.values<Data>(S.doc.dbs)) {
    if (
      d.trash ||
      (grant?.fixed && !grant.dbs?.includes(d.id)) ||
      !S.doc.pages[d.page] ||
      S.team.info.aiBlocked[d.page] ||
      (ownedOnly && S.team.role(S.doc.pages[d.page]) !== 5)
    )
      continue
    choices.push({
      glyph: 'table',
      title: (d.title || title(S.doc.pages[d.page])) + ' · ' + d.order.length + ' 条记录',
      set: tables,
      id: d.id,
    })
  }
  for (const p of pages(S.doc))
    if (agentCanRead(grant, p) && !S.team.info.aiBlocked[p.id] && (!ownedOnly || S.team.role(p) === 5))
      choices.push({ title: (p.icon || '') + ' ' + title(p), set: next, id: p.id })
  if (ownedOnly || grant?.fixed) {
    const allowed = new Set(choices.map((entry) => entry.id))
    for (const set of [next, tables]) for (const id of set) if (!allowed.has(id)) set.delete(id)
  }
  const draw = (q = '', limit = 100) => {
    list.replaceChildren()
    const matching = choices.filter((x) => x.title.toLowerCase().includes(q.toLowerCase()))
    for (const entry of matching.slice(0, limit)) {
      const { set, id } = entry
      const field = check(entry.title, set.has(id), (on: boolean) => (on ? set.add(id) : set.delete(id)))
      if (entry.glyph) field.querySelector('input').after(icon(entry.glyph, 16))
      list.append(field)
    }
    if (!matching.length) list.append(sub('没有可用来源'))
    if (matching.length > limit)
      list.append(quiet('继续显示 · 剩余 ' + (matching.length - limit), () => draw(q, limit + 100)))
  }
  const query = input('', '搜索来源', draw)
  draw()
  box(
    ownedOnly ? '选择任务来源' : '选择上下文',
    [
      query,
      sub(
        ownedOnly
          ? '仅列出允许 AI 访问且你有完全访问权限的来源。选择数据库会包含其中可读的记录。'
          : grant?.fixed
            ? '仅列出代理和你都能访问的来源。'
            : '仅包含明确勾选的页面。勾选数据库会包含你有权访问的记录和字段。',
      ),
      list,
    ],
    [
      quiet('清空', () => {
        next.clear()
        tables.clear()
        draw()
      }),
      grow(),
      action('添加', () => {
        saved = true
        closeModal()
        save(next, tables)
      }),
    ],
    465,
    query,
    () => {
      if (!saved) cancel?.()
    },
  )
}
async function deleteChat(id: string) {
  await update('delete-chat', { id })
  document.dispatchEvent(new CustomEvent('bl:chat-deleted', { detail: id }))
}

export function historyChat() {
  void update()
    .then(() => {
      const find = input('', '搜索对话', draw)
      const list = stack()
      function draw() {
        list.replaceChildren()
        for (const c of cfg.chats.filter((c: Data) =>
          c.name.toLowerCase().includes(find.value.toLowerCase()),
        )) {
          const edit = async (args: Data) => {
            await update('edit-chat', { id: c.id, ...args })
            draw()
          }
          list.append(
            row(
              flex(
                btn(
                  c.pinned ? 'star' : 'comment',
                  c.name,
                  () => {
                    closeModal()
                    chatPage(c.id)
                  },
                  'item',
                ),
              ),
              ib('more', '管理对话', (_: unknown, t: HTMLElement) =>
                pop(
                  t,
                  [
                    item('hash', '复制会话 ID', () => copyText(c.id)),
                    item('star', c.pinned ? '取消置顶' : '置顶', () => edit({ pinned: !c.pinned })),
                    item('pen', '重命名', () =>
                      promptText('对话名称', c.name, async (name: string) => {
                        await edit({ name })
                        historyChat()
                      }),
                    ),
                    item('trash', '删除对话', () =>
                      confirmAction(
                        '删除这次对话？',
                        '无法从历史记录恢复。',
                        async () => {
                          await deleteChat(c.id)
                          historyChat()
                        },
                        '删除',
                        true,
                      ),
                    ),
                  ],
                  { width: 206 },
                ),
              ),
            ),
          )
        }
        if (!list.childElementCount) list.append(sub('暂无对话'))
      }
      draw()
      box(
        '对话历史',
        [find, list],
        action(
          '新建对话',
          () => {
            closeModal()
            chatPage()
          },
          'edit',
        ),
      )
    })
    .catch(fail)
}
function explainAction(op: Data, operations: Data[]) {
  const opPage = (id: string) =>
    S.doc.pages[id]?.title ||
    operations.find((p) => p.target === id && p.arguments.title)?.arguments.title ||
    '未命名页面'
  const did = op.database || op.arguments.database_id
  const db = S.doc.dbs[did]
  const created = operations.find((p) => p.database === did && p.tool === 'create_database')
  const fields: Data[] = [
    ...(created?.columns || db?.columns || []),
    ...operations
      .filter((p) => p.tool === 'add_property' && p.database === did)
      .map((p) => p.column || p.arguments.column),
  ]
  const field = (name: string) => fields.find((c) => c.id === name)?.name || name
  const view = (id: string) =>
    S.doc.pages[db?.page]?.blocks.find((b: Data) => b.db === did)?.views?.find((x: Data) => x.id === id)
      ?.name ||
    op.view?.name ||
    '来源视图'
  const options: Data = {
    side: '侧边预览',
    center: '居中预览',
    full: '完整页面',
    nested: '嵌套',
    flat: '平铺',
    parents: '父项',
    children: '子项',
    and: '全部满足',
    or: '任一满足',
    bar: '条形图',
    column: '柱状图',
    line: '折线图',
    donut: '环形图',
  }
  const operators: Data = {
    eq: '等于',
    neq: '不等于',
    contains: '包含',
    excludes: '不包含',
    starts: '开头是',
    ends: '结尾是',
    gt: '大于',
    gte: '大于等于',
    lt: '小于',
    lte: '小于等于',
    empty: '为空',
    notEmpty: '不为空',
    checked: '已勾选',
    unchecked: '未勾选',
    thisWeek: '本周',
    thisMonth: '本月',
    lastMonth: '上个月',
    next7: '未来七天',
    last7: '最近七天',
  }

  const args = op.arguments
  const labels: Data = {
    title: '名称',
    icon: '图标',
    page_id: '目标页',
    parent_id: '父页面',
    block_id: '目标块',
    caption: '说明',
    alt: '替代文字',
    language: '代码语言',
    emoji: '图标',
    closed: '折叠',
    database_id: '目标数据库',
    properties: '属性值',
    markdown: '内容',
    text: '内容',
    old: '原文',
    new: '替换为',
    layout: '布局',
    name: '名称',
    title_column: '标题栏',
    view_id: '目标视图',
    group_by: '分组',
    date_column: '日期列',
    parent_record_id: '父记录',
    after_block_id: '插入位置',
    checked: '完成状态',
    type: '段落类型',
    all: '全部匹配',
    hidden: '隐藏字段',
    peek: '打开方式',
    wrap_all: '自动换行',
    subitems: '子项',
    logic: '筛选条件',
    chart: '图表',
    chart_value: '汇总字段',
    filters: '筛选',
    sorts: '排序',
  }
  const body = div('bl-plan-table')
  const add = (a: string, b: any, c: any = '') =>
    body.append(row(span('bl-sub', a), flex(String(b ?? '')), c ? badge(String(c)) : null))
  if (op.tool === 'edit_blocks') {
    add('操作', blockAction(op))
    add('涉及区块', args.block_ids.map((id: string) => blockName(op, id)).join(' · '))
    if (args.anchor_id) add('移动目标', blockName(op, args.anchor_id))
    if (args.markdown) add('新内容', args.markdown)
    return body
  }
  if (op.replaced != null)
    add('整页替换', '将替换原有 ' + op.replaced + ' 个区块，旧正文可从版本历史恢复。子页面和源数据库保留。')
  if (layoutOperation(op)) {
    add('版式', layoutDescription(op).join(' · '))
    add('原文', '保留文字、链接和附件')
    return body
  }
  if (op.tool === 'update_table') {
    for (const cell of args.cells || [])
      add('第 ' + (cell.row + 1) + ' 行，第 ' + (cell.column + 1) + ' 列', cell.text || '（清空）')
    for (const r of args.append_rows || []) add('新增行', r.join(' | '))
    return body
  }
  function column(col: Data) {
    add(types[col.type]?.[0] || col.type, col.name, col.options?.join('、') || col.formula)
  }
  if (op.tool === 'create_database') add('标题', args.title_column || '名称')
  for (const [key, value] of Object.entries<any>(args)) {
    if (key === 'replace_body') continue
    if (key === 'columns') {
      for (const col of value) column(col)
      continue
    }
    if (key === 'column') {
      column(value)
      continue
    }
    if (key === 'title_column' || (key === 'title' && args.title)) continue
    if (key === 'filters' || key === 'sorts') {
      for (const row of value)
        add(
          labels[key],
          field(row.property) +
            ' · ' +
            (key === 'sorts'
              ? row.desc
                ? '降序'
                : '升序'
              : [operators[row.op] || row.op, row.value].filter(Boolean).join(' ')),
        )
      if (!value.length) add(labels[key], '清空')
      continue
    }
    if (key === 'properties') {
      for (const [field, v] of Object.entries<any>(value))
        add(
          fields.find((c) => c.id === field)?.name || field,
          Array.isArray(v) ? v.join('、') : typeof v === 'object' ? JSON.stringify(v) : v,
        )
      continue
    }
    let display = value
    if (['page_id', 'parent_id', 'parent_record_id'].includes(key)) display = value ? opPage(value) : '顶层'
    if (key === 'database_id') display = db?.title || created?.arguments.title || '目标数据库'
    if (key === 'view_id') display = view(value)
    if (key === 'hidden') display = value.map(field).join('、') || '无'
    if (['group_by', 'date_column', 'chart_value'].includes(key)) display = value ? field(value) : '无'
    if (['peek', 'subitems', 'logic', 'chart'].includes(key)) display = options[value] || value
    if (key === 'type')
      display =
        (
          {
            text: '普通文本',
            bullet: '无序列表',
            number: '有序列表',
            todo: '待办',
            quote: '引用',
            h1: '一级标题',
            h2: '二级标题',
            h3: '三级标题',
            code: '代码',
          } as Data
        )[value] || value
    if (key === 'block_id' || key === 'after_block_id') {
      const source = S.doc.pages[args.page_id]?.blocks.find((b: any) => b.id === value)
      display = source ? plain(source.html) || '空白区块' : '所选区块'
    }
    if (typeof value === 'boolean') display = value ? '是' : '否'
    if (key === 'title' && !value) display = '清空'
    if (key === 'layout') display = layouts[value]?.[0] || value
    if (typeof display === 'object') display = JSON.stringify(display)
    add(labels[key] || key, display)
  }
  return body
}
async function refreshAfter(revision?: number) {
  await S.team.refresh()
  // A WebSocket refresh may still have been reading the revision from before this write.
  if (revision && S.rev < revision && !S.disconnected) await S.team.refresh()
  return !S.disconnected && !(revision && S.rev < revision)
}
function planNode(
  plan: Data,
  stage: Stage,
  draft: Draft = { operations: plan.operations },
  remember?: (pid: string, audience: string) => void,
) {
  draft.operations = plan.operations
  draft.plan = plan
  draft.status = '等待确认'
  const el = div(
    'bl-plan',
    row(h('strong', '', '等待确认'), grow(), badge(plan.operations.length + ' 项修改')),
  )
  const selection = new Set<string>(plan.independent ? plan.operations.map((op: Data) => op.record) : [])
  const choices = new Map<string, HTMLElement>()
  draft.control = el
  if (plan.independent && !plan.status) draft.selected = selection
  const append = appendTarget(plan.operations)
  const openPreview = quiet('查看预览', () => stage.show(draft, true), 'eye')
  const issue = sub()
  issue.setAttribute('role', 'status')
  issue.hidden = true
  el.tabIndex = -1
  el.append(openPreview)
  const manualReason = div('bl-manual-reason', icon('info', 15), plan.reviewReason)
  if (plan.reviewReason) el.append(manualReason)
  if (plan.automatic)
    el.append(
      sub(plan.usedPageConsent ? '已按本次对话的本页授权写入' : '为我审核 · 个人私有内容，已自动新增'),
    )
  if (!plan.status && plan.expires < Date.now()) plan.status = '计划已过期'
  for (const op of plan.operations) {
    const target = op.arguments.page_id
    const summary = [
      target && S.doc.pages[target] ? title(S.doc.pages[target]) : '',
      op.arguments.title ||
        op.arguments.name ||
        op.arguments.column?.name ||
        (op.matches ? op.matches + ' 处' : ''),
    ]
      .filter(Boolean)
      .join(' · ')
    const details = h(
      'details',
      { open: plan.operations.length <= 2 && !plan.status },
      h(
        'summary',
        '',
        op.tool === 'edit_blocks' ? blockAction(op) : actionNames[op.tool] || op.tool,
        ' ',
        summary,
      ),
      explainAction(op, plan.operations),
    )
    if (plan.independent && !plan.status) {
      const tick = check('', true, (on: boolean) => {
        if (on) selection.add(op.record)
        else selection.delete(op.record)
        stage.update(draft)
        count.textContent = '已选 ' + selection.size + ' / ' + plan.operations.length
        availability()
      })
      tick.querySelector('input').setAttribute('aria-label', '选择 ' + summary)
      const line = row(tick, flex(details))
      choices.set(op.record, line)
      el.append(line)
    } else el.append(details)
  }
  const count = el.querySelector('.bl-badge')
  const shared = plan.audience === 'public' || plan.audience === 'shared'
  const permission = check(
    plan.audience === 'public' ? '确认写入公开链接涉及的页面' : '确认写入其他人可能看到的内容',
    false,
  )
  const result = div('bl-actions'),
    hint = sub('写入前将再次核对权限与原文版本。计划 30 分钟后失效。')
  const finished = () => {
    manualReason.remove()
    hint.remove()
    el.querySelectorAll('details').forEach((d: HTMLDetailsElement) => (d.open = false))
    permission.remove()
    el.querySelector('.bl-readonly-info')?.remove()
    result.replaceChildren()
    if (plan.status === '已执行' && plan.independent && choices.size) {
      count.textContent = selection.size + ' 项修改'
      for (const [key, node] of choices) {
        if (!selection.has(key)) node.remove()
        else node.querySelector('label')?.remove()
      }
    }
    el.querySelector('strong').textContent = plan.status
    el.dispatchEvent(new Event('bl:result'))
    el.classList.toggle('bl-plan-done', plan.status === '已执行')
    if (plan.status === '已放弃' || plan.status === '已撤销') stage.cancel(draft)
    else stage.update(draft)
    openPreview.hidden = plan.status === '已放弃' || plan.status === '已撤销'
    if (plan.status === '已执行') {
      if (append) {
        openPreview.querySelector('span.truncate').textContent = '定位新增内容'
        openPreview.setAttribute('aria-label', '定位新增内容')
      }
      for (const item of plan.targets) {
        const page = S.doc.pages[item.id]
        if (page && !page.trash) result.append(quiet(title(page), () => stage.visit(page), 'page'))
      }
      const op = plan.operations[0]
      const line =
        append &&
        plan.operations.length === 1 &&
        (!op.blocks || op.blocks.length === 1) &&
        op.arguments.markdown?.length <= 2000 &&
        !/[\r\n]/.test(op.arguments.markdown) &&
        S.doc.pages[append]?.blocks.find(
          (block: Data) => block.id === op.block && block.type === 'text' && !block.depth,
        )
      const canRemove =
        line &&
        !S.doc.pages[append].db &&
        !S.doc.pages[append].database &&
        S.team.canEdit(S.doc.pages[append]) &&
        !S.team.info.aiBlocked[append]
      if (plan.undoUntil && (plan.undoUntil > Date.now() || canRemove)) {
        let busy = false
        const rollback = async (revision?: number) => {
          if (busy || plan.status !== '已执行') return
          busy = true
          issue.hidden = true
          try {
            await clean()
            const receipt =
              revision === undefined
                ? await ai('undo', { id: plan.id })
                : await ai('remove-saved-line', {
                    id: plan.id,
                    page: append,
                    block: op.block,
                    revision,
                    confirmed: true,
                  })
            plan.status = '已撤销'
            finished()
            const synced = await refreshAfter(receipt.rev).catch(() => false)
            toast(synced ? '已撤销代理的修改' : '服务器已撤销，等待页面重新同步')
          } catch (error: any) {
            issue.textContent = error.message || '撤销未完成，请重试'
            issue.hidden = false
          } finally {
            busy = false
          }
        }
        const remove = () => {
          const revision = S.team.versions?.pages[append]
          if (!canRemove || !revision || !S.doc.pages[append]) return toast('撤销已过期，请在原页面核对')
          // After the short undo period this is a fresh, explicitly confirmed edit.
          confirmAction(
            '移除当时追加的这一行？',
            div(
              '',
              sub('只移除「' + title(S.doc.pages[append]) + '」中未被改动的原句。其他内容都会保留。'),
              div('bl-saved-line', plain(line.html)),
            ),
            () => rollback(revision),
            '移除这一行',
            true,
          )
        }
        result.append(
          quiet(
            plan.undoUntil > Date.now() ? '撤销修改' : '移除追加的一行',
            () => {
              if (plan.undoUntil <= Date.now()) return remove()
              if (append) return rollback()
              confirmAction(
                '撤销这次代理修改？',
                '只撤销本次计划。新增的页面会移入回收站。如有后续改动，将保留最新内容。',
                () => rollback(),
                '撤销',
              )
            },
            'undo',
          ),
        )
      }
    }
    el.append(result, issue)
  }
  if (plan.status) {
    finished()
    return el
  }
  const canRemember = !!(plan.rememberPage && remember && plan.approval !== 'page')
  if (canRemember) hint.textContent = '记住后，本次对话可继续在此页追加和编辑文字。可在输入框的盾牌菜单关闭。'
  const approve = async (saveConsent = false) => {
    if (el.closest('.bl-readonly')) throw Error('代理当前只读，请先切换审批方式')
    if (Date.now() >= plan.expires) {
      plan.status = '计划已过期'
      finished()
      return
    }
    await clean()
    if (plan.independent && !selection.size) throw Error('请选择至少一条要写入的记录')
    if (shared && !permission.querySelector('input').checked) throw Error('请先核对并勾选目标页面的共享范围')
    const ack = await ai('approve', {
      id: plan.id,
      shared,
      rememberPage: saveConsent && canRemember,
      selected: plan.independent ? [...selection] : undefined,
    })
    if (plan.independent) {
      plan.operations = plan.operations.filter((op: Data) => selection.has(op.record))
      plan.targets = plan.targets.filter(
        (target: Data) => !choices.has(target.id) || selection.has(target.id),
      )
      draft.operations = plan.operations
      draft.selected = undefined
    }
    if (ack.rememberPage) remember?.(ack.rememberPage, plan.audience)
    plan.undoUntil = ack.undoUntil
    plan.status = '已执行'
    const synced = await refreshAfter(ack.rev).catch(() => false)
    stage.settle(draft)
    finished()
    toast(synced ? '已写入笔记，可在这条对话中撤销' : '服务器已写入，等待页面重新同步')
  }
  const confirm = action(canRemember ? '确认并记住本页' : '确认执行', () => approve(canRemember), 'check')
  const once = canRemember ? quiet('仅本次', () => approve(false)) : null
  confirm.classList.add('bl-requires-write')
  once?.classList.add('bl-requires-write')
  function availability() {
    confirm.disabled = !!(
      (plan.independent && !selection.size) ||
      (shared && !permission.querySelector('input').checked)
    )
    if (once) once.disabled = confirm.disabled
  }
  permission.addEventListener('change', availability)
  availability()
  result.append(confirm)
  if (once) result.append(once)
  result.append(
    quiet('放弃', async () => {
      await ai('discard', { id: plan.id })
      plan.status = '已放弃'
      finished()
    }),
  )
  el.append(hint, div('bl-readonly-info bl-sub', '当前为只读模式'))
  if (shared) el.append(permission)
  el.append(result)
  return el
}
export const inChatPage = () => !!document.querySelector('#main > .bl-chat-page')

export function leaveChatPage() {
  if (inChatPage()) hide()
}

export function backToNote() {
  if (history.state?.chatReturn) history.back()
  else leaveChatPage()
}

export function chatPage(id = '', fromHistory = false, options: Data = {}) {
  if (S.team.public) return
  const hash = '#/ai/' + id
  if (!fromHistory && location.hash !== hash) {
    if (inChatPage()) history.replaceState(history.state, '', hash)
    else history.pushState({ boundlessBack: true, chatReturn: location.hash || '#/' }, '', hash)
  }
  void chat(undefined, { ...options, full: true, id }).catch(fail)
}

function chatLayout(caption: string) {
  hide(true)
  sidebarClosedIfNeeded()
  const heading = h('h3', '', caption)
  const content = div('bl-pane-body')
  const bottom = div('bl-pane-foot')
  const head = div('')
  const pane = h(
    'section',
    { class: 'bl-pane', 'data-pane': 'chat', 'aria-label': '无界 AI' },
    head,
    content,
    bottom,
  )
  installPaneResize(pane, pref, preferences)
  function place(wide: boolean, tools: HTMLElement[], floating = false) {
    if (wide) {
      closeInlineWriter()
      S.closePeek()
      S.releaseBlocks?.()
      S.rows.clear()
      S.cell = null
      S.team.following = ''
      document.querySelector('#format')?.replaceChildren()
      document.querySelector('#workspace')?.classList.remove('float')
    }
    head.className = wide ? 'bl-chat-top' : 'bl-row bl-chat-side-head'
    const close = ib('expand', wide ? '返回笔记' : '收起面板', wide ? backToNote : hide, 'bl-chat-collapse')
    if (!wide) close.append(icon('minus'))
    head.replaceChildren(
      ...(wide ? [ib('panel', '打开侧边栏', () => sidebarClosed(false), 'bl-chat-nav', 19)] : []),
      heading,
      grow(),
      ...tools,
      close,
    )
    pane.classList.toggle('bl-chat-page', wide)
    pane.classList.toggle('bl-floating', !wide && floating)
    document.querySelector(wide ? '#main' : '#workspace')!.append(pane)
    renderBar()
    S.team.signal()
  }
  pane.addEventListener('bl:closing', () => {
    if (!pane.classList.contains('bl-chat-page')) return
    queueMicrotask(() => {
      if (inChatPage()) return
      if (location.hash.startsWith('#/ai/')) {
        history.replaceState(null, '', S.pageId ? '#/' + S.pageId : '#/')
      }
      renderBar()
      S.team.signal()
    })
  })
  return { pane, content, bottom, heading, place }
}

export async function chat(sel?: Selection, options: Data = {}) {
  if (S.team.public) return
  if (sel && S.team.info.aiBlocked[sel.page]) return toast('此页已关闭向第三方模型发送内容')
  closeModal()
  dismiss()
  let full = !!options.full
  const refresh = update().catch(fail)
  let agent = options.agent || '',
    chosenModel: Data | undefined = options.provider
      ? { provider: options.provider, model: options.model, reasoningEffort: options.reasoningEffort }
      : undefined
  let chatId = options.id || '',
    skill = '',
    ctx = sel,
    search = !!options.search
  let picks = new Set<string>(options.pages || []),
    dbs = new Set<string>(options.dbs || [])
  let wholePage: string = options.wholePage && picks.has(options.wholePage) ? options.wholePage : ''
  if (wholePage) picks.delete(wholePage)
  let scope: ScopeChoice = wholePage
    ? 'page'
    : sel?.text || agent || options.search || options.dbs?.length
      ? 'off'
      : 'follow'
  let pinnedBlocks: BlockPick | null = null
  let layoutOnly = !!(wholePage && options.layoutOnly)
  let quickTask: QuickTask = ''
  const designPrompt =
    '请美化整页，优化标题层级、留白和配色，适合并排的内容可以分栏。保留原文、链接和数据库。'
  let ctrl: AbortController | null = null
  let uncertain: { id: string; key: string } | undefined
  const caption = agent ? cfg.agents.find((a: Data) => a.id === agent)?.name || '代理' : '无界 AI'
  const view = chatLayout(caption)
  const onDeleted = (e: Event) => {
    if ((e as CustomEvent).detail !== chatId || !paneLive(view.pane)) return
    ctrl?.abort()
    if (full) chatPage()
    else void chat().catch(fail)
  }
  document.addEventListener('bl:chat-deleted', onDeleted)
  view.pane.addEventListener('bl:closing', () => document.removeEventListener('bl:chat-deleted', onDeleted), {
    once: true,
  })
  let locator = ''
  function identify(id: string) {
    locator = id
  }
  identify('')
  function setViewMode(mode: 'side' | 'float' | 'full') {
    if (mode === 'full') {
      if (!full) movePane(true)
      return
    }
    const wantFloat = mode === 'float'
    pref.aiFloat = wantFloat
    preferences()
    if (full) {
      movePane(false, false, wantFloat)
      return
    }
    if (view.pane.classList.contains('bl-floating') !== wantFloat) {
      changePane(view.pane, () => {
        stage.close()
        view.pane.classList.toggle('bl-floating', wantFloat)
      })
    }
  }
  function moreMenu(target: HTMLElement) {
    const isFloating = !full && view.pane.classList.contains('bl-floating')
    const wideScreen = matchMedia('(min-width:981px)').matches
    const copyItem = item(
      'hash',
      '复制会话 ID',
      () => {
        if (!locator) return toast('首条消息送达后就能复制会话 ID')
        void copyText(locator)
      },
      null,
      'bl-copy-chat-id',
    )
    copyItem.setAttribute('aria-disabled', String(!locator))
    pop(
      target,
      [
        copyItem,
        line(),
        ...(wideScreen
          ? [
              item(
                'panelRight',
                '侧边栏',
                () => setViewMode('side'),
                !full && !isFloating ? icon('check', 15) : null,
              ),
              item('gallery', '浮动', () => setViewMode('float'), isFloating ? icon('check', 15) : null),
              item('maximize', '全屏', () => setViewMode('full'), full ? icon('check', 15) : null),
              line(),
            ]
          : []),
        S.team.info.canCreate ? item('bulb', '选择代理', () => agentMenu(target)) : null,
        item('settings', '模型与设置', () => settings()),
      ],
      { width: 204, align: 'right', sheet: true },
    )
  }
  function historyMenu(target: HTMLElement) {
    const find = input('', '搜索历史对话', () => drawList())
    const list = div('bl-options')
    const openSession = (id: string) => {
      dismiss()
      if (id === chatId) return
      if (full) chatPage(id)
      else void chat(undefined, { id }).catch(fail)
    }
    function drawList() {
      list.replaceChildren()
      const q = find.value.trim().toLowerCase()
      const items = cfg.chats.filter((c: Data) => !q || (c.name || '').toLowerCase().includes(q))
      for (const c of items) {
        const edit = async (args: Data) => {
          await update('edit-chat', { id: c.id, ...args })
          if (c.id === chatId) renderIdentity()
          drawList()
        }
        list.append(
          row(
            flex(
              btn(
                c.pinned ? 'star' : 'comment',
                [
                  span('truncate', c.name || '未命名对话'),
                  grow(),
                  c.id === chatId ? icon('check', 15) : null,
                ],
                () => openSession(c.id),
                'item' + (c.id === chatId ? ' selected' : ''),
              ),
            ),
            ib('more', '管理对话', (e: Event, t: HTMLElement) => {
              stop(e)
              pop(
                t,
                [
                  item('hash', '复制会话 ID', () => copyText(c.id)),
                  item('star', c.pinned ? '取消置顶' : '置顶', () => edit({ pinned: !c.pinned })),
                  item('pen', '重命名', () =>
                    promptText('对话名称', c.name, async (name: string) => {
                      await edit({ name })
                    }),
                  ),
                  item('trash', '删除对话', () =>
                    confirmAction(
                      '删除这次对话？',
                      '无法从历史记录恢复。',
                      async () => {
                        await deleteChat(c.id)
                        drawList()
                      },
                      '删除',
                      true,
                    ),
                  ),
                ],
                { width: 196, align: 'right' },
              )
            }),
          ),
        )
      }
      if (!list.childElementCount) list.append(sub(q ? '没有匹配的历史对话' : '暂无历史对话'))
    }
    drawList()
    pop(
      target,
      [
        find,
        list,
        line(),
        item('edit', '开启新对话', () => {
          dismiss()
          if (full) chatPage()
          else void chat().catch(fail)
        }),
      ],
      { width: 300, focus: find, sheet: true, cls: 'bl-history-pop' },
    )
    void update().then(() => {
      if (list.isConnected) drawList()
    })
  }
  function arrange(floating = !!pref.aiFloat) {
    const toolbar = [
      ib('edit', '开启新对话', () => (full ? chatPage() : void chat().catch(fail))),
      ib('more', '更多选项', (_: Event, t: HTMLElement) => moreMenu(t), 'bl-chat-more'),
    ]
    view.place(full, toolbar, floating)
  }
  enterPane(view.pane, () => arrange())
  // Move the existing nodes. Draft text, file handles and the active request stay in this tab.
  function movePane(wide: boolean, openSource = false, floatAfter = false) {
    if (!paneLive(view.pane) || full === wide) return
    const restoreCaret = ask.capture()
    const scroll = ask.scrollTop
    if (wide && scope !== 'off') {
      pinnedBlocks = S.blockSelection?.() || null
      wholePage = wholePage || editing()?.id || ''
    } else if (!wide) {
      if (pinnedBlocks?.page === editing()?.id && !S.blockSelection?.()) {
        const p = editing(),
          bs = p.blocks.filter((b: Data) => pinnedBlocks!.ids.includes(b.id))
        if (bs.length) S.selectBlocks(p, bs[0], bs.at(-1), pinnedBlocks!.ids)
      }
      pinnedBlocks = null
    }
    dismiss()
    changePane(view.pane, () => {
      stage.close()
      if (wide) {
        const hash = '#/ai/' + chatId
        if (history.state?.chatDocked)
          history.replaceState({ boundlessBack: true, chatReturn: location.hash || '#/' }, '', hash)
        else history.pushState({ boundlessBack: true, chatReturn: location.hash || '#/' }, '', hash)
      } else {
        const noteHash = S.pageId ? '#/' + S.pageId : '#/'
        const back = history.state?.chatReturn
        history.replaceState(
          { chatDocked: true },
          '',
          back && back.split('?')[0] === noteHash ? back : noteHash,
        )
      }
      full = wide
      arrange(floatAfter)
      composeLayout()
      draw()
      if (!openSource) {
        ask.focus({ preventScroll: true })
        restoreCaret()
        ask.scrollTop = scroll
      }
    })
  }
  function visit(page: Data, opts?: Data) {
    if (!page || !S.doc.pages[page.id] || S.doc.pages[page.id].trash) return toast('该页面已移除或不再可见')
    if (matchMedia('(min-width:981px)').matches) {
      if (full) movePane(false, true)
      else if (view.pane.classList.contains('bl-floating'))
        changePane(view.pane, () => view.pane.classList.remove('bl-floating'))
    } else if (!full) hide()
    S.navigate(S.doc.pages[page.id], opts)
  }
  view.pane.addEventListener('bl:closing', () => ctrl?.abort())
  const stage = previewStage(view.pane, visit)
  const feed = view.content
  const box = div('bl-askbox')
  const ask = promptField(
    options.prompt || (layoutOnly ? designPrompt : ''),
    full ? '询问无界 AI' : '询问任何问题，输入 @ 引用页面',
    openMention,
  )
  function openMention(page: Data) {
    if (!paneLive(view.pane)) return
    if (full) movePane(false, true)
    S.navigate(page)
    if (matchMedia('(max-width:980px)').matches) {
      view.pane.classList.add('bl-reading-link')
      const back = btn(
        'boundlessAI',
        '返回 AI 对话',
        () => {
          view.pane.classList.remove('bl-reading-link')
          back.remove()
          view.pane.dispatchEvent(new Event('bl:geometry'))
        },
        'btn bl-restore-chat',
      )
      document.querySelector('#workspace')!.append(back)
      view.pane.addEventListener('bl:closing', () => back.remove(), { once: true })
    }
  }
  view.pane.addEventListener('bl:closing', () => ask.closeMenu(), { once: true })
  const chips = div('bl-chiprow'),
    tools = row(),
    info = sub(),
    selectors = row()
  tools.classList.add('bl-compose-actions')
  selectors.classList.add('bl-mode-row')
  const quickPrompts = [
    ['calendar', '日程', '请按优先级和可用时间为我安排日程，列出时间、事项和准备工作。'],
    ['grid', '幻灯片', '请为以下主题写一份逐页的幻灯片大纲，包含标题、要点和演讲提示。'],
    ['table', '表格', '请把以下资料整理成表格，提取关键字段，将缺失的信息留空。'],
    ['search', '研究', '请围绕以下问题整理研究思路，区分已有证据、待验证的假设和下一步。'],
    ['chart', '可视化', '请把以下信息整理成页面图表视图（条形图、柱状图、折线图或环形图），并说明关键结论。'],
  ]
  const files = attachFiles(
    view.pane,
    ask,
    () => !!ctrl,
    () => {
      sendState()
      warn()
    },
  )
  function useDatabaseAgent() {
    if (ctrl || lockedApproval() || policy() === 'readonly') return
    layoutOnly = false
    promptWith('请创建一个数据库，规划合适的属性和视图。用途和资料如下。')
    draw()
    ask.focus()
  }
  function loadAgentScope(person?: Data) {
    if (!person?.fixed) return
    detachPage()
    ctx = undefined
    picks = new Set(person.pages || [])
    dbs = new Set(person.dbs || [])
    if (picks.size === 1) {
      wholePage = person.pages[0]
      picks.delete(wholePage)
      scope = 'page'
    }
  }
  function chooseAgent(person?: Data) {
    if (ctrl || !paneLive(view.pane)) return
    layoutOnly = false
    agent = person?.id || ''
    loadAgentScope(person)
    if (approval === 'review') approval = 'ask'
    chosenModel = person?.provider
      ? { provider: person.provider, model: person.model, reasoningEffort: person.reasoningEffort }
      : undefined
    draw()
    ask.focus()
  }
  function agentMenu(target: HTMLElement) {
    if (ctrl || !S.team.info.canCreate) return
    const list = cfg.agents
      .filter((p: Data) => !p.routine)
      .map((person: Data) =>
        item(
          face(person.avatar || 'classic', 28),
          flex(h('strong', '', person.name), person.description && sub(person.description)),
          () => chooseAgent(person),
          agent === person.id ? icon('check', 15) : null,
        ),
      )
    const current = cfg.agents.find((entry: Data) => entry.id === agent)
    const sources =
      (current?.owner || current?.fixed) && [...(current.pages || []), ...(current.dbs || [])].length
    pop(
      target,
      [
        current?.owner
          ? item('pen', '编辑当前代理', () => S.team.ai.agentEditor(current, chooseAgent))
          : null,
        sources
          ? item('book', '添加代理的 ' + sources + ' 个来源', () => {
              const next = new Set<string>([...picks, ...current.pages]),
                tables = new Set<string>([...dbs, ...current.dbs])
              sourceChooser(
                next,
                tables,
                (a: Set<string>, b: Set<string>) => {
                  picks = a
                  dbs = b
                  draw()
                  ask.focus()
                },
                undefined,
                false,
                current,
              )
            })
          : null,
        item(face('dawn', 28), '无界 AI', () => chooseAgent(), !agent ? icon('check', 15) : null),
        ...list,
        item('plus', '新建代理', () => S.team.ai.agentEditor(undefined, chooseAgent)),
        item('settings', '管理代理', () => settings('代理与任务')),
      ],
      { cls: 'bl-agent-menu', align: 'center', width: 280, sheet: true },
    )
  }
  const mark = btn(null, null, (_: Event, t: HTMLElement) => agentMenu(t), 'bl-chat-mark', '选择或自定义代理')
  const greeting = h('h1', '', '今日事，我来帮。')
  const profileSummary = sub()
  function renameChatPop(target: HTMLElement) {
    if (ctrl) return
    if (!chatId) return toast('首条消息送达后可修改标题')
    const current = cfg.chats.find((c: Data) => c.id === chatId)?.name || ''
    let cancelled = false
    let committed = false
    const field = input(current, '输入对话标题', undefined, { maxlength: 80 })
    const commit = async () => {
      if (cancelled || committed) return
      committed = true
      const next = field.value.trim()
      if (!next || next === current) return
      try {
        await update('edit-chat', { id: chatId, name: next })
        if (paneLive(view.pane)) renderIdentity()
      } catch (err) {
        fail(err)
      }
    }
    field.onkeydown = (e: KeyboardEvent) => {
      if (e.isComposing) return
      if (e.key === 'Enter') {
        e.preventDefault()
        void commit()
        dismiss()
      } else if (e.key === 'Escape') {
        cancelled = true
        dismiss()
      }
    }
    pop(target, [field], {
      width: 276,
      focus: field,
      cls: 'bl-rename-pop',
      close: () => {
        void commit()
      },
    })
    queueMicrotask(() => {
      field.focus({ preventScroll: true })
      field.select()
    })
  }
  function renderIdentity() {
    const person = cfg.agents.find((entry: Data) => entry.id === agent)
    const name = person?.name || '无界 AI'
    const appearance = person ? person.avatar || 'classic' : 'dawn'
    const identity = appearance + String(full)
    if (mark.dataset.person !== identity) {
      mark.dataset.person = identity
      mark.replaceChildren(face(appearance, full ? 64 : 46))
    }
    mark.disabled = !!ctrl || !S.team.info.canCreate
    greeting.textContent = person ? name : '今日事，我来帮。'
    profileSummary.textContent = person?.description || ''
    const activeChat = chatId ? cfg.chats.find((c: Data) => c.id === chatId) : null
    const headingLabel = activeChat?.name || (person ? name : '新的 AI 对话')
    const avatarBtn = btn(
      null,
      face(appearance, 22),
      () => {
        if (!S.team.info.canCreate) return
        S.team.ai.agentEditor(person?.owner ? person : undefined, chooseAgent)
      },
      'bl-head-avatar',
      person?.owner ? '编辑当前代理' : '新建或编辑代理',
    )
    avatarBtn.disabled = !!ctrl || !S.team.info.canCreate
    const titleBtn = btn(
      null,
      span('truncate', headingLabel),
      (_: Event, t: HTMLElement) => renameChatPop(t),
      'btn bl-head-title',
      chatId ? '修改当前对话标题' : '首条消息送达后可修改标题',
    )
    titleBtn.disabled = !!ctrl
    const historyBtn = ib(
      'down',
      '展开历史会话',
      (_: Event, t: HTMLElement) => historyMenu(t),
      'bl-head-history',
      14,
    )
    historyBtn.disabled = !!ctrl
    view.heading.replaceChildren(div('bl-head-group', avatarBtn, titleBtn, historyBtn))
  }
  let approval = 'ask'
  function activePersona() {
    return agent ? cfg.agents.find((entry: Data) => entry.id === agent) : undefined
  }
  const lockedApproval = () =>
    cfg.defaults.approval === 'readonly' ||
    activePersona()?.allowEdits === false ||
    (scope !== 'off' && sourcePage() ? !S.team.canEdit(sourcePage()) : !S.team.info.canCreate)
  const consents = new Map<string, string>()
  const consentTarget = () => (scope === 'off' ? '' : sourcePage()?.id || '')
  const policy = () =>
    lockedApproval()
      ? 'readonly'
      : approval === 'ask' && !agent && consents.has(consentTarget())
        ? 'page'
        : approval
  function allowPage(id: string, audience: string) {
    consents.set(id, audience)
    approval = 'ask'
    if (paneLive(view.pane)) draw()
  }
  const modes = [
    ['readonly', '只读', '只查找和回答，不修改笔记'],
    ['ask', '每次确认', '每次写入前显示预览，等你确认'],
    ['page', '本页已允许', '仅此对话可直接追加或编辑本页文字。切换为每次确认即可关闭。'],
    ['review', '为我审核', '仅自动执行明确提出的单项私人新增，其他操作先确认'],
  ]
  function approvalButton() {
    const current = modes.find(([id]) => id === policy())!
    return btn(
      null,
      full
        ? [span('truncate', current[1]), icon('down', 12)]
        : [icon('shield', 17), policy() === 'ask' ? null : span('truncate', current[1])],
      (_: Event, target: HTMLElement) => {
        const menu = div('bl-approval-menu')
        const available = cfg.reviewModes || ['readonly', 'ask']
        for (const [key, name, detail] of modes) {
          if (agent && (key === 'review' || key === 'page')) continue
          if (key === 'page' && !consents.has(consentTarget())) continue
          const enabled =
            (available.includes(key) || key === 'page') && (!lockedApproval() || key === 'readonly')
          const line = item(
            null,
            div('bl-grow', h('strong', '', name), sub(detail)),
            async () => {
              if (key === policy()) return
              const pid = consentTarget()
              if (key !== 'page' && pid && consents.has(pid)) {
                const prevConsent = consents.get(pid)!
                const prevApproval = approval
                consents.delete(pid)
                approval = key
                draw()
                if (chatId) {
                  try {
                    await ai('forget-edit', { chat: chatId, page: pid })
                  } catch (err) {
                    consents.set(pid, prevConsent)
                    approval = prevApproval
                    if (paneLive(view.pane)) draw()
                    fail(err)
                    return
                  }
                }
              }
              approval = key === 'page' ? 'ask' : key
              draw()
              ask.focus()
            },
            key === policy() ? icon('check', 16) : null,
          )
          line.disabled = !enabled
          line.setAttribute('aria-label', name)
          menu.append(line)
        }
        const reason =
          activePersona()?.allowEdits === false
            ? '此代理已设为只读'
            : lockedApproval()
              ? '账号权限只允许读取'
              : agent
                ? '代理写入前需要你确认。'
                : '新对话默认每次确认。审核模式仅在本次对话中生效。'
        pop(target, [menu, sub(reason)], { width: 318, above: true, sheet: true, cls: 'bl-approval-pop' })
      },
      'btn small bl-review' + (!full && policy() !== 'ask' ? ' explicit' : ''),
      '代理审批 · ' + current[1],
    )
  }
  let prefix = ''
  function promptWith(instruction: string) {
    if (ctrl) return
    const previous = prefix
    prefix = instruction + '\n'
    ask.replaceLead(previous, prefix)
    ask.dispatchEvent(new Event('input'))
    ask.focus()
    ask.atEnd()
  }
  const chunks = check('仅检索相关片段', search, (yes: boolean) => {
    search = yes
    updateSource()
    warn()
  })
  const warn = () => {
    const src = sourceFor(ask.value)
    const planned = policy()
    const detail =
      quickTask === 'research'
        ? '深度剖析 · 可调用只读子代理核对资料，按实际请求计费'
        : src.missing
          ? '请先在左侧拖选区块'
          : search && !src.ids.length
            ? '仅检索相关片段 · 此次只读'
            : quickTask === 'answer'
              ? '此次只读 · 不会修改笔记'
              : planned === 'readonly'
                ? '代理只读 · 不会修改笔记'
                : layoutOnly
                  ? '仅调整排版 · 不改文字 · 确认后应用'
                  : planned === 'page' && src.id
                    ? '已允许本次对话编辑此页文字 · 点击盾牌关闭'
                    : planned === 'review'
                      ? agent || skill || ctx?.text || files.names().length || !!chatId
                        ? '本次使用了附加材料、历史、技能或代理指令 · 写入前需要确认'
                        : '仅自动新增一项低风险私人内容 · 其余操作先确认'
                      : src.ids.length
                        ? '仅处理选中的 ' + src.ids.length + ' 个区块 · 修改前先确认'
                        : '仅使用已选来源 · 所有修改先预览'
    info.textContent = (active('agent', chosenModel) ? '' : '请先选择可用模型 · ') + detail
  }
  const addChip = (name: string, erase: () => void, glyph?: string) => {
    const b = btn(
      null,
      [glyph ? icon(glyph, 15) : null, span('truncate', name), icon('x', 13)],
      () => {
        erase()
        draw()
      },
      'btn small bl-chip',
      '移除 ' + name,
    )
    chips.append(b)
  }
  function availablePage(p?: Data) {
    return (
      !!p && !p.trash && !S.team.public && !S.team.info.aiBlocked[p.id] && agentCanRead(activePersona(), p)
    )
  }
  function canDesign(p?: Data) {
    return availablePage(p) && !lockedApproval() && policy() !== 'readonly' && S.team.canEdit(p)
  }
  function detachPage() {
    wholePage = ''
    pinnedBlocks = null
    layoutOnly = false
    scope = 'off'
  }
  function sourcePage() {
    const page = wholePage ? S.doc.pages[wholePage] : !full ? editing() : undefined
    return availablePage(page) ? page : undefined
  }
  function blockPick(): BlockPick | null {
    return full ? pinnedBlocks : S.blockSelection?.() || null
  }
  function sourceFor(task: string) {
    const page = sourcePage()
    return scopeFor(task, page?.id || '', blockPick(), scope)
  }
  function attachPage(pid: string, design = false) {
    if (ctrl || !paneLive(view.pane)) return false
    const p = S.doc.pages[pid]
    if (!availablePage(p)) {
      toast('这个页面已禁止 AI 访问或不可用')
      return false
    }
    if (design && !canDesign(p)) {
      toast('当前页面或代理仅可读取')
      return false
    }
    wholePage = pid
    scope = 'page'
    picks.delete(pid)
    search = false
    chunks.querySelector('input').checked = false
    layoutOnly = design
    if (design) {
      if (!ask.value.trim()) promptWith(designPrompt)
    }
    draw()
    ask.focus({ preventScroll: true })
    return true
  }
  const sourceControl = btn(null, '', (_e: Event, t: HTMLElement) => sourceMenu(t), 'btn small bl-scope')
  function updateSource() {
    const target = sourceFor(ask.value)
    const caption = target.missing
      ? '未选区块'
      : !target.id
        ? '不附页'
        : target.ids.length
          ? target.ids.length + ' 块'
          : search
            ? '片段'
            : '整页'
    const name = target.id ? title(S.doc.pages[target.id]) : ''
    const detail = caption + (name ? ' · ' + name : '')
    if (sourceControl.dataset.state === detail) return
    sourceControl.dataset.state = detail
    sourceControl.setAttribute('aria-label', 'AI 范围 · ' + detail)
    sourceControl.setAttribute('aria-haspopup', 'dialog')
    sourceControl.dataset.tip =
      (!target.id
        ? '没有随附当前页'
        : target.ids.length
          ? '只发送选中区块 · ' + name
          : '随消息发送整页 · ' + name) + '\n点击切换范围'
    sourceControl.classList.toggle('narrowed', !!target.ids.length || target.missing)
    sourceControl.replaceChildren(
      icon(target.ids.length ? 'checkSquare' : target.id ? 'page' : 'minus', 14),
      span('truncate', caption),
      icon('down', 12),
    )
  }
  function sourceMenu(t: HTMLElement) {
    const p = sourcePage() || editing()
    const page = availablePage(p) ? p : undefined
    const sel = blockPick()
    const count = page && sel?.page === page.id ? sel!.ids.length : 0
    const entries = [
      ['follow', '跟随左侧', '有选区时仅处理选中的区块，否则处理整页'],
      ['page', '当前整页', page ? title(page) : '本页不允许 AI 访问'],
      ['blocks', '所选区块', count ? '只处理选中的 ' + count + ' 个区块' : '请在左侧拖动鼠标选择区块'],
      ['off', '不附带页面', '仅发送指令和你添加的材料'],
    ] as const
    pop(
      t,
      [
        ...entries.map(([key, caption, desc]) => {
          const line = item(
            null,
            flex(h('strong', '', caption), sub(desc)),
            () => {
              if (key === 'off') detachPage()
              else {
                scope = key
                if (page) {
                  wholePage = full || key === 'page' ? page.id : ''
                  picks.delete(page.id)
                }
                search = false
                chunks.querySelector('input').checked = false
                if (key !== 'page') layoutOnly = false
              }
              draw()
              ask.focus({ preventScroll: true })
            },
            scope === key ? icon('check', 16) : null,
          )
          line.disabled = (key === 'blocks' && !count) || (key !== 'off' && !page)
          return line
        }),
        line(),
        item('search', '其他页面或数据库', choose),
        sub(
          activePersona()?.fixed
            ? '仅使用授权范围内已选择的来源，不会自动添加子页或数据库。'
            : '整页可按需读取子页和自有数据库。选区、仅排版和 @ 引用不会自动附带其他资料。',
        ),
      ],
      { width: 308, above: true, sheet: true, cls: 'bl-approval-pop bl-scope-pop' },
    )
  }
  function drawPage() {
    if (full && wholePage && scope !== 'off') {
      addChip(title(S.doc.pages[wholePage]), detachPage)
    }
    if (layoutOnly)
      addChip('仅排版', () => {
        layoutOnly = false
      })
    updateSource()
  }
  view.pane.addEventListener('bl:ask-selection', () => {
    const picked = S.blockSelection?.()
    if (!picked || picked.page !== editing()?.id || !availablePage(editing())) return
    if (full) movePane(false)
    ctx = undefined
    scope = 'follow'
    wholePage = ''
    layoutOnly = false
    search = false
    picks.delete(picked.page)
    draw()
    ask.focus({ preventScroll: true })
  })
  view.pane.addEventListener('bl:selection', () => {
    if (full) return
    const selection = S.blockSelection?.()
    if (selection && selection.page === editing()?.id && scope !== 'off') {
      search = false
      chunks.querySelector('input').checked = false
      picks.delete(selection.page)
      if (wholePage && wholePage !== selection.page) wholePage = ''
      if (scope === 'page') scope = 'follow'
      layoutOnly = false
    }
    updateSource()
    warn()
  })
  view.pane.addEventListener('bl:page-change', () => {
    const previous = wholePage
    if (wholePage && editing()?.id !== wholePage) wholePage = ''
    if (scope !== 'off' && (!wholePage || previous !== wholePage)) scope = 'follow'
    pinnedBlocks = null
    layoutOnly = false
    draw()
  })
  function voice() {
    return S.team.ai.voice((s: string) => {
      if (!s || !paneLive(view.pane)) return
      ask.appendText(s)
      ask.dispatchEvent(new Event('input'))
    })
  }
  function sendState() {
    const sendButton = tools.querySelector('.bl-submit')
    if (sendButton) {
      sendButton.disabled = !!files.problem() || (!ask.value.trim() && !(ctx?.text && skill))
      sendButton.dataset.tip = files.problem() || '发送消息'
    }
  }
  function draw() {
    if (!wholePage || policy() === 'readonly') layoutOnly = false
    view.pane.classList.toggle('bl-readonly', policy() === 'readonly')
    renderIdentity()
    chips.replaceChildren()
    drawPage()
    if (ctx?.text) addChip('选区 · ' + ctx.text.length + ' 字', () => (ctx = undefined))
    for (const id of picks) if (id !== wholePage) addChip(title(S.doc.pages[id]), () => picks.delete(id))
    for (const id of dbs) addChip(S.doc.dbs[id]?.title || '数据库', () => dbs.delete(id), 'table')
    if (quickTask)
      addChip(quickTask === 'research' ? '深度剖析' : '本次只读', () => {
        quickTask = ''
      })
    if (skill) addChip(cfg.skills.find((s: Data) => s.id === skill)?.name || skill, () => (skill = ''))
    const chooseModel = (v: Data) => {
      chosenModel = v
      draw()
    }
    const effort = effortPicker('agent', chosenModel, chooseModel)
    const modelPicker = picker('agent', chosenModel, chooseModel)
    selectors.replaceChildren(modelPicker)
    selectors.classList.toggle('bl-model-only', !effort)
    if (effort) selectors.append(effort)
    if (!active('agent', chosenModel)) selectors.append(ib('settings', '添加模型', () => settings()))
    const add = ib('plus', '添加上下文', (_: unknown, t: HTMLElement) => menu(t), '', 20)
    tools.replaceChildren(
      add,
      approvalButton(),
      ...(!full || wholePage ? [sourceControl] : []),
      grow(),
      selectors,
      ctrl
        ? ib('x', '停止生成', () => ctrl?.abort(), 'bl-stop')
        : ib('arrow', '发送消息', () => submit(), 'bl-submit'),
    )
    chunks.hidden = !search && !picks.size && !dbs.size
    chunks.querySelector('input').checked = search
    for (const control of view.bottom.querySelectorAll(
      'button:not(.bl-stop,.bl-chat-mark,.bl-file-open),select,input',
    )) {
      control.disabled = !!ctrl
    }
    files.tray.querySelectorAll('.bl-file-open').forEach((b: HTMLButtonElement) => {
      b.disabled = !!ctrl || !!b.closest('.failed,.reading')
    })
    sendState()
    warn()
    refreshPanelContent(view.pane)
  }
  function choose() {
    sourceChooser(
      picks,
      dbs,
      (a: Set<string>, b: Set<string>) => {
        picks = a
        dbs = b
        if (!full && editing() && a.has(editing().id)) attachPage(editing().id)
        draw()
        ask.focus()
      },
      undefined,
      false,
      activePersona(),
    )
  }
  function menu(target: HTMLElement) {
    pop(
      target,
      [
        availablePage(editing())
          ? item('page', full ? '添加「' + title(editing()) + '」' : '添加当前页面', () =>
              attachPage(editing()?.id),
            )
          : null,
        canDesign(editing()) ? item('palette', '美化整页', () => attachPage(editing()?.id, true)) : null,
        item('search', '选择笔记或数据库', choose),
        !lockedApproval() && policy() !== 'readonly'
          ? item('table', '用代理创建数据库', () => useDatabaseAgent())
          : null,
        item('at', '引用页面', () => ask.insertMention()),
        item('audio', '语音输入', voice),
        S.team.info.canCreate ? item('routine', '安排任务', () => schedule()) : null,
        item('clip', '添加文件或照片', files.pick),
        toggle('流式显示代理回复', pref.aiAgentStream !== false, (value: boolean) => {
          pref.aiAgentStream = value
          preferences()
        }),
        item('grid', '使用技能', () => skillsPop(ask)),
        S.team.info.canCreate ? item('bulb', '选择代理', () => agentMenu(ask)) : null,
      ],
      { width: 245, above: true, sheet: true },
    )
  }
  function skillsPop(target: HTMLElement) {
    pop(
      target,
      [
        ...skills('chat').map((s) =>
          item('bulb', s.name, () => {
            skill = s.id
            ask.removeSlash()
            draw()
            ask.focus()
          }),
        ),
        item('plus', '管理技能', () => settings('技能')),
      ],
      { width: 224, above: true, sheet: true },
    )
  }
  ask.addEventListener('input', (e) => {
    if ((e as InputEvent).isComposing) return
    updateSource()
    if (ctrl) return
    if (!ask.value.startsWith(prefix)) {
      prefix = ''
      if (quickTask) {
        quickTask = ''
        draw()
      }
    }
    warn()
    if (quickTask && !ask.value.trim()) quickTask = ''
    sendState()
    if (ask.value === '/') skillsPop(ask)
  })
  ask.onkeydown = (e: KeyboardEvent) => {
    if (e.isComposing || e.key !== 'Enter' || ctrl) return
    const sendKey = pref.enterNewline ? (e.metaKey || e.ctrlKey) : !e.shiftKey
    if (sendKey) {
      stop(e)
      void submit()
    }
  }
  function recall(message: string) {
    if (ctrl) return
    const put = () => {
      ask.value = message
      ask.dispatchEvent(new Event('input'))
      ask.focus()
      toast('已放回指令，请核对模型和附加材料后发送')
    }
    if (ask.value.trim() && ask.value !== message)
      confirmAction('替换输入框里的草稿？', '保留当前选择的资料和模型，只替换指令。', put, '替换')
    else put()
  }
  function answerNode(entry: Data, prior: string, recent = false, draft?: Draft, history?: HTMLElement) {
    const body = div('bl-message', history || previousTrace(entry, visit))
    if (entry.historyCompacted)
      body.append(sub('长对话已压缩 · 保留开头、近期问答及相关内容，原记录仍可查看'))
    if (entry.historyRestricted) body.append(sub('部分历史涉及受限来源，未发送给模型'))
    if (entry.skippedRecords) body.append(sub('已跳过 ' + entry.skippedRecords + ' 条受保护记录'))
    const prose = richAnswer(entry.text)
    body.append(prose)
    if (entry.sources?.length || entry.citations?.length) {
      const refs = div('bl-chiprow')
      const cited = new Set<string>()
      for (const hit of entry.citations || []) {
        const page = S.doc.pages[hit.page]
        if (page) {
          refs.append(
            quiet(
              '[' + hit.number + '] ' + title(page),
              () => {
                visit(page, { block: hit.block || undefined })
              },
              'link',
            ),
          )
          cited.add(hit.page)
        }
      }
      for (const id of entry.sources || []) {
        if (cited.has(id)) continue
        const p = S.doc.pages[id]
        if (p) refs.append(quiet(title(p), () => visit(p), 'page'))
      }
      if (refs.children.length) {
        const count = refs.children.length
        refs.classList.add('bl-answer-links')
        const summary = h('summary', '', icon('page', 13), span('', '参考页面 · ' + count), icon('right', 12))
        const details = h('details', { class: 'bl-refs' }, summary, refs)
        body.append(details)
      }
    }
    // A pre-upgrade reply may contain only a mockup. Attaching the original
    // page and running the request again requires an explicit user click.
    const original = entry.sources?.length === 1 ? S.doc.pages[entry.sources[0]] : undefined
    if (
      !entry.plan &&
      entry.mode === 'chat' &&
      !entry.readonly &&
      original &&
      canDesign(original) &&
      pageIntent(prior).layout &&
      !/(?:所选|选中|这几块|选区|selection|selected)/i.test(prior)
    ) {
      const retryLayout = quiet(
        '在「' + title(original) + '」生成排版预览',
        () => {
          if (ctrl) return
          if (
            ask.value.trim() ||
            files.names().length ||
            picks.size ||
            dbs.size ||
            skill ||
            ctx?.text ||
            agent ||
            (wholePage && wholePage !== original.id) ||
            quickTask
          ) {
            toast('请先处理当前草稿和附加材料，再重试排版')
            return
          }
          if (!canDesign(S.doc.pages[original.id])) return toast('当前页不可编辑或已关闭 AI')
          ask.value = prior
          ask.dispatchEvent(new Event('input'))
          if (!attachPage(original.id, true)) return
          void submit()
        },
        'palette',
      )
      retryLayout.classList.add('bl-retry-layout', 'bl-requires-write')
      body.append(retryLayout)
    }
    if (entry.plan) {
      const plan = entry.plan
      const card = planNode(plan, stage, draft, allowPage)
      body.append(card)
      // Status text comes from the persisted result, even if a provider anticipated a second approval.
      if (
        plan.operations.length === 1 &&
        appendTarget(plan.operations) &&
        /待(?:确认|审核|批准)|等待.{0,8}(?:确认|审核|批准)|请.{0,6}(?:同意|确认|批准)|(?:确认|批准|审核)后|pending (?:approval|review)|please (?:approve|confirm)/i.test(
          entry.text,
        )
      ) {
        const syncProse = () => {
          if (!['已执行', '已撤销'].includes(plan.status)) return
          entry.text = plan.operations[0].arguments.markdown
          prose.replaceChildren(...Array.from(richAnswer(entry.text).childNodes))
        }
        card.addEventListener('bl:result', syncProse)
        syncProse()
      }
    }
    const actions = div(
      'bl-actions',
      quiet('复制', () => copyText(entry.text), 'duplicate'),
    )
    if (prior) actions.append(quiet('重新提问', () => recall(prior), 'refresh'))
    const writeActions = div('bl-actions bl-requires-write')
    if (recent && ctx) {
      const chosen = ctx
      const p = S.doc.pages[chosen.page]
      if (p && S.team.canEdit(p))
        writeActions.append(
          quiet('替换选区', () => applyResult(chosen, entry.text, 'replace')),
          quiet('插入下方', () => applyResult(chosen, entry.text, 'below')),
        )
    }
    const canAppend = (p: Data) => p && !p.database && !p.trash && !p.locked && S.team.canEdit(p)
    const appendTo = (page: Data) => {
      if (!canAppend(page)) return toast('此页不可编辑')
      confirmAction(
        '插入「' + title(page) + '」？',
        '将在该页面末尾增加回复内容。能查看这页的人也能看到回复。',
        async () => {
          await checkAiWrite(page.id)
          const target = S.doc.pages[page.id]
          if (!canAppend(target)) return toast('此页不可编辑')
          change('插入 AI 回复', () => target.blocks.push(...parseMarkdown(entry.text)), true, target)
        },
        '插入',
      )
    }
    if (full)
      writeActions.append(
        quiet('插入到页面', () => S.pickPage('选择要插入的页面', appendTo, canAppend), 'page'),
      )
    else if (canAppend(editing())) writeActions.append(quiet('插入页尾', () => appendTo(editing())))
    actions.append(writeActions)
    body.append(actions)
    return body
  }
  async function submit(forced: QuickTask = quickTask) {
    if (ctrl) return
    if (files.problem()) return toast(files.problem())
    const task = ask.value.trim()
    if (!forced && !quickTask && S.team.info.canCreate && routineTime(task).requested) {
      schedule()
      return
    }
    try {
      if (!task && !(ctx?.text && skill)) {
        ask.focus()
        return
      }
      const parts = ask.snapshot()
      const references = parts.flatMap((part) => (typeof part === 'string' ? [] : [part.id]))
      const approved = new Set([...picks, ...references])
      const source = sourceFor(task)
      if (source.missing) throw Error('尚未选中区块，请先在左侧拖选，或切换到整页')
      if (source.id) approved.add(source.id)
      const wantsSearch = search && !source.ids.length
      if (wantsSearch && !approved.size && !dbs.size) {
        choose()
        return
      }
      const batch = files.snapshot()
      const selected = [ctx?.text, ...batch.text].filter(Boolean).join('\n')
      if (selected.length > 180000) throw Error('所选材料超过 18 万字，请减少文件后再试')
      const turn = agentTurn(policy(), forced, wantsSearch)
      const persona = activePersona()
      if (agent && !persona) throw Error('此代理已停用或不再与你共享，请重新选择')
      if (
        persona?.fixed &&
        ([...approved].some((id) => !availablePage(S.doc.pages[id])) ||
          [...dbs].some((id) => !persona.dbs?.includes(id)))
      )
        throw Error('有来源不在当前代理的授权范围内，请移除后再发送')
      const profile = needModel('agent', chosenModel)
      const target = wantsSearch ? '' : source.id
      const design = !!target && turn.approval !== 'readonly' && layoutOnly
      const expanded = requestScope(
        S.doc,
        S.team.info.aiBlocked,
        source.id,
        !persona?.fixed && !!target && !source.ids.length && !design && !layoutOnly && !source.design,
        approved,
        dbs,
      )
      const sentPages = expanded.pages
      const sentDbs = expanded.dbs
      if (expanded.omitted)
        toast('已达范围上限，仅包含 ' + sentPages.length + ' 页和 ' + sentDbs.length + ' 个数据库')
      ctrl = new AbortController()
      draw()
      await clean()
      if (!paneLive(view.pane) || ctrl.signal.aborted) return
      const check = sourceFor(task)
      if (
        sentPages.some((id) => !availablePage(S.doc.pages[id])) ||
        source.id !== check.id ||
        source.ids.join(',') !== check.ids.join(',')
      )
        throw Error('页面、选区或权限已变化，请核对后重新发送')
      const sent = () => {
        batch.detach()
        stage.close()
        feed.querySelector('.bl-hello')?.remove()
        if (ask.value.trim() === task) {
          ask.value = ''
          ask.closeMenu()
          prefix = ''
        }
        view.pane.classList.remove('bl-start')
      }
      if (!chatId || stage.isOpen() || ask.offsetHeight > 60) changePane(view.pane, sent)
      else sent()
      const message = task || cfg.skills.find((s: Data) => s.id === skill)?.name
      const status = sub('正在连接模型…'),
        out = div('bl-text')
      status.classList.add('bl-chat-status')
      status.setAttribute('role', 'status')
      const draft: Draft = { operations: [] }
      const log = trace(agent, undefined, visit)
      log.root.hidden = true
      const open = quiet('查看生成中的预览', () => stage.show(draft, true), 'eye')
      open.hidden = true
      const progress = stack(log.root, status, open, out)
      progress.classList.add('bl-progress')
      const bubble = div('bl-bubble', message)
      if (target)
        bubble.prepend(
          div(
            'bl-attached-names',
            row(
              icon('page', 14),
              span(
                'truncate',
                (source.ids.length ? source.ids.length + ' 个区块 · ' : design ? '仅排版 · ' : '整页 · ') +
                  title(S.doc.pages[target]),
              ),
            ),
          ),
        )
      if (sentPages.length > (target ? 1 : 0) || sentDbs.length || expanded.omitted)
        bubble.append(
          sub(
            '可按需读取 ' +
              sentPages.length +
              ' 页 · ' +
              sentDbs.length +
              ' 个数据库' +
              (expanded.omitted ? ' · 部分来源超出上限' : ''),
          ),
        )
      if (batch.names.length)
        bubble.prepend(
          div(
            'bl-attached-names',
            ...batch.names.map((name) => row(icon('clip', 14), span('truncate', name))),
          ),
        )
      feed.append(bubble, progress)
      const modelRequest: Data = {
        ...profile,
        ...turn,
        prompt: message,
        skill,
        selected,
        images: batch.images,
        agentStream: pref.aiAgentStream !== false,
        runId: uid(),
        pages: sentPages,
        blockIds: target && source.ids.length ? source.ids : undefined,
        wholePage: target || undefined,
        layoutOnly: design || undefined,
        dbs: sentDbs,
        explicitDbs: [...dbs],
        search: wantsSearch,
        originPage: ctx?.page,
        remember: true,
        chat: chatId || undefined,
        agent: agent || undefined,
      }
      const signature = ['review', 'page'].includes(modelRequest.approval)
        ? JSON.stringify({ ...modelRequest, runId: undefined })
        : ''
      if (signature && uncertain?.key === signature) modelRequest.runId = uncertain.id
      if (!chatId && locator) modelRequest.retryChat = locator
      try {
        let follow = true,
          frame = 0,
          answer = ''
        feed.scrollTop = feed.scrollHeight
        const scrolled = () => {
          follow = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 64
        }
        feed.addEventListener('scroll', scrolled, { passive: true })
        const paint = () => {
          frame = 0
          if (answer) {
            status.hidden = true
            out.textContent = answer
          }
          if (follow) feed.scrollTop = feed.scrollHeight
        }
        const response = await stream(
          modelRequest,
          ctrl.signal,
          (s) => {
            answer = s
            if (!frame) frame = requestAnimationFrame(paint)
          },
          (step, event) => {
            if (!paneLive(view.pane)) return
            if (event) {
              log.root.hidden = false
              if (event.kind !== 'review' && answer) {
                answer = ''
                out.textContent = ''
              }
              log.step(event)
              if (event.draft) {
                draft.operations.push(event.draft)
                open.hidden = false
                stage.show(draft)
              }
              status.hidden = true
            } else status.textContent = step
            if (follow) feed.scrollTop = feed.scrollHeight
          },
          identify,
        )
          .catch(async (error: unknown) => {
            if (!signature || !paneLive(view.pane)) throw error
            // The commit and history record share one transaction. Recover that result
            // after a lost final packet without asking the provider to run a second time.
            uncertain = { id: modelRequest.runId, key: signature }
            const receipt = await ai(
              'review-result',
              { runId: modelRequest.runId },
              AbortSignal.timeout(5000),
            ).catch(() => null)
            if (receipt?.response) return receipt.response
            if (receipt?.applied) throw Error('这项新增已处理，对话记录已移除。请检查笔记')
            if (!receipt && draft.operations.length) throw Error('暂时无法核对写入状态。请联网后查看对话历史')
            throw error
          })
          .finally(() => {
            cancelAnimationFrame(frame)
            paint()
            feed.removeEventListener('scroll', scrolled)
          })
        if (!paneLive(view.pane)) return
        uncertain = undefined
        chatId = response.chat
        identify(chatId)
        if (full && chatId) history.replaceState(history.state, '', '#/ai/' + chatId)
        void update().then(() => {
          if (paneLive(view.pane)) renderIdentity()
        })
        if (response.forgetPage) {
          consents.delete(response.forgetPage)
          draw()
        }
        if (response.plan?.automatic && response.plan.status === '已执行') {
          draft.operations = response.plan.operations
          const synced = await refreshAfter(response.plan.revision).catch(() => false)
          if (!paneLive(view.pane)) return
          stage.settle(draft)
          toast(synced ? '已写入笔记，可在这条对话中撤销' : '服务器已写入，等待页面重新同步')
        }
        if (!response.plan) stage.cancel(draft)
        log.finish()
        progress.replaceWith(
          answerNode({ ...response, text: response.answer }, message, true, draft, log.root),
        )
        stage.update(draft)
        if (follow) feed.scrollTop = feed.scrollHeight
        skill = ''
        quickTask = ''
        layoutOnly = false
      } catch (e: any) {
        if (!paneLive(view.pane)) return
        stage.cancel(draft)
        log.finish(true)
        open.hidden = true
        status.classList.remove('bl-chat-status')
        status.hidden = false
        out.replaceChildren()
        status.textContent = e.name === 'AbortError' ? '已停止生成' : e.message
        if (!ask.value) {
          ask.restore(parts)
          batch.restore()
          ask.atEnd()
        }
      }
    } catch (e: any) {
      fail(e)
    } finally {
      ctrl = null
      if (paneLive(view.pane)) draw()
    }
  }
  view.pane.addEventListener('bl:models', draw)
  view.pane.addEventListener('bl:presence', draw)
  function composeLayout() {
    selectors.classList.toggle('bl-chat-selectors', full)
    tools.classList.toggle('bl-chat-tools', full)
    feed.querySelector('.bl-hello')?.remove()
    const blank = !chatId && !feed.children.length
    view.pane.classList.toggle('bl-start', full && blank)
    const optionsRow = row(chunks)
    optionsRow.classList.add('bl-chat-options')
    if (full) {
      box.replaceChildren(files.tray, chips, ask, tools)
      view.bottom.replaceChildren(
        div('bl-welcome', mark, greeting, profileSummary),
        box,
        optionsRow,
        info,
        div(
          'bl-chat-prompts',
          quickPrompts.map(([ic, name, prompt]) => btn(ic, name, () => promptWith(prompt), 'btn', '', 17)),
        ),
      )
    } else {
      box.replaceChildren(files.tray, chips, ask, tools)
      view.bottom.replaceChildren(box, optionsRow, info)
      if (blank) welcomeSide()
    }
    const promptLabel = full ? '询问无界 AI' : '询问任何问题，输入 @ 引用页面'
    ask.setAttribute('data-placeholder', promptLabel)
    ask.setAttribute('aria-label', promptLabel)
  }
  composeLayout()
  draw()
  void refresh.then(() => {
    if (
      paneLive(view.pane) &&
      !ctrl &&
      !tools.contains(document.activeElement) &&
      !document.querySelector('#pop>*')
    )
      draw()
  })
  if (chatId) {
    ask.disabled = true
    const loading = sub('正在打开对话…')
    feed.append(loading)
    let data: Data
    try {
      data = await ai('chat', { id: chatId })
    } catch (error) {
      if (paneLive(view.pane)) {
        loading.textContent = '无法打开这段对话'
        feed.append(quiet('新建对话', () => chatPage(), 'edit'))
        fail(error)
      }
      return
    }
    if (!paneLive(view.pane)) return
    ask.disabled = false
    loading.remove()
    identify(chatId)
    for (const [id, audience] of Object.entries(data.pageConsent || {})) consents.set(id, String(audience))
    const last = data.messages.at(-1)
    const profile = last?.agent
    approval = last?.readonly && !last?.transientReadOnly ? 'readonly' : 'ask'
    draw()
    if (profile) {
      await refresh
      if (!paneLive(view.pane)) return
      if (cfg.agents.some((a: Data) => a.id === profile)) {
        agent = profile
        const persona = cfg.agents.find((a: Data) => a.id === agent)
        loadAgentScope(persona)
        if (persona?.owner && persona.provider)
          chosenModel = {
            provider: persona.provider,
            model: persona.model,
            reasoningEffort: persona.reasoningEffort,
          }
        draw()
      }
    }
    let previous = ''
    for (const m of data.messages) {
      if (m.role === 'user') previous = m.text
      feed.append(m.role === 'user' ? div('bl-bubble', m.text) : answerNode(m, previous))
    }
    feed.scrollTop = feed.scrollHeight
  }
  function schedule() {
    if (!S.team.info.canCreate) return toast('定时任务仅限成员使用')
    const text = ask.value.trim()
    const timing = routineTime(text)
    const ids = new Set([
      ...picks,
      ...ask.snapshot().flatMap((part) => (typeof part === 'string' ? [] : [part.id])),
    ])
    const page = sourceFor(text)
    // A selection must never silently become an entire page in a routine.
    if (page.id && !page.ids.length && !page.missing) ids.add(page.id)
    const sources = [...ids].filter(
      (id) => availablePage(S.doc.pages[id]) && S.team.role(S.doc.pages[id]) === 5,
    )
    const tables = [...dbs].filter((id) => {
      const p = S.doc.pages[S.doc.dbs[id]?.page]
      return availablePage(p) && S.team.role(p) === 5
    })
    S.team.ai.agentEditor({
      ...active('agent', chosenModel),
      name: text ? Array.from(text.replace(/\s+/g, ' ')).slice(0, 45).join('') : '',
      instruction: text,
      trigger: 'schedule',
      next: timing.next,
      weekdays: timing.weekdays,
      interval: timing.interval,
      enabled: false,
      pages: sources,
      dbs: tables,
      partialSource:
        !!page.ids.length ||
        page.missing ||
        !!ctx?.text ||
        !!files.names().length ||
        ids.size > sources.length ||
        tables.length < dbs.size,
    })
  }
  function welcomeSide() {
    const use = (command: string, forced: 'answer' | 'research' = 'answer') => {
      if (ctrl) return
      const p = editing()
      if (!availablePage(p)) return toast('当前页面不可用于 AI')
      const source = sourceFor('')
      const subset = source.ids.length > 0
      if (source.missing) return toast('请先拖选区块，或切换到当前整页')
      command = command.replace(/(?:当前)?所选(?:内容|材料)/g, subset ? '选中的区块' : '当前页面')
      const run = () => {
        closeModal()
        if (editing()?.id !== p.id || !paneLive(view.pane)) return
        if (!source.id && !attachPage(p.id)) return
        quickTask = forced
        prefix = ''
        ask.value = command
        ask.dispatchEvent(new Event('input'))
        void submit(forced)
      }
      if (ask.value.trim() || files.names().length || picks.size || dbs.size || ctx?.text) {
        promptWith(command)
        quickTask = forced
        if (!source.id) attachPage(p.id)
        draw()
        return
      }
      run()
    }
    const translate = (_e: Event, t: HTMLElement) => {
      pop(
        t,
        ['英语', '简体中文', '繁体中文', '日语', '韩语', '法语', '德语', '西班牙语'].map((lang) =>
          item('language', lang, () =>
            use('请把所选内容翻译成' + lang + '，按原有顺序保留标题、段落、列表和表格结构，仅返回译文。'),
          ),
        ),
        { width: 213, above: true, sheet: true },
      )
    }
    const routine = btn('routine', '安排任务', () => schedule(), 'item bl-hello-action', '', 18)
    routine.append(span('bl-fresh', '新'))
    feed.append(
      div(
        'bl-hello',
        mark,
        greeting,
        S.team.info.canCreate ? routine : null,
        btn(
          'summary',
          '总结此页面',
          () => use('请总结当前所选内容，概括要点、结论和待办，保留关键数据。'),
          'item bl-hello-action',
          '',
          18,
        ),
        btn('language', '翻译此页面', translate, 'item bl-hello-action', '', 18),
        btn(
          'analyze',
          '深度剖析',
          () =>
            use(
              '请深度剖析所选材料。先核对结构和关键证据，再分析相互联系、遗漏、风险与可执行的下一步。分别列出有依据的结论和待验证的推断，并标注来源。',
              'research',
            ),
          'item bl-hello-action',
          '',
          18,
        ),
      ),
    )
  }
  if (options.search && !picks.size && !dbs.size) choose()
  else if (!matchMedia('(pointer:coarse)').matches) ask.focus({ preventScroll: true })
}
