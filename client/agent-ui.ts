import { btn, div, h, icon, span } from '../public/ui.js'
import { decodeLook, encodeLook, portraitUrl, presets, randomLook, type Style } from './portraits'

// Map legacy preset names onto the custom portrait library so old agents render cleanly too.
const legacyMap: Record<string, string> = {
  classic: presets.a[0],
  glasses: presets.a[4],
  cap: presets.b[2],
  earphones: presets.c[1],
  beret: presets.b[5],
  spark: presets.d[3],
}

const quickLooks: [string, string][] = [
  ['dawn', '默认头像'],
  [presets.a[0], '绘本风格'],
  [presets.b[2], '墨线风格'],
  [presets.c[1], '剪纸风格'],
  [presets.d[3], '像素风格'],
  [presets.a[8], '温柔风格'],
]

export function resolveAgentAvatar(key?: string) {
  if (!key || key === 'dawn') return 'dawn'
  if (decodeLook(key)) return key
  return legacyMap[key] || 'dawn'
}

export function face(key = 'dawn', size = 34) {
  const resolved = resolveAgentAvatar(key)
  if (resolved === 'dawn') {
    return span(
      {
        class: 'bl-agent-face bl-dawn',
        style: { '--face-size': size + 'px', '--face-color': '#fff' },
        'aria-hidden': 'true',
      },
      icon('boundlessAI', size),
    )
  }
  const src = portraitUrl(resolved)
  return span(
    {
      class: 'bl-agent-face bl-agent-custom',
      style: { '--face-size': size + 'px', '--face-color': 'transparent' },
      'aria-hidden': 'true',
    },
    h('img', {
      class: 'bl-agent-portrait',
      src,
      alt: '',
      draggable: 'false',
    }),
  )
}

export function appearance(initial = 'dawn', onCustomize?: () => void) {
  let value = resolveAgentAvatar(initial)
  const sample = div('bl-avatar-sample')
  const preview = onCustomize
    ? btn(null, null, onCustomize, 'bl-avatar-preview-btn', '自定义头像')
    : sample
  preview.append(face(value, 68))
  if (onCustomize) sample.append(preview)

  const choices = quickLooks.map(([key, name]) => {
    const choice = btn(null, face(key, 35), () => set(key), 'bl-avatar-choice', name)
    choice.setAttribute('aria-pressed', String(key === value))
    return choice
  })
  const options = div({ class: 'bl-avatar-styles', role: 'group', 'aria-label': '代理头像' }, choices)
  const reset = btn('undo', '恢复默认', () => set('dawn'), 'btn small border', '恢复默认无界 AI 头像', 14)
  reset.disabled = value === 'dawn'
  const actions = div(
    'bl-avatar-actions',
    onCustomize ? btn('palette', '自定义头像', onCustomize, 'btn small border', '', 14) : null,
    btn(
      'shuffle',
      '随机换一个',
      () => {
        const current = decodeLook(value) ? value : presets.a[0]
        set(encodeLook(randomLook(current), current[0] as Style, Math.random() >= 0.5))
      },
      'btn small border',
      '',
      14,
    ),
    reset,
  )
  function set(next: string) {
    const resolved = resolveAgentAvatar(next)
    if (resolved === value) return
    const previous = value
    value = resolved
    preview.replaceChildren(face(value, 68))
    reset.disabled = value === 'dawn'
    quickLooks.forEach(([key], i) => {
      if (key === previous || key === value) choices[i].setAttribute('aria-pressed', String(key === value))
    })
  }
  return {
    node: div('bl-profile-look', sample, h('strong', 'bl-avatar-heading', '头像'), options, actions),
    value: () => value,
    set,
  }
}

export const profiles = [
  {
    name: '写作搭档',
    avatar: presets.b[5],
    description: '调整结构与措辞',
    instruction: '先找出主旨和受众，再分段提出修改建议。尊重原意和事实，未经要求不要直接改写。',
  },
  {
    name: '研究助理',
    avatar: presets.a[4],
    description: '比对资料并标注来源',
    instruction: '从我选中的资料中查找证据，按观点组织。引用具体页面，区分事实与推断，最后列出未解决的问题。',
  },
  {
    name: '项目管家',
    avatar: presets.c[1],
    description: '跟进项目与任务',
    instruction: '提取任务、优先级和日期，标明缺失的信息。先核对已有任务，只有我明确要求时才提议创建或更新记录。',
  },
  {
    name: '数据分析师',
    avatar: presets.d[3],
    description: '分析数据与规划视图',
    instruction: '先核对字段和记录，再汇总趋势、异常和缺失项。说明计算口径，数据不足时不猜测结论。',
  },
]
