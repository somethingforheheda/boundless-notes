import { base, config, expire } from './net'
import './team.css'
import './agent.css'
import './portrait.css'

async function boot() {
  window.boundlessPath = base
  const res = await fetch(base + '/mode.json', { cache: 'no-store' })
  const cfg = await res.json()
  if (!res.ok) return expire(cfg.error)
  Object.assign(config, cfg)
  window.boundlessActor = cfg.actor?.id
  window.boundlessPref = 'boundless-view-' + (cfg.actor?.id ?? 'start')
  if (!base && cfg.actor && location.hash.startsWith('#join=')) {
    const { accept } = await import('./login')
    return accept(cfg)
  }
  if (!cfg.actor) {
    const { login } = await import('./login')
    return login(cfg)
  }
  if (!base && location.hash.startsWith('#oauth=')) {
    const { consent } = await import('./connections')
    return consent(cfg.actor, location.hash.slice(7))
  }
  const { S } = await import('../public/state.js')
  const { team } = await import('./team')
  S.team = team
  if (!base)
    window.addEventListener('hashchange', async () => {
      if (location.hash.startsWith('#join=')) {
        await team.flush()
        if (S.status === 'saved') location.reload()
      }
    })
  await import('../public/app.js')
}
boot().catch(() => expire('暂时无法连接无界笔记，请检查服务后重试。'))
