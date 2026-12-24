import { base, workspaceBase, isPublicPath, config, expire } from './net'
import './team.css'
import './agent.css'
import './portrait.css'

async function boot() {
  window.boundlessPath = base
  const [fragment, params] = location.hash.split('?')
  const page = fragment.match(/^#\/([\w-]+)$/)?.[1]
  const fromShare = !isPublicPath && page && new URLSearchParams(params).get('from') === 'share'
  const query = page && (isPublicPath || fromShare) ? '?' + new URLSearchParams({ page }) : ''
  const res = await fetch(base + '/mode.json' + query, { cache: 'no-store' })
  const cfg = await res.json()
  if (!res.ok) return expire(cfg.error)
  if (isPublicPath && cfg.accountPage) {
    location.replace((workspaceBase || '') + '/' + (page === cfg.accountPage ? location.hash : '#/' + cfg.accountPage))
    return
  }
  Object.assign(config, cfg)
  window.boundlessActor = cfg.actor?.id
  window.boundlessPref = 'boundless-view-' + (workspaceBase ? workspaceBase.slice(3) + '-' : '') + (cfg.actor?.id ?? 'start')
  if (!isPublicPath && cfg.actor && location.hash.startsWith('#join=')) {
    const { accept } = await import('./login')
    return accept(cfg)
  }
  if (!cfg.actor) {
    const { login } = await import('./login')
    return login(cfg)
  }
  if (fromShare) {
    if (!cfg.pageAccess) {
      const { sharedPageAccess } = await import('./login')
      return sharedPageAccess(page, cfg.actor)
    }
    history.replaceState(null, '', (workspaceBase || '') + '/#/' + page)
  }
  if (!isPublicPath && !workspaceBase && location.hash.startsWith('#oauth=')) {
    const { consent } = await import('./connections')
    return consent(cfg.actor, location.hash.slice(7))
  }
  const { S } = await import('../public/state.js')
  const { team } = await import('./team')
  S.team = team
  if (!isPublicPath)
    window.addEventListener('hashchange', async () => {
      if (location.hash.startsWith('#join=')) {
        await team.flush()
        if (S.status === 'saved') location.reload()
      }
    })
  await import('../public/app.js')
}
boot().catch(() => expire('暂时无法连接无界笔记，请检查服务后重试。'))
