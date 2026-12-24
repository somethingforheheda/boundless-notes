import { h, div, span, btn, input, field, icon, preferences } from '../public/ui.js'
import { send, type Data, type Person } from './net'

export function login(cfg: Data) {
  preferences()
  const query = new URLSearchParams(location.hash.slice(1))
  const invite = query.get('join') || ''
  const mode = cfg.claim ? 'claim' : invite ? 'join' : cfg.ready ? 'login' : 'setup'
  const title =
    mode === 'claim'
      ? '认领旧工作区'
      : mode === 'join'
        ? '接受邀请'
        : mode === 'setup'
          ? '创建你的工作区'
          : '登录无界笔记'
  const user = input('', '输入账号', null, {
    name: 'username',
    autocomplete: 'username',
    required: '',
    maxLength: 48,
    autocapitalize: 'off',
  })
  const name = input('', '显示名称', null, { autocomplete: 'nickname', maxlength: 36 })
  const pass = input('', '输入密码', null, {
    type: 'password',
    name: 'password',
    required: '',
    minlength: mode === 'login' || cfg.hasPassword ? 1 : 12,
    maxlength: 256,
    autocomplete: mode === 'login' || cfg.hasPassword ? 'current-password' : 'new-password',
  })
  const remember = h('input', { type: 'checkbox', checked: true })
  const error = div('bl-error')
  const go = h(
    'button',
    { type: 'submit', class: 'btn primary bl-next' },
    mode === 'login' ? '登录' : mode === 'claim' ? '认领并进入' : mode === 'setup' ? '创建并进入' : '加入工作区',
    icon('arrow', 17),
  )
  const form = h(
    'form',
    { class: 'bl-auth' },
    div('bl-wordmark', h('img', { src: '/boundless.svg?v=2', width: 42, height: 42, alt: '' })),
    h('h1', '', title),
    div(
      'bl-sub',
      mode === 'claim'
        ? cfg.hasPassword
          ? '选一个账号名，并用原工作区密码验证。原有笔记仍然只对你可见。'
          : '原工作区没有设置密码。请在本机创建所有者账号。'
        : mode === 'join'
          ? '填写新账号，邀请仅可使用一次。'
          : mode === 'setup'
            ? '第一个账号将成为工作区所有者。'
            : '使用受邀加入的账号继续。',
    ),
    field('账号', user),
    mode !== 'login' ? field('显示名称', name) : null,
    field(cfg.hasPassword ? '原工作区密码' : mode === 'login' ? '密码' : '密码 · 至少 12 个字符', pass),
    mode === 'login' ? h('label', 'bl-inline', remember, '在此设备上保持登录') : null,
    go,
    error,
    mode === 'join'
      ? btn(
          null,
          '使用已有账号登录',
          () => {
            form.replaceChildren()
            const joinHash = location.hash
            history.replaceState(null, '', '/')
            login({ ...cfg, ready: true, joinHash })
            panel.remove()
          },
          'btn border',
        )
      : null,
    mode === 'login' ? div('bl-sub bl-center', '还没有账号？请向管理员或页面所有者索取邀请链接。') : null,
  )
  if (cfg.lab && mode === 'login') {
    const as = (id: string) => {
      user.value = id
      pass.value = 'boundless-sample'
      remember.checked = false
      form.requestSubmit()
    }
    form.insertBefore(
      div(
        'bl-tip',
        h('strong', '', '本机示例 · 模拟模型'),
        div('bl-sub', '仅供体验，重启示例服务会清空内容。请勿输入个人资料。'),
        div(
          'bl-row',
          btn(null, '体验林夏 · 所有者', () => as('sample'), 'btn border'),
          btn(null, '体验陈晨 · 成员', () => as('chen'), 'btn border'),
        ),
      ),
      form.querySelector('.field'),
    )
  }
  form.onsubmit = async (e: SubmitEvent) => {
    e.preventDefault()
    go.disabled = true
    error.textContent = ''
    try {
      await send(mode, {
        username: user.value,
        password: pass.value,
        name: name.value,
        invite,
        remember: remember.checked,
      })
      pass.value = ''
      if (mode !== 'login' || cfg.joinHash) history.replaceState(null, '', '/' + (cfg.joinHash || ''))
      location.reload()
    } catch (e: any) {
      error.textContent = e.message
      go.disabled = false
    }
  }
  const panel = div('bl-gate', form, div('bl-signature', '无界笔记', span('', 'Boundless')))
  const boot = document.querySelector('#boot')
  if (boot) boot.replaceWith(panel)
  else document.body.append(panel)
  user.focus()
}
export function accept(cfg: Data) {
  preferences()
  const invite = new URLSearchParams(location.hash.slice(1)).get('join')
  const error = div('bl-error')
  const ok = btn(
    null,
    '使用当前账号接受邀请',
    async () => {
      ok.disabled = true
      try {
        const { page } = await send('accept', { invite })
        history.replaceState(null, '', page ? '/#/' + page : '/')
        location.reload()
      } catch (e: any) {
        error.textContent = e.message
        ok.disabled = false
      }
    },
    'btn primary bl-next',
  )
  const panel = div(
    'bl-gate',
    div(
      'bl-auth',
      div('bl-wordmark', h('img', { src: '/boundless.svg?v=2', width: 42, height: 42, alt: '' })),
      h('h1', '', '接受邀请'),
      div('bl-sub', '当前已登录为 ' + cfg.actor.name + '。若要使用其他账号，请在无痕窗口打开邀请链接。'),
      ok,
      error,
      btn(
        null,
        '返回工作区',
        () => {
          history.replaceState(null, '', '/')
          location.reload()
        },
        'btn border',
      ),
    ),
  )
  document.querySelector('#boot')?.replaceWith(panel)
}

export function sharedPageAccess(page: string, actor: Person) {
  preferences()
  const status = div('bl-sub')
  status.setAttribute('role', 'status')
  const request = ['owner', 'admin', 'member'].includes(actor.kind)
    ? btn(null, '申请访问', async (_: Event, button: HTMLButtonElement) => {
        button.disabled = true
        try {
          await send('request', { page })
          status.textContent = '如果页面仍然存在，所有者会收到申请。'
        } catch (e: any) {
          button.disabled = false
          status.textContent = e.message
        }
      }, 'btn primary')
    : null
  document.querySelector('#boot')?.replaceWith(
    div(
      'bl-gate',
      div(
        'bl-auth',
        h('h1', '', '此账号暂无页面访问权限'),
        div('bl-sub', '当前账号 · ' + actor.name + '。你仍可在原标签页里查看公开分享。'),
        status,
        request,
        h('a', { class: 'btn border', href: '/' }, '前往我的工作区'),
      ),
    ),
  )
}
