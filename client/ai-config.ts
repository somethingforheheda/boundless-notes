import { S } from '../public/state.js'
import {
  h,
  div,
  span,
  grow,
  btn,
  ib,
  icon,
  item,
  label,
  input,
  line,
  field,
  toast,
  confirmAction,
  pop,
} from '../public/ui.js'
import { ai, base, config, receive, headers, type Data } from './net'
import {
  stack,
  row,
  action,
  sub,
  flex,
  check,
  chooser,
  badge,
  elText,
  quiet,
  button,
  box,
  dialogRead,
  tabBox,
  type TabRefresh,
} from './widgets'

export const cfg: Data = { providers: [], defaults: {}, skills: [], chats: [], agents: [] }
export async function update(action = 'settings', payload: Data = {}) {
  Object.assign(cfg, await ai(action, payload))
  S.team?.refreshSidebar?.('chats', 'agents')
  if (['prefs', 'provider', 'delete-provider', 'skill', 'delete-skill'].includes(action))
    document.querySelectorAll('[data-pane="chat"]').forEach((el) => el.dispatchEvent(new Event('bl:models')))
}
export function active(kind = 'agent', override?: Data) {
  const fallback = cfg.defaults[kind] || (kind !== 'audio' ? cfg.defaults.chat || cfg.defaults.agent : null)
  const choice = override || fallback
  if (!choice || !cfg.providers.some((p: Data) => p.id === choice.provider)) return null
  if (override && fallback?.provider === override.provider && fallback.model === override.model)
    return { ...fallback, ...override }
  return choice
}
export function effortPicker(
  kind: string,
  selected: Data | undefined,
  save: (next: Data) => void | Promise<void>,
  label = '思考强度',
) {
  const model = active(kind, selected)
  if (kind === 'audio' || !model || !/(?:^|[/:])gpt-6\.[23]-astra(?:-\d{4}-\d{2}-\d{2})?$/i.test(model.model))
    return null
  const levels = [
    ['auto', '默认', '跟随模型设置'],
    ['low', '低', '简短问答和快速校对'],
    ['medium', '中', '日常写作和整理'],
    ['high', '高', '复杂分析和页面设计'],
    ['xhigh', '超高', '深入推理和多步任务'],
    ['max', '最高', '需要 Responses 接口，可能耗时更长'],
  ]
  const chosen = model.reasoningEffort || 'auto'
  const control = chooser(
    levels.map(([id, name, description]) => [id, name, { icon: 'bulb', description }]),
    chosen,
    (value: string) => save({ ...model, reasoningEffort: value }),
    label,
  )
  control.classList.add('bl-effort')
  control.dataset.tip = label + ' · ' + (levels.find((x) => x[0] === chosen)?.[1] || '默认')
  return control
}
export const quick = ['improve', 'proof', 'explain', 'format']
export function skills(where = 'page'): Data[] {
  const priority = cfg.defaults.order || []
  const sorted = [...cfg.skills].filter((s) => !s.builtin || quick.includes(s.id))
  const n = (k: Data) => (priority.includes(k.id) ? priority.indexOf(k.id) : k.builtin ? 500 : 100)
  sorted.sort((a, b) => n(a) - n(b))
  return sorted.filter((s) => !s.options || s.options[where] !== false)
}
export function needModel(kind = 'agent', override?: Data) {
  const selected = active(kind, override)
  if (!selected) {
    void settings()
    throw Error('请先添加供应商并选择模型')
  }
  return selected
}
export function picker(kind: string, selected: Data | undefined, save: (v: Data) => void) {
  const current = active(kind, selected)
  const control = btn(
    null,
    [span('truncate', current?.model || '未配置'), icon('down', 13)],
    (_: Event, t: HTMLElement) => {
      const list = div('bl-options')
      const draw = (s = '') => {
        list.replaceChildren()
        for (const p of cfg.providers) {
          const models = new Set<string>(p.models)
          for (const v of Object.values<Data>(cfg.defaults))
            if (v?.provider === p.id && v.model) models.add(v.model)
          const filtered = Array.from(models).filter((m) => m.toLowerCase().includes(s.toLowerCase()))
          if (!filtered.length) continue
          list.append(label(p.name))
          for (const model of filtered)
            list.append(
              item(
                null,
                model,
                () => save({ provider: p.id, model }),
                current?.provider === p.id && current.model === model ? icon('check', 16) : null,
              ),
            )
        }
        if (!list.childElementCount)
          list.append(sub(s.trim() ? '没有匹配的模型' : '暂无可用模型，请先添加供应商'))
      }
      const find = input('', '搜索模型', draw)
      draw()
      pop(t, [div('pad', find), list, line(), item('settings', '管理模型', () => settings())], {
        focus: find,
        width: 264,
        above: true,
        sheet: true,
      })
    },
    'btn small bl-model',
  )
  control.setAttribute('aria-label', '选择模型 · ' + (current?.model || '未配置'))
  return control
}
export async function stream(
  body: Data,
  signal: AbortSignal,
  paint: (all: string) => void,
  step?: (t: string, activity?: Data) => void,
  onChatId?: (id: string) => void,
) {
  const raw = await fetch(base + '/api/ai', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ ...body, action: 'generate' }),
    signal,
  })
  // The id is available before the first streamed token, including a failed first turn.
  const id = raw.headers.get('X-Boundless-Chat-Id')
  if (id && /^[a-f0-9]{24}$/.test(id)) onChatId?.(id)
  const response = await receive(raw)
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let all = '',
    pending = '',
    partial = '',
    result: Data | undefined
  const consume = (line: string) => {
    const trimmed = line.trim()
    if (!trimmed) return
    const chunk = JSON.parse(trimmed)
    if (chunk.error) throw Error(chunk.error)
    if (chunk.preview) {
      partial = (chunk.preview.fresh ? '' : partial) + chunk.preview.answerDelta
      paint(partial)
    }
    if (chunk.text) {
      all += chunk.text
      paint(all)
    }
    if (chunk.progress) step?.(chunk.progress, chunk.activity)
    if (chunk.finished) result = chunk.finished
  }
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      pending += value
      let end
      while ((end = pending.indexOf('\n')) >= 0) {
        consume(pending.slice(0, end))
        pending = pending.slice(end + 1)
      }
    }
    if (pending.trim()) consume(pending)
    if (!result) throw Error('本次响应中断，未收到完整结果')
    return { answer: all, ...result } as Data
  } finally {
    reader.releaseLock()
  }
}
export function loadAiState(kind: 'config' | 'agents') {
  return kind === 'agents' ? ai('agents') : update()
}

export async function aiSettingsPanel(
  selected: string,
  refresh: TabRefresh,
  fresh: boolean,
  configRead: (fresh?: boolean) => Promise<any>,
  agentRead: (fresh?: boolean) => Promise<any>,
) {
  if (selected === '代理与任务') {
    const [result] = await Promise.all([agentRead(fresh), configRead()])
    return S.team.ai.agents(result, refresh)
  }
  await configRead(fresh)
  return settingsPanel(selected, refresh)
}

export function settings(tab = '模型服务') {
  if (S.team?.settings) return S.team.settings('AI 与模型', tab)
  const configRead = dialogRead(() => update())
  const agentRead = dialogRead(() => ai('agents'))
  const opened = tabBox(
    ['模型服务', '技能', '个人指令', '代理与任务'],
    tab,
    (selected) => (selected === '代理与任务' ? selected : 'AI 与模型'),
    (selected, refresh, fresh) => aiSettingsPanel(selected, refresh, fresh, configRead, agentRead),
  )
  if (S.team.info.canCreate) void agentRead().catch(() => {})
  return opened
}

function settingsPanel(tab: string, refresh: TabRefresh) {
  if (tab === '技能') return skillPanel(refresh)
  if (tab === '个人指令') {
    const instructions = elText(
      cfg.defaults.instructions || '',
      '例如「用简体中文回复，保留技术术语的原名。」',
      7,
    )
    const allowance = h('input', {
      class: 'input',
      type: 'number',
      min: 0,
      max: 100000,
      step: 1,
      value: cfg.defaults.dailyLimit ?? 0,
      'aria-label': '24 小时调用上限',
    })
    const control = chooser(
      [
        ['ask', '每次确认', { icon: 'shield', description: '写入前逐次确认，可在对话中更改' }],
        ['readonly', '只读', { icon: 'eye', description: '允许查询和回答，禁止代理写入' }],
      ],
      cfg.defaults.approval || 'ask',
      () => {},
      '代理权限',
    )
    return {
      content: [
        field('我的偏好', instructions),
        sub('这些指令将随写作和对话请求发送给所选模型，请勿填写密钥。'),
        field('代理权限', control),
        field('24 小时调用上限 · 已发起 ' + (cfg.usage || 0) + ' 次', allowance),
        sub(
          '填 0 不设个人上限。按请求次数计算，包含连接测试、语音和代理的多轮调用。实际费用由模型服务商结算。',
        ),
        sub('选区外的正文不会自动加入请求。需要更多资料时，在对话框中主动选择页面、数据库或文件。'),
      ],
      footer: action('保存', async () => {
        const rawLimit = allowance.value.trim()
        const dailyLimit = rawLimit === '' ? 0 : Number(rawLimit)
        if (!Number.isInteger(dailyLimit) || dailyLimit < 0 || dailyLimit > 100000)
          throw Error('请求上限需要是 0 至 100000 的整数')
        await update('prefs', {
          defaults: {
            instructions: instructions.value,
            approval: control.value,
            dailyLimit,
          },
        })
        toast('个人指令已保存')
        await refresh(true)
      }),
    }
  }
  const head = row(
    flex(h('strong', '', '我的供应商')),
    button('添加供应商', () => provider(), 'btn border', 'plus'),
  )
  const providers = cfg.providers.map((p: Data) =>
    row(
      icon('server', 18),
      flex(div('truncate', p.name), div('bl-sub truncate', p.base)),
      badge(p.models.length + ' 个模型'),
      button('编辑', () => provider(p), 'btn small border'),
    ),
  )
  const body = [head, ...providers]
  if (config.lab) body.push(div('bl-tip', '本地验收环境 · 使用模拟供应商，不能填写真实 Key。'))
  if (!providers.length)
    body.push(
      div(
        'bl-tip',
        div('bl-section', '接入自己的模型'),
        sub('填写 OpenAI 兼容地址和 Key 后，点击「获取模型」。选择完成前不会向外发送笔记。'),
        action('配置第一个模型', () => provider(), 'plus'),
      ),
    )
  if (providers.length) {
    body.push(line(), h('strong', '', '场景默认模型'))
    for (const [k, t] of [
      ['agent', '无界 AI 代理'],
      ['writing', '行内写作'],
      ['audio', '语音转写'],
    ]) {
      const save = async (v: Data) => {
        await update('prefs', { defaults: { [k]: v } })
        await refresh()
      }
      const pick = picker(k, undefined, save)
      const effort = effortPicker(k, undefined, save, t + '思考强度')
      body.push(row(flex(t), pick, effort))
    }
  }
  body.push(sub('Key 由服务端加密保管，仅限当前账号。获取列表只发送认证信息，不会试用模型。'))
  return { content: body }
}
export function provider(saved?: Data) {
  const lab = config.lab
  const defaultBase = lab ? 'https://studio.example/v1' : 'https://api.qijixing.fun'
  const savedBase = (saved?.base || '').trim().replace(/\/+$/, '')
  const name = input(saved?.name || (lab ? '本机示例' : ''), '供应商名称')
  const base = input(saved?.base || defaultBase, defaultBase, null, {
    autocomplete: 'off',
    spellcheck: false,
  })
  const secret = input(
    lab && !saved ? 'demo-writing' : '',
    saved ? '已保存 · 留空沿用原 Key' : '输入 API Key',
    null,
    { type: 'password', autocomplete: 'new-password' },
  )
  const effectiveBase = () => (base.value.trim() || defaultBase).replace(/\/+$/, '')
  const sameSavedBase = () => !!saved && effectiveBase() === savedBase
  const bindings: Data = { ...cfg.defaults, agent: cfg.defaults.agent || cfg.defaults.chat }
  const current = ['agent', 'writing', 'audio']
    .map((key) => bindings[key])
    .find((d) => d?.provider === saved?.id && d?.model)
  const model = input(current?.model || '', '输入或选择模型 ID', null, { spellcheck: false })
  const path = sub(''),
    status = sub(''),
    list = div('bl-options bl-model-list'),
    find = input('', '搜索模型')
  status.hidden = true
  const modelsHeading = h('summary', '', '可用模型')
  const panel = h('details', 'bl-form-section', modelsHeading, stack(find, list))
  let items: string[] = saved?.models || [],
    seq = 0,
    controller: AbortController | undefined
  const switches: Data = {}
  for (const [k, t] of [
    ['agent', '代理'],
    ['writing', '写作'],
    ['audio', '语音'],
  ]) {
    switches[k] = check(
      t,
      saved
        ? bindings[k]?.provider === saved.id && bindings[k]?.model === current?.model
        : !bindings[k] && k !== 'audio',
    )
  }
  function show() {
    list.replaceChildren()
    panel.hidden = !items.length
    modelsHeading.textContent = '可用模型 · ' + items.length
    const matches = items.filter((x) => x.toLowerCase().includes(find.value.trim().toLowerCase()))
    for (const id of matches)
      list.append(
        btn(
          null,
          [span('truncate', id), grow(), model.value === id ? icon('check', 15) : null],
          () => {
            model.value = id
            testConfirm = false
            show()
          },
          'item ' + (model.value === id ? 'selected' : ''),
          id,
        ),
      )
    if (!matches.length) list.append(sub('没有匹配结果，可直接填写完整模型 ID'))
    secret.placeholder = !saved
      ? '输入 API Key'
      : sameSavedBase()
        ? '已保存 · 留空沿用原 Key'
        : '地址已改变，请重新输入对应的 API Key'
    const b = effectiveBase()
    try {
      const url = new URL(b)
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw Error()
      path.textContent = 'GET ' + b + '/models'
    } catch {
      path.textContent = '使用 HTTPS 地址，留空默认 ' + defaultBase
    }
  }
  function msg(value: string, err = false) {
    status.hidden = !value
    status.className = err ? 'bl-error' : 'bl-sub'
    status.textContent = value
  }
  function reset(address = false) {
    seq++
    controller?.abort()
    testConfirm = false
    if (address) secret.value = ''
    model.value = ''
    items = []
    panel.open = false
    find.value = ''
    get.disabled = false
    msg(
      address
        ? sameSavedBase()
          ? '地址已恢复，可留空沿用原 Key，请重新获取模型'
          : '地址已改变，请重新输入对应的 Key'
        : '已清空旧分组，请重新获取模型',
    )
    show()
  }
  function payload() {
    if (lab && secret.value && !/^demo-(writing|research|empty|error)$/.test(secret.value))
      throw Error('验收库只能使用预设的演示 Key')
    return {
      id: saved?.id,
      version: saved?.updated,
      name: name.value.trim() || '自定义接口',
      base: base.value.trim() || defaultBase,
      secret: secret.value.trim(),
      model: model.value.trim(),
    }
  }
  const get = button(
    '获取模型',
    async () => {
      const id = ++seq
      controller?.abort()
      controller = new AbortController()
      msg('正在获取模型…')
      try {
        const result = await ai('models', payload(), controller.signal)
        if (seq !== id) return
        items = result.models
        panel.open = items.length > 0
        find.value = ''
        if (!items.includes(model.value)) model.value = ''
        msg(
          items.length
            ? '已获取当前 Key 可见的 ' + items.length + ' 个模型'
            : '当前分组没有可见的模型，可手动填写',
        )
        show()
      } catch (e: any) {
        if (seq === id) {
          msg(e.message, true)
          items = []
          show()
        }
      }
    },
    'btn border',
    'refresh',
  )
  let testConfirm = false
  const test = button('测试连接', async () => {
    const p = payload()
    if (!p.model) return msg('请先选择或输入模型', true)
    if (!testConfirm && !lab) {
      testConfirm = true
      msg('将发送一条简短请求，可能计费，不含笔记。再次点击测试连接以确认。')
      return
    }
    testConfirm = false
    const id = ++seq
    controller?.abort()
    controller = new AbortController()
    try {
      msg('正在测试…')
      await ai('test', p, controller.signal)
      if (seq === id) msg('连接正常，模型已回复')
    } catch (err: any) {
      if (seq === id) msg(err.message, true)
    }
  })
  const save = action('保存设置', async () => {
    try {
      const p = payload()
      if (!p.model) return msg('请选择模型或手动填写 ID', true)
      const defaults: Data = {}
      for (const k in switches) {
        if (switches[k].querySelector('input').checked) defaults[k] = { model: p.model }
        else if (saved && bindings[k]?.provider === saved.id && bindings[k]?.model === current?.model)
          defaults[k] = { model: '' }
      }
      if (!Object.keys(defaults).length && !cfg.providers.length) defaults.agent = { model: p.model }
      // A legacy chat binding can supply the default agent until an account selects one.
      if (
        defaults.agent?.model === '' &&
        !cfg.defaults.agent &&
        saved &&
        cfg.defaults.chat?.provider === saved.id
      )
        defaults.chat = { model: '' }
      await update('provider', { ...p, models: [...new Set([...items, p.model])], defaults })
      toast('已保存模型设置')
      await settings()
    } catch (e: any) {
      msg(e.message, true)
    }
  })
  base.oninput = () => reset(true)
  secret.oninput = () => reset()
  find.oninput = show
  model.oninput = () => {
    testConfirm = false
    show()
  }
  const samples = lab
    ? row(
        ...[
          ['writing', '写作组'],
          ['research', '研究组'],
          ['empty', '空分组'],
          ['error', '无效 Key'],
        ].map(([key, txt]) =>
          quiet(txt, () => {
            secret.value = 'demo-' + key
            reset()
          }),
        ),
      )
    : null
  const del = saved?.id
    ? button(
        '删除',
        () =>
          confirmAction(
            '删除供应商？',
            '删除后需要重新填写 Key，使用它的自动任务也会暂停。',
            async () => {
              await update('delete-provider', { id: saved.id })
              await settings()
            },
            '删除',
            true,
          ),
        'btn danger',
      )
    : null
  box(
    saved?.id ? '编辑供应商' : '添加模型供应商',
    [
      div('bl-form-pair bl-provider-address', field('名称', name), field('Base URL', base)),
      path,
      field('API Key', secret),
      samples,
      saved ? sub('更换地址或 Key 会停用此服务的自动任务，并重置未勾选的用途。') : null,
      row(flex(h('strong', '', '模型')), get),
      model,
      status,
      panel,
      h(
        'details',
        'bl-form-section',
        h('summary', '', '默认模型用途'),
        stack(row(...Object.values(switches)), sub('仅在支持语音转写的服务上选择语音用途。')),
      ),
    ],
    [del, quiet('返回', () => settings()), grow(), test, save],
    514,
    false,
    () => {
      seq++
      controller?.abort()
      secret.value = ''
    },
  )
  show()
}
function skillList() {
  return settings('技能')
}
function skillPanel(refresh: TabRefresh) {
  const list = stack()
  const sorted: Data[] = cfg.skills.filter((s: Data) => !s.builtin || quick.includes(s.id))
  const order = cfg.defaults.order || []
  sorted.sort(
    (a, b) =>
      (order.indexOf(a.id) < 0 ? 999 : order.indexOf(a.id)) -
      (order.indexOf(b.id) < 0 ? 999 : order.indexOf(b.id)),
  )
  const move = async (i: number, d: number) => {
    const target = i + d
    if (target < 0 || target >= sorted.length) return
    const ids = sorted.map((s) => s.id)
    ;[ids[i], ids[target]] = [ids[target], ids[i]]
    await update('prefs', { defaults: { order: ids } })
    await refresh()
  }
  sorted.forEach((s, i) =>
    list.append(
      row(
        flex(
          s.name,
          !s.builtin && !s.owner
            ? sub(s.author + ' · 分享给我')
            : s.members?.length
              ? sub('共享给 ' + s.members.length + ' 人')
              : null,
        ),
        s.builtin
          ? badge('内置')
          : s.owner
            ? quiet('编辑', () => skillEditor(s))
            : quiet('查看', () =>
                box(
                  s.name,
                  [sub(s.author + ' 分享的指令'), div('bl-text', s.prompt)],
                  quiet('返回', skillList),
                ),
              ),
        ib('up', '上移', () => move(i, -1)),
        ib('down', '下移', () => move(i, 1)),
      ),
    ),
  )
  return {
    content: [
      row(
        flex(sub('可在选区、内容块、对话和会议中复用。')),
        action('新建技能', () => skillEditor(), 'plus'),
      ),
      list,
    ],
  }
}
export function skillEditor(s?: Data) {
  const name = input(s?.name || '', '技能名称'),
    prompt = elText(s?.prompt || '', '描述任务、输出格式和注意事项', 7)
  const opts = structuredClone(s?.options || { page: true, chat: true, meeting: false })
  const members = new Set<string>(s?.members || [])
  const others = S.team.info.people.filter(
    (u: Data) => !u.disabled && u.kind !== 'guest' && u.id !== S.team.info.user.id,
  )
  const sharing = others.length
    ? h(
        'details',
        'bl-share-skill',
        h('summary', '', '与成员共享指令'),
        sub('成员可以查看并使用这条指令。各自选择来源并使用自己的 Key。'),
        ...others.map((u: Data) =>
          check(u.name, members.has(u.id), (on: boolean) => (on ? members.add(u.id) : members.delete(u.id))),
        ),
      )
    : null
  const choices = Object.entries({ page: '文档', chat: '对话', meeting: '会议' }).map(([k, label]) =>
    check(label, opts[k], (v: boolean) => (opts[k] = v)),
  )
  box(
    s ? '编辑技能' : '新建技能',
    [field('名称', name), field('指令', prompt), sub('显示位置'), row(...choices), sharing],
    [
      s
        ? button(
            '删除',
            () =>
              confirmAction(
                '删除技能？',
                s.name,
                async () => {
                  await update('delete-skill', { id: s.id })
                  skillList()
                },
                '删除',
                true,
              ),
            'btn danger',
          )
        : null,
      grow(),
      quiet('取消', skillList),
      action('保存', async () => {
        const cleanName = name.value.trim()
        const cleanPrompt = prompt.value.trim()
        if (!cleanName) throw Error('请填写技能名称')
        if (!cleanPrompt) throw Error('请填写技能指令')
        await update('skill', {
          id: s?.id,
          name: cleanName,
          prompt: cleanPrompt,
          options: opts,
          members: [...members],
        })
        skillList()
      }),
    ],
  )
}
