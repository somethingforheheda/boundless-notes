import { btn, div, h, icon, span } from '../public/ui.js'

// These presets are for user-created agents. The built-in assistant has its own mark.
const looks: Record<string, [string, string, string]> = {
  classic: ['经典', '#dad9d6', ''],
  glasses: [
    '圆框眼镜',
    '#e8c879',
    'M10.9 11.4a3.6 3.6 0 1 1-7.2 0a3.6 3.6 0 1 1 7.2 0Zm9.5 0a3.6 3.6 0 1 1-7.2 0a3.6 3.6 0 1 1 7.2 0ZM11 11q1-1 2 0',
  ],
  cap: ['棒球帽', '#91bde8', 'M1.5 5.5Q1.8-2.5 10-3.5Q17-4 18 2.5L25 4q.8 2-5 1.3Q10 4 1.5 7ZM9.5-3Q14-2 13 3'],
  earphones: ['耳机', '#c1b4ea', 'M-1 12C-2-5 26-5 25 12M-1 9h2v8h-2q-4-4 0-8M25 9h-2v8h2q4-4 0-8Z'],
  beret: ['贝雷帽', '#edab99', 'M.5 5Q-1 1 4-2Q10-5 19 0Q22 2 18 5Z M8-3l-1-2'],
  spark: ['星光', '#a0cfba', 'M20-4Q20 1 25 1Q20 1 20 6Q20 1 15 1Q20 1 20-4ZM1 0v5M-1.5 2.5h5'],
}
export function face(key = 'dawn', size = 34) {
  if (key === 'dawn') {
    return span(
      {
        class: 'bl-agent-face bl-dawn',
        style: { '--face-size': size + 'px', '--face-color': '#fff' },
        'aria-hidden': 'true',
      },
      icon('boundlessAI', size),
    )
  }

  const [, color, shape] = Object.hasOwn(looks, key) ? looks[key] : looks.classic
  const svg = icon('classicAgent', Math.round(size * 0.66))
  if (shape) {
    const extra = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    extra.setAttribute('d', shape)
    extra.setAttribute('stroke-width', '1.15')
    extra.setAttribute(
      'fill',
      key === 'glasses' || key === 'spark'
        ? 'none'
        : key === 'earphones'
          ? '#7363c8'
          : key === 'beret'
            ? '#df7356'
            : '#528edc',
    )
    svg.append(extra)
  }
  return span(
    {
      class: 'bl-agent-face',
      style: { '--face-size': size + 'px', '--face-color': color },
      'aria-hidden': 'true',
    },
    svg,
  )
}

export function appearance(value = 'classic') {
  const sample = div('bl-avatar-sample')
  const options = div({ class: 'bl-avatar-styles', role: 'group', 'aria-label': '代理头像' })
  function show() {
    sample.replaceChildren(face(value, 68))
    options.replaceChildren(
      ...Object.entries(looks).map(([key, [name]]) => {
        const choice = btn(
          null,
          face(key, 35),
          () => {
            value = key
            show()
            options.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true })
          },
          'bl-avatar-choice',
          name,
        )
        choice.setAttribute('aria-pressed', String(key === value))
        return choice
      }),
    )
  }
  show()
  return {
    node: div('bl-profile-look', sample, div('bl-stack', h('strong', '', '头像'), options)),
    value: () => value,
  }
}

export const profiles = [
  {
    name: '写作搭档',
    avatar: 'beret',
    description: '调整结构与措辞',
    instruction: '先找出主旨和受众，再分段提出修改建议。尊重原意和事实，未经要求不要直接改写。',
  },
  {
    name: '研究助理',
    avatar: 'glasses',
    description: '比对资料并标注来源',
    instruction: '从我选中的资料中查找证据，按观点组织。引用具体页面，区分事实与推断，最后列出未解决的问题。',
  },
  {
    name: '项目管家',
    avatar: 'cap',
    description: '跟进项目与任务',
    instruction: '提取任务、优先级和日期，标明缺失的信息。先核对已有任务，只有我明确要求时才提议创建或更新记录。',
  },
  {
    name: '数据分析师',
    avatar: 'spark',
    description: '分析数据与规划视图',
    instruction: '先核对字段和记录，再汇总趋势、异常和缺失项。说明计算口径，数据不足时不猜测结论。',
  },
]
