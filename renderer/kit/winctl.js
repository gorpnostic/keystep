// The window's own minimize / maximize / close, in the app's look (Kainz, 2026-10-31: "it should be custom buttons
// bruh, not windows"). main.js hides the Windows title bar; the sidebar head and the top bar drag the window, and
// these three sit at the top right on every screen. Not drawn in a browser or on the phone (no kc.winCtl there).
(() => {
  if (!window.kc || !kc.winCtl || window.kcRemote) return
  const root = document.documentElement
  root.dataset.frameless = ''
  const I = {
    min: '<svg width="14" height="14" viewBox="0 0 14 14"><path d="M2.5 7h9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
    max: '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="2.5" y="2.5" width="9" height="9" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
    restore: '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="2" y="4.5" width="7.5" height="7.5" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M4.5 4.3V3.8A1.8 1.8 0 0 1 6.3 2h3.9A1.8 1.8 0 0 1 12 3.8v3.9a1.8 1.8 0 0 1-1.8 1.8h-.5" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
    close: '<svg width="14" height="14" viewBox="0 0 14 14"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>'
  }
  const bar = document.createElement('div')
  bar.id = 'winctl'
  bar.innerHTML = `<button data-op="min" title="Minimize">${I.min}</button><button data-op="max" title="Maximize">${I.max}</button><button data-op="close" class="wc-close" title="Close">${I.close}</button>`
  document.body.appendChild(bar)
  bar.addEventListener('click', e => { const b = e.target.closest('[data-op]'); if (b) kc.winCtl(b.dataset.op) })
  const paint = maxed => {
    const b = bar.querySelector('[data-op="max"]')
    b.innerHTML = maxed ? I.restore : I.max
    b.title = maxed ? 'Restore' : 'Maximize'
    root.toggleAttribute('data-maxed', !!maxed)
  }
  kc.onWinMax(paint)
  kc.winCtl('state').then(paint).catch(() => { })
})()
