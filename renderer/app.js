/* global KUI, KIcon, NB, KS, KSettings */
// Keystep app window: recordings list, the NohBoard stage, the player (slow motion, step by step) and the timeline.
'use strict'
;(async () => {
  const $ = id => document.getElementById(id)
  const esc = KUI.esc

  // icons the kit doesn't have, drawn in its stroke style
  const svg = (d, s = 16, fill) => `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="${fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`
  const IC = {
    play: s => svg('<path d="M5 3.2v9.6a.6.6 0 0 0 .9.5l7.6-4.8a.6.6 0 0 0 0-1L5.9 2.7a.6.6 0 0 0-.9.5z"/>', s, true),
    pause: s => svg('<rect x="4" y="3" width="2.6" height="10" rx=".8"/><rect x="9.4" y="3" width="2.6" height="10" rx=".8"/>', s, true),
    prev: s => svg('<path d="M10.5 3.5L6 8l4.5 4.5"/><path d="M4 3.5v9"/>', s),
    next: s => svg('<path d="M5.5 3.5L10 8l-4.5 4.5"/><path d="M12 3.5v9"/>', s),
    start: s => svg('<path d="M12 3.5L6.5 8l5.5 4.5z"/><path d="M4 3.5v9"/>', s),
    loop: s => svg('<path d="M3 7V6a2 2 0 0 1 2-2h7"/><path d="M10 2l2 2-2 2"/><path d="M13 9v1a2 2 0 0 1-2 2H4"/><path d="M6 14l-2-2 2-2"/>', s),
    overlay: s => svg('<rect x="1.8" y="3" width="12.4" height="9.4" rx="2"/><path d="M4.5 9.5h2M8 9.5h3.5M4.5 6.5h7"/>', s),
    live: s => svg('<circle cx="8" cy="8" r="2"/><path d="M4.6 4.6a4.8 4.8 0 0 0 0 6.8M11.4 4.6a4.8 4.8 0 0 1 0 6.8"/>', s),
    clip: s => svg('<rect x="1.8" y="4" width="12.4" height="8" rx="2"/><path d="M5 7h1M8 7h1M11 7h0M5.5 9.5h5"/>', s)
  }
  const ic = (n, s) => (IC[n] ? IC[n](s) : KIcon.svg(n, s))

  // ---------- state ----------
  let prefs = await ks.prefs()
  let st = await ks.status()
  let lay = null
  let board = null
  let recs = []
  let sel = 'live' // 'live' or a recording id
  let clip = null
  const live = KS.Live()
  const P = { t: 0, playing: false, speed: 0.25, loop: false, engaged: false, endTimer: 0 }
  try { P.speed = +localStorage.getItem('ks.speed') || 0.25; P.loop = localStorage.getItem('ks.loop') === '1' } catch { }
  const SPEEDS = [0.1, 0.25, 0.5, 1]

  // ---------- header + chrome ----------
  $('top-ic').innerHTML = ic('live', 16)
  $('ovl-btn').innerHTML = ic('overlay', 16)
  $('gear').innerHTML = KIcon.svg('gear', 16)
  $('b-start').innerHTML = ic('start', 16)
  $('b-prev').innerHTML = ic('prev', 16)
  $('b-next').innerHTML = ic('next', 16)
  $('b-loop').innerHTML = ic('loop', 16)
  $('b-more').innerHTML = KIcon.svg('more', 16)
  const speedSeg = $('speed')
  function paintSpeed () {
    speedSeg.innerHTML = SPEEDS.map((s, i) => `<button data-s="${s}" class="${s === P.speed ? 'on' : ''}" data-tip="${s === 1 ? 'Real speed' : 'Slow motion'}" data-tip-kbd="${i + 1}">${s}x</button>`).join('')
  }
  speedSeg.addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (b) setSpeed(+b.dataset.s) })
  function setSpeed (s) { P.speed = s; try { localStorage.setItem('ks.speed', s) } catch { } paintSpeed(); paintTime() }
  paintSpeed()
  $('b-loop').classList.toggle('on', P.loop)
  $('b-loop').onclick = () => setLoop(!P.loop)
  function setLoop (v) { P.loop = v; $('b-loop').classList.toggle('on', v); try { localStorage.setItem('ks.loop', v ? '1' : '0') } catch { } }

  const keyName = vk => KS.label('k' + vk)
  function paintStatus () {
    $('rec-kbd').textContent = keyName(st.hotkey)
    const btn = $('rec-btn')
    btn.classList.toggle('on', st.recording)
    $('helper-dot').classList.toggle('bad', !st.helperOk)
    $('helper-dot').dataset.tip = st.helperOk ? 'Input reader running' : 'Input reader stopped - restarting'
    $('ovl-btn').classList.toggle('on', st.overlayOpen)
    paintRecTimer()
    paintLiveHint()
  }
  function paintRecTimer () {
    $('rec-label').textContent = st.recording ? 'Stop  ' + fmtClock(Date.now() - st.recStartedAt) : 'Record'
  }
  setInterval(() => { if (st.recording) paintRecTimer() }, 100)
  const fmtClock = ms => { const s = ms / 1000; return Math.floor(s / 60) + ':' + (s % 60).toFixed(1).padStart(4, '0') }
  const fmtT = ms => (ms / 1000).toFixed(3) + ' s'
  const fmtAge = t => { const s = (Date.now() - t) / 1000; if (s < 60) return 'now'; if (s < 3600) return Math.floor(s / 60) + 'm'; if (s < 86400) return Math.floor(s / 3600) + 'h'; return Math.floor(s / 86400) + 'd' }

  $('rec-btn').onclick = async () => { st = await ks.toggleRec(); paintStatus() }
  $('ovl-btn').onclick = () => ks.toggleOverlay()
  $('gear').onclick = () => KSettings.open()

  // ---------- sidebar ----------
  async function loadList () { recs = await ks.list(); paintList() }
  function paintList () {
    const l = $('list')
    const row = (id, icon, title, meta, age, cls = '') => `<button class="row${sel === id ? ' active' : ''}${cls}" data-id="${esc(id)}"><span class="n"></span><span class="ic">${icon}</span><span class="t">${esc(title)}${meta ? ` <span class="m">${esc(meta)}</span>` : ''}</span><span class="st"></span><span class="ago">${esc(age)}</span></button>`
    l.innerHTML = row('live', ic('live', 15), 'Live input', '', '') +
      `<div class="group-head">Recordings</div>` +
      (recs.length ? recs.map(r => row(r.id, ic('clip', 15), r.name, (r.duration / 1000).toFixed(1) + 's', fmtAge(r.created))).join('')
        : `<div class="side-empty">Nothing yet. Press <kbd class="k-kbd">${esc(keyName(st.hotkey))}</kbd> in game, do the move, press it again.</div>`)
  }
  $('list').addEventListener('click', e => { const r = e.target.closest('.row'); if (r) select(r.dataset.id) })
  $('list').addEventListener('contextmenu', e => {
    const r = e.target.closest('.row'); if (!r || r.dataset.id === 'live') return
    e.preventDefault()
    const id = r.dataset.id
    KUI.menu(e.clientX, e.clientY, [
      { label: 'Rename', icon: 'edit', kbd: 'F2', fn: () => rename(id) },
      { label: 'Copy movement pattern', icon: 'copy', fn: () => copyPattern(id) },
      { label: 'Copy as text', icon: 'copy', fn: () => copyText(id) },
      { label: 'Show in folder', icon: 'folderOpen', fn: () => ks.openFolder() },
      null,
      { label: 'Delete', icon: 'trash', danger: true, kbd: 'Del', fn: () => remove(id) }
    ])
  })
  $('list').addEventListener('dblclick', e => { const r = e.target.closest('.row'); if (r && r.dataset.id !== 'live') rename(r.dataset.id) })

  async function rename (id) {
    const r = recs.find(x => x.id === id); if (!r) return
    const name = await KUI.prompt({ title: 'Rename recording', value: r.name, ok: 'Rename' })
    if (!name) return
    await ks.rename(id, name)
    await loadList()
    if (clip && clip.id === id) { clip.name = name; paintHeader() }
  }
  async function remove (id) {
    const r = recs.find(x => x.id === id); if (!r) return
    await ks.remove(id)
    if (sel === id) select('live')
    await loadList()
    KUI.toast(`Deleted ${r.name}`, { action: 'Undo', onAction: async () => { await ks.restore(id); await loadList() } })
  }
  async function copyText (id) {
    const raw = await ks.get(id); if (!raw) return
    const c = KS.Clip(raw, { scrollHold: lay && lay.scrollHold })
    const lines = [`${raw.name} (${(c.duration / 1000).toFixed(2)} s)`]
    // every press and release in order, with the gap since the previous line
    const ev = []
    for (const l of c.lanes) for (const [a, b] of l.intervals) { ev.push([a, l.label, l.id[0] === 'w' ? 'scroll' : 'down']); if (l.id[0] !== 'w') ev.push([b, l.label, 'up']) }
    ev.sort((x, y) => x[0] - y[0])
    let prev = null
    for (const [t, name, what] of ev) {
      if (t >= c.duration && what === 'up') continue
      lines.push(`${String(Math.round(t)).padStart(6)} ms  ${prev == null ? '        ' : ('+' + Math.round(t - prev) + ' ms').padStart(8)}  ${name} ${what}`)
      prev = t
    }
    await navigator.clipboard.writeText(lines.join('\n'))
    KUI.toast('Copied the key sequence', { kind: 'ok' })
  }

  // WASD shorthand ("a, aw, awd, wd, d, ds") plus the repeating loop, for Discord
  async function copyPattern (id) {
    const raw = await ks.get(id); if (!raw) return
    await navigator.clipboard.writeText(KSPattern.describe(raw, vk => KS.label('k' + vk)))
    KUI.toast('Copied the movement pattern', { kind: 'ok' })
  }

  // ---------- stage (the NohBoard layout, scaled to fit) ----------
  async function loadLayout () {
    lay = await ks.layout()
    live.clear()
    const host = $('board-host')
    if (!lay.ok) { board = null; host.innerHTML = ''; $('stage-msg').hidden = false; $('stage-msg').textContent = lay.reason; return }
    $('stage-msg').hidden = true
    if (NB.isGreen(lay)) lay = { ...lay, images: await NB.keyGreen(lay.images) }
    board = NB.mount(host, lay)
    fitStage()
    if (clip) clip = KS.Clip(await ks.get(clip.id), { scrollHold: lay.scrollHold })
    drawTimeline(true)
  }
  function fitStage () {
    if (!lay || !lay.ok) return
    const wrap = $('stage-wrap')
    const pad = 18
    const s = Math.min((wrap.clientWidth - pad * 2) / lay.width, (wrap.clientHeight - pad * 2) / lay.height, 3)
    const host = $('board-host')
    host.style.transform = `scale(${Math.max(0.3, s)})`
    host.style.width = lay.width + 'px'; host.style.height = lay.height + 'px'
    $('stage').style.width = Math.round(lay.width * s) + 'px'
    $('stage').style.height = Math.round(lay.height * s) + 'px'
  }
  new ResizeObserver(() => { fitStage(); drawTimeline(true) }).observe($('stage-wrap'))

  // ---------- selecting live / a recording ----------
  async function select (id) {
    clearTimeout(P.endTimer)
    sel = id
    P.playing = false
    disengage()
    if (id === 'live') { clip = null } else {
      const raw = await ks.get(id)
      if (!raw) { sel = 'live'; clip = null } else { clip = KS.Clip(raw, { scrollHold: lay && lay.scrollHold }); P.t = 0 }
    }
    document.body.classList.toggle('is-live', !clip)
    paintList(); paintHeader(); paintPlay(); paintTime(); paintLiveHint()
    drawTimeline(true)
  }
  function paintHeader () {
    $('top-ic').innerHTML = clip ? ic('clip', 16) : ic('live', 16)
    $('title').textContent = clip ? clip.name : 'Live input'
    $('sub').textContent = clip ? `${(clip.duration / 1000).toFixed(2)} s · ${clip.presses.length} presses` : (lay && lay.ok ? (lay.builtin ? `Built-in layout · ${lay.pick.style}` : `${lay.pick.category} / ${lay.pick.keyboard}`) : '')
    speedSeg.hidden = !clip
  }
  function paintLiveHint () {
    $('live-hint').innerHTML = `Press <kbd class="k-kbd">${esc(keyName(st.hotkey))}</kbd> in game to start recording, press it again to stop. Then replay it here in slow motion.`
  }

  // ---------- player ----------
  function engage () {
    clearTimeout(P.endTimer)
    if (!P.engaged) P.engaged = true
    $('ovl-badge').hidden = !st.overlayOpen
  }
  function disengage () {
    P.engaged = false
    $('ovl-badge').hidden = true
    ks.overlayFrame({ engaged: false })
    lastSent = ''
  }
  function play () {
    if (!clip) return
    if (P.t >= clip.duration - 0.5) P.t = 0
    P.playing = true; engage(); paintPlay()
  }
  function pause () { P.playing = false; paintPlay() }
  function toggle () { P.playing ? pause() : play() }
  function seek (t, keepPlaying) {
    if (!clip) return
    P.t = Math.max(0, Math.min(clip.duration, t))
    if (!keepPlaying) P.playing = false
    engage(); paintPlay(); paintTime()
  }
  function step (dir) {
    if (!clip || !clip.edges.length) return
    const eps = 0.05
    let t
    if (dir > 0) t = clip.edges.find(x => x > P.t + eps)
    else t = [...clip.edges].reverse().find(x => x < P.t - eps)
    if (t == null) t = dir > 0 ? clip.duration : 0
    seek(t + (dir > 0 ? 0.01 : 0.01))
  }
  function paintPlay () { $('b-play').innerHTML = P.playing ? ic('pause', 18) : ic('play', 18); $('b-play').classList.toggle('on', P.playing) }
  function paintTime () {
    if (!clip) { $('time').textContent = ''; return }
    $('time').innerHTML = `<b>${fmtT(P.t)}</b> <span>/ ${fmtT(clip.duration)}</span>${P.speed !== 1 ? ` <span class="sp">${P.speed}x</span>` : ''}`
  }
  $('b-play').onclick = toggle
  $('b-prev').onclick = () => step(-1)
  $('b-next').onclick = () => step(1)
  $('b-start').onclick = () => seek(0)
  $('b-more').onclick = e => {
    if (!clip) return
    const id = clip.id
    KUI.dropdown(e.currentTarget, [
      { label: 'Rename', icon: 'edit', kbd: 'F2', fn: () => rename(id) },
      { label: 'Export video...', icon: 'download', desc: 'From the playhead, slowed down, as an MP4', fn: () => exportDialog() },
      { label: 'Copy movement pattern', icon: 'copy', desc: 'WASD shorthand: a, aw, awd, wd, d, ds ...', fn: () => copyPattern(id) },
      { label: 'Copy as text', icon: 'copy', desc: 'Every press and release with its timing', fn: () => copyText(id) },
      { label: 'Show in folder', icon: 'folderOpen', fn: () => ks.openFolder() },
      null,
      { label: 'Delete', icon: 'trash', danger: true, kbd: 'Del', fn: () => remove(id) }
    ], { alignRight: false, up: true })
  }

  // ---------- export video ----------
  function exportDialog () {
    if (!clip) return
    pause()
    const o = { from: +(P.t >= clip.duration - 1 ? 0 : P.t / 1000).toFixed(3), to: +(clip.duration / 1000).toFixed(3), speed: P.speed === 1 ? 0.5 : P.speed, bg: 'dark' }
    const body = KUI.el('div', 'ex-form')
    const num = (key, label) => {
      const r = KUI.el('div', 'th-row'); r.innerHTML = `<label class="k-label">${label}</label>`
      const i = KUI.el('input', 'k-input'); i.type = 'number'; i.step = '0.001'; i.min = '0'; i.max = String(o.to); i.value = o[key]
      i.oninput = () => { o[key] = +i.value; hint() }
      r.appendChild(i); return r
    }
    const rowOf = (label, ctl) => { const r = KUI.el('div', 'th-row'); r.innerHTML = `<label class="k-label">${label}</label>`; r.appendChild(ctl); return r }
    const h = KUI.el('div', 'k-hint')
    const hint = () => { const s = Math.max(0, o.to - o.from) / o.speed; h.textContent = `${s.toFixed(1)} s of video, 60 fps, saved to Videos\\Keystep` }
    body.append(num('from', 'From (s)'), num('to', 'To (s)'),
      rowOf('Speed', KUI.seg(SPEEDS.map(s => ({ value: s, label: s + 'x' })), o.speed, v => { o.speed = v; hint() })),
      rowOf('Background', KUI.seg([{ value: 'dark', label: 'Dark' }, { value: 'green', label: 'Green screen' }], o.bg, v => { o.bg = v })), h)
    hint()
    KUI.dialog({
      title: 'Export video', body, cls: 'narrow',
      actions: [{ spacer: true }, { label: 'Cancel' }, {
        label: 'Export', primary: true,
        fn: async () => {
          if (!(o.to > o.from)) { KUI.toast('"To" has to be after "From"', { kind: 'warn' }); return false }
          const t = KUI.toast('Exporting video... 0%', { ms: 600000 })
          const off = ks.onExportProgress(p => { const el = document.querySelector('.k-toast:last-child .k-toast-t'); if (el) el.textContent = `Exporting video... ${Math.round(p * 100)}%` })
          const r = await ks.exportVideo({ id: clip.id, from: o.from * 1000, to: o.to * 1000, speed: o.speed, bg: o.bg })
          off(); t.close()
          if (r.error) KUI.toast('Export failed: ' + r.error, { kind: 'danger' })
          else KUI.toast(`Exported ${r.seconds} s video`, { kind: 'ok' })
        }
      }]
    })
  }

  // ---------- readout: what's held + the last press ----------
  let lastHeldKey = ''; let lastPressKey = ''
  function paintReadout (held, lp) {
    const ids = [...held].sort((a, b) => KS.rank(a) - KS.rank(b))
    const hk = ids.join(',')
    if (hk !== lastHeldKey) {
      lastHeldKey = hk
      $('held').innerHTML = ids.length ? ids.map(id => `<span class="cap">${esc(KS.label(id, true))}</span>`).join('<span class="plus">+</span>') : '<span class="nil">nothing held</span>'
    }
    const pk = lp ? lp.index + ':' + lp.id : (clip ? 'none' : 'live')
    if (pk !== lastPressKey) {
      lastPressKey = pk
      if (!clip) $('last').innerHTML = ''
      else if (!lp) $('last').innerHTML = `<span class="dim">${clip.presses.length} presses in this clip</span>`
      else $('last').innerHTML = `<span class="dim">Press ${lp.index + 1} of ${lp.total}</span> <b>${esc(KS.label(lp.id))}</b>` +
        (lp.gap != null ? ` <span class="gap">${Math.round(lp.gap)} ms after ${esc(KS.label(lp.prevId))}</span>` : ' <span class="gap">first press</span>')
    }
  }

  // ---------- timeline ----------
  const tl = $('tl'); const tctx = tl.getContext('2d')
  const TL = { label: 108, row: 22, ruler: 24, mouse: 34, padR: 16, cache: null, hover: -1 }
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim()
  function tlGeom () {
    const lanes = clip ? clip.lanes.length : 0
    const h = TL.ruler + lanes * TL.row + (clip && clip.hasMouse ? TL.mouse : 0) + 8
    return { w: $('tl-wrap').clientWidth, h }
  }
  const xOf = (t, w) => TL.label + (t / clip.duration) * (w - TL.label - TL.padR)
  const tOf = (x, w) => Math.max(0, Math.min(clip.duration, (x - TL.label) / (w - TL.label - TL.padR) * clip.duration))
  function drawTimeline (rebuild) {
    if (!clip) { tl.style.height = '0px'; return }
    const { w, h } = tlGeom()
    const dpr = devicePixelRatio || 1
    if (rebuild || !TL.cache || TL.cache.w !== w || TL.cache.h !== h || TL.cache.dpr !== dpr) {
      tl.width = Math.round(w * dpr); tl.height = Math.round(h * dpr)
      tl.style.width = w + 'px'; tl.style.height = h + 'px'
      const off = document.createElement('canvas'); off.width = tl.width; off.height = tl.height
      const c = off.getContext('2d'); c.scale(dpr, dpr)
      const col = { text2: css('--k-text-2'), text3: css('--k-text-3'), line: css('--k-border'), line2: css('--k-border-2'), accent: css('--k-accent'), surface: css('--k-surface'), info: css('--k-info') }
      c.font = '600 11.5px Inter, sans-serif'; c.textBaseline = 'middle'
      // ruler: a tick every "nice" step
      const span = clip.duration
      const steps = [10, 20, 50, 100, 200, 250, 500, 1000, 2000, 5000]
      const px = w - TL.label - TL.padR
      const stepMs = steps.find(s => px / (span / s) >= 64) || 10000
      c.strokeStyle = col.line; c.fillStyle = col.text3; c.lineWidth = 1
      for (let t = 0; t <= span + 0.01; t += stepMs) {
        const x = Math.round(xOf(t, w)) + 0.5
        c.beginPath(); c.moveTo(x, TL.ruler - 6); c.lineTo(x, h - 4); c.globalAlpha = 0.6; c.stroke(); c.globalAlpha = 1
        const lbl = t >= 1000 ? (t / 1000).toFixed(stepMs < 1000 ? 2 : 0) + 's' : t + 'ms'
        if (x + 4 + c.measureText(lbl).width < w) c.fillText(lbl, x + 4, 10)
      }
      // lanes
      clip.lanes.forEach((l, i) => {
        const y = TL.ruler + i * TL.row
        c.fillStyle = col.text2; c.fillText(l.label, 10, y + TL.row / 2)
        c.fillStyle = col.accent
        for (const [a, b] of l.intervals) {
          const x0 = xOf(a, w); const x1 = Math.max(x0 + 3, xOf(b, w))
          roundRect(c, x0, y + 4, x1 - x0, TL.row - 8, 4); c.fill()
        }
        c.strokeStyle = col.line; c.beginPath(); c.moveTo(TL.label, y + TL.row + 0.5); c.lineTo(w - TL.padR, y + TL.row + 0.5); c.globalAlpha = 0.5; c.stroke(); c.globalAlpha = 1
      })
      // mouse speed
      if (clip.hasMouse) {
        const y = TL.ruler + clip.lanes.length * TL.row
        c.fillStyle = col.text2; c.fillText('Mouse', 10, y + TL.mouse / 2)
        const n = Math.max(2, Math.floor(px / 2))
        const s = clip.speedSeries(n)
        let max = 0; for (const v of s) max = Math.max(max, v)
        if (max > 0) {
          c.beginPath(); c.moveTo(TL.label, y + TL.mouse - 4)
          for (let i = 0; i < n; i++) c.lineTo(TL.label + (i + 1) / n * px, y + TL.mouse - 4 - (s[i] / max) * (TL.mouse - 10))
          c.lineTo(TL.label + px, y + TL.mouse - 4); c.closePath()
          c.fillStyle = col.info; c.globalAlpha = 0.35; c.fill(); c.globalAlpha = 1
        }
      }
      TL.cache = { w, h, dpr, img: off }
    }
    tctx.setTransform(1, 0, 0, 1, 0, 0)
    tctx.clearRect(0, 0, tl.width, tl.height)
    tctx.drawImage(TL.cache.img, 0, 0)
    tctx.scale(dpr, dpr)
    // hover line + playhead
    if (TL.hover >= 0) { const x = Math.round(TL.hover) + 0.5; tctx.strokeStyle = css('--k-border-3'); tctx.lineWidth = 1; tctx.beginPath(); tctx.moveTo(x, TL.ruler - 4); tctx.lineTo(x, h - 4); tctx.stroke() }
    const x = Math.round(xOf(P.t, w)) + 0.5
    tctx.strokeStyle = css('--k-text'); tctx.lineWidth = 1.5
    tctx.beginPath(); tctx.moveTo(x, TL.ruler - 8); tctx.lineTo(x, h - 4); tctx.stroke()
    tctx.fillStyle = css('--k-text'); tctx.beginPath(); tctx.moveTo(x - 5, TL.ruler - 12); tctx.lineTo(x + 5, TL.ruler - 12); tctx.lineTo(x, TL.ruler - 6); tctx.closePath(); tctx.fill()
  }
  function roundRect (c, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath() }
  let dragging = false; let wasPlaying = false
  tl.addEventListener('pointerdown', e => {
    if (!clip) return
    dragging = true; wasPlaying = P.playing; tl.setPointerCapture(e.pointerId)
    seek(tOf(e.offsetX, tl.clientWidth))
  })
  tl.addEventListener('pointermove', e => { if (!clip) return; TL.hover = e.offsetX >= TL.label ? e.offsetX : -1; if (dragging) seek(tOf(e.offsetX, tl.clientWidth)); else drawTimeline() })
  tl.addEventListener('pointerup', () => { dragging = false; if (wasPlaying) play() })
  tl.addEventListener('pointerleave', () => { TL.hover = -1; drawTimeline() })

  // ---------- the frame loop ----------
  let lastSent = ''
  let prev = performance.now()
  function frame (now) {
    const dt = Math.min(100, now - prev); prev = now
    if (clip) {
      if (P.playing) {
        P.t += dt * P.speed
        if (P.t >= clip.duration) {
          if (P.loop) P.t = P.t % clip.duration
          else { P.t = clip.duration; P.playing = false; paintPlay(); P.endTimer = setTimeout(() => { if (!P.playing) disengage() }, 1500) }
        }
        paintTime()
      }
      const held = clip.heldAt(P.t); const mouse = clip.mouseAt(P.t)
      if (board) board.update(held, mouse)
      paintReadout(held, clip.lastPressAt(P.t))
      drawTimeline()
      if (P.engaged) {
        const f = { engaged: true, held: [...held], mouse }
        const key = f.held.join(',') + '|' + mouse.x + ',' + mouse.y
        if (key !== lastSent) { lastSent = key; ks.overlayFrame(f) }
      }
    } else {
      const s = live.state()
      if (board) board.update(s.held, s.mouse)
      paintReadout(s.held, null)
    }
    requestAnimationFrame(frame)
  }

  // ---------- keyboard shortcuts (inside the app only) ----------
  addEventListener('keydown', e => {
    if (e.target.closest('input, textarea, select') || document.querySelector('.k-scrim') || !$('settings').hidden) return
    const k = e.key
    if (k === ' ') { e.preventDefault(); toggle() } else if (k === 'ArrowRight') { e.preventDefault(); e.shiftKey ? seek(P.t + 10) : step(1) } else if (k === 'ArrowLeft') { e.preventDefault(); e.shiftKey ? seek(P.t - 10) : step(-1) } else if (k === 'Home') seek(0)
    else if (k === 'End' && clip) seek(clip.duration)
    else if (k === 'l' || k === 'L') setLoop(!P.loop)
    else if (k === 'o' || k === 'O') ks.toggleOverlay()
    else if (k >= '1' && k <= '4') setSpeed(SPEEDS[+k - 1])
    else if (k === 'Escape') { pause(); disengage() } else if (k === 'F2' && clip) rename(clip.id)
    else if (k === 'Delete' && clip) remove(clip.id)
    else if ((k === 'ArrowDown' || k === 'ArrowUp') && recs.length) {
      e.preventDefault()
      const ids = ['live', ...recs.map(r => r.id)]
      const i = ids.indexOf(sel)
      select(ids[Math.max(0, Math.min(ids.length - 1, i + (k === 'ArrowDown' ? 1 : -1)))])
    }
  })

  // ---------- events from main ----------
  ks.onInput(b => live.push(b))
  ks.onStatus(s => { st = s; paintStatus() })
  ks.onRec(async r => {
    st = await ks.status(); paintStatus()
    if (r.on) return
    if (r.saved) {
      await loadList()
      await select(r.saved)
      const name = (recs.find(x => x.id === r.saved) || {}).name || 'Recording'
      KUI.toast(`Saved ${name}`, { kind: 'ok', action: 'Rename', onAction: () => rename(r.saved) })
    } else if (r.reason) KUI.toast('Recording stopped: ' + r.reason, { kind: 'warn' })
  })
  ks.onLayout(async () => { await loadLayout(); paintHeader() })
  ks.onOverlayOpen(open => {
    st.overlayOpen = open; paintStatus()
    lastSent = '' // a fresh overlay needs the current frame again
    $('ovl-badge').hidden = !(open && P.engaged)
  })
  KTheme.onChange(() => requestAnimationFrame(() => drawTimeline(true)))
  KSettings.init({ onChange: async () => { prefs = await ks.prefs(); st = await ks.status(); paintStatus(); paintList() } })

  // ---------- go ----------
  paintStatus()
  await loadLayout()
  await loadList()
  await select('live')
  requestAnimationFrame(frame)
  // first run on a PC without NohBoard: say where the keyboard comes from, once
  if (lay && lay.builtin && !st.nohboard && !localStorage.getItem('ks.builtinTip')) {
    localStorage.setItem('ks.builtinTip', '1')
    KUI.toast('No NohBoard found, showing the built-in keyboard', { ms: 9000, action: 'Settings', onAction: () => KSettings.open('general') })
  }
  // a screenshot hook for testing: ?shot=<recording index> selects a clip and parks the playhead mid-press
  window.__ks = { select, seek, play, pause, setSpeed, get clip () { return clip }, get recs () { return recs } }
})()
