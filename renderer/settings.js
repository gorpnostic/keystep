/* global KUI, KTheme, KS */
// Settings modal: General (record hotkey, layout, overlay), Themes (KTheme built-ins + make your own), About.
'use strict'
window.KSettings = (() => {
  const $ = id => document.getElementById(id)
  const esc = KUI.esc
  let onChange = () => { }
  let tab = 'general'
  let unbindListen = null

  function init (o) {
    onChange = o.onChange || onChange
    $('sp-close').onclick = close
    $('settings').addEventListener('mousedown', e => { if (e.target.id === 'settings') close() })
    $('sp-tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) show(b.dataset.tab) })
    addEventListener('keydown', e => { if (e.key === 'Escape' && !$('settings').hidden && !document.querySelector('.k-scrim') && !unbindListen) close() })
  }
  function open (t) { $('settings').hidden = false; show(t || tab) }
  function close () { stopListen(); $('settings').hidden = true }
  function show (t) {
    tab = t
    $('sp-tabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.tab === t))
    stopListen()
    if (t === 'general') general()
    else if (t === 'themes') themes()
    else about()
  }

  const setting = (label, desc, control) => {
    const r = KUI.el('div', 'k-setting')
    r.innerHTML = `<div class="k-setting-t"><div class="k-setting-l">${esc(label)}</div>${desc ? `<div class="k-setting-d">${desc}</div>` : ''}</div><div class="k-setting-c"></div>`
    if (control) r.querySelector('.k-setting-c').append(...[].concat(control))
    return r
  }
  const group = (title, rows) => {
    const s = KUI.el('section')
    s.innerHTML = `<div class="sp-h"><h3>${esc(title)}</h3></div>`
    const g = KUI.el('div', 'k-group'); g.append(...rows); s.appendChild(g)
    return s
  }

  function stopListen () { if (unbindListen) { unbindListen(); unbindListen = null } }

  async function general () {
    const body = $('sp-body')
    const prefs = await ks.prefs()

    // record hotkey: click, then press any key (read through the same raw input as recording)
    const hk = KUI.el('button', 'k-btn hk-btn', `<kbd class="k-kbd">${esc(KS.label('k' + prefs.hotkey))}</kbd>`)
    hk.onclick = () => {
      stopListen()
      hk.classList.add('listening'); hk.innerHTML = 'Press a key...'
      unbindListen = ks.onInput(async batch => {
        const k = batch.find(e => e[0] === 'k' && e[3] === 1)
        if (!k) return
        stopListen()
        if (k[2] === 27) { general(); return } // Esc cancels
        await ks.setPrefs({ hotkey: k[2] })
        onChange(); general()
        KUI.toast(`Record hotkey is now ${KS.label('k' + k[2])}`, { kind: 'ok' })
      })
    }

    // layout: Keystep's built-in one, whatever NohBoard has loaded, or a NohBoard layout by name
    const L = await ks.layouts()
    const BUILTIN = 'builtin'
    const keyOf = l => l.builtin ? BUILTIN : l.category + '/' + l.keyboard
    const laySel = KUI.el('select', 'k-select')
    laySel.innerHTML = (L.nohboard ? `<option value="">Follow NohBoard</option>` : '') +
      L.list.map(l => `<option value="${esc(keyOf(l))}">${esc(l.builtin ? 'Keystep built-in' : l.category + ' / ' + l.keyboard)}</option>`).join('')
    laySel.value = L.follow && L.nohboard ? '' : (L.current ? keyOf(L.current) : BUILTIN)
    const styleSel = KUI.el('select', 'k-select')
    const fillStyles = () => {
      const key = laySel.value || (L.current ? keyOf(L.current) : BUILTIN)
      const l = L.list.find(x => keyOf(x) === key)
      styleSel.innerHTML = (l ? l.styles : []).map(s => `<option>${esc(s)}</option>`).join('')
      if (L.current && l && l.styles.includes(L.current.style)) styleSel.value = L.current.style
      styleSel.disabled = !laySel.value
    }
    fillStyles()
    const applyLayout = async () => {
      const v = laySel.value
      if (!v) await ks.setPrefs({ layout: null })
      else if (v === BUILTIN) await ks.setPrefs({ layout: { builtin: true, style: styleSel.value || 'Dark' } })
      else { const [category, keyboard] = v.split('/'); await ks.setPrefs({ layout: { category, keyboard, style: styleSel.value, globalStyle: false } }) }
      onChange(); general()
    }
    laySel.onchange = async () => { fillStyles(); await applyLayout() }
    styleSel.onchange = applyLayout
    const reload = KUI.el('button', 'k-icon-btn', KIcon.svg('refresh', 15))
    reload.dataset.tip = 'Reload the layout (after changing it in NohBoard)'
    reload.onclick = async () => { await ks.reloadLayout(); general(); KUI.toast('Layout reloaded', { kind: 'ok' }) }

    // NohBoard's folder: found on its own, or picked by hand
    const browse = KUI.el('button', 'k-btn sm', 'Browse...')
    browse.onclick = async () => {
      const r = await ks.pickNohBoard()
      if (r.error) KUI.toast(r.error, { kind: 'warn', ms: 7000 })
      else if (r.dir) { KUI.toast('Using NohBoard from ' + r.dir, { kind: 'ok' }); onChange(); general() }
    }
    const find = KUI.el('button', 'k-icon-btn', KIcon.svg('search', 15))
    find.dataset.tip = 'Look for NohBoard again'
    find.onclick = async () => {
      const r = await ks.detectNohBoard()
      KUI.toast(r.dir ? 'Found NohBoard in ' + r.dir : 'No NohBoard found. If it is unzipped somewhere unusual, use Browse.', { kind: r.dir ? 'ok' : 'warn', ms: 6000 })
      onChange(); general()
    }
    const nbDesc = L.nohboard
      ? `${L.picked ? 'Using' : 'Found'} <b>${esc(L.nohboard)}</b>`
      : 'Not found. That\'s fine: Keystep shows its own keyboard. If you use NohBoard, point Keystep at the folder NohBoard.exe is in to get your layout.'
    const layDesc = (L.current && L.current.builtin
      ? `Showing Keystep's built-in keyboard.`
      : L.current ? `Showing <b>${esc(L.current.category)} / ${esc(L.current.keyboard)}</b>. "Follow NohBoard" uses whatever NohBoard has loaded.` : '') +
      (L.note ? ` <span class="sp-warn">${esc(L.note)}</span>` : '')

    const onTop = KUI.switchEl(prefs.overlayOnTop, async v => { await ks.setPrefs({ overlayOnTop: v }); onChange() })
    const scale = KUI.seg([1, 1.5, 2].map(v => ({ value: v, label: v + 'x' })), prefs.overlayScale || 1, async v => { await ks.setPrefs({ overlayScale: v }); ks.fitOverlay() })
    const folder = KUI.el('button', 'k-btn sm', 'Open folder')
    folder.onclick = () => ks.openFolder()

    body.innerHTML = ''
    body.append(
      group('Recording', [
        setting('Record hotkey', 'Press it in game to start, again to stop. It works while Keystep is in the background and never shows up in the clip.', hk),
        setting('Recordings', 'Saved as small JSON files, one per clip.', folder)
      ]),
      group('Layout', [
        setting('NohBoard', nbDesc, L.nohboard ? [browse, find] : [find, browse]),
        setting('Keyboard layout', layDesc, [laySel, reload]),
        setting('Style', 'Pick a layout above to choose one of its styles.', styleSel)
      ]),
      group('Overlay window', [
        setting('Always on top', 'Keeps the overlay above the game. Capture it in OBS with a Window Capture and a green chroma key, same as NohBoard.', onTop),
        setting('Size', 'Double-click the overlay to snap it back to this size.', scale)
      ])
    )
  }

  function themes () {
    const body = $('sp-body')
    const cur = KTheme.currentId()
    body.innerHTML = `<section><div class="sp-h"><h3>Themes</h3><span class="grow"></span><button class="k-btn sm" id="th-new">${KIcon.svg('plus', 14)} New theme</button></div>
      <div class="tgrid">${KTheme.all().map(t => `<div class="tcard${t.id === cur ? ' on' : ''}" data-id="${esc(t.id)}">${KTheme.mini(t)}<div class="tcard-m"><div class="tcard-n">${esc(t.name)}</div><div class="tcard-d">${esc(t.desc || '')}</div></div></div>`).join('')}</div>
      <p class="sp-note">Right-click a theme you made to rename or delete it.</p></section>`
    body.querySelector('.tgrid').addEventListener('click', e => { const c = e.target.closest('.tcard'); if (c) { KTheme.set(c.dataset.id); themes() } })
    body.querySelector('.tgrid').addEventListener('contextmenu', e => {
      const c = e.target.closest('.tcard'); if (!c) return
      const t = KTheme.get(c.dataset.id); if (!t || t.builtin) return
      e.preventDefault()
      KUI.menu(e.clientX, e.clientY, [
        { label: 'Rename', icon: 'edit', fn: async () => { const n = await KUI.prompt({ title: 'Rename theme', value: t.name }); if (n) { KTheme.rename(t.id, n); themes() } } },
        { label: 'Delete', icon: 'trash', danger: true, fn: () => { const gone = KTheme.remove(t.id); themes(); KUI.toast(`Deleted ${t.name}`, { action: 'Undo', onAction: () => { KTheme.restore(gone); themes() } }) } }
      ])
    })
    $('th-new').onclick = newTheme
  }

  function newTheme () {
    const v = { name: 'My theme', kind: 'dark', bg: '#15171c', text: '#e6e8ec', accent: '#d97757' }
    const wrap = KUI.el('div', 'th-make')
    const prev = KUI.el('div', 'th-prev')
    const paint = () => { prev.innerHTML = KTheme.mini({ kind: v.kind, colors: KTheme.derive(v) }) }
    const name = KUI.el('input', 'k-input'); name.value = v.name; name.oninput = () => { v.name = name.value }
    const kind = KUI.seg([{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }], v.kind, k => {
      v.kind = k
      if (k === 'light' && KTheme.color.lum(v.bg) < 0.4) { v.bg = '#f7f7f8'; v.text = '#1d2027'; bg.set(v.bg); tx.set(v.text) }
      if (k === 'dark' && KTheme.color.lum(v.bg) > 0.4) { v.bg = '#15171c'; v.text = '#e6e8ec'; bg.set(v.bg); tx.set(v.text) }
      paint()
    })
    const bg = KUI.colorField(v.bg, c => { v.bg = c; paint() })
    const tx = KUI.colorField(v.text, c => { v.text = c; paint() })
    const ac = KUI.colorField(v.accent, c => { v.accent = c; paint() })
    const rowOf = (l, c) => { const r = KUI.el('div', 'th-row'); r.innerHTML = `<label class="k-label">${esc(l)}</label>`; r.appendChild(c); return r }
    const form = KUI.el('div', 'th-form')
    form.append(rowOf('Name', name), rowOf('Kind', kind), rowOf('Background', bg), rowOf('Text', tx), rowOf('Accent', ac))
    wrap.append(form, prev)
    paint()
    KUI.dialog({
      title: 'New theme', body: wrap, wide: true,
      actions: [{ spacer: true }, { label: 'Cancel' }, { label: 'Create', primary: true, fn: () => { const t = KTheme.create(v); KTheme.set(t.id); themes() } }]
    })
  }

  async function about () {
    const info = await ks.info()
    $('sp-body').innerHTML = `<section><div class="sp-h"><h3>Keystep</h3></div>
      <p class="sp-note">Record a keybind sequence at full speed, then replay it in slow motion on your NohBoard layout so you can show someone exactly what your hands did.</p>
      <p class="sp-note">Input is read passively through Windows Raw Input, the same way NohBoard and OBS see it. Nothing is sent to or injected into any game.</p>
      <p class="sp-note">Shortcuts: <kbd class="k-kbd">Space</kbd> play/pause · <kbd class="k-kbd">Left</kbd> <kbd class="k-kbd">Right</kbd> step one press · <kbd class="k-kbd">Shift</kbd>+arrows nudge 10 ms · <kbd class="k-kbd">1</kbd>-<kbd class="k-kbd">4</kbd> speed · <kbd class="k-kbd">L</kbd> loop · <kbd class="k-kbd">O</kbd> overlay · <kbd class="k-kbd">F2</kbd> rename</p>
      <p class="sp-note">v${esc(info.version)} · made by Kainz</p></section>`
  }

  return { init, open, close }
})()
