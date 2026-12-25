// Optional on-screen instrument for the local sample server. No telemetry or text recording.
const label = document.createElement('output')
label.setAttribute('aria-label', '本机输入测量')
Object.assign(label.style, {
  position: 'fixed',
  right: '80px',
  bottom: '15px',
  zIndex: '1000',
  font: '12px system-ui',
  color: 'var(--label)',
  background: 'var(--bg)',
  border: '1px solid var(--border)',
  borderRadius: '9px',
  padding: '7px',
  pointerEvents: 'none',
})
document.body.append(label)
const observations: number[] = []
function show(): void {
  if (!observations.length) {
    label.textContent = '本机测量 · 等待键入'
    return
  }
  const ordered = observations.slice().sort((a, b) => a - b)
  const measured = (p: number): string => ordered[Math.ceil(p * ordered.length) - 1].toFixed(1)
  label.textContent =
    '输入 ' + ordered.length + ' 次 · P50 ' + measured(0.5) + ' ms · P95 ' + measured(0.95) + ' ms'
}
show()
document.addEventListener(
  'beforeinput',
  (e: Event) => {
    const target = e.target as Element | null
    if (!e.isTrusted || document.hidden || !target?.closest('.rich,.page-title')) return
    const start = performance.now()
    requestAnimationFrame(() =>
      setTimeout(() => {
        if (document.hidden) return
        observations.push(performance.now() - start)
        if (observations.length > 400) observations.shift()
        show()
      }, 0),
    )
  },
  true,
)
