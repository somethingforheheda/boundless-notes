import type { Data } from './net'

// Infer the request type only after the visible scope and account policy are known.
export function pageIntent(input: string) {
  const task = input.trim().replace(/\s+/g, ' ')
  const wording = task.replace(/“[^”]{1,2000}”|「[^」]{1,2000}」|"[^"\n]{1,2000}"/g, '“文本”')
  const reference =
    /(?:当前|本|这(?:个|一|整)?|整(?:个|张)?|全|左(?:边|侧|面)(?:的|打开的)?(?:这(?:一|个)?)?|此)(?:笔记)?页(?:面)?|(?:当前|这篇|这条|左边的|左侧的|整个|整篇|这份)(?:笔记|文档)|\b(?:current|entire|whole|this|left)(?:\s+hand)?\s+(?:page|note|document)\b/i
  const style =
    /美化|重新?排版|排版|分栏|设计(?:修改|一下|页面|本页|这页)|页面设计|(?:调整|优化|改进|整理|设计).{0,12}(?:布局|版式|样式|视觉|配色)|\b(?:style|redesign|reformat|layout|restyle)\b/i
  const negative =
    /(?:别|不要|无需|不用|禁止).{0,6}(?:读取|添加|发送|使用|附带|带上|处理)(?:我)?(?:的)?(?:这|当前|本|左|整)|\b(?:do not|don't|without)\b.{0,24}\b(?:page|note)\b/i
  const isNew =
    /(?:创建|新建|新增|生成|新做|做一|建一|另写).{0,12}(?:页面|笔记|网页|文档)|\b(?:create|make|new)\b.{0,14}\b(?:page|note)\b/i
  const edit =
    /修改|改写|重写|编辑|调整|替换|重排|删掉|删除|追加|扩写|优化|润色|改成|改为|更新|添加|\b(?:update|edit|rewrite|revise|modify)\b/i
  const advise =
    /怎么|如何|建议|讲解|教我|告诉我|不用改|不要改|只读|只(?:要|需)?(?:分析|总结|解释)|\b(?:why|how to|explain|suggest|advice)\b/i
  const referenceOnly =
    /^(?:就是|是|指的?是)?(?:整个页面?|全页|这(?:个|一)?页(?:面)?|左(?:边|侧)的?(?:页(?:面)?)?|当前页(?:面)?)(?:啊|呀|吧|呢|嘛)?[！!。.？?]*$/
  // This hint can only narrow a proposal to formatting. Every request still uses the agent.
  const appearance =
    /美观|规整|好看|漂亮|精致|整齐|整洁|清爽|美化|整齐划一|视觉层次|视觉效果|版式|布局|配色|排得|排的|make.{0,45}(?:beautiful|tidy|neater|more polished|look better)/i
  const direct =
    /(?:帮我|替我|给我|麻烦|请|能否|能不能|把|将|让|弄|做|变|改|调|整理|动手|上手|安排|美化|排|优化|直接|来点|一点|点儿|一下|些吧|重做)|\b(?:make|tidy|polish|restyle|redesign|format)\b/i
  const adviceOnly =
    /(?:不要|不用|禁止|别|无需|先不|不想|暂不).{0,6}(?:动手|操作|执行|排版|美化|动页面|改(?:页面|这页|布局|排版|动|$))|只(?:想|是|要|需)?(?:看|讨论|说|问|分析|解释|建议)|只读|(?:怎么|如何|建议|讲解|教我|告诉我|你觉得|为什么|假设|如果|评价|评估)|\b(?:why|how|advice|suggest|explain|do not|don't)\b/i
  const mixed =
    /(?:改写|重写|替换|修改|优化|删除|精简|填充|补充|润色).{0,5}(?:文字|正文|文案|内容|标题)|添加|追加|插入|新建|加一(?:句|行|段|条)|\b(?:add|delete|write|rewrite|insert|append)\b/i
  const layout =
    !adviceOnly.test(wording) &&
    !mixed.test(wording) &&
    (style.test(wording) || (appearance.test(wording) && direct.test(wording)))
  const suggest =
    Boolean(task) &&
    !negative.test(task) &&
    (!isNew.test(task) || /在(?:本|当前|这)页/.test(task)) &&
    (reference.test(task) ||
      referenceOnly.test(task) ||
      (layout && /(?:直接设计修改|帮我美化|重新排版|调整布局|美化一下|优化布局|美化一下左边)/.test(task)))
  return {
    suggest,
    layout,
    edit: !advise.test(task) && (layout || edit.test(task)),
    referenceOnly: referenceOnly.test(task),
  }
}

export const layoutOperation = (op: Data) => op.tool === 'format_page' || op.tool === 'reorder_blocks'
export const fontNames: Record<string, string> = { default: '默认字体', serif: '衬线字体', mono: '等宽字体' }
export function layoutDescription(op: Data) {
  const a = op.arguments
  if (op.tool === 'reorder_blocks') return ['重新排列 ' + a.block_ids.length + ' 个区块']
  const changes: string[] = []
  if (a.full != null) changes.push(a.full ? '全宽显示' : '标准宽度')
  if (a.small != null) changes.push(a.small ? '小字号' : '标准字号')
  if (a.font) changes.push(fontNames[a.font])
  if (a.blocks) changes.push('调整 ' + a.blocks.length + ' 个区块样式')
  if (a.columns) changes.push(a.columns.length ? a.columns.length + ' 组双栏' : '恢复单栏')
  return changes
}
// Use copies of this page's layout fields. Never reparent live editor nodes.
export function layoutModel(page: Data, changes: Data[]) {
  const blocks: Data[] = page.blocks.map((block: Data) => ({ ...block }))
  const lookup = new Map<string, Data>(blocks.map((block) => [block.id, block]))
  const model = { ...page, blocks } as Data
  for (const change of changes) {
    const a = change.arguments
    if (!layoutOperation(change) || a.page_id !== page.id) continue
    if (change.tool === 'reorder_blocks') {
      const selected = new Set<string>(change.selection || lookup.keys())
      if (
        a.block_ids.length === selected.size &&
        a.block_ids.every((key: string) => selected.has(key) && lookup.has(key))
      ) {
        let i = 0
        model.blocks = model.blocks.map((block: Data) =>
          selected.has(block.id) ? lookup.get(a.block_ids[i++]) : block,
        )
      }
      continue
    }
    for (const key of ['full', 'small', 'font']) if (a[key] != null) model[key] = a[key]
    for (const patch of a.blocks || []) {
      const block = lookup.get(patch.block_id)
      if (!block) continue
      if (patch.type) block.type = patch.type
      if (patch.emoji) block.emoji = patch.emoji
      if (patch.color) {
        block.color = patch.color === 'default' ? undefined : patch.color
        block.bg = !!patch.background
      } else if (patch.background != null) block.bg = patch.background
    }
    if (a.columns) {
      const selected = change.selection ? new Set(change.selection) : null
      for (const block of blocks)
        if (!selected || selected.has(block.id)) {
          delete block.columns
          delete block.side
        }
      a.columns.forEach((pair: Data, index: number) => {
        for (const [side, keys] of [pair.left, pair.right].entries()) {
          for (const key of keys) {
            const block = lookup.get(key)
            if (block) {
              block.columns = 'draft-' + index
              block.side = side
            }
          }
        }
      })
    }
  }
  return model
}
export type ScopeChoice = 'follow' | 'blocks' | 'page' | 'off'
export type BlockPick = { page: string; ids: string[] }
export function scopeFor(prompt: string, page: string, selected: BlockPick | null, choice: ScopeChoice) {
  const ids = selected?.page === page ? selected.ids : []
  const blocks =
    /(?:选中|选择|框选|选取|高亮|这几|这些|所选|圈选|选的).{0,8}(?:区块|块|段落|段|行|文本|部分|内容)|(?:选区|所选)|\b(?:selected|highlighted)\s+(?:blocks?|paragraphs?|text)\b/i.test(
      prompt,
    )
  const whole =
    /(?:整个|整张|整篇|全篇|全部|完整|整个左侧的?)(?:页面?|文章|笔记|文档)|(?:全文|整页|全页)|\b(?:entire|whole|full)\s+(?:page|note|document)\b/i.test(
      prompt,
    )
  const intent = pageIntent(prompt)
  const noPage =
    /(?:不要|禁止|无需|不用|别)(?:再|自动)?(?:发送|读取|引用|添加|带上|附带)(?:这|左|本|整|当前)|(?:don't|do not|without) (?:read|use|include).{0,12}page/i.test(
      prompt,
    )
  if (choice === 'off' || !page || noPage) return { id: '', ids: [], missing: false }
  const subset =
    choice === 'blocks' || (choice === 'follow' && (!whole || blocks) && (ids.length > 0 || blocks))
  return { id: page, ids: subset ? ids : [], missing: subset && !ids.length, design: intent.layout }
}
// Conversation capabilities come from the workspace and the shield, never from prompt wording.
export type QuickTask = '' | 'answer' | 'research'
export function agentTurn(policy: string, quick: QuickTask = '', snippets = false) {
  const transient = snippets || !!quick
  return {
    mode: 'agent' as const,
    approval: transient ? 'readonly' : policy,
    transientReadOnly: (transient && policy !== 'readonly') || undefined,
    research: quick === 'research' || undefined,
  }
}

// A literal schedule in a user prompt opens an editable form. The form is
// never submitted by recognition. Dates shown in the form are device local.
export function routineTime(input: string, now = new Date()) {
  const hour = /每(?:个)?小时|every hour/i.test(input)
  const week = /(?:每(?:个)?(?:周|星期)|每礼拜)\s*([一二三四五六日天1234567])?/u.exec(input)
  const english = /every (sunday|monday|tuesday|wednesday|thursday|friday|saturday)/i.exec(input)
  const day = /每(?:天|日|早|晚|周|星期)|工作日|daily|every day/i.test(input)
  const explicit =
    hour || week || english || day || /定时任务|安排任务|定期执行|schedule a (?:task|routine)/i.test(input)
  const match =
    /(?:(上午|早上|早晨|下午|晚上|中午|傍晚|夜里)\s*)?([0-2]?\d|[一二三四五六七八九十]{1,3})\s*(?:[:：]([0-5]\d)|[点时](半|[0-5]?\d分?)?)/.exec(
      input,
    )
  const names = ['日', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二']
  const target = new Date(now)
  target.setSeconds(0, 0)
  let h = match ? Number(match[2]) || names.indexOf(match[2]) : 9
  if (match && /^0+$/.test(match[2])) h = 0
  if (h < 0 || h > 23) h = 9
  if (h < 12 && /(下午|晚上|傍晚|夜里|每晚)/.test(input)) h += 12
  if (h === 12 && /(凌晨|午夜)/.test(input)) h = 0
  const mins = match?.[3] ? Number(match[3]) : match?.[4] === '半' ? 30 : parseInt(match?.[4] || '0', 10)
  target.setHours(h, mins)
  const weekdays = /工作日/.test(input)
  if (hour) target.setHours(now.getHours() + 1, 0)
  else if (week || english) {
    const weekday = english
      ? ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(english[1].toLowerCase().slice(0, 3))
      : week?.[1]
        ? /天|日/.test(week[1])
          ? 0
          : (Number(week[1]) || names.indexOf(week[1])) % 7
        : now.getDay()
    target.setDate(target.getDate() + ((weekday - target.getDay() + 7) % 7))
    if (target <= now) target.setDate(target.getDate() + 7)
  } else {
    if (target <= now || /明天/.test(input)) target.setDate(target.getDate() + 1)
    if (weekdays) while ([0, 6].includes(target.getDay())) target.setDate(target.getDate() + 1)
  }
  const requested =
    !!explicit &&
    !/不要|别再|删除|取消|暂停|如何|怎么|为什么|什么是|[？?]|停止/.test(input) &&
    /定时任务|安排任务|定期执行|提醒|每(?:天|周|日|早|晚|个?小时|星期|个?工作日).{0,18}(?:总结|整理|检查|汇总|复盘|生成|推送|分析|发送|执行|列出|记录|统计|提醒)|schedule a (?:task|routine)/i.test(
      input,
    )
  return { requested, next: target.getTime(), interval: hour ? 60 : week || english ? 10080 : 1440, weekdays }
}

export function ownedDatabasesForPages(
  doc: { pages?: Record<string, any>; dbs?: Record<string, any> } | undefined,
  aiBlocked: Record<string, any> | undefined,
  pageIds: Iterable<string>,
  existingDbs: Iterable<string> = [],
  limit = 20,
  maxRecords = 800,
): string[] {
  const result = new Set([...existingDbs].slice(0, limit))
  if (!doc?.pages || !doc?.dbs) return [...result]
  for (const pid of pageIds) {
    if (result.size >= limit) break
    const page = doc.pages[pid]
    if (!page || page.trash || aiBlocked?.[pid]) continue
    for (const block of page.blocks || []) {
      if (result.size >= limit) break
      if (block?.type !== 'database' || block.linked || typeof block.db !== 'string') continue
      const table = doc.dbs[block.db]
      if (!table || table.trash || table.page !== pid || aiBlocked?.[table.page]) continue
      if ((table.order?.length || 0) > maxRecords) continue
      result.add(table.id || block.db)
    }
  }
  return [...result]
}

export function expandPageSubtrees(
  doc: { pages?: Record<string, any>; dbs?: Record<string, any> } | undefined,
  aiBlocked: Record<string, any> | undefined,
  rootPageIds: Iterable<string>,
  existingPages: Iterable<string> = [],
  existingDbs: Iterable<string> = [],
  { pageLimit = 40, dbLimit = 20, maxRecords = 800 } = {},
): { pages: string[]; dbs: string[]; omitted: number } {
  const pagesSet = new Set<string>()
  for (const pid of existingPages) {
    if (pagesSet.size >= pageLimit) break
    const p = doc?.pages?.[pid]
    if (p && !p.trash && !aiBlocked?.[pid]) pagesSet.add(pid)
  }
  const queue: string[] = []
  const visited = new Set<string>()
  for (const pid of rootPageIds) {
    const p = doc?.pages?.[pid]
    if (!p || p.trash || aiBlocked?.[pid]) continue
    if (pagesSet.size < pageLimit) pagesSet.add(pid)
    if (pagesSet.has(pid) && !visited.has(pid)) {
      visited.add(pid)
      queue.push(pid)
    }
  }
  let omitted = 0
  if (doc?.pages && queue.length) {
    const byParent = new Map<string, string[]>()
    for (const p of Object.values(doc.pages)) {
      if (!p || p.trash || p.db || !p.parent || aiBlocked?.[p.id]) continue
      let list = byParent.get(p.parent)
      if (!list) {
        list = []
        byParent.set(p.parent, list)
      }
      list.push(p.id)
    }
    for (let i = 0; i < queue.length; i++) {
      const pid = queue[i]
      const parent = doc.pages[pid]
      const ordered: string[] = []
      const seen = new Set<string>()
      for (const b of parent?.blocks || []) {
        if (b?.type === 'page' && typeof b.page === 'string' && !seen.has(b.page)) {
          const child = doc.pages[b.page]
          if (child && !child.trash && !child.db && child.parent === pid && !aiBlocked?.[child.id]) {
            seen.add(child.id)
            ordered.push(child.id)
          }
        }
      }
      for (const cid of byParent.get(pid) || []) {
        if (!seen.has(cid)) {
          seen.add(cid)
          ordered.push(cid)
        }
      }
      for (const cid of ordered) {
        if (!pagesSet.has(cid) && pagesSet.size >= pageLimit) {
          omitted++
          continue
        }
        pagesSet.add(cid)
        if (!visited.has(cid)) {
          visited.add(cid)
          queue.push(cid)
        }
      }
    }
  }
  // Only whole-page roots and descendants grant access to owned tables.
  const owned = ownedDatabasesForPages(doc, aiBlocked, visited, existingDbs, Infinity, Infinity)
  const found = owned.filter((id) => (doc?.dbs?.[id]?.order?.length || 0) <= maxRecords)
  omitted += owned.length - found.length
  const dbs = found.slice(0, dbLimit)
  return { pages: [...pagesSet], dbs, omitted: omitted + found.length - dbs.length }
}

// Keep the destination first. Never silently drop a user-selected reference.
export function requestScope(
  doc: { pages: Record<string, any>; dbs: Record<string, any> },
  blocked: Record<string, boolean>,
  current: string,
  expand: boolean,
  references: Iterable<string>,
  databases: Iterable<string>,
) {
  const pages = new Set([...(current ? [current] : []), ...references])
  const dbs = new Set(databases)
  if (pages.size > 40 || dbs.size > 20)
    throw Error('最多可选择 40 个页面（含当前页）和 20 个数据库，请减少引用')
  if ([...pages].some((id) => !doc.pages[id] || doc.pages[id].trash || blocked?.[id]))
    throw Error('引用的页面已不可用，请重新选择')
  for (const id of dbs) {
    const table = doc.dbs[id]
    if (!table || table.trash || blocked?.[table.page]) throw Error('引用的数据库已不可用，请重新选择')
    if (table.order.length > 800) throw Error('单个数据库最多支持 800 条记录，请减少来源')
  }
  return expandPageSubtrees(doc, blocked, current && expand ? [current] : [], pages, dbs)
}
