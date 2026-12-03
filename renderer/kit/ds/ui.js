// The JS side of the Kainz Code kit (ds/ui.js): menus, dialogs, toasts, tooltips, and small controls built from
// the k-* classes in ds/components.css. Plain DOM, no framework, so the app, kit.html and phones all share it.
//
//   KUI.menu(x, y, items, {up, minWidth})   items: {label, desc, icon, kbd, on, danger, disabled, fn, sub:[...]}
//                                            | {head: 'Title'} | null (divider)
//   KUI.toast(text, {action: 'Undo', onAction, kind: 'ok'|'warn'|'danger', ms})
//   await KUI.confirm({title, body, ok: 'Delete', danger: true})   -> true/false
//   await KUI.prompt({title, label, value, placeholder, ok})       -> string | null
//   KUI.dialog({title, body (html or node), actions:[{label, primary, danger, fn}], wide}) -> {el, close}
//   KUI.seg(options, value, onChange)  KUI.switchEl(on, onChange)  KUI.colorField(value, onChange)
//   data-tip="text" on any element shows a tooltip (data-tip-kbd adds a key hint)
/* global KIcon */
'use strict'
;(() => {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const ic = (n, s) => (window.KIcon ? KIcon.svg(n, s) : '')
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e }

  // ---------- menus (context menus, dropdowns) ----------
  let menus = [] // the open menu and its open submenus, outermost first
  function closeMenus (from = 0) {
    for (const m of menus.splice(from)) m.remove()
  }
  function place (m, x, y, up, avoid) {
    document.body.appendChild(m)
    const w = m.offsetWidth; const hgt = m.offsetHeight
    let left = x; let top = up ? y - hgt - 6 : y
    if (avoid && left + w > innerWidth - 6) left = avoid.left - w + 4 // a submenu that would leave the window flips left
    m.style.left = Math.max(6, Math.min(left, innerWidth - w - 6)) + 'px'
    m.style.top = Math.max(6, Math.min(top, innerHeight - hgt - 6)) + 'px'
  }
  function build (items, depth, opts) {
    const m = el('div', 'k-menu')
    m.setAttribute('role', 'menu')
    if (opts && opts.minWidth) m.style.minWidth = opts.minWidth + 'px'
    const btns = []
    for (const it of items) {
      if (!it) { m.appendChild(el('div', 'k-menu-sep')); continue }
      if (it.head) { m.appendChild(el('div', 'k-menu-head', esc(it.head))); continue }
      const b = el('button', 'k-menu-item' + (it.danger ? ' danger' : '') + (it.on ? ' on' : ''))
      b.setAttribute('role', 'menuitem')
      if (it.disabled) b.disabled = true
      b.innerHTML = `<span class="k-mi-ic">${it.on ? ic('check', 14) : it.icon ? (it.icon.startsWith('<') ? it.icon : ic(it.icon, 15)) : ''}</span>` +
        `<span class="k-mi-txt"><span class="k-mi-l">${esc(it.label)}</span>${it.desc ? `<span class="k-mi-d">${esc(it.desc)}</span>` : ''}</span>` +
        (it.kbd ? `<kbd class="k-kbd">${esc(it.kbd)}</kbd>` : '') + (it.sub ? `<span class="k-mi-sub">${ic('chevronRight', 14)}</span>` : '')
      if (it.sub) {
        const open = () => {
          if (b.classList.contains('open')) return
          closeMenus(depth + 1)
          m.querySelectorAll('.k-menu-item.open').forEach(x => x.classList.remove('open'))
          b.classList.add('open')
          const r = b.getBoundingClientRect()
          const sm = build(typeof it.sub === 'function' ? it.sub() : it.sub, depth + 1, opts)
          menus.push(sm)
          place(sm, r.right - 2, r.top - 5, false, m.getBoundingClientRect())
        }
        b.addEventListener('mouseenter', open)
        b.addEventListener('click', open)
        b._open = open
      } else {
        b.addEventListener('mouseenter', () => { closeMenus(depth + 1); m.querySelectorAll('.k-menu-item.open').forEach(x => x.classList.remove('open')) })
        b.addEventListener('click', () => { closeMenus(); if (it.fn) it.fn() })
      }
      m.appendChild(b)
      btns.push(b)
    }
    return m
  }
  function menu (x, y, items, opts = {}) {
    closeMenus()
    const m = build(items, 0, opts)
    menus.push(m)
    place(m, x, y, opts.up)
    m.classList.add('in')
    return m
  }
  // anchor a dropdown under (or above) an element
  function dropdown (anchor, items, opts = {}) {
    const r = anchor.getBoundingClientRect()
    return menu(opts.alignRight ? r.right : r.left, opts.up ? r.top : r.bottom + 4, items, opts)
  }
  addEventListener('mousedown', e => { if (menus.length && !menus.some(m => m.contains(e.target))) closeMenus() }, true)
  addEventListener('blur', () => closeMenus())
  addEventListener('keydown', e => {
    if (!menus.length) return
    const m = menus[menus.length - 1]
    const items = [...m.querySelectorAll('.k-menu-item:not([disabled])')]
    const i = items.indexOf(document.activeElement)
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (menus.length > 1) { closeMenus(menus.length - 1) } else closeMenus() } else if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); (items[i + 1] || items[0]).focus() } else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); (items[i - 1] || items[items.length - 1]).focus() } else if (e.key === 'ArrowRight' && document.activeElement && document.activeElement._open) { e.preventDefault(); document.activeElement._open(); const sm = menus[menus.length - 1]; const f = sm.querySelector('.k-menu-item'); if (f) f.focus() } else if (e.key === 'ArrowLeft' && menus.length > 1) { e.preventDefault(); closeMenus(menus.length - 1) }
  }, true)

  // ---------- toasts: bottom centre, stacked, optional action (Undo) ----------
  let host = null
  function toast (text, o = {}) {
    if (!host) { host = el('div', 'k-toasts'); host.setAttribute('aria-live', 'polite'); document.body.appendChild(host) }
    const t = el('div', 'k-toast' + (o.kind ? ' ' + o.kind : ''))
    t.innerHTML = (o.kind === 'danger' ? ic('alert', 15) : o.kind === 'ok' ? ic('check', 15) : '') + `<span class="k-toast-t">${esc(text)}</span>`
    let done = false
    const close = () => { if (done) return; done = true; t.classList.add('out'); setTimeout(() => t.remove(), 180) }
    if (o.action) {
      const b = el('button', 'k-toast-act', esc(o.action))
      b.onclick = () => { close(); o.onAction && o.onAction() }
      t.appendChild(b)
    }
    host.appendChild(t)
    while (host.children.length > 4) host.firstChild.remove()
    setTimeout(close, o.ms || (o.action ? 6000 : 2600))
    return { close }
  }

  // ---------- dialogs ----------
  const stack = []
  function dialog ({ title, body, actions = [], wide, cls, onClose }) {
    const scrim = el('div', 'k-scrim')
    const d = el('div', 'k-dialog' + (wide ? ' wide' : '') + (cls ? ' ' + cls : ''))
    d.setAttribute('role', 'dialog')
    d.setAttribute('aria-modal', 'true')
    d.innerHTML = `<header class="k-dialog-h"><h2>${esc(title || '')}</h2><button class="k-icon-btn k-dialog-x" data-tip="Close" aria-label="Close">${ic('x', 16)}</button></header><div class="k-dialog-b"></div>` +
      (actions.length ? '<footer class="k-dialog-f"></footer>' : '')
    const b = d.querySelector('.k-dialog-b')
    if (typeof body === 'string') b.innerHTML = body; else if (body) b.appendChild(body)
    const prevFocus = document.activeElement
    let closed = false
    const close = v => {
      if (closed) return
      closed = true
      stack.splice(stack.indexOf(api), 1)
      scrim.classList.add('out')
      setTimeout(() => scrim.remove(), 160)
      if (prevFocus && prevFocus.focus) prevFocus.focus()
      if (onClose) onClose(v)
    }
    const f = d.querySelector('.k-dialog-f')
    for (const a of actions) {
      if (a.spacer) { f.appendChild(el('span', 'grow')); continue }
      const btn = el('button', 'k-btn' + (a.primary ? ' primary' : '') + (a.danger ? ' danger' : '') + (a.ghost ? ' ghost' : ''), esc(a.label))
      btn.onclick = async () => { const r = a.fn ? await a.fn(api) : undefined; if (r !== false) close(a.value) }
      f.appendChild(btn)
    }
    d.querySelector('.k-dialog-x').onclick = () => close(null)
    scrim.addEventListener('mousedown', e => { if (e.target === scrim) close(null) })
    scrim.appendChild(d)
    document.body.appendChild(scrim)
    const api = { el: d, body: b, close }
    stack.push(api)
    requestAnimationFrame(() => { const first = d.querySelector('input, textarea, select, .k-btn.primary') || d.querySelector('button'); if (first) first.focus() })
    return api
  }
  addEventListener('keydown', e => {
    if (!stack.length) return
    const top = stack[stack.length - 1]
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); top.close(null) }
    if (e.key === 'Enter' && !e.shiftKey && e.target.tagName !== 'TEXTAREA') {
      const p = top.el.querySelector('.k-dialog-f .k-btn.primary, .k-dialog-f .k-btn.danger')
      if (p && top.el.contains(e.target)) { e.preventDefault(); p.click() }
    }
    if (e.key === 'Tab') { // keep focus inside the dialog
      const f = [...top.el.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled && x.offsetParent)
      if (!f.length) return
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus() } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus() }
    }
  }, true)

  const confirm = o => new Promise(res => {
    dialog({ title: o.title, body: `<p class="k-dialog-p">${o.html || esc(o.body || '')}</p>`, cls: 'narrow', onClose: v => res(v === true),
      actions: [{ spacer: true }, { label: o.cancel || 'Cancel', value: false }, { label: o.ok || 'OK', primary: !o.danger, danger: !!o.danger, value: true }] })
  })
  const prompt = o => new Promise(res => {
    const wrap = el('div', 'k-field-wrap')
    wrap.innerHTML = (o.label ? `<label class="k-label">${esc(o.label)}</label>` : '') + `<input class="k-input" spellcheck="false" maxlength="${o.max || 120}" placeholder="${esc(o.placeholder || '')}">` + (o.hint ? `<div class="k-hint">${esc(o.hint)}</div>` : '')
    const inp = wrap.querySelector('input')
    inp.value = o.value || ''
    let val = null
    dialog({ title: o.title, body: wrap, cls: 'narrow', onClose: () => res(val),
      actions: [{ spacer: true }, { label: 'Cancel' }, { label: o.ok || 'Save', primary: true, fn: () => { const v = inp.value.trim(); if (!v && !o.allowEmpty) { inp.focus(); return false } val = v } }] })
    requestAnimationFrame(() => { inp.focus(); inp.select() })
  })

  // ---------- tooltips: any [data-tip] ----------
  let tip = null; let tipFor = null; let tipTimer = 0
  function showTip (t) {
    if (!tip) { tip = el('div', 'k-tip'); tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip) }
    tip.innerHTML = esc(t.dataset.tip) + (t.dataset.tipKbd ? ` <kbd class="k-kbd">${esc(t.dataset.tipKbd)}</kbd>` : '')
    tip.classList.add('on')
    const r = t.getBoundingClientRect()
    const w = tip.offsetWidth; const hh = tip.offsetHeight
    let top = t.dataset.tipPos === 'top' || r.bottom + hh + 10 > innerHeight ? r.top - hh - 6 : r.bottom + 6
    if (t.dataset.tipPos === 'right') { tip.style.left = Math.min(innerWidth - w - 6, r.right + 8) + 'px'; tip.style.top = (r.top + r.height / 2 - hh / 2) + 'px'; return }
    tip.style.left = Math.max(6, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 6)) + 'px'
    tip.style.top = Math.max(6, top) + 'px'
  }
  function hideTip () { clearTimeout(tipTimer); tipFor = null; if (tip) tip.classList.remove('on') }
  document.addEventListener('mouseover', e => {
    const t = e.target.closest && e.target.closest('[data-tip]')
    if (t === tipFor) return
    hideTip()
    if (!t || !t.dataset.tip) return
    tipFor = t
    tipTimer = setTimeout(() => { if (tipFor === t && t.isConnected) showTip(t) }, 450)
  })
  document.addEventListener('mousedown', hideTip, true)
  addEventListener('blur', hideTip)

  // ---------- small controls ----------
  function seg (options, value, onChange, cls = '') {
    const s = el('div', 'k-seg ' + cls)
    s.setAttribute('role', 'tablist')
    for (const o of options) {
      const b = el('button', o.value === value ? 'on' : '', (o.icon ? ic(o.icon, 14) : '') + (o.label ? `<span>${esc(o.label)}</span>` : ''))
      if (o.tip) b.dataset.tip = o.tip
      b.onclick = () => { s.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); onChange(o.value) }
      s.appendChild(b)
    }
    return s
  }
  function switchEl (on, onChange) {
    const i = el('input', 'k-switch')
    i.type = 'checkbox'
    i.checked = !!on
    i.setAttribute('role', 'switch')
    i.onchange = () => onChange(i.checked)
    return i
  }
  // a colour role: swatch (native picker for the RGB) + text field (any hex / rgba) + alpha slider for rgba values
  function colorField (value, onChange) {
    const C = window.KTheme && window.KTheme.color
    const w = el('div', 'k-color')
    w.innerHTML = '<label class="k-color-sw"><i></i><input type="color" tabindex="-1"></label><input class="k-input k-color-t" spellcheck="false"><input class="k-color-a" type="range" min="0" max="100" title="Opacity">'
    const sw = w.querySelector('.k-color-sw i'); const pick = w.querySelector('input[type=color]'); const txt = w.querySelector('.k-color-t'); const al = w.querySelector('.k-color-a')
    const show = v => {
      const p = C && C.parse(v)
      sw.style.background = v
      txt.value = v
      txt.classList.toggle('bad', !p)
      if (p) { pick.value = C.fmt([p[0], p[1], p[2], 1]); al.value = Math.round(p[3] * 100) }
      al.hidden = !p || p[3] >= 0.999
    }
    const emit = v => { show(v); onChange(v) }
    pick.oninput = () => { const p = C.parse(txt.value) || [0, 0, 0, 1]; const n = C.parse(pick.value); emit(C.fmt([n[0], n[1], n[2], p[3]])) }
    txt.onchange = () => { if (C.parse(txt.value)) emit(txt.value.trim()); else show(txt.value) }
    al.oninput = () => { const p = C.parse(txt.value); if (p) emit(C.fmt([p[0], p[1], p[2], al.value / 100])) }
    show(value)
    w.set = show
    return w
  }

  window.KUI = { esc, ic, el, menu, dropdown, closeMenus, isMenuOpen: () => menus.length > 0, toast, dialog, confirm, prompt, seg, switchEl, colorField, hideTip }
})()
