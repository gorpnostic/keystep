// Runs in <head>, before first paint, so a saved theme never flashes the default one. ds/themes.js computes a
// theme's CSS and caches it (kc.themeCss + kc.themeAttrs); this only puts that cache back. Appearance settings
// (font, size, density, motion, chat width) are replayed the same way from kc.appearance.
try {
  const d = document.documentElement
  d.dataset.prov = JSON.parse(localStorage.getItem('kc.prov') || '"claude"')
  const css = localStorage.getItem('kc.themeCss')
  const a = JSON.parse(localStorage.getItem('kc.themeAttrs') || 'null')
  if (css) { const s = document.createElement('style'); s.id = 'theme-vars'; s.textContent = css; document.head.appendChild(s) }
  if (a) {
    d.dataset.theme = a.theme; d.dataset.themeId = a.id; d.dataset.kind = a.kind
    if (a.bg) d.dataset.bg = ''
  } else {
    // before the redesign the theme was just an id; the backdrop ones still look right from themes.css
    const t = localStorage.getItem('kc-theme') || 'default'
    d.dataset.theme = ['glass', 'stars', 'ocean', 'aurora', 'fireplace', 'matrix'].includes(t) ? t : 'default'
    if (['stars', 'matrix', 'aurora', 'fireplace', 'ocean'].includes(t)) d.dataset.bg = ''
  }
  const ap = JSON.parse(localStorage.getItem('kc.appearance') || 'null')
  if (ap) {
    if (ap.density) d.dataset.density = ap.density
    if (ap.motion === 'off') d.dataset.motion = 'off'
    if (ap.sidebar === 'hidden') d.dataset.side = 'hidden'
    if (ap.font) d.style.setProperty('--k-font-ui', ap.font)
    if (ap.mono) d.style.setProperty('--k-font-mono', ap.mono)
    if (ap.size) d.style.setProperty('--k-font-size', ap.size + 'px')
    if (ap.chatSize) d.style.setProperty('--k-text-chat', ap.chatSize + 'px')
    if (ap.col) d.style.setProperty('--col', ap.col + 'px')
  }
} catch { }
