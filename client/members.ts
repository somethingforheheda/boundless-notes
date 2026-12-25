import { openPortraitEditor } from './portrait-editor'
import { openSettings } from './settings'
import { S, title, change, undo } from '../public/state.js'
import { clone } from '../public/model.js'
import { plain } from '../public/rich.js'
import { animateUI, flashCopied } from '../public/motion.js'
import {
  h,
  icon,
  append,
  div,
  span,
  btn,
  grow,
  line,
  modal,
  modalHead,
  closeModal,
  field,
  input,
  note,
  toast,
  copyText,
  confirmAction,
  fail,
  prettyTime,
  label,
} from '../public/ui.js'
import { send, workspaceBase, type Person, type Page, type Data, type Space } from './net'
import {
  row,
  stack,
  sub,
  flex,
  button,
  action,
  quiet,
  badge,
  person,
  personChoice,
  avatar,
  box,
  tabBox,
  chooser,
  levels,
  labels,
  kinds,
  check,
  clip,
  write,
  clean,
} from './widgets'

export function invite(page?: Page, team?: Space) {
  const admin = S.team.admin
  const mode = chooser(
    page && admin
      ? [
          ['guest', '仅此页访客', { icon: 'person', description: '仅能访问授权的页面和子页面' }],
          ['member', '工作区成员', { icon: 'people', description: '可以创建私人笔记，参与团队协作' }],
        ]
      : [[page ? 'guest' : 'member', page ? '页面访客' : '工作区成员']],
    page ? 'guest' : 'member',
    () => {
      output.replaceChildren()
      help.textContent =
        mode.value === 'guest'
          ? '只能访问明确分享的页面和允许继承的子页面。'
          : '可创建私人笔记，默认无权访问其他人的私人页面。'
    },
    '邀请身份',
  )
  const help = sub(
    page ? '只能访问明确分享的页面和允许继承的子页面。' : '可创建私人笔记，默认无权访问其他人的私人页面。',
  )
  const output = stack()
  const permission = chooser(
    levels(page?.blocks.some((b) => b.type === 'database') ? [1, 2, 3, 4] : [1, 2, 4]),
    page ? 2 : 4,
    () => output.replaceChildren(),
  )
  const ttl = chooser(
    [
      ['60', '1 小时', { icon: 'clock' }],
      ['1440', '24 小时', { icon: 'clock' }],
      ['10080', '7 天', { icon: 'calendar' }],
    ],
    1440,
    () => output.replaceChildren(),
    '有效期',
  )
  const create = action(
    '生成邀请链接',
    async () => {
      const r = await send('invite', {
        page: page?.id,
        team: team?.id,
        kind: mode.value,
        role: Number(permission.value),
        minutes: Number(ttl.value),
      })
      output.replaceChildren(
        clip(location.origin + workspaceBase + '/#join=' + r.code),
        sub('一次有效，请通过私密渠道发送。可在成员管理中撤销。'),
      )
    },
    'link',
  )
  box(
    page ? '邀请访问「' + title(page) + '」' : team ? '邀请加入「' + team.name + '」' : '邀请成员',
    [
      row(field('身份', mode), page || team ? field('权限', permission) : null, field('有效期', ttl)),
      help,
      create,
      output,
    ],
    quiet('返回', () => (page ? share(page) : members()), 'back'),
  )
}
export function makePrivate(p: Page, access = S.team.access, cancel?: () => void) {
  confirmAction(
    '将「' + title(p) + '」设为私人页面？',
    '将移除本页的成员和群组授权，撤销待使用的邀请，并关闭公开链接。' +
      (p.parent ? '本页也将停止继承父页面权限。' : '') +
      '继承本页权限的子页面会随之更新，子页面的独立授权会保留。',
    async () => {
      await write('make-private', { page: p.id, access })
      toast('已停止共享此页')
    },
    '停止共享',
    true,
    cancel,
  )
}

export async function share(p: Page, selected = '', initial = '共享') {
  try {
    await openShare(p, selected, initial)
  } catch (error) {
    fail(error)
  }
}

async function openShare(p: Page, selected: string, initial: string) {
  await clean()
  const copy = button('复制内部链接', (b: HTMLElement) => { copyText(location.origin + workspaceBase + '/#/' + p.id); flashCopied(b) }, 'btn border', 'link')
  if (S.team.role(p) < 5 || !S.team.info.canCreate) {
    const access = await send('my-access', { page: p.id })
    if (!S.doc.pages[p.id]) return
    box('共享「' + title(p) + '」', [
      row(avatar(S.team.info.user), flex(S.team.info.user.name + '（我）'), badge(labels[access.role])),
      ...access.why.map(([why, level]: [string, number]) => row(flex(why), labels[level])),
      sub('内部链接仅供已获得权限的账号使用。'),
    ], [
      access.role < 4 ? access.pending ? badge('已申请编辑权限') : action('申请编辑权限', async () => {
        await send('request', { page: p.id, edit: true })
        closeModal()
        toast('已向页面所有者申请编辑权限')
      }) : null,
      copy,
    ])
    return
  }
  const page = p.id,
    meta = await send('sharing', { page })
  if (!S.doc.pages[page]) return
  const own = S.team.info.owners[page]
  const link = meta.public
  const people: Person[] = meta.people
  const owners = people.filter((x) => x.id === meta.owner)
  const groups: Space[] = S.team.info.spaces
  const all = [
    ...people.filter((u) => u.id !== meta.owner).map((u) => personChoice(u, '成员与访客')),
    ...groups
      .filter((g) => g.role)
      .map(
        (g) =>
          [
            g.id,
            g.name,
            {
              group: '团队与群组',
              icon: g.kind === 'space' ? 'home' : 'people',
              description: g.kind === 'space' ? '团队空间' : '群组',
            },
          ] as const,
      ),
  ]
  let active = initial
  const back = () => {
    if (S.doc.pages[page]) void share(S.doc.pages[page], '', active)
  }
  const set = async (cmd: string, args: Data) => {
    const dialog = document.querySelector<HTMLElement>('#dialog .bl-share-dialog')
    const controls = dialog?.querySelectorAll<HTMLElement>('.modal-body, .modal-foot')
    controls?.forEach(el => { el.inert = true })
    dialog?.setAttribute('aria-busy', 'true')
    try {
      await write(cmd, { page, ...args })
      if (dialog && !dialog.closest('#dialog')) return
      if (S.doc.pages[page] && S.team.role(p) === 5) await share(S.doc.pages[page], '', active)
      else closeModal()
    } finally {
      controls?.forEach(el => { el.inert = false })
      dialog?.removeAttribute('aria-busy')
    }
  }
  const lookup = chooser(
    [['', '选择成员、群组或团队', { placeholder: true, icon: 'people' }], ...all.filter(x => !meta.grants[x[0]])],
    selected,
    (id: string) => {
      grant.disabled = !id
    },
    '成员与群组',
    '搜索成员、群组或团队…',
  )
  const canRecord = !!p.blocks.find((b) => b.type === 'database')
  const opts = (full = false, remove = false) =>
    levels([...(remove ? [0] : []), 1, 2, ...(canRecord ? [3] : []), 4, ...(full ? [5] : [])])
  const permission = chooser(opts(true), 1, () => {})
  const grant = action('添加', () => {
    if (!lookup.value) throw Error('请先选成员或群组')
    return set('grant', { target: lookup.value, role: +permission.value })
  })
  grant.disabled = !lookup.value
  const list = div('bl-stack bl-share-list')
  for (const u of owners) list.append(row(avatar(u), flex(u.name), badge('页面所有者')))
  for (const [id, role] of Object.entries(meta.grants)) {
    if (id === 'members') continue
    const u = people.find((x) => x.id === id)
    const t = u?.name || all.find((x) => x[0] === id)?.[1] || '团队'
    list.append(
      row(
        flex(u ? person(u) : t),
        chooser(
          opts(u?.kind !== 'guest', true),
          role,
          (v: string) => set('grant', { target: id, role: +v }),
          t + ' 的权限',
        ),
      ),
    )
  }
  for (const id of meta.requests) {
    const u = people.find((x) => x.id === id)
    const edit = meta.editRequests.includes(id)
    if (u)
      list.prepend(
        row(
          flex(person(u)),
          badge(edit ? '申请编辑' : '申请访问'),
          quiet('拒绝', () => set('dismiss-request', { target: id })),
          button(edit ? '允许编辑' : '允许查看', () => set('grant', { target: id, role: edit ? 4 : 1 })),
        ),
      )
  }
  const everyone = chooser(
    [['0', '无额外授权', { icon: 'lock', description: '按个人、群组和继承权限访问' }], ...opts(true)],
    meta.grants.members || 0,
    (v: string) => {
      const role = Number(v)
      if (!role) return set('grant', { target: 'members', role })
      confirmAction('授权给工作区全体成员？',
        '所有当前和以后加入的成员都将获得「' + title(p) + '」的' + labels[role] + '权限。访客需单独邀请。',
        () => set('grant', { target: 'members', role }), '确认授权', false, back)
    },
    '工作区全体成员的权限',
  )
  const common = stack()
  const publish = stack()
  if (p.parent && !p.db && own)
    common.append(check('继承父页面的访问权限', meta.inherit, (on: boolean) => set('inherit', { on })))
  if (own && !p.parent && !p.db && groups.some((g) => g.kind === 'space' && g.role >= 4)) {
    common.append(
      row(
        flex('页面归属'),
        chooser(
          [
            ['', '个人空间', { icon: 'lock' }],
            ...groups
              .filter((g) => g.kind === 'space' && g.role >= 4)
              .map((g) => [g.id, g.name, { icon: 'home' }]),
          ],
          meta.space || '',
          async (space: string) => {
            const check = await send('move-preview', { page, space })
            box(
              '移动页面前核对权限',
              [
                sub('下面是当前页面的变化。继承权限的子页会随之更新。'),
                ...check.changes.map((x: Data) =>
                  row(flex(x.name), badge(labels[x.old]), icon('arrow', 15), badge(labels[x.role])),
                ),
                check.changes.length ? null : sub('其他成员的访问权限保持不变。'),
              ],
              [
                quiet('返回', back),
                action('移动页面', () => set('move-space', { space, access: check.access })),
              ],
            )
          },
          '归属空间',
        ),
      ),
    )
  }
  if (canRecord)
    for (const b of p.blocks.filter((b) => b.type === 'database' && S.team.info.dbRoles[b.db] === 5)) {
      const origin = S.doc.pages[S.doc.dbs[b.db]?.page]
      if (origin)
        common.append(
          button(
            '记录与属性权限 · ' + (S.doc.dbs[b.db]?.title || '数据库'),
            () => rules(origin, b.db),
            'btn border',
            'table',
          ),
        )
    }
  if (own) {
    common.append(
      check('禁止内置 AI 发送此页及子页内容', !!meta.aiPrivate, (deny: boolean) =>
        set('ai-policy', { deny }),
      ),
      sub('限制从文档、来源选择器及自动任务发起的模型请求。'),
    )
    const live = link && link.expires > Date.now()
    const expires = live && link.expires < 253402300799000
    const level = chooser(
      [
        ['0', '不公开', { icon: 'lock', description: '仅已获授权的账号可以访问' }],
        ['1', '任何人可查看', { icon: 'eye', description: '持有链接即可阅读，不能评论或修改' }],
        ['2', '任何人可评论', { icon: 'comment', description: '持有链接即可阅读、评论和回复' }],
        ['4', '任何人可编辑', { icon: 'pen', description: '持有链接即可修改内容和调整顺序' }],
      ],
      live ? link.role : 0,
      () => draw(),
      '公开访问权限',
    )
    const ttl = chooser(
      [
        ...(expires ? [['keep', '保留截止日期', { icon: 'calendar' }]] : []),
        ['0', '永久', { icon: 'forever' }],
        ['1', '一天', { icon: 'clock' }],
        ['7', '七天', { icon: 'calendar' }],
        ['30', '三十天', { icon: 'calendar' }],
        ['90', '九十天', { icon: 'calendar' }],
      ],
      expires ? 'keep' : 0,
      () => {},
      '链接有效期',
    )
    const settings = div('bl-stack bl-link-settings')
    const children = check('包含允许继承的子页面', !!link?.children)
    const rows = check('包含页面中的源数据库记录', !!link?.records)
    const uploads = check('允许匿名上传附件', !!link?.uploads)
    const checked = (label: HTMLElement) => label.querySelector('input')!.checked
    const submit = async (rotate = false) => {
      const role = +level.value
      const policy = {
        role,
        days: ttl.value === 'keep' ? 0 : +ttl.value,
        keepExpiry: ttl.value === 'keep',
        children: checked(children),
        records: checked(rows),
        uploads: role === 4 && checked(uploads),
        rotate,
      }
      if (!role) return stopSharing()
      await clean()
      const summary = await send('public-preview', { page, ...policy })
      if (!settings.isConnected) return
      const details = [
        '当前页',
        summary.children ? summary.children + ' 个子页' : '',
        summary.databases ? summary.databases + ' 个数据库' : '',
        summary.records ? summary.records + ' 条记录' : '',
        summary.files ? summary.files + ' 份附件' : '',
      ].filter(Boolean)
      const actionText = ['', '查看', '评论', '', '编辑'][role]
      confirmAction(
        rotate ? '重置公开链接？' : '确认公开范围',
        '持有链接的人无需登录即可' +
          actionText +
          '「' +
          title(p) +
          '」。可见范围包括' +
          details.join('、') +
          '。' +
          (summary.missing ? summary.missing + ' 个数据库视图不会显示。' : '') +
          (policy.children || policy.records ? '后续新增且符合范围的内容也会公开。' : '') +
          (policy.uploads ? '访客还可以上传附件。' : '') +
          (rotate ? '旧链接将立即失效。' : ''),
        () => set('link', { ...policy, scopeHash: summary.scopeHash }),
        '确认',
        false,
        back,
      )
    }
    function stopSharing() {
      confirmAction('停止公开此页？', '持有原链接的访客将无法再用它访问此页。', () => set('link', { role: 0 }), '停止公开', true, back)
    }
    function draw() {
      settings.replaceChildren()
      if (live) {
        settings.append(
          clip(location.origin + workspaceBase + '/s/' + link.code + '/', '复制公开链接'),
          sub('当前链接 · ' + labels[link.role] + (expires ? ' · 截止 ' + prettyTime(link.expires, true) : ' · 长期有效')),
        )
      } else if (!+level.value) {
        settings.append(
          div(
            'bl-publish-hero',
            div('bl-publish-art', icon('globe', 24)),
            h('strong', '', '发布到网络'),
            sub(
              link
                ? '原公开链接已过期。重新发布后，持有新链接的人无需登录即可查看「' + title(p) + '」。'
                : '生成公开链接，持有链接的人无需登录即可查看「' + title(p) + '」，可随时调整权限或停止公开。',
            ),
            div(
              'bl-publish-points',
              div('bl-publish-point', icon('eye', 14), h('span', '', '默认仅可查看，也可在上方切换评论或编辑权限')),
              div('bl-publish-point', icon('clock', 14), h('span', '', '支持设置有效期，以及是否包含子页面和数据库记录')),
              div('bl-publish-point', icon('shield', 14), h('span', '', '正式公开前会先核对可见范围，随时可停止公开')),
            ),
            action('发布到网络', () => {
              level.value = '1'
              draw()
              return submit()
            }),
          ),
        )
      } else if (link) settings.append(sub('链接已过期。重新开启会生成新链接。'))
      if (+level.value) {
        const advanced = h('details', { class: 'bl-share-options', open: !live },
          h('summary', '', '链接选项'),
          stack(
          div('bl-row bl-access-row', flex('有效期'), ttl),
          children,
          rows,
          +level.value === 4 ? uploads : null,
          ))
        settings.append(advanced, sub('持有公开链接的人无需登录即可访问。'))
      }
      if (+level.value || live)
        settings.append(
          row(
            live ? button('停止公开', stopSharing, 'btn danger') : null,
            live && +level.value ? quiet('重置链接', () => submit(true), 'refresh') : null,
            grow(),
            +level.value ? action(live ? '保存公开设置' : '开启公开分享', () => submit()) : null,
          ),
        )
    }
    publish.append(div('bl-row bl-access-row', icon('globe', 18), flex('公开链接'), level), settings)
    draw()
  }
  if (own && people.some((u) => u.kind !== 'guest' && u.id !== meta.owner)) {
    const select = chooser(
      [
        ['', '移交页面给…', { placeholder: true, icon: 'person' }],
        ...people.filter((u) => u.id !== meta.owner && u.kind !== 'guest').map((u) => personChoice(u)),
      ],
      '',
      () => {},
      '移交给',
      '搜索成员…',
    )
    common.append(
      row(
        select,
        quiet('移交', () => {
          if (select.value)
            confirmAction(
              '移交页面',
              '对方将获得页面所有权，当前公开链接会关闭。',
              () => set('transfer', { target: select.value }),
              '确认移交',
              false,
              back,
            )
        }),
      ),
    )
  }
  const preview = chooser(
    [
      ['', '以成员身份预览可见范围…', { placeholder: true, icon: 'eye' }],
      ...people.filter((u) => u.id !== S.team.info.user.id).map((u) => personChoice(u)),
    ],
    '',
    async (target: string) => {
      if (!target) return
      const result = await send('preview', { page, target })
      const schema = result.tables.map((t: Data) =>
        stack(
          h('strong', '', t.title || '数据库'),
          sub(t.rows + ' 条可见记录'),
          row(...t.columns.map((c: Data) => badge(c.name + (c.edit ? '' : ' · 只读')))),
          sub(t.samples.join('、')),
        ),
      )
      box(
        result.name + ' 的可见范围',
        [
          row(flex(title(p)), badge(labels[result.role])),
          ...result.why.map(([reason, level]: [string, number]) => row(flex(reason), labels[level])),
          result.role ? sub('可见子页面 ' + result.childCount + ' 个') : sub('此人当前不能访问该页面'),
          ...schema,
        ],
        quiet('返回分享', back),
      )
    },
    '预览成员的访问权限',
    '搜索成员…',
  )
  const names = ['共享']
  if (own) names.push('发布')
  if (people.length > 1) common.prepend(preview)
  if (common.childElementCount) names.push('权限设置')
  await tabBox(names, names.includes(initial) ? initial : '共享', () => '分享「' + title(p) + '」', (tab) => {
    active = tab
    if (tab === '发布') return { content: publish }
    if (tab === '权限设置') return { content: common }
    return { content: [
      selected ? sub('这位成员暂时看不到本页。点击「添加」后才会授予访问权限，之后可在正文中提及。') : null,
      div('bl-invite-row', lookup, permission, grant),
      row(quiet('邀请新账号', () => invite(p), 'plus'), grow(), badge('一次性邀请链接')),
      div('bl-section', '有权访问的人员和群组'),
      list,
      line(),
      div('bl-row bl-access-row', icon('people', 18), flex('工作区全体成员'), everyone),
      p.parent && meta.inherit ? sub('同时继承父页面的访问权限') : null,
      meta.space ? sub('可通过所属团队空间获得访问权限') : null,
      link?.expires > Date.now() ? row(icon('globe', 17), flex('已公开 · ' + labels[link.role]),
        quiet('管理链接', () => share(p, '', '发布'))) : null,
    ], footer: [
      own && !meta.space && !p.db && (
        Object.keys(meta.grants).length ||
        link?.expires > Date.now() ||
        meta.hasInvites ||
        (p.parent && meta.inherit && S.team.info.areas[page] && S.team.info.areas[page] !== 'mine')
      ) ?
        button('停止共享', () => makePrivate(p, meta.access, back), 'btn danger') : null,
      grow(), copy,
    ] }
  }, 'bl-share-dialog')
}
function rules(p: Page, id: string) {
  const d = S.doc.dbs[id]
  const cfg = structuredClone(S.team.info.rules[id] || { columns: {} })
  const fields = d.columns.filter((c: Data) => c.type === 'person')
  const who = chooser(
    [['', '不按人员限制'], ['@creator', '按记录创建者'], ...fields.map((c: Data) => [c.id, c.name])],
    cfg.person || '',
    () => {},
    '按人员列分配',
  )
  const assigned = chooser(levels([1, 2, 3, 4]), cfg.assigned || 3, () => {})
  const only = check('只让普通成员看到分配给自己的记录', cfg.onlyAssigned)
  const cols = stack()
  for (const c of d.columns.filter((c: Data) => c.type !== 'title')) {
    const rule = (cfg.columns[c.id] ??= { default: 4, grants: {} })
    const options = [
      ['0', '隐藏', { icon: 'hidden' }],
      ['1', '只读', { icon: 'eye' }],
      ['4', '可修改', { icon: 'pen' }],
    ]
    const users = div('bl-stack')
    const ex = chooser(
      [
        ['', '添加例外…', { placeholder: true, icon: 'person' }],
        ...S.team.info.people.map((u: Person) => personChoice(u)),
      ],
      '',
      (id: string) => {
        if (id) {
          rule.grants[id] = 4
          ex.value = ''
          draw()
        }
      },
      '添加 ' + c.name + ' 的例外',
      '搜索成员…',
    )
    function draw() {
      users.replaceChildren()
      for (const [id, v] of Object.entries(rule.grants)) {
        users.append(
          row(
            flex(window.boundlessName(id)),
            chooser(options, v, (value: string) => (rule.grants[id] = +value)),
            quiet('移除', () => {
              delete rule.grants[id]
              draw()
            }),
          ),
        )
      }
    }
    draw()
    cols.append(
      row(
        flex(c.name),
        chooser(options, rule.default, (v: string) => (rule.default = +v), c.name + ' 默认权限'),
        ex,
      ),
      users,
    )
  }
  box(
    '记录与属性访问权限',
    [
      sub('当前数据库的完全访问者可见所有内容。个人例外和其他授权取更宽的权限。'),
      stack(
        row(who, assigned),
        only,
        sub(
          fields.length
            ? '人员列用于分配权限时，仅完全访问者可以改动该列。'
            : '新建「人员」属性后，也可以按负责人分配记录。',
        ),
      ),
      line(),
      cols,
    ],
    action('保存权限', async () => {
      await write('rules', {
        page: p.id,
        db: id,
        rules: {
          ...cfg,
          person: who.value,
          assigned: +assigned.value,
          onlyAssigned: !!who.value && only.querySelector('input').checked,
        },
      })
      closeModal()
      toast('已更新数据库权限')
    }),
    555,
  )
}
export function members(tab?: string, pendingName?: string) {
  return openSettings(tab, { pendingName })
}

export function memberPanel(
  tab: string,
  info: Data,
  extra: Data,
  pendingName?: string,
  onDone?: () => Promise<void>,
) {
  const t = S.team
  const content = stack()
  const again = async (cmd: string, m: Data) => {
    await write(cmd, m)
    if (onDone) await onDone()
    else await members(tab)
  }
  const self = info.people?.find((person: Person) => person.id === t.info.user.id) || t.info.user
  const people: Person[] = info.people || []
  if (tab === '成员') {
    content.append(
      row(
        flex(sub('按邀请加入 · ' + people.length + ' 个账号')),
        t.admin ? action('邀请成员', () => invite(), 'plus') : null,
      ),
    )
    for (const u of people) {
      const el = row(flex(person(u)))
      if (u.id === self.id) el.append(badge('我'))
      if (u.disabled) el.append(badge('已停用'))
      if (self.kind === 'owner' && u.id !== self.id) {
        el.append(
          chooser(
            [
              ['admin', '管理员', { icon: 'shield' }],
              ['member', '成员', { icon: 'people' }],
              ['guest', '访客', { icon: 'person' }],
            ],
            u.kind,
            (kind: string) =>
              confirmAction(
                '变更身份',
                u.name + ' 将成为' + kinds[kind] + '。',
                () => again('role', { user: u.id, kind }),
                '确认',
              ),
            u.name + ' 的身份',
          ),
        )
      }
      if (
        t.admin &&
        u.id !== self.id &&
        u.kind !== 'owner' &&
        (self.kind === 'owner' || u.kind !== 'admin')
      ) {
        el.append(
          quiet(u.disabled ? '恢复' : '停用', () =>
            confirmAction(
              '更改账号状态',
              u.disabled ? '恢复账号访问权限。' : '将立即结束此账号的会话。',
              () => again('disable', { user: u.id, disabled: !u.disabled }),
              '确认',
            ),
          ),
        )
      }
      content.append(el)
    }
    if (info.invites.length) content.append(line(), label('有效邀请'))
    for (const inv of info.invites)
      content.append(
        row(
          flex(kinds[inv.kind] + ' · ' + labels[inv.role], sub('截至 ' + prettyTime(inv.expires, true))),
          quiet('撤回', () => again('revoke-invite', { id: inv.id })),
        ),
      )
  } else if (tab === '团队与群组') {
    if (t.info.canCreate)
      content.append(button('创建团队空间或群组', () => spaceEditor(undefined, people), 'btn border', 'plus'))
    for (const sp of info.spaces as Space[]) {
      const node = row(
        flex(
          sp.name,
          sub(
            (sp.kind === 'group' ? '群组' : '团队空间') +
              ' · ' +
              ({ private: '私密', open: '开放', closed: '申请加入' } as Data)[sp.visibility],
          ),
        ),
      )
      if (sp.admin)
        node.append(
          button(sp.requests.length ? '管理 · ' + sp.requests.length + ' 个申请' : '管理', () =>
            spaceEditor(sp, people),
          ),
        )
      if (!sp.role && sp.visibility === 'closed')
        node.append(
          sp.requested
            ? quiet('撤回申请', () => again('dismiss-space', { id: sp.id, user: self.id }))
            : button('申请加入', () => again('request-space', { id: sp.id })),
        )
      if (!sp.role && sp.visibility === 'open')
        node.append(button('加入', () => again('join-space', { id: sp.id })))
      if (sp.role && sp.owner !== self.id) node.append(quiet('退出', () => again('leave', { id: sp.id })))
      content.append(node)
    }
  } else if (tab === '账号') {
    const name = input(pendingName ?? self.name, '显示名称', null, { maxlength: 36 })
    const pw = input('', '当前密码', null, { type: 'password', autocomplete: 'current-password' })
    const next = input('', '新密码，至少 12 个字符', null, { type: 'password', autocomplete: 'new-password' })
    const openPortrait = () =>
      openPortraitEditor(self, () => void members('账号', name.value === self.name ? undefined : name.value))
    content.append(
      row(
        h(
          'button',
          {
            class: 'btn bl-profile-picture',
            type: 'button',
            'aria-label': '编辑头像',
            onclick: openPortrait,
          },
          avatar(self),
        ),
        flex(h('strong', '', '头像'), sub('挑选一个角色、自由搭配或上传照片')),
        button('更换头像', openPortrait, 'btn border', 'pen'),
      ),
      line(),
      row(
        flex(field('显示名称', name)),
        button('保存', () => again('profile', { name: name.value })),
      ),
      line(),
      h(
        'details',
        'bl-form-section',
        h('summary', '', '修改密码'),
        stack(
          field('当前密码', pw),
          field('新密码', next),
          button('修改密码并退出其他设备', async () => {
            await send('password', { old: pw.value, password: next.value })
            location.reload()
          }),
        ),
      ),
      line(),
      button('退出登录', () => t.logout(), 'btn danger', 'external'),
    )
  } else if (tab === '设备') {
    for (const item of info.sessions) {
      content.append(
        row(
          flex(div('bl-clamp', item.agent || '未知设备'), sub(prettyTime(item.issued, true))),
          item.current ? badge('当前设备') : button('注销', () => again('revoke-session', { id: item.id })),
        ),
      )
    }
  } else if (tab === '活动') {
    const actions: Data = {
      'ai-policy': '调整页面 AI 权限',
      'ai-approve': '确认代理操作',
      'ai-undo': '撤销代理操作',
      accept: '接受邀请',
      'request-space': '申请加入团队',
      'dismiss-space': '处理加入申请',
      'transfer-space': '移交团队',
      'remove-space': '解散团队',
      'api-create': '创建个人令牌',
      invite: '创建邀请',
      link: '调整公开链接',
      membership: '调整团队成员',
      role: '更改身份',
      disable: '更改成员状态',
      grant: '调整页面授权',
      rules: '调整数据库权限',
      transfer: '移交页面',
      profile: '更新资料',
      'portrait-save': '更换头像',
      inherit: '更改继承',
      'move-space': '移动空间',
      leave: '退出空间',
      join: '加入空间',
    }
    for (const e of extra.entries)
      content.append(
        row(flex(e.name + ' · ' + (actions[e.action] || e.action)), sub(prettyTime(e.stamp, true))),
      )
  }
  if (!content.children.length) content.append(sub('暂无记录'))
  return { content }
}
function spaceEditor(sp: Space | undefined, people: Person[]) {
  const kind = chooser(
    [
      ['space', '团队空间', { icon: 'home' }],
      ['group', '群组', { icon: 'people' }],
    ],
    sp?.kind || 'space',
    () => {},
    '类型',
  )
  const name = input(sp?.name || '', '名称')
  const visibility = chooser(
    [
      ['private', '私密', { icon: 'lock', description: '仅参与者可见' }],
      ['closed', '可见', { icon: 'eye', description: '需要申请加入' }],
      ['open', '开放', { icon: 'globe', description: '工作区成员可直接加入' }],
    ],
    sp?.visibility || 'private',
    () => {},
    '加入方式',
  )
  const def = chooser(levels([1, 2, 4]), sp?.default_role || 4, () => {}, '新成员默认权限')
  const rows = stack()
  if (sp) {
    const refresh = async (cmd: string, data: Data = {}) => {
      await write(cmd, { id: sp.id, ...data })
      await members('团队与群组')
    }
    for (const id of sp.requests) {
      const pending = people.find((u) => u.id === id)
      if (pending)
        rows.append(
          row(
            flex(person(pending)),
            badge('申请加入'),
            quiet('拒绝', () => refresh('dismiss-space', { user: id })),
            action('允许', () => refresh('membership', { user: id, role: sp.default_role })),
          ),
        )
    }
    for (const u of people.filter((u) => !u.disabled && u.kind !== 'guest' && u.id !== sp.owner)) {
      rows.append(
        row(
          flex(person(u)),
          chooser(
            levels([0, 1, 2, 4]),
            sp.users[u.id] || 0,
            async (role: string) => {
              await write('membership', { id: sp.id, user: u.id, role: +role })
              toast('已修改成员权限')
            },
            u.name + ' 的权限',
          ),
        ),
      )
    }
    if (S.team.admin) rows.append(button('通过邀请链接添加新成员', () => invite(undefined, sp)))
    if (sp.owner === S.team.info.user.id) {
      const targets = people.filter((u) => u.id !== sp.owner && sp.users[u.id] && !u.disabled)
      if (targets.length)
        rows.append(
          chooser(
            [
              ['', '移交管理权…', { placeholder: true, icon: 'person' }],
              ...targets.map((u) => personChoice(u)),
            ],
            '',
            (id: string) => {
              if (id)
                confirmAction(
                  '移交管理权',
                  '此成员将管理空间的设置和成员。',
                  () => refresh('transfer-space', { user: id }),
                  '移交',
                )
            },
            '移交管理权',
            '搜索成员…',
          ),
        )
      rows.append(
        quiet(
          '解散',
          () =>
            confirmAction(
              '解散' + sp.name + '？',
              '空间内页面保留在各自所有者的个人空间。通过此空间或群组获得的权限会被撤回。',
              () => refresh('remove-space'),
              '解散',
              true,
            ),
          'trash',
        ),
      )
    }
  }
  box(
    sp ? '管理' + sp.name : '创建团队空间或群组',
    [
      row(sp ? null : field('类型', kind), flex(field('名称', name))),
      row(field('可见性', visibility), field('默认权限', def)),
      sub('团队空间可以放置共享页面。群组用于一次性分配页面权限。'),
      rows,
    ],
    [
      quiet('返回', () => members('团队与群组')),
      action('保存', async () => {
        await write('space', {
          id: sp?.id,
          name: name.value,
          visibility: visibility.value,
          kind: sp?.kind || kind.value,
          role: +def.value,
        })
        await members('团队与群组')
      }),
    ],
    560,
  )
}
function historyBlockText(b: any) {
  if (b.type === 'database') return '▦ ' + (S.doc.dbs[b.db]?.title || '数据库')
  if (b.type === 'page' || b.type === 'link') return '↗ ' + (S.doc.pages[b.page]?.title || '子页面')
  if (b.type === 'divider') return '────────'
  if (b.type === 'table') return (b.cells || []).map((r: string[]) => r.map(plain).join('  │  ')).join('\n')
  if (b.media) return '⧉ ' + (b.media.name || '附件') + (b.caption ? ' · ' + b.caption : '')
  if (b.type === 'bookmark') return b.name || b.url || '网页书签'
  const prefix = b.type === 'todo' ? (b.checked ? '✓ ' : '□ ') : b.type === 'bullet' ? '• ' : b.type === 'quote' ? '▎' : ''
  return prefix + plain(b.html || '')
}
function historyBlockLine(b: any, text: string) {
  if (b.type === 'divider') return h('hr')
  const name =
    b.type === 'database'
      ? 'table'
      : ['page', 'link'].includes(b.type)
        ? 'arrowUpRight'
        : b.media
          ? 'clip'
          : b.type === 'todo'
            ? b.checked
              ? 'checkSquare'
              : 'square'
            : b.type === 'bullet'
              ? 'bullet'
              : b.type === 'quote'
                ? 'quote'
                : null
  return name ? [icon(name, 16), ' ', text.slice(b.type === 'quote' ? 1 : 2)] : text
}
function restoreTeamPageSafe(live: Page, old: Data) {
  const isContainer = (b: any) => b.type === 'database' || b.type === 'page'
  const stillPresent = new Map((live.blocks || []).filter(isContainer).map((b: any) => [b.id, b]))
  const nextBlocks: any[] = []
  for (const b of old.blocks || []) {
    if (isContainer(b)) {
      const match = stillPresent.get(b.id)
      if (match) {
        nextBlocks.push(match)
        stillPresent.delete(b.id)
      }
    } else {
      nextBlocks.push(clone(b))
    }
  }
  nextBlocks.push(...stillPresent.values())
  change(
    '恢复页面版本',
    () => {
      for (const k of ['title', 'icon', 'cover', 'position', 'small', 'full', 'font']) {
        if (Object.hasOwn(old, k)) (live as any)[k] = clone(old[k])
        else delete (live as any)[k]
      }
      if (!live.database) live.blocks = nextBlocks.length ? nextBlocks : [{ id: live.blocks?.[0]?.id || 'b1', type: 'text', html: '' }]
      if (live.database && S.doc.dbs[live.blocks[0]?.db]) S.doc.dbs[live.blocks[0].db].title = live.title
    },
    true,
    live,
  )
  toast('已恢复页面内容', '撤销', () => undo())
}
export async function historyPage(p: Page) {
  if (!p || S.team.role(p) !== 5) return toast('页面历史仅向完全访问者开放')
  await clean()
  const data = await send('history', { page: p.id })
  const revisions: Data[] = data.history || []
  if (!revisions.length) {
    box(
      '版本历史 · ' + title(p),
      [div('empty-state', icon('history', 30), sub('此页面尚无已保存的历史版本'))],
      null,
      460,
    )
    return
  }
  const list = div('history-index')
  const preview = div('history-preview')
  const footer = div('modal-foot')
  const latestRev = revisions[0]?.rev
  let seq = 0

  async function pick(r: Data, el: HTMLElement) {
    const token = ++seq
    const switching = preview.childElementCount > 0 && !preview.firstElementChild?.classList.contains('empty-note')
    for (const other of Array.from(list.children) as Element[]) other.classList.toggle('selected', other === el)
    if (switching) {
      preview.style.opacity = '0.6'
      preview.setAttribute('aria-busy', 'true')
    } else {
      preview.replaceChildren(note('正在读取版本内容…'))
      footer.replaceChildren()
    }
    try {
      const { history: old } = await send('history', { page: p.id, rev: r.rev })
      if (token !== seq) return
      preview.style.opacity = ''
      preview.removeAttribute('aria-busy')
      const entries = (old.blocks || []).map((b: any) => ({ b, text: historyBlockText(b) }))
      const meta = (r.name ? r.name + ' · ' : '') + prettyTime(r.stamp, true) + ' · v' + r.rev + (r.label ? ' · ' + r.label : '')
      preview.replaceChildren(
        span('muted', meta),
        h('h2', 'version-title', old.icon || '', old.title || '无标题'),
        ...entries.map((x: any) => div('version-block kind-' + x.b.type, historyBlockLine(x.b, x.text))),
      )
      preview.scrollTop = 0
      if (switching) animateUI(preview, [{ opacity: 0.55, translate: '0 4px' }, { opacity: 1, translate: '0 0' }], 165)
      const canRestore = !p.locked && !p.database && r.rev !== latestRev
      footer.replaceChildren()
      append(
        footer,
        btn('duplicate', '复制纯文本', (_e: Event, t: HTMLElement) => { copyText([old.title || '无标题', ...entries.map((x: any) => x.text)].join('\n')); flashCopied(t) }, 'btn subtle'),
        grow(),
        r.rev === latestRev ? badge('当前最新版本') : null,
        canRestore
          ? btn(
              'undo',
              '恢复此版本',
              () =>
                confirmAction(
                  '恢复此版本？',
                  '将恢复标题、封面、排版和正文内容，并保留当前已有的子页面、内联数据库、属性和评论。恢复前的内容仍可在版本历史中查看。',
                  () => {
                    const live = S.doc.pages[p.id]
                    if (live) restoreTeamPageSafe(live, old)
                  },
                  '恢复',
                  false,
                  () => void historyPage(p),
                ),
              'btn primary',
            )
          : null,
      )
    } catch (err) {
      if (token === seq) {
        preview.style.opacity = ''
        preview.removeAttribute('aria-busy')
        preview.replaceChildren(note((err as Error)?.message || '读取版本失败'))
        footer.replaceChildren()
      }
    }
  }

  for (const r of revisions) {
    const el = btn(
      null,
      [
        div('row', span('truncate', prettyTime(r.stamp, true)), grow(), badge('v' + r.rev)),
        span('truncate meta', (r.name || '成员') + ' · ' + (r.label || '修改页面')),
      ],
      () => void pick(r, el),
      'history-version',
    )
    list.append(el)
  }
  modal([modalHead('版本历史 · ' + title(p)), div('history-browser', list, preview), footer], { width: 860 })
  await pick(revisions[0], list.firstChild as HTMLElement)
}
