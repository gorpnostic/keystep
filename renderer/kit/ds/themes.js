// The theme engine (ds/themes.js). A theme is data: { id, name, kind: 'dark'|'light', backdrop, colors: {role: css} }.
// apply() writes the roles as --k-* custom properties into <style id="theme-vars"> and caches that text in
// localStorage, so theme-boot.js can put it back before first paint. Built-in themes live here; custom ones are
// stored in prefs.json (kc.setPref('themes', [...])) so the phone and every window see the same set.
//
// The animated / glass backdrops (stars, ocean, aurora, fireplace, matrix, glass) stay in themes.css, bg.js and
// glass.js: a theme just names one in `backdrop`, so a custom theme can keep the Stars sky with its own colours.
/* global kc */
'use strict'
;(() => {
  // ---------- colour maths (hex / rgb[a]) ----------
  function parse (c) {
    c = String(c || '').trim()
    let m = c.match(/^#([0-9a-f]{3,8})$/i)
    if (m) {
      let h = m[1]
      if (h.length <= 4) h = [...h].map(x => x + x).join('')
      const n = parseInt(h.slice(0, 6), 16)
      return [n >> 16 & 255, n >> 8 & 255, n & 255, h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1]
    }
    m = c.match(/^rgba?\(([^)]+)\)$/i)
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number)
      return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]
    }
    if (c === 'transparent') return [0, 0, 0, 0]
    return null
  }
  const hex2 = n => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0')
  function fmt ([r, g, b, a]) {
    if (a >= 0.999) return '#' + hex2(r) + hex2(g) + hex2(b)
    return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${+a.toFixed(3)})`
  }
  function mix (a, b, t) {
    const x = parse(a); const y = parse(b)
    if (!x || !y) return a
    return fmt(x.map((v, i) => v + (y[i] - v) * t))
  }
  function lum (c) {
    const p = parse(c)
    if (!p) return 0
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
    return 0.2126 * f(p[0]) + 0.7152 * f(p[1]) + 0.0722 * f(p[2])
  }
  const contrast = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
  const onColor = c => contrast(c, '#ffffff') >= contrast(c, '#0b0c0f') ? '#ffffff' : '#0b0c0f'

  // ---------- the roles a theme sets, grouped the way the editor shows them ----------
  const GROUPS = [
    { id: 'surfaces', name: 'Surfaces', roles: [
      ['bg', 'Chat background'], ['bg-sidebar', 'Sidebar'], ['surface', 'Raised (header, composer, menus)'],
      ['surface-2', 'Soft hover'], ['hover', 'Hover and selected'], ['field', 'Inputs'], ['code-bg', 'Code blocks'],
      ['term-bg', 'Terminal'], ['main-tint', 'Tint over the chat']] },
    { id: 'text', name: 'Text', roles: [['text', 'Primary text'], ['text-2', 'Secondary text'], ['text-3', 'Muted text'], ['link', 'Links']] },
    { id: 'lines', name: 'Borders', roles: [['border', 'Subtle border'], ['border-2', 'Border'], ['border-3', 'Strong border']] },
    { id: 'accent', name: 'Accent and buttons', roles: [['accent', 'Accent'], ['on-accent', 'Text on accent'], ['gpt-accent', 'Accent in the ChatGPT tab'],
      ['solid', 'Primary button'], ['on-solid', 'Text on primary button'], ['solid-hover', 'Primary button hover']] },
    { id: 'chat', name: 'Chat', roles: [['user-bubble', 'Your messages'], ['user-border', 'Your message border'], ['diff-add', 'Added lines'], ['diff-del', 'Removed lines']] },
    { id: 'status', name: 'Status', roles: [['success', 'Success'], ['warning', 'Warning'], ['danger', 'Danger'], ['info', 'Info'], ['purple', 'Purple (accept edits)'], ['teal', 'Teal (plan mode)']] },
    { id: 'effects', name: 'Overlays and shadows', roles: [['overlay', 'Dialog backdrop'], ['shadow-color', 'Shadow']] }
  ]
  const ROLES = GROUPS.flatMap(g => g.roles.map(r => r[0]))

  // Generate every role from a few: canvas, text, accent (+ kind). The Kainz palette comes out of this almost exactly,
  // which is how the numbers were tuned. `over` wins over anything derived.
  function derive ({ kind = 'dark', bg, text, accent, sidebar, over = {} }) {
    const dark = kind !== 'light'
    text = text || (dark ? '#e4e6eb' : '#1f2328')
    const c = {
      bg,
      'bg-sidebar': sidebar || (dark ? mix(bg, '#000000', 0.3) : mix(bg, text, 0.035)),
      surface: dark ? mix(bg, text, 0.035) : mix(bg, '#ffffff', 0.7),
      'surface-2': mix(bg, text, dark ? 0.015 : 0.025),
      hover: mix(bg, text, dark ? 0.05 : 0.06),
      field: dark ? mix(bg, text, 0.035) : mix(bg, '#ffffff', 0.85),
      border: mix(bg, text, dark ? 0.08 : 0.1),
      'border-2': mix(bg, text, dark ? 0.135 : 0.16),
      'border-3': mix(bg, text, dark ? 0.19 : 0.24),
      text,
      'text-2': mix(text, bg, dark ? 0.42 : 0.38),
      'text-3': mix(text, bg, dark ? 0.66 : 0.58),
      accent,
      'on-accent': onColor(accent),
      'gpt-accent': dark ? '#10a37f' : '#0b8466',
      solid: text,
      'on-solid': dark ? mix(bg, '#000000', 0.3) : '#ffffff',
      'solid-hover': dark ? '#ffffff' : mix(text, '#000000', 0.4),
      success: dark ? '#8fcf9c' : '#1f8a4c',
      warning: dark ? '#ffb86c' : '#b25e09',
      danger: dark ? '#ef7b7b' : '#c9372c',
      info: dark ? '#4c8dff' : '#2563eb',
      link: dark ? '#7fb0ff' : '#1d5fd1',
      purple: dark ? '#b486ea' : '#7c3aed',
      teal: dark ? '#86ead7' : '#0f8f7a',
      'user-bubble': mix(bg, text, dark ? 0.05 : 0.07),
      'user-border': mix(bg, text, dark ? 0.135 : 0.14),
      'code-bg': dark ? mix(bg, '#000000', 0.3) : mix(bg, text, 0.035),
      'term-bg': bg,
      'main-tint': 'transparent',
      overlay: dark ? 'rgba(5, 6, 8, .62)' : 'rgba(20, 22, 28, .32)',
      'shadow-color': dark ? 'rgba(0, 0, 0, .45)' : 'rgba(20, 24, 32, .16)',
      'diff-add': dark ? '#b5ecc0' : '#14713a',
      'diff-del': dark ? '#ffb0b0' : '#b3261e'
    }
    return Object.assign(c, over)
  }

  // the shared tints the five animated backdrops used to get from html[data-bg] in themes.css
  const sky = (bg, side, tint, accent, lineRgb, text2, text3, extra = {}) => derive({
    kind: 'dark', bg, text: extra.text || '#e4e6eb', accent,
    over: Object.assign({
      'bg-sidebar': side, 'main-tint': tint, surface: 'rgba(255, 255, 255, .06)', hover: 'rgba(255, 255, 255, .11)',
      'surface-2': 'rgba(255, 255, 255, .06)', field: 'rgba(255, 255, 255, .07)', 'term-bg': 'transparent',
      'code-bg': 'rgba(0, 0, 0, .28)', 'user-bubble': 'rgba(255, 255, 255, .08)',
      border: `rgba(${lineRgb}, .10)`, 'border-2': `rgba(${lineRgb}, .16)`, 'border-3': `rgba(${lineRgb}, .25)`,
      'user-border': `rgba(${lineRgb}, .2)`, 'text-2': text2, 'text-3': text3, 'gpt-accent': accent
    }, extra)
  })

  const BUILTIN = [
    { id: 'default', name: 'Kainz', desc: 'The original: bro\'s charcoal, Claude clay', kind: 'dark',
      colors: derive({ kind: 'dark', bg: '#14161b', text: '#e4e6eb', accent: '#d97757', sidebar: '#0e1015' }) },
    { id: 'midnight', name: 'Midnight', desc: 'Ink blue, cool and quiet', kind: 'dark',
      colors: derive({ kind: 'dark', bg: '#0f1424', text: '#e3e8f6', accent: '#7aa2ff', over: { link: '#9cb9ff' } }) },
    { id: 'graphite', name: 'Graphite', desc: 'Near-black and neutral, almost no colour', kind: 'dark',
      colors: derive({ kind: 'dark', bg: '#0c0c0d', text: '#ededee', accent: '#e8e8e8', sidebar: '#050505', over: { 'on-accent': '#0a0a0a' } }) },
    { id: 'forest', name: 'Forest', desc: 'Deep green with a moss accent', kind: 'dark',
      colors: derive({ kind: 'dark', bg: '#101814', text: '#e2ece4', accent: '#7bd389' }) },
    { id: 'ember', name: 'Ember', desc: 'Warm brown-black, amber glow', kind: 'dark',
      colors: derive({ kind: 'dark', bg: '#18130f', text: '#f1e7de', accent: '#f0a04b' }) },
    { id: 'plum', name: 'Plum', desc: 'Dusky violet with a rose accent', kind: 'dark',
      colors: derive({ kind: 'dark', bg: '#17121c', text: '#ece4f2', accent: '#f17ea8' }) },
    { id: 'contrast', name: 'High contrast', desc: 'Black, white and bright edges', kind: 'dark',
      colors: derive({ kind: 'dark', bg: '#000000', text: '#ffffff', accent: '#ffd23f', sidebar: '#000000',
        over: { 'text-2': '#d0d0d0', 'text-3': '#a8a8a8', border: '#5a5a5a', 'border-2': '#8a8a8a', 'border-3': '#c0c0c0', surface: '#0d0d0d', hover: '#262626', 'surface-2': '#161616', 'user-border': '#8a8a8a', 'user-bubble': '#161616', field: '#0d0d0d' } }) },
    { id: 'paper', name: 'Paper', desc: 'Warm off-white, ink text, clay accent', kind: 'light',
      colors: derive({ kind: 'light', bg: '#f7f5f0', text: '#26231f', accent: '#c4622d', sidebar: '#efebe3' }) },
    { id: 'daylight', name: 'Daylight', desc: 'Clean white and cool grey, blue accent', kind: 'light',
      colors: derive({ kind: 'light', bg: '#fbfbfc', text: '#1d2027', accent: '#2f6bf0', sidebar: '#f2f3f5' }) },
    { id: 'glass', name: 'Liquid Glass', desc: 'Floating glass over neutral charcoal', kind: 'dark', backdrop: 'glass',
      colors: derive({ kind: 'dark', bg: 'rgba(32, 33, 36, .9)', text: '#ffffff', accent: '#d97757', over: {
        'bg-sidebar': 'rgba(0, 0, 0, .16)', 'main-tint': 'transparent', surface: 'rgba(255, 255, 255, .08)', hover: 'rgba(255, 255, 255, .14)',
        'surface-2': 'rgba(255, 255, 255, .08)', field: 'rgba(255, 255, 255, .09)', border: 'rgba(255, 255, 255, .10)',
        'border-2': 'rgba(255, 255, 255, .16)', 'border-3': 'rgba(255, 255, 255, .26)', 'text-2': 'rgba(255, 255, 255, .72)',
        'text-3': 'rgba(255, 255, 255, .48)', link: '#cfd3d9', 'term-bg': 'transparent', overlay: 'rgba(6, 6, 7, .4)',
        'code-bg': 'rgba(0, 0, 0, .25)', 'user-bubble': 'rgba(255, 255, 255, .1)', 'user-border': 'rgba(255, 255, 255, .16)' } }) },
    { id: 'stars', name: 'Stars', desc: 'Nebula, milky way and shooting stars, in violet', kind: 'dark', backdrop: 'stars',
      colors: sky('#0b0d24', 'rgba(9, 11, 28, .46)', 'rgba(9, 11, 28, .16)', '#a99bff', '160, 180, 255', '#aab1cf', '#6e7596',
        { solid: '#ebe8ff', link: '#a9b8ff', info: '#7d8cff', overlay: 'rgba(2, 3, 16, .6)' }) },
    { id: 'ocean', name: 'Ocean', desc: 'Sun shafts, caustics and bubbles, in aqua', kind: 'dark', backdrop: 'ocean',
      colors: sky('#071d33', 'rgba(3, 14, 28, .46)', 'rgba(3, 14, 28, .18)', '#4fd8ff', '120, 200, 255', '#a2bfd4', '#5e7d94',
        { solid: '#dcf7ff', link: '#8fd3ff', info: '#4fb3ff', overlay: 'rgba(1, 8, 16, .6)' }) },
    { id: 'aurora', name: 'Aurora', desc: 'Northern lights over a mountain ridge, in green', kind: 'dark', backdrop: 'aurora',
      colors: sky('#08191f', 'rgba(5, 16, 22, .46)', 'rgba(5, 16, 22, .14)', '#5ef0b4', '140, 255, 220', '#a7c3c6', '#64828a',
        { solid: '#defff2', link: '#86ead7', info: '#3fcfa6', overlay: 'rgba(1, 6, 9, .6)' }) },
    { id: 'fireplace', name: 'Fireplace', desc: 'Flames and glowing embers, in ember orange', kind: 'dark', backdrop: 'fireplace',
      colors: sky('#1f110b', 'rgba(22, 12, 8, .5)', 'rgba(22, 12, 8, .18)', '#ff8a3d', '255, 180, 120', '#cdb4a2', '#8a6f5c',
        { text: '#f3e6dc', solid: '#f3e6dc', link: '#ffb37a', info: '#ff8a3d', overlay: 'rgba(10, 4, 2, .6)' }) },
    { id: 'matrix', name: 'Matrix', desc: 'Black, with green digital rain', kind: 'dark', backdrop: 'matrix',
      colors: sky('#050705', 'rgba(0, 0, 0, .86)', 'rgba(0, 0, 0, .78)', '#00e63c', '0, 255, 65', '#9fb3a4', '#5c7062',
        { success: '#00e63c', link: '#3dff6e', info: '#00c83a', solid: '#00e63c', 'on-solid': '#000000', 'solid-hover': '#3dff6e', overlay: 'rgba(0, 0, 0, .7)', 'on-accent': '#000000' }) }
  ]
  for (const t of BUILTIN) t.builtin = true
  const BACKDROPS = ['glass', 'stars', 'ocean', 'aurora', 'fireplace', 'matrix']
  const ANIMATED = ['stars', 'ocean', 'aurora', 'fireplace', 'matrix']

  // ---------- state ----------
  const ls = { get (k) { try { return localStorage.getItem(k) } catch { return null } }, set (k, v) { try { localStorage.setItem(k, v) } catch { } } }
  let custom = []
  try { custom = JSON.parse(ls.get('kc.customThemes') || '[]') } catch { }
  let currentId = ls.get('kc-theme') || 'default'
  let contrastAdj = Number(ls.get('kc.contrast') || 1) || 1
  const listeners = new Set()

  const all = () => [...BUILTIN, ...custom]
  const get = id => all().find(t => t.id === id)

  // a theme's roles, with missing ones filled from its kind's defaults and the contrast setting applied
  function resolve (t) {
    const base = t.kind === 'light' ? BUILTIN.find(x => x.id === 'daylight') : BUILTIN[0]
    const c = Object.assign({}, base.colors, t.colors)
    if (contrastAdj !== 1) {
      const k = contrastAdj - 1 // -0.3 .. +0.5
      const to = k > 0 ? c.text : c.bg
      const a = Math.abs(k)
      for (const r of ['text-2', 'text-3']) c[r] = mix(c[r], to, a * 0.9)
      for (const r of ['border', 'border-2', 'border-3', 'user-border']) c[r] = mix(c[r], to, a * 0.35)
    }
    return c
  }

  function cssFor (t) {
    const c = resolve(t)
    const decl = ROLES.map(r => `--k-${r}: ${c[r]};`).join(' ')
    const light = t.kind === 'light'
    return `:root { ${decl} --k-scheme: ${light ? 'light' : 'dark'}; color-scheme: ${light ? 'light' : 'dark'}; }\n` +
      `html[data-prov="chatgpt"] { --k-accent: ${c['gpt-accent']}; --k-on-accent: ${onColor(c['gpt-accent'])}; }\n`
  }

  function attrsFor (t) {
    const bd = BACKDROPS.includes(t.backdrop) ? t.backdrop : 'default'
    return { theme: bd, bg: ANIMATED.includes(bd), kind: t.kind === 'light' ? 'light' : 'dark', id: t.id }
  }
  function setAttrs (a) {
    const d = document.documentElement.dataset
    d.theme = a.theme
    d.themeId = a.id
    d.kind = a.kind
    if (a.bg) d.bg = ''; else delete d.bg
  }

  function styleEl () {
    let el = document.getElementById('theme-vars')
    if (!el) { el = document.createElement('style'); el.id = 'theme-vars'; document.head.appendChild(el) }
    return el
  }

  // apply a theme object (not necessarily saved: the editor previews drafts through this)
  function paint (t, persist) {
    const css = cssFor(t)
    styleEl().textContent = css
    const a = attrsFor(t)
    const prevBd = document.documentElement.dataset.theme
    setAttrs(a)
    if (persist) { ls.set('kc.themeCss', css); ls.set('kc.themeAttrs', JSON.stringify(a)); ls.set('kc-theme', t.id) }
    if (prevBd !== a.theme || !paint.started) {
      paint.started = true
      if (window.Backdrop) window.Backdrop.set(a.theme)
      if (window.LiquidGlass) window.LiquidGlass.set(a.theme === 'glass')
    }
    for (const f of listeners) { try { f(t) } catch (e) { console.error(e) } }
  }

  function set (id) {
    const t = get(id) || BUILTIN[0]
    currentId = t.id
    paint(t, true)
    return t
  }

  // ---------- custom themes: CRUD, kept in prefs.json (and a local copy for boot) ----------
  function persistCustom () {
    ls.set('kc.customThemes', JSON.stringify(custom))
    if (typeof kc !== 'undefined' && kc.setPref) kc.setPref('themes', custom)
  }
  const slug = s => String(s || 'theme').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'theme'
  function uniqueId (name) {
    const b = 'my-' + slug(name)
    let id = b; let i = 2
    while (get(id)) id = b + '-' + i++
    return id
  }
  function uniqueName (name) {
    let n = name; let i = 2
    while (all().some(t => t.name.toLowerCase() === n.toLowerCase())) n = name + ' ' + i++
    return n
  }
  function sanitize (t) {
    const colors = {}
    for (const r of ROLES) if (t.colors && typeof t.colors[r] === 'string' && parse(t.colors[r])) colors[r] = t.colors[r].trim()
    return {
      id: t.id, name: String(t.name || 'Untitled').slice(0, 40), desc: String(t.desc || '').slice(0, 120),
      kind: t.kind === 'light' ? 'light' : 'dark', backdrop: BACKDROPS.includes(t.backdrop) ? t.backdrop : null,
      base: t.base || null, colors
    }
  }
  function duplicate (id, name) {
    const src = get(id) || BUILTIN[0]
    const t = sanitize({ ...src, id: uniqueId(name || src.name), name: uniqueName(name || src.name + ' copy'), base: src.builtin ? src.id : (src.base || null), colors: resolve(src), desc: 'Made from ' + src.name })
    custom.push(t)
    persistCustom()
    return t
  }
  function create ({ name, kind, bg, text, accent }) {
    const t = sanitize({ id: uniqueId(name), name: uniqueName(name || 'My theme'), kind, colors: derive({ kind, bg, text, accent }), desc: 'Generated from three colours' })
    custom.push(t)
    persistCustom()
    return t
  }
  function save (t) {
    const i = custom.findIndex(x => x.id === t.id)
    if (i < 0) return null
    custom[i] = sanitize(t)
    persistCustom()
    if (t.id === currentId) set(t.id)
    return custom[i]
  }
  function rename (id, name) {
    const t = custom.find(x => x.id === id)
    if (!t) return
    t.name = String(name).trim().slice(0, 40) || t.name
    persistCustom()
  }
  function remove (id) {
    const i = custom.findIndex(x => x.id === id)
    if (i < 0) return null
    const [t] = custom.splice(i, 1)
    persistCustom()
    if (currentId === id) set(t.base && get(t.base) ? t.base : 'default')
    return t
  }
  function restore (t) { // undo a delete
    if (get(t.id)) return
    custom.push(t)
    persistCustom()
  }
  // the colours a theme was made from (its built-in base), for "Restore defaults"
  function defaultsFor (t) {
    const b = t.base && BUILTIN.find(x => x.id === t.base)
    return b ? resolve(b) : null
  }

  function exportJson (id) {
    const t = get(id)
    if (!t) return ''
    return JSON.stringify({ kainzCodeTheme: 1, name: t.name, desc: t.desc || '', kind: t.kind, backdrop: t.backdrop || null, colors: resolve(t) }, null, 2)
  }
  function importJson (text) {
    let o
    try { o = JSON.parse(text) } catch { throw new Error('That isn\'t JSON.') }
    if (Array.isArray(o)) return o.map(x => importOne(x))
    return [importOne(o)]
  }
  function importOne (o) {
    if (!o || typeof o !== 'object') throw new Error('Not a theme.')
    // a minimal {kind, bg, text, accent} is enough: the rest is generated
    let colors = o.colors && typeof o.colors === 'object' ? o.colors : null
    if (!colors && o.bg && o.accent) colors = derive({ kind: o.kind, bg: o.bg, text: o.text, accent: o.accent })
    if (!colors) throw new Error('No colours in it.')
    const known = ROLES.filter(r => typeof colors[r] === 'string' && parse(colors[r])).length
    if (known < 3) throw new Error('None of its colours are ones Kainz Code knows.')
    const t = sanitize({ id: uniqueId(o.name), name: uniqueName(o.name || 'Imported theme'), desc: o.desc || 'Imported', kind: o.kind, backdrop: o.backdrop, colors })
    custom.push(t)
    persistCustom()
    return t
  }

  function setContrast (v) {
    contrastAdj = Math.max(0.7, Math.min(1.5, Number(v) || 1))
    ls.set('kc.contrast', String(contrastAdj))
    set(currentId)
  }

  // prefs.json is the source of truth for custom themes (shared with phones); localStorage is the boot cache
  function loadFromPrefs (p) {
    if (!p || !Array.isArray(p.themes)) return
    custom = p.themes.map(sanitize).filter(t => t.id && !BUILTIN.some(b => b.id === t.id))
    ls.set('kc.customThemes', JSON.stringify(custom))
    if (get(currentId)) set(currentId)
  }

  // a little drawing of the app in a theme's colours (sidebar, rows, a bubble, the composer): theme cards, the kit
  function mini (t) {
    const c = resolve(t)
    const bd = t.backdrop ? ` tc-${t.backdrop}` : ''
    return `<div class="tmini${bd}" style="--m-bg:${c.bg};--m-side:${c['bg-sidebar']};--m-surface:${c.surface};--m-hover:${c.hover};--m-text:${c.text};--m-text3:${c['text-3']};--m-border:${c['border-2']};--m-accent:${c.accent};--m-bubble:${c['user-bubble']}">` +
      '<span class="tm-side"><i class="tm-w"></i><i class="tm-r on"></i><i class="tm-r"></i><i class="tm-r"></i></span>' +
      '<span class="tm-main"><i class="tm-bubble"></i><i class="tm-l"></i><i class="tm-l s"></i><i class="tm-box"><b></b></i></span></div>'
  }

  window.KTheme = {
    GROUPS, ROLES, BUILTIN, BACKDROPS, ANIMATED,
    all, get, list: all, current: () => get(currentId) || BUILTIN[0], currentId: () => currentId,
    set, paint, preview: t => paint(t, false), resolve, derive, cssFor, mini,
    duplicate, create, save, rename, remove, restore, defaultsFor, exportJson, importJson,
    contrast: () => contrastAdj, setContrast, loadFromPrefs,
    onChange (f) { listeners.add(f); return () => listeners.delete(f) },
    color: { parse, fmt, mix, lum, contrast, onColor }
  }
  set(currentId)
  if (typeof kc !== 'undefined' && kc.prefs) kc.prefs().then(loadFromPrefs).catch(() => { })
})()
