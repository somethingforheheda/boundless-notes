import { S, exportAll, page, showHistory } from '../public/state.js'
import { workspaceName } from '../public/model.js'
import { animateUI, motionPreference } from '../public/motion.js'
import {
  $,
  append,
  btn,
  closeModal,
  confirmAction,
  copyText,
  dismiss,
  div,
  fail,
  field,
  h,
  ib,
  icon,
  input,
  item,
  label,
  line,
  modal,
  pageIcon,
  pop,
  pos,
  pref,
  preferences,
  prettyTime,
  span,
  toast,
  toggle,
} from '../public/ui.js'
import { send, workspaceBase, type Data, type WorkspaceSummary } from './net'
import {
  action,
  avatar,
  badge,
  box,
  button,
  chooser,
  clean,
  dialogRead,
  flex,
  labels,
  quiet,
  row,
  stack,
  sub,
  type TabPanel,
  type TabRefresh,
} from './widgets'
import { invite, memberPanel, share } from './members'
import { aiSettingsPanel, loadAiState } from './ai-config'
import { customizeSidebar, sidebarOverview } from './sidebar'
import { inbox, refresh as refreshSocial } from './social'
import './settings.css'

export type SettingsTab =
  | '账号'
  | '偏好'
  | '通知'
  | '设备'
  | '通用'
  | '成员'
  | '团队与群组'
  | '侧边栏'
  | '导入'
  | 'AI 与模型'
  | 'MCP'
  | '公共页面'
  | '活动'

export type SettingsOptions = {
  aiTab?: string
  pendingName?: string
}

type NavEntry = {
  id: SettingsTab
  group: '账号' | '工作空间' | '功能' | '管理员'
  title: string
  subtitle: string
  glyph?: string
  isProfile?: boolean
  keywords: string
  visible?: () => boolean
}

let lastSettingsTab: SettingsTab = '偏好'

const roleNames: Record<string, string> = {
  owner: '所有者',
  admin: '管理员',
  member: '成员',
  guest: '访客',
}

function defaultLogoUrl() {
  return ($('link[rel="icon"][type="image/svg+xml"]') as HTMLLinkElement | null)?.href || '/boundless.svg?v=2'
}

export function workspaceGlyph(ws?: { icon?: string } | null, small = false) {
  const cls = small ? 'bl-ws-badge bl-ws-badge-sm' : 'bl-ws-badge'
  if (ws?.icon) return span(cls, ws.icon)
  const size = small ? 18 : 22
  return span(cls, h('img', { src: defaultLogoUrl(), alt: '', width: size, height: size }))
}

function setSection(heading: string, ...children: any[]) {
  return div('bl-set-section', div('bl-set-section-title', heading), ...children)
}

function setRow(heading: string, desc: string, control: any) {
  return div(
    'bl-set-row',
    div('bl-set-row-copy', div('bl-set-row-title', heading), desc ? div('bl-set-row-desc', desc) : null),
    div('bl-set-row-control', control),
  )
}

function normalizeTab(raw?: string): { tab: SettingsTab; aiTab?: string } {
  if (!raw) return { tab: lastSettingsTab }
  if (['模型服务', '技能', '个人指令', '代理与任务'].includes(raw)) {
    return { tab: 'AI 与模型', aiTab: raw }
  }
  const map: Record<string, SettingsTab> = {
    账号: '账号',
    偏好: '偏好',
    通知: '通知',
    设备: '设备',
    通用: '通用',
    成员: '成员',
    团队与群组: '团队与群组',
    侧边栏: '侧边栏',
    导入: '导入',
    'AI 与模型': 'AI 与模型',
    MCP: 'MCP',
    公共页面: '公共页面',
    活动: '活动',
  }
  return { tab: map[raw] || '偏好' }
}

function preferencesPanel(refresh: TabRefresh): TabPanel {
  const theme = chooser(
    [
      ['system', '使用系统设置', { icon: 'monitor' }],
      ['light', '浅色', { icon: 'sun' }],
      ['dark', '深色', { icon: 'moon' }],
    ],
    pref.theme || 'dark',
    (mode: string) => {
      pref.theme = mode
      preferences()
    },
    '外观主题',
  )
  const lang = chooser(
    [
      ['zh', '简体中文', { icon: 'language' }],
      ['en', 'English', { icon: 'language' }],
    ],
    pref.lang || 'zh',
    (next: string) => {
      pref.lang = next
      preferences()
      S.render()
      void refresh()
    },
    '界面语言',
  )
  const mkSwitch = (labelText: string, active: boolean, onToggle: (on: boolean) => void) => {
    const sw = toggle('', active, onToggle)
    sw.setAttribute('aria-label', labelText)
    return sw
  }
  const highContrast = mkSwitch('高对比度', !!pref.highContrast, (on: boolean) => {
    pref.highContrast = on
    preferences()
  })
  const reduce = mkSwitch('减少动态效果', !!pref.reduceMotion, (on: boolean) => {
    pref.reduceMotion = on
    preferences()
    motionPreference(on)
  })
  const enterNewline = mkSwitch('使用 Enter 键开始新的一行', !!pref.enterNewline, (on: boolean) => {
    pref.enterNewline = on
    preferences()
  })
  const defaultFull = mkSwitch('新页面默认全宽', !!pref.defaultFull, (on: boolean) => {
    pref.defaultFull = on
    preferences()
  })
  const defaultSmall = mkSwitch('新页面默认小号文本', !!pref.defaultSmall, (on: boolean) => {
    pref.defaultSmall = on
    preferences()
  })
  const weekMonday = mkSwitch('每周开始于周一', (pref.weekStart ?? 1) === 1, (on: boolean) => {
    pref.weekStart = on ? 1 : 0
    preferences()
    S.render()
  })
  return {
    content: [
      setSection(
        '外观',
        setRow('外观主题', '在此设备上选择无界笔记的外观，切换工作空间时自动保持一致。', theme),
        setRow('高对比度', '提高文字与边框对比度，以提升弱光或强光环境下的清晰度。', highContrast),
        setRow('减少动态效果', '关闭面板滑动、弹层和重排过渡动画。', reduce),
      ),
      setSection(
        '输入与编辑器',
        setRow('使用 Enter 键开始新的一行', '适用于 AI 对话与页面评论。开启后按 ⌘ / Ctrl + Enter 发送。', enterNewline),
        setRow('新页面默认全宽', '新建普通笔记页面时自动启用宽屏排版。', defaultFull),
        setRow('新页面默认小号文本', '新建普通笔记页面时默认使用更紧凑的小号字体。', defaultSmall),
      ),
      setSection(
        '语言与时间',
        setRow('界面语言', '选择编辑器基础界面的显示语言。', lang),
        setRow('每周开始于周一', '影响数据库日历视图与日期选择器中的每周起始日。', weekMonday),
        setRow(
          '键盘快捷键',
          '查看搜索、排版、侧边栏和数据库常用快捷键（设置快捷键：⌘ / Ctrl + ,）。',
          button('查看快捷键', () => {
            closeModal()
            S.shortcuts()
          }, 'btn border'),
        ),
      ),
    ],
  }
}

const NOTIFY_DEFAULTS: Record<string, boolean> = {
  mentions: true,
  replies: true,
  comments: true,
  edits: true,
  reminders: true,
  requests: true,
  agents: true,
}

function notificationsPanel(refresh: TabRefresh): TabPanel {
  const current: Record<string, boolean> = { ...NOTIFY_DEFAULTS, ...(S.team.info.notifyPrefs || {}) }
  const switchRow = (key: string, heading: string, desc: string) => {
    const control = toggle('', current[key] !== false, async (next: boolean) => {
      const prev = current[key] !== false
      current[key] = next
      try {
        const res = await send<{ notifyPrefs: Record<string, boolean> }>('notify-prefs', { prefs: { [key]: next } })
        S.team.info.notifyPrefs = res.notifyPrefs
        toast(heading + (next ? '已开启' : '已关闭'))
      } catch (e) {
        current[key] = prev
        control.setAttribute('aria-checked', String(prev))
        control.querySelector('.switch')?.classList.toggle('on', prev)
        fail(e)
      }
    })
    control.setAttribute('aria-label', heading)
    return setRow(heading, desc, control)
  }

  return {
    content: [
      setSection(
        '协作与讨论',
        switchRow('mentions', '提及与任务分配', '有人在页面或评论中 @ 提及你，或将任务分配给你时收到收件箱通知'),
        switchRow('replies', '评论回复', '有人回复你参与的讨论串或评论时收到通知'),
        switchRow('comments', '页面评论与建议', '你关注的页面收到新评论或修改建议时收到通知'),
      ),
      setSection(
        '页面与日程',
        switchRow('edits', '关注的页面更新', '设为「全部动态」关注的页面发生内容变更时收到通知'),
        switchRow('reminders', '日程与页面提醒', '到期提醒自动推送到你的收件箱中'),
      ),
      setSection(
        '权限与自动化',
        switchRow('requests', '权限与空间申请', '有人申请访问你的页面或申请加入团队空间时收到通知'),
        switchRow('agents', 'AI 代理与自动化', '定时代理运行完成或需要你处理时收到通知'),
      ),
      setSection(
        '收件箱管理',
        setRow(
          '批量清理已读通知',
          '将当前所有已读动态移入已归档，保持收件箱整洁',
          row(
            quiet('打开收件箱', () => {
              closeModal()
              void inbox()
            }),
            action('归档所有已读', async () => {
              await send('inbox', { archiveRead: true })
              await refreshSocial()
              toast('已归档所有已读通知')
              void refresh(false)
            }),
          ),
        ),
      ),
    ],
  }
}

function generalPanel(refresh: TabRefresh): TabPanel {
  const t = S.team
  const ws: WorkspaceSummary = t.info.workspace || {
    id: '',
    name: workspaceName(S.doc),
    icon: '',
    isPrimary: true,
    members: t.info.people?.length || 1,
    url: '/',
  }
  const canEdit = !!t.admin
  const nameInput = input(ws.name || workspaceName(S.doc), '工作空间名称', null, {
    maxlength: 65,
    readOnly: !canEdit,
  })
  const syncWorkspaceMeta = async (updated?: { name?: string; icon?: string }) => {
    const me = await send<Data>('me')
    Object.assign(t.info, me)
    const nextName = updated?.name ?? t.info.workspace?.name
    if (nextName) {
      S.doc.name = nextName
      if (S.base) S.base.name = nextName
    }
    await t.refresh()
    S.render('nav')
  }
  const saveName = action('保存', async () => {
    const cleanName = nameInput.value.trim()
    if (!cleanName) throw Error('请输入工作空间名称')
    await clean()
    const updated = await send<{ name?: string }>('workspace-update', { name: cleanName })
    await syncWorkspaceMeta(updated)
    toast('已更新工作空间名称')
    await refresh(true)
  })
  const iconControls = canEdit
    ? [
        workspaceGlyph(ws),
        button(
          '选择图标',
          (_: Event, el: HTMLElement) =>
            S.emojiPicker(el, async (emoji: string) => {
              try {
                await clean()
                const updated = await send<{ icon?: string }>('workspace-update', { icon: emoji })
                await syncWorkspaceMeta(updated)
                toast('已更新工作空间图标')
                await refresh(true)
              } catch (e) {
                fail(e)
              }
            }),
          'btn border',
          'smile',
        ),
        ws.icon
          ? quiet('恢复默认', async () => {
              await clean()
              const updated = await send<{ icon?: string }>('workspace-update', { icon: '' })
              await syncWorkspaceMeta(updated)
              toast('已恢复默认图标')
              await refresh(true)
            })
          : null,
      ]
    : [workspaceGlyph(ws), badge('仅管理员可修改')]

  const nodes: any[] = [
    setSection(
      '工作空间设置',
      setRow(
        '工作空间名称',
        canEdit ? '最多 65 个字符，会同步显示在侧边栏和工作空间切换菜单中。' : '仅工作空间管理员可更改名称。',
        canEdit ? [nameInput, saveName] : span('bl-sub', ws.name),
      ),
      setRow('图标', '选择一个表情符号作为工作空间图标，显示在侧边栏左上角和切换列表中。', iconControls),
      setRow(
        '工作空间类型',
        ws.isPrimary
          ? '默认团队工作区 · 通过 HTTPS 实时同步到服务器。'
          : '独立工作空间 · 拥有独立的页面、数据库、成员和公开链接。',
        badge(ws.isPrimary ? '默认工作空间' : '独立工作空间'),
      ),
    ),
    setSection(
      '导出与版本',
      setRow(
        '导出 Markdown 与附件',
        '将当前工作空间中你有权查看的页面和媒体打包为可读 Markdown 压缩包。',
        button('导出 Markdown', () => S.exportReadable(), 'btn border', 'archive'),
      ),
      setRow(
        '导出完整备份',
        '导出完整工作区结构与附件副本，便于本地归档或迁移。',
        button('导出备份', () => exportAll().catch(fail), 'btn border', 'download'),
      ),
      setRow(
        '工作区历史版本',
        '查看并恢复当前工作区的历史快照记录。',
        button(
          '打开版本记录',
          () => {
            closeModal()
            void showHistory()
          },
          'btn border',
          'history',
        ),
      ),
    ),
  ]

  if (!ws.isPrimary && t.info.user.kind === 'owner') {
    nodes.push(
      setSection(
        '危险操作',
        div(
          'bl-set-danger',
          setRow(
            '删除此工作空间',
            '永久删除「' + ws.name + '」中的所有页面、数据库、附件与成员数据，此操作不可撤销。',
            button(
              '删除工作空间',
              () => deleteWorkspaceDialog(ws),
              'btn danger',
              'trash',
            ),
          ),
        ),
      ),
    )
  }

  return { content: nodes }
}

function deleteWorkspaceDialog(ws: WorkspaceSummary) {
  const confirmInput = input('', '请输入「' + ws.name + '」以确认删除')
  const submit = action(
    '永久删除',
    async () => {
      if (confirmInput.value.trim() !== ws.name.trim()) throw Error('输入的工作空间名称不匹配')
      const res = await send('workspace-delete', { confirm: confirmInput.value.trim() })
      closeModal()
      toast('工作空间已删除')
      location.href = res.redirect || '/'
    },
    'trash',
  )
  submit.className = 'btn danger'
  box(
    '删除工作空间「' + ws.name + '」',
    [
      sub('此操作将彻底清空该工作空间内的全部页面、数据库、附件和历史记录，且无法恢复。默认主工作空间不受影响。'),
      field('输入工作空间名称确认', confirmInput),
    ],
    [quiet('取消', () => openSettings('通用')), submit],
    460,
  )
}

function sidebarPanel(): TabPanel {
  const overview = sidebarOverview()
  return {
    content: [
      setSection(
        '侧边栏布局',
        setRow(
          '自定义标签页与版块',
          '在左侧栏中调整顶部标签页、快捷方式、分组顺序及排序筛选方式。',
          action(
            '进入自定义模式',
            () => {
              closeModal()
              customizeSidebar()
            },
            'settings',
          ),
        ),
        setRow(
          '当前配置概览',
          '已启用 ' + overview.tabs + ' 个标签页：' + overview.names.join('、') + '。',
          badge(overview.sections + ' 个版块'),
        ),
      ),
    ],
  }
}

function importPanel(): TabPanel {
  const runKind = (kind: string) => {
    closeModal()
    if (S.importKind) void S.importKind(kind)
    else S.importFiles(page())
  }
  const dropzone = h(
    'button',
    {
      type: 'button',
      class: 'import-dropzone',
      onclick: () => runKind('any'),
      ondragenter: (e: DragEvent) => {
        e.preventDefault()
        dropzone.classList.add('drag-over')
      },
      ondragover: (e: DragEvent) => {
        e.preventDefault()
        dropzone.classList.add('drag-over')
      },
      ondragleave: (e: DragEvent) => {
        if (e.target === dropzone) dropzone.classList.remove('drag-over')
      },
      ondrop: (e: DragEvent) => {
        e.preventDefault()
        dropzone.classList.remove('drag-over')
        const files = e.dataTransfer?.files
        if (files?.length) {
          closeModal()
          if (S.importDrop) void S.importDrop(files)
          else S.importFiles(page())
        }
      },
    },
    div('import-dropzone-title', icon('upload', 18), span('', '拖拽文件到此处直接导入，或点击选择文件')),
    div('meta', '自动识别 .md / .txt、.csv / .tsv、Notion .zip 与 .ink 备份'),
  )
  return {
    content: [
      setSection(
        '快速导入',
        dropzone,
      ),
      setSection(
        '按格式导入到当前工作空间',
        div(
          'bl-set-cards',
          h(
            'button',
            { type: 'button', class: 'bl-set-card', onclick: () => runKind('zip') },
            icon('archive', 20),
            h('strong', '', 'Notion 导出包 (.zip)'),
            h('span', '', '导入 Markdown & CSV 格式的 Notion ZIP，自动还原层级、数据库和图片。'),
          ),
          h(
            'button',
            { type: 'button', class: 'bl-set-card', onclick: () => runKind('folder') },
            icon('folder', 20),
            h('strong', '', '已解压的文件夹'),
            h('span', '', '直接导入本地整理好的 Markdown 文件夹，按目录还原页面树结构。'),
          ),
          h(
            'button',
            { type: 'button', class: 'bl-set-card', onclick: () => runKind('md') },
            icon('page', 20),
            h('strong', '', 'Markdown 或纯文本'),
            h('span', '', '支持一次选择多个 .md / .txt 文件，每个文件创建一个独立页面。'),
          ),
          h(
            'button',
            { type: 'button', class: 'bl-set-card', onclick: () => runKind('csv') },
            icon('table', 20),
            h('strong', '', 'CSV / TSV 表格'),
            h('span', '', '自动推断列类型，直接导入为一个全新的数据库页面。'),
          ),
        ),
        setRow(
          '恢复 .ink 工作区备份',
          '将备份中的页面与数据库作为副本导入个人空间，原有笔记保持不变。',
          button('选择 .ink 文件', () => runKind('ink'), 'btn border', 'archive'),
        ),
      ),
    ],
  }
}

function publicPagesPanel(data: Data, refresh: TabRefresh): TabPanel {
  const items: Data[] = data?.links || []
  const liveCount = items.filter((x) => x.live).length
  const nodes: any[] = [
    row(
      flex(
        sub(
          liveCount
            ? '当前有 ' + liveCount + ' 个正在公开访问的页面' + (items.length > liveCount ? '，' + (items.length - liveCount) + ' 个已过期。' : '。')
            : '当前工作空间还没有已发布到网络的公共页面。',
        ),
      ),
      badge(liveCount + ' 个在线'),
    ),
  ]

  if (!items.length) {
    nodes.push(
      div(
        'bl-tip',
        div('bl-section', '尚未发布任何页面'),
        sub('打开任意页面，点击右上角「分享 → 发布」即可生成公开链接；发布后可在此集中查看、复制或一键停止公开。'),
      ),
    )
    return { content: nodes }
  }

  for (const item of items) {
    const p = S.doc.pages[item.page]
    const url = location.origin + workspaceBase + '/s/' + item.code + '/'
    const expiresText = !item.live
      ? '已过期'
      : item.expires < 253402300799000
        ? '截止 ' + prettyTime(item.expires, true)
        : '长期有效'
    const scopeNotes = [
      labels[item.role] || '可查看',
      expiresText,
      item.children ? '含子页' : '',
      item.records ? '含记录' : '',
    ]
      .filter(Boolean)
      .join(' · ')

    nodes.push(
      div(
        'bl-pub-row' + (item.live ? '' : ' is-expired'),
        div(
          'bl-pub-meta',
          div('bl-pub-title', p ? pageIcon(p, 16) : icon('page', 16), span('truncate', item.title)),
          sub((item.ownerName ? item.ownerName + ' · ' : '') + scopeNotes),
        ),
        div(
          'bl-pub-actions',
          item.live ? button('复制链接', () => copyText(url), 'btn small border', 'link') : null,
          p
            ? quiet('打开', () => {
                closeModal()
                S.navigate(p)
              })
            : null,
          p && item.canManage
            ? quiet('设置', () => {
                void share(p, '', '发布')
              })
            : null,
          item.live && item.canManage
            ? button(
                '停止公开',
                () =>
                  confirmAction(
                    '停止公开「' + item.title + '」？',
                    '持有原公开链接的访客将无法再用它访问此页。',
                    async () => {
                      await send('link', { page: item.page, role: 0 })
                      await S.team.refresh()
                      toast('已停止公开')
                      await refresh(true)
                    },
                    '停止公开',
                    true,
                    () => openSettings('公共页面'),
                  ),
                'btn small danger',
              )
            : null,
        ),
      ),
    )
  }

  return { content: nodes }
}

export function createWorkspaceDialog() {
  let chosenIcon = ''
  const name = input('', '例如：产品研发、个人知识库', null, { maxlength: 65 })
  const glyphWrap = div('bl-row')
  const drawGlyph = () => {
    glyphWrap.replaceChildren(
      ...[
        workspaceGlyph({ icon: chosenIcon }),
        button(
          chosenIcon ? '更换图标' : '选择图标',
          (_: Event, el: HTMLElement) =>
            S.emojiPicker(el, (emoji: string) => {
              chosenIcon = emoji
              drawGlyph()
            }),
          'btn border',
          'smile',
        ),
        chosenIcon
          ? quiet('清除', () => {
              chosenIcon = ''
              drawGlyph()
            })
          : null,
      ].filter(Boolean),
    )
  }
  drawGlyph()

  const create = action(
    '创建工作空间',
    async () => {
      const cleanName = name.value.trim()
      if (!cleanName) throw Error('请填写工作空间名称')
      await clean()
      const res = await send('workspace-create', { name: cleanName, icon: chosenIcon })
      closeModal()
      toast('正在进入「' + res.name + '」…')
      location.href = res.url
    },
    'plus',
  )

  name.onkeydown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      create.click()
    }
  }

  box(
    '新建工作空间',
    [
      sub('新工作空间拥有完全独立的页面、数据库、成员与公开链接，你可以随时从左上角工作空间菜单一键切换。'),
      field('图标（可选）', glyphWrap),
      field('工作空间名称', name),
    ],
    [quiet('取消', closeModal), create],
    460,
  )
  name.focus()
}

export function workspaceSwitcherMenu(target: HTMLElement, above = true) {
  const t = S.team
  const ws: WorkspaceSummary = t.info.workspace || {
    id: '',
    name: workspaceName(S.doc),
    icon: '',
    isPrimary: true,
    members: t.info.people?.length || 1,
    url: '/',
  }
  const workspaces: WorkspaceSummary[] = t.info.workspaces?.length ? t.info.workspaces : [{ ...ws, current: true }]
  const roleLabel = roleNames[t.info.user.kind] || '成员'
  const r = pos(target)

  const nodes: any[] = [
    div(
      'bl-ws-pop-head',
      workspaceGlyph(ws),
      div(
        'bl-ws-pop-meta',
        div('bl-ws-pop-name truncate', ws.name || workspaceName(S.doc)),
        div('bl-ws-pop-sub truncate', roleLabel + ' · ' + ws.members + ' 位成员'),
      ),
    ),
    div(
      'bl-ws-pop-quick',
      btn('settings', '设置', () => { dismiss(); void openSettings() }, 'btn border', '', 14),
      t.admin ? btn('plus', '邀请成员', () => { dismiss(); invite() }, 'btn border', '', 14) : null,
    ),
    line(),
    label(t.info.user.name + ' 的工作空间'),
    ...workspaces.map((w) => {
      const btnNode = btn(
        null,
        [
          workspaceGlyph(w, true),
          span('truncate', w.name),
          w.current ? span('bl-ws-check', icon('check', 15)) : null,
        ],
        async () => {
          dismiss()
          if (w.current) return
          try {
            await clean()
            location.href = w.url
          } catch (e) {
            fail(e)
          }
        },
        'item bl-ws-item',
      )
      return btnNode
    }),
    t.info.canCreate ? item('plus', '新建工作空间', () => createWorkspaceDialog()) : null,
    line(),
    item(avatar(t.info.user), t.info.user.name + ' · 账号与通知', () => {
      dismiss()
      void openSettings('账号')
    }),
    item('external', '退出登录', () => t.logout()),
  ]

  pop(r, nodes, { width: 286, above, sheet: true })
}

export function openSettings(initialTab?: string, options: SettingsOptions = {}) {
  const t = S.team
  if (!t || t.public) return Promise.resolve()
  const resolved = normalizeTab(initialTab)
  let currentTab: SettingsTab = resolved.tab
  let currentAiTab: string = options.aiTab || resolved.aiTab || '模型服务'
  let revision = 0
  let closed = false

  const infoRead = dialogRead(() => send('members'))
  const connectionsRead = dialogRead(() => send('mcp-connections'))
  const activityRead = dialogRead(() => send('activity'))
  const publicLinksRead = dialogRead(() => send('public-links'))
  const aiConfigRead = dialogRead<any>(() => loadAiState('config'))
  const aiAgentRead = dialogRead<any>(() => loadAiState('agents'))

  const allEntries: NavEntry[] = [
    {
      id: '账号',
      group: '账号',
      title: t.info.user.name,
      subtitle: '管理头像、显示名称、密码和登录状态',
      isProfile: true,
      keywords: '账号 个人资料 头像 名字 名称 密码 退出登录 account profile avatar password logout',
    },
    {
      id: '偏好',
      group: '账号',
      title: '偏好',
      subtitle: '选择你心仪的外观、动效和界面语言',
      glyph: 'palette',
      keywords: '偏好 外观 主题 深色 浅色 暗黑 系统 语言 英文 中文 动效 动画 快捷键 theme dark light language motion',
    },
    {
      id: '通知',
      group: '账号',
      title: '通知',
      subtitle: '自定义收件箱提醒类型、提及通知与代理动态',
      glyph: 'inbox',
      keywords: '通知 收件箱 提及 评论 回复 提醒 代理 归档 notifications inbox mention reminder',
    },
    {
      id: '设备',
      group: '账号',
      title: '设备',
      subtitle: '查看并管理当前已登录的浏览器会话',
      glyph: 'monitor',
      keywords: '设备 会话 登录 注销 sessions devices',
    },
    {
      id: '通用',
      group: '工作空间',
      title: '通用',
      subtitle: '管理工作空间名称、图标、导出备份与版本记录',
      glyph: 'settings',
      keywords: '通用 工作空间 名称 图标 导出 备份 markdown 版本 删除 general workspace name icon export backup delete',
    },
    {
      id: '成员',
      group: '工作空间',
      title: '成员',
      subtitle: '管理工作空间人员、身份权限与有效邀请',
      glyph: 'people',
      keywords: '成员 人员 邀请 管理员 访客 停用 members people invite role',
    },
    {
      id: '团队与群组',
      group: '工作空间',
      title: '团队与群组',
      subtitle: '创建和管理团队协作空间与成员群组',
      glyph: 'home',
      keywords: '团队空间 团队 群组 协作区 申请 teamspace group spaces',
      visible: () => !!t.info.canCreate,
    },
    {
      id: '侧边栏',
      group: '工作空间',
      title: '侧边栏',
      subtitle: '自定义侧边栏标签页、快捷方式与版块顺序',
      glyph: 'panel',
      keywords: '侧边栏 自定义 导航 标签页 快捷方式 sidebar customize',
    },
    {
      id: '导入',
      group: '工作空间',
      title: '导入',
      subtitle: '将 Markdown、CSV、Notion 压缩包或备份导入工作空间',
      glyph: 'upload',
      keywords: '导入 notion markdown csv zip 备份 import',
      visible: () => !!t.info.canCreate,
    },
    {
      id: 'AI 与模型',
      group: '功能',
      title: 'AI 与模型',
      subtitle: '配置模型服务商、默认模型、技能、个人指令与自动代理',
      glyph: 'bulb',
      keywords: 'ai 模型 供应商 api key 技能 个人指令 代理 任务 语音 提示词 models providers skills agents routines',
    },
    {
      id: 'MCP',
      group: '功能',
      title: 'MCP 与连接',
      subtitle: '连接 Codex、Claude 等外部客户端并管理个人令牌',
      glyph: 'server',
      keywords: 'mcp 连接 令牌 token oauth codex claude api connections',
      visible: () => !!t.info.canCreate,
    },
    {
      id: '公共页面',
      group: '功能',
      title: '公共页面',
      subtitle: '集中查看和管理已发布到网络的页面链接',
      glyph: 'globe',
      keywords: '公共页面 公开 分享 发布 链接 网站 public links publish share',
    },
    {
      id: '活动',
      group: '管理员',
      title: '活动日志',
      subtitle: '查看工作空间近期成员、权限与分享操作记录',
      glyph: 'history',
      keywords: '活动 日志 审计 管理员 activity audit log admin',
      visible: () => !!t.admin,
    },
  ]
  const entries = allEntries.filter((entry) => !entry.visible || entry.visible())

  if (!entries.some((e) => e.id === currentTab)) currentTab = '偏好'

  const searchInput = input('', '搜索设置', () => drawNav(), { 'aria-label': '搜索设置' })
  const navGroups = div('bl-settings-groups')
  const nav = div(
    'bl-settings-nav',
    div('bl-settings-search', icon('search', 15), searchInput),
    navGroups,
  )

  const headingEl = h('h2', '', '')
  const subtitleEl = h('p', '', '')
  const headCopy = div('bl-settings-head-copy', headingEl, subtitleEl)
  const head = div(
    'bl-settings-head',
    headCopy,
    ib('x', '关闭', closeModal),
  )
  const inner = div('bl-settings-inner')
  const body = div('bl-settings-body', inner)
  const foot = div('bl-settings-foot')
  foot.hidden = true
  const main = div('bl-settings-main', head, body, foot)

  const dialog = modal([nav, main], {
    title: '设置',
    cls: 'bl-modal bl-settings-modal',
    focus: false,
    close: () => {
      closed = true
    },
  })

  function drawNav() {
    for (const e of entries) if (e.isProfile) e.title = t.info.user.name
    const q = searchInput.value.trim().toLowerCase()
    const visible = q
      ? entries.filter(
          (e) =>
            e.title.toLowerCase().includes(q) ||
            e.subtitle.toLowerCase().includes(q) ||
            e.keywords.toLowerCase().includes(q),
        )
      : entries
    navGroups.replaceChildren()
    if (!visible.length) {
      navGroups.append(div('bl-settings-nav-empty', '未找到匹配设置'))
      return
    }
    const order: NavEntry['group'][] = ['账号', '工作空间', '功能', '管理员']
    for (const group of order) {
      const groupItems = visible.filter((e) => e.group === group)
      if (!groupItems.length) continue
      const groupEl = div('bl-settings-group', div('bl-settings-group-label', group))
      for (const entry of groupItems) {
        const active = entry.id === currentTab
        const b = btn(
          entry.isProfile ? avatar(t.info.user) : entry.glyph || null,
          span('truncate', entry.title),
          () => {
            if (currentTab !== entry.id) void show(entry.id)
          },
          'btn bl-settings-nav-btn' + (active ? ' active' : ''),
          '',
          16,
        )
        b.setAttribute('aria-current', active ? 'page' : 'false')
        groupEl.append(b)
      }
      navGroups.append(groupEl)
    }
  }

  async function renderTab(tab: SettingsTab, refresh: TabRefresh, fresh: boolean): Promise<TabPanel> {
    if (tab === '偏好') return preferencesPanel(refresh)
    if (tab === '通知') return notificationsPanel(refresh)
    if (tab === '通用') return generalPanel(refresh)
    if (tab === '侧边栏') return sidebarPanel()
    if (tab === '导入') return importPanel()
    if (tab === '公共页面') return publicPagesPanel(await publicLinksRead(fresh), refresh)
    if (tab === '账号') return memberPanel('账号', {}, {}, options.pendingName, () => refresh(true))
    if (tab === 'MCP') {
      if (workspaceBase) {
        return {
          content: [
            setSection(
              'MCP 与外部客户端连接',
              div(
                'bl-tip',
                div('bl-section', 'MCP 连接目前绑定在默认工作空间'),
                sub('独立工作空间的 OAuth 授权与个人 API 令牌暂未开放。请切换回默认工作空间配置 Codex、Claude 等外部客户端连接。'),
                row(
                  button(
                    '前往默认工作空间配置 MCP',
                    async () => {
                      await clean()
                      location.href = '/'
                    },
                    'btn primary',
                    'external',
                  ),
                ),
              ),
            ),
          ],
        }
      }
      const { connections } = await import('./connections')
      const content = stack()
      const refreshConn = async () => {
        if (t.admin) void activityRead(true).catch(() => {})
        await refresh(true)
      }
      connections(content, await connectionsRead(fresh), () => openSettings('MCP'), refreshConn)
      return { content }
    }
    if (tab === '活动') return memberPanel('活动', {}, await activityRead(fresh), undefined, () => refresh(true))
    if (tab === 'AI 与模型') {
      const subTabs = ['模型服务', '技能', '个人指令', '代理与任务']
      const bar = div(
        'bl-set-subtabs',
        subTabs.map((name) => {
          const b = btn(
            null,
            name,
            () => {
              if (currentAiTab !== name) {
                currentAiTab = name
                void show('AI 与模型')
              }
            },
            'btn' + (currentAiTab === name ? ' active' : ''),
          )
          b.setAttribute('aria-pressed', String(currentAiTab === name))
          return b
        }),
      )
      const panel = await aiSettingsPanel(currentAiTab, refresh, fresh, aiConfigRead, aiAgentRead)
      return {
        content: [bar, ...(Array.isArray(panel.content) ? panel.content : [panel.content])],
        footer: panel.footer,
      }
    }
    return memberPanel(tab, await infoRead(fresh), {}, undefined, () => refresh(true))
  }

  let renderedTab: SettingsTab | null = null
  async function show(tab: SettingsTab, fresh = false) {
    if (closed) return
    const switching = renderedTab !== null && renderedTab !== tab
    currentTab = tab
    lastSettingsTab = tab
    const current = ++revision
    const entry = entries.find((e) => e.id === tab) || entries[0]
    headingEl.textContent = entry.isProfile ? '账号与个人资料' : entry.title
    subtitleEl.textContent = entry.subtitle
    if (switching) animateUI(headCopy, [{ opacity: 0.5, translate: '0 3px' }, { opacity: 1, translate: '0 0' }], 150)
    dialog.setAttribute('aria-label', '设置 · ' + entry.title)
    drawNav()
    foot.hidden = true
    foot.replaceChildren()
    body.scrollTop = 0

    const refresh: TabRefresh = async (force = false) => {
      if (!closed && currentTab === tab) await show(tab, force)
    }

    const loading = setTimeout(() => {
      if (!closed && current === revision) {
        inner.replaceChildren(sub('正在加载…'))
      }
    }, 120)

    try {
      const panel = await renderTab(tab, refresh, fresh)
      clearTimeout(loading)
      if (closed || current !== revision) return
      inner.replaceChildren()
      append(inner, panel.content)
      if (switching) animateUI(inner, [{ opacity: 0.48, translate: '0 6px' }, { opacity: 1, translate: '0 0' }], 175)
      renderedTab = tab
      if (panel.footer) {
        append(foot, panel.footer)
        foot.hidden = !foot.childElementCount
      }
    } catch (e) {
      clearTimeout(loading)
      if (closed || current !== revision) return
      inner.replaceChildren(
        div('bl-tip', sub((e as Error)?.message || '加载失败，请重试'), quiet('重试', () => void show(tab, true))),
      )
    }
  }

  // Prefetch common tabs in background
  void infoRead().catch(() => {})
  if (entries.some((e) => e.id === 'MCP')) void connectionsRead().catch(() => {})
  if (entries.some((e) => e.id === '活动')) void activityRead().catch(() => {})
  void aiConfigRead().catch(() => {})
  void publicLinksRead().catch(() => {})

  return show(currentTab)
}
