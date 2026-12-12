// Keystep main process: runs the raw-input helper, records clips, stores them, reads the NohBoard layout,
// and owns the two windows (the app and the pop-out overlay for OBS).
const { app, BrowserWindow, ipcMain, shell, screen, dialog } = require('electron')
const path = require('path')
const fs = require('fs')
const cp = require('child_process')
const { builtinLayout, STYLE_NAMES } = require('./builtin-layout')

// test mode (tools\shot.ps1): own data folder, offscreen windows, scripted steps -> PNGs. Never pops a window up.
if (process.env.KS_DATA) app.setPath('userData', process.env.KS_DATA)
const SHOT = process.env.KS_SHOT ? JSON.parse(require('fs').readFileSync(process.env.KS_SHOT, 'utf8')) : null

const ROOT = __dirname
// installed (electron-builder): the input reader and FFmpeg sit next to app.asar in resources\
const RES = app.isPackaged ? process.resourcesPath : path.join(ROOT, 'helper')
const HELPER_SRC = path.join(RES, 'RawInput.cs')
let HELPER = path.join(RES, 'keystep-input.exe')
const FFMPEG = app.isPackaged && fs.existsSync(path.join(process.resourcesPath, 'ffmpeg.exe')) ? path.join(process.resourcesPath, 'ffmpeg.exe') : 'ffmpeg'
const DATA = app.getPath('userData')
const REC_DIR = path.join(DATA, 'recordings')
const TRASH_DIR = path.join(DATA, 'trash')
const PREFS = path.join(DATA, 'prefs.json')

fs.mkdirSync(REC_DIR, { recursive: true })
fs.mkdirSync(TRASH_DIR, { recursive: true })

// ---------- prefs ----------
const DEFAULT_PREFS = { hotkey: 119, overlayOnTop: true, overlayScale: 1, overlayBounds: null, winBounds: null, layout: null, nohboardDir: null, preRoll: 250, postRoll: 400 }
let prefs = { ...DEFAULT_PREFS }
try { prefs = { ...DEFAULT_PREFS, ...JSON.parse(fs.readFileSync(PREFS, 'utf8')) } } catch { }
let prefsTimer = null
function savePrefs () {
  clearTimeout(prefsTimer)
  prefsTimer = setTimeout(() => { try { fs.writeFileSync(PREFS, JSON.stringify(prefs, null, 2)) } catch { } }, 300)
}

// ---------- windows ----------
let win = null
let overlay = null
const send = (ch, data) => { for (const w of [win, overlay]) if (w && !w.isDestroyed()) w.webContents.send(ch, data) }

function createWindow () {
  const b = prefs.winBounds || {}
  win = new BrowserWindow({
    width: b.width || 1180, height: b.height || 780, x: b.x, y: b.y, minWidth: 820, minHeight: 560,
    titleBarStyle: 'hidden', backgroundColor: '#14161b', show: false, title: 'Keystep',
    icon: path.join(ROOT, 'renderer', 'icon.png'),
    webPreferences: { preload: path.join(ROOT, 'preload.js'), contextIsolation: true, sandbox: false, backgroundThrottling: false, offscreen: !!SHOT }
  })
  win.loadFile(path.join(ROOT, 'renderer', 'index.html'))
  win.once('ready-to-show', () => { if (!SHOT) win.show() })
  if (SHOT) win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning' || e.level === 3 || e.level === 2) console.log('[renderer]', e.message, e.sourceId ? path.basename(e.sourceId) + ':' + e.lineNumber : '') })
  if (SHOT) win.webContents.once('did-finish-load', () => runShots().catch(e => { console.error(e); app.exit(1) }))
  const keep = () => { if (!win.isMaximized() && !win.isMinimized()) { prefs.winBounds = win.getBounds(); savePrefs() } }
  win.on('resize', keep); win.on('move', keep)
  win.on('maximize', () => win.webContents.send('win:max', true))
  win.on('unmaximize', () => win.webContents.send('win:max', false))
  win.on('close', () => { prefs.overlayWasOpen = !!(overlay && !overlay.isDestroyed()) })
  win.on('closed', () => { win = null; if (overlay && !overlay.isDestroyed()) overlay.close(); app.quit() })
}

function openOverlay () {
  if (overlay && !overlay.isDestroyed()) { overlay.show(); overlay.focus(); return }
  const lay = loadLayout()
  const s = prefs.overlayScale || 1
  const w = Math.round((lay.ok ? lay.width : 450) * s), h = Math.round((lay.ok ? lay.height : 237) * s)
  const b = prefs.overlayBounds
  const onScreen = b && screen.getAllDisplays().some(d => b.x >= d.bounds.x - 50 && b.y >= d.bounds.y - 50 && b.x < d.bounds.x + d.bounds.width && b.y < d.bounds.y + d.bounds.height)
  overlay = new BrowserWindow({
    width: onScreen ? b.width : w, height: onScreen ? b.height : h, x: onScreen ? b.x : undefined, y: onScreen ? b.y : undefined,
    frame: false, resizable: true, useContentSize: true, alwaysOnTop: !!prefs.overlayOnTop, skipTaskbar: false,
    title: 'Keystep overlay', backgroundColor: lay.ok ? lay.bgColor : '#00ff00', minWidth: 120, minHeight: 60,
    icon: path.join(ROOT, 'renderer', 'icon.png'),
    webPreferences: { preload: path.join(ROOT, 'preload.js'), contextIsolation: true, sandbox: false, backgroundThrottling: false, offscreen: !!SHOT }, show: !SHOT
  })
  overlay.loadFile(path.join(ROOT, 'renderer', 'overlay.html'))
  const keep = () => { prefs.overlayBounds = overlay.getBounds(); savePrefs() }
  overlay.on('resize', keep); overlay.on('move', keep)
  overlay.on('closed', () => { overlay = null; if (win && !win.isDestroyed()) win.webContents.send('overlay:open', false) })
  // tell the player once the page can actually receive frames
  overlay.webContents.on('did-finish-load', () => { if (win && !win.isDestroyed()) win.webContents.send('overlay:open', true) })
}

// ---------- raw input helper ----------
let helper = null
let helperOk = false
let held = new Set() // "k160", "b0" currently down (to drop auto-repeat and keep recordings clean)

function ensureHelper () {
  const src = HELPER_SRC
  if (app.isPackaged) {
    // shipped prebuilt; if it went missing (antivirus...), build a fresh one into the data folder
    if (fs.existsSync(HELPER)) return true
    HELPER = path.join(DATA, 'keystep-input.exe')
    if (fs.existsSync(HELPER)) return true
  } else {
    const stale = !fs.existsSync(HELPER) || fs.statSync(src).mtimeMs > fs.statSync(HELPER).mtimeMs
    if (!stale) return true
  }
  const csc = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
  const r = cp.spawnSync(csc, ['/nologo', '/optimize+', '/target:winexe', '/platform:x64', '/out:' + HELPER, src], { encoding: 'utf8' })
  if (r.status !== 0) { console.error('helper build failed', r.stdout, r.stderr); return false }
  return true
}

let batch = []
let batchTimer = null
function queue (ev) {
  batch.push(ev)
  if (!batchTimer) batchTimer = setTimeout(() => { batchTimer = null; const b = batch; batch = []; send('input', b) }, 8)
}

function startHelper () {
  if (!ensureHelper()) { helperOk = false; return }
  helper = cp.spawn(HELPER, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
  let buf = ''
  helper.stdout.setEncoding('utf8')
  helper.stdout.on('data', d => {
    buf += d
    let i
    while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i)); buf = buf.slice(i + 1) }
  })
  helper.on('exit', code => {
    helperOk = false; helper = null
    send('status', status())
    if (!app.isQuitting) setTimeout(startHelper, 1500) // never leave the app deaf
  })
  helperOk = true
}

function onLine (l) {
  const p = l.split(' ')
  const type = p[0]
  const t = +p[1]
  let ev
  if (type === 'k' || type === 'b') {
    const id = type + p[2]; const down = p[3] === '1'
    if (down) { if (held.has(id)) return; held.add(id) } else { if (!held.has(id)) return; held.delete(id) }
    if (type === 'k' && +p[2] === prefs.hotkey) { if (down) toggleRecording(t); return } // the hotkey never lands in a clip
    ev = [type, t, +p[2], down ? 1 : 0]
  } else if (type === 'w') ev = ['w', t, +p[2], 0]
  else if (type === 'm') ev = ['m', t, +p[2], +p[3]]
  else return
  // clicks and alt-tabs inside Keystep itself (Record button, switching to the game) stay out of the clip
  if (rec && !(win && !win.isDestroyed() && win.isFocused())) rec.events.push(ev)
  queue(ev)
}

// ---------- recording ----------
let rec = null // { start, events }

function toggleRecording (t) { if (rec) stopRecording(t); else startRecording(t) }

function startRecording (t) {
  rec = { start: t ?? null, startedAt: Date.now(), events: [] }
  send('rec', { on: true, startedAt: rec.startedAt })
}

function stopRecording (t) {
  if (!rec) return
  const r = rec; rec = null
  const evs = r.events
  const edges = evs.filter(e => e[0] !== 'm')
  if (!edges.length) { send('rec', { on: false, saved: null, reason: 'nothing pressed' }); return }
  // trim to the action: a little lead-in before the first press, a little tail after the last release
  const first = edges[0][1]
  const last = edges[edges.length - 1][1]
  const t0 = Math.max(r.start ?? first, first - prefs.preRoll)
  const t1 = last + prefs.postRoll
  const kept = evs.filter(e => e[1] >= t0 && e[1] <= t1).map(e => [e[0], +(e[1] - t0).toFixed(2), e[2], e[3]])
  // anything still held when recording stopped gets released at the end, so the replay doesn't stick
  const down = new Map()
  for (const e of kept) if (e[0] === 'k' || e[0] === 'b') { const id = e[0] + e[2]; if (e[3]) down.set(id, e); else down.delete(id) }
  const dur = +(t1 - t0).toFixed(2)
  for (const [, e] of down) kept.push([e[0], dur, e[2], 0])
  const n = fs.readdirSync(REC_DIR).filter(f => f.endsWith('.json')).length + 1
  const id = new Date().toISOString().replace(/[:.]/g, '-')
  const clip = { v: 1, id, name: 'Recording ' + n, created: Date.now(), duration: dur, events: kept }
  fs.writeFileSync(path.join(REC_DIR, id + '.json'), JSON.stringify(clip))
  send('rec', { on: false, saved: id })
}

function listRecordings () {
  const out = []
  for (const f of fs.readdirSync(REC_DIR)) {
    if (!f.endsWith('.json')) continue
    try {
      const c = JSON.parse(fs.readFileSync(path.join(REC_DIR, f), 'utf8'))
      out.push({ id: c.id, name: c.name, created: c.created, duration: c.duration, presses: c.events.filter(e => (e[0] === 'k' || e[0] === 'b') && e[3] === 1).length + c.events.filter(e => e[0] === 'w').length })
    } catch { }
  }
  return out.sort((a, b) => b.created - a.created)
}
const recPath = id => path.join(REC_DIR, path.basename(String(id)) + '.json')

// ---------- NohBoard ----------
// NohBoard is portable, so it can be anywhere: a folder picked in Settings wins, then the usual install spots, then
// NohBoard* folders unzipped on the Desktop / Downloads / Documents, then a running NohBoard.exe. No NohBoard at all
// is fine: Keystep draws its own built-in layout.
let nbDir = null
const nbValid = d => { try { return !!d && fs.statSync(path.join(d, 'keyboards')).isDirectory() } catch { return false } }
function nbNormalize (d) {
  if (!d) return d
  if (/\.exe$/i.test(d)) d = path.dirname(d)
  if (path.basename(d).toLowerCase() === 'keyboards') d = path.dirname(d)
  return d
}
function nbCandidates () {
  const env = process.env; const home = env.USERPROFILE || ''
  const out = [
    path.join(env.LOCALAPPDATA || '', 'Programs', 'NohBoard'), path.join(env.ProgramFiles || '', 'NohBoard'),
    path.join(env['ProgramFiles(x86)'] || '', 'NohBoard'), path.join(env.APPDATA || '', 'NohBoard')
  ]
  const places = ['Desktop', 'Downloads', 'Documents', path.join('OneDrive', 'Desktop'), path.join('OneDrive', 'Documents'), ''].map(p => path.join(home, p))
  places.push(path.parse(home || 'C:\\').root)
  for (const place of places) {
    let names = []
    try { names = fs.readdirSync(place) } catch { continue }
    for (const n of names) {
      if (!/nohboard/i.test(n)) continue
      const d = path.join(place, n); out.push(d)
      // "NohBoard-v1.3.0\NohBoard-v1.3.0\" when a zip gets extracted into a folder of its own name
      try { for (const m of fs.readdirSync(d)) if (/nohboard/i.test(m)) out.push(path.join(d, m)) } catch { }
    }
  }
  return out
}
function nbFromProcess () {
  return new Promise(resolve => cp.execFile('powershell.exe', ['-NoProfile', '-Command', '(Get-Process NohBoard -ErrorAction SilentlyContinue | Select-Object -First 1).Path'],
    { windowsHide: true, timeout: 8000 }, (e, out) => resolve(e ? null : nbNormalize((out || '').trim()) || null)))
}
// sync part: picked folder or a known spot. Returns true if the folder in use changed.
function findNohBoard () {
  const before = nbDir
  nbDir = nbValid(prefs.nohboardDir) ? prefs.nohboardDir : (nbCandidates().find(nbValid) || null)
  return nbDir !== before
}
// slow part (a PowerShell call), only when nothing was found: NohBoard running from somewhere unusual
async function findNohBoardRunning () {
  if (nbDir) return false
  const d = await nbFromProcess()
  if (!nbValid(d)) return false
  nbDir = d; prefs.nohboardDir = d; savePrefs()
  return true
}
function layoutChanged () {
  loadLayout(true)
  send('layout:changed')
  if (overlay && !overlay.isDestroyed()) overlay.setBackgroundColor(layoutCache.bgColor)
  send('status', status())
}

// ---------- layouts ----------
let layoutCache = null
function nbSettings () {
  if (!nbDir) return null
  try { return JSON.parse(fs.readFileSync(path.join(nbDir, 'NohBoard.json'), 'utf8')) } catch { return null }
}
function loadLayout (force) {
  if (layoutCache && !force) return layoutCache
  const want = prefs.layout
  if (want && want.builtin) return (layoutCache = builtinLayout(want.style))
  const nb = nbSettings()
  const pick = want || (nb && nb.LoadedCategory && { category: nb.LoadedCategory, keyboard: nb.LoadedKeyboard, style: nb.LoadedStyle, globalStyle: nb.LoadedGlobalStyle })
  if (!nbDir || !pick) return (layoutCache = { ...builtinLayout(), note: nbDir ? 'NohBoard has no layout loaded, so this is the built-in one.' : '' })
  try {
    const catDir = path.join(nbDir, 'keyboards', pick.category)
    const kbDir = path.join(catDir, pick.keyboard)
    const kb = JSON.parse(fs.readFileSync(path.join(kbDir, 'keyboard.json'), 'utf8'))
    const stylePath = pick.globalStyle ? path.join(nbDir, 'keyboards', 'global', pick.style + '.style') : path.join(kbDir, pick.style + '.style')
    const style = fs.existsSync(stylePath) ? JSON.parse(fs.readFileSync(stylePath, 'utf8')) : null
    // every image the style mentions, as data URLs (NohBoard keeps them in <category>\images)
    const images = {}
    const want = new Set()
    const walk = o => { if (!o || typeof o !== 'object') return; for (const [k, v] of Object.entries(o)) { if (/ImageFileName$/.test(k) && v) want.add(v); else walk(v) } }
    walk(style)
    for (const f of want) {
      const p = [path.join(catDir, 'images', f), path.join(kbDir, f), path.join(kbDir, 'images', f)].find(x => fs.existsSync(x))
      if (p) images[f] = 'data:image/' + (path.extname(p).slice(1).toLowerCase() === 'jpg' ? 'jpeg' : path.extname(p).slice(1).toLowerCase()) + ';base64,' + fs.readFileSync(p).toString('base64')
    }
    const bg = style && style.BackgroundColor
    const bgColor = bg ? `rgb(${bg.Red}, ${bg.Green}, ${bg.Blue})` : '#00ff00'
    layoutCache = { ok: true, pick, width: kb.Width, height: kb.Height, elements: kb.Elements, style, images, bgColor, mouseSensitivity: nb ? nb.MouseSensitivity : 50, scrollHold: nb ? nb.ScrollHold : 50 }
  } catch (e) {
    // never leave the stage empty: show the built-in layout and say why
    layoutCache = { ...builtinLayout(), note: `Couldn't read the NohBoard layout ${pick.category} / ${pick.keyboard} (${e.code || e.message}), so this is the built-in one.` }
  }
  return layoutCache
}
function listLayouts () {
  const out = [{ builtin: true, category: 'Keystep', keyboard: 'Built-in', styles: STYLE_NAMES }]
  if (!nbDir) return out
  try {
    for (const cat of fs.readdirSync(path.join(nbDir, 'keyboards'))) {
      const cd = path.join(nbDir, 'keyboards', cat)
      if (!fs.statSync(cd).isDirectory() || cat === 'global') continue
      for (const kb of fs.readdirSync(cd)) {
        const kd = path.join(cd, kb)
        if (!fs.existsSync(path.join(kd, 'keyboard.json'))) continue
        const styles = fs.readdirSync(kd).filter(f => f.endsWith('.style')).map(f => f.slice(0, -6))
        out.push({ category: cat, keyboard: kb, styles })
      }
    }
  } catch { }
  return out
}

function status () {
  return { helperOk, recording: !!rec, recStartedAt: rec ? rec.startedAt : null, hotkey: prefs.hotkey, overlayOpen: !!(overlay && !overlay.isDestroyed()), nohboard: nbDir }
}

// ---------- IPC ----------
ipcMain.handle('win:ctl', (e, op) => {
  const w = BrowserWindow.fromWebContents(e.sender)
  if (!w) return false
  if (op === 'min') w.minimize()
  else if (op === 'max') { if (w.isMaximized()) w.unmaximize(); else w.maximize() }
  else if (op === 'close') w.close()
  return w.isMaximized()
})
ipcMain.handle('status', () => status())
ipcMain.handle('prefs:get', () => prefs)
ipcMain.handle('prefs:set', (e, patch) => {
  const before = JSON.stringify(prefs.layout)
  Object.assign(prefs, patch); savePrefs()
  if ('overlayOnTop' in patch && overlay && !overlay.isDestroyed()) overlay.setAlwaysOnTop(!!prefs.overlayOnTop)
  if ('layout' in patch && JSON.stringify(prefs.layout) !== before) layoutChanged()
  else send('status', status())
  return prefs
})
ipcMain.handle('layout:get', () => loadLayout())
ipcMain.handle('layout:list', () => ({ list: listLayouts(), current: loadLayout().pick || null, follow: !prefs.layout, note: loadLayout().note || '', nohboard: nbDir, picked: !!prefs.nohboardDir }))
ipcMain.handle('layout:reload', () => { findNohBoard(); layoutChanged(); return layoutCache })
// pick NohBoard's folder by hand (it's portable, so it can live anywhere)
ipcMain.handle('nohboard:pick', async e => {
  const w = BrowserWindow.fromWebContents(e.sender)
  const r = await dialog.showOpenDialog(w, { title: 'Find your NohBoard folder (the one with NohBoard.exe in it)', defaultPath: nbDir || app.getPath('downloads'), properties: ['openDirectory'] })
  if (r.canceled || !r.filePaths[0]) return { canceled: true }
  const d = nbNormalize(r.filePaths[0])
  if (!nbValid(d)) return { error: 'That folder has no "keyboards" folder in it. Pick the folder NohBoard.exe is in.' }
  prefs.nohboardDir = d; savePrefs()
  if (prefs.layout && !prefs.layout.builtin) prefs.layout = null // a layout from the old folder may not exist here
  findNohBoard(); layoutChanged()
  return { dir: nbDir }
})
// forget the picked folder and look again (known spots, then a running NohBoard)
ipcMain.handle('nohboard:detect', async () => {
  prefs.nohboardDir = null; savePrefs()
  findNohBoard(); await findNohBoardRunning()
  layoutChanged()
  return { dir: nbDir }
})
ipcMain.handle('app:info', () => ({ version: app.getVersion(), data: DATA }))
ipcMain.handle('rec:toggle', () => { toggleRecording(null); return status() })
ipcMain.handle('rec:list', () => listRecordings())
ipcMain.handle('rec:get', (e, id) => { try { return JSON.parse(fs.readFileSync(recPath(id), 'utf8')) } catch { return null } })
ipcMain.handle('rec:rename', (e, id, name) => {
  const c = JSON.parse(fs.readFileSync(recPath(id), 'utf8'))
  c.name = String(name).slice(0, 80) || c.name
  fs.writeFileSync(recPath(id), JSON.stringify(c))
  return true
})
ipcMain.handle('rec:delete', (e, id) => { fs.renameSync(recPath(id), path.join(TRASH_DIR, path.basename(recPath(id)))); return true })
ipcMain.handle('rec:restore', (e, id) => { fs.renameSync(path.join(TRASH_DIR, path.basename(recPath(id))), recPath(id)); return true })
ipcMain.handle('rec:folder', () => shell.openPath(REC_DIR))
ipcMain.handle('overlay:toggle', () => { if (overlay && !overlay.isDestroyed()) overlay.close(); else openOverlay(); return true })
ipcMain.handle('overlay:fit', () => {
  if (!overlay || overlay.isDestroyed()) return
  const l = loadLayout(); const s = prefs.overlayScale || 1
  if (l.ok) overlay.setContentSize(Math.round(l.width * s), Math.round(l.height * s))
})
// the player in the app window drives the overlay while a replay is engaged
ipcMain.on('overlay:frame', (e, f) => { if (overlay && !overlay.isDestroyed()) overlay.webContents.send('overlay:frame', f) })

ipcMain.handle('export:video', async (e, opts) => {
  try {
    const r = await exportVideo(opts, p => { if (!e.sender.isDestroyed()) e.sender.send('export:progress', p) })
    shell.showItemInFolder(r.out)
    return r
  } catch (err) { return { error: err.message } }
})

// ---------- export video ----------
// Renders the clip on the NohBoard layout frame by frame in an offscreen window and pipes PNGs into FFmpeg.
// opts: { id, from, to (ms, clip time), speed (0.5 = half speed), fps, scale, bg: 'dark'|'green', out }
async function exportVideo (opts, onProgress = () => { }) {
  const clip = JSON.parse(fs.readFileSync(recPath(opts.id), 'utf8'))
  const from = Math.max(0, +opts.from || 0)
  const to = Math.min(clip.duration, opts.to == null ? clip.duration : +opts.to)
  if (!(to > from)) throw new Error('nothing to export in that range')
  const speed = +opts.speed || 1; const fps = +opts.fps || 60; const scale = +opts.scale || 2
  const lay = loadLayout()
  if (!lay.ok) throw new Error(lay.reason)
  const probe = cp.spawnSync(FFMPEG, ['-version'], { windowsHide: true })
  if (probe.error) throw new Error('FFmpeg is needed to export video and was not found. Install it (winget install ffmpeg) and try again.')
  const W = Math.round(lay.width * scale / 2) * 2; const H = Math.round(lay.height * scale / 2) * 2
  const bg = opts.bg === 'green' ? 'green' : 'dark'
  let videos; try { videos = app.getPath('videos') } catch { videos = path.join(DATA, 'videos') } // no Videos folder on some PCs
  const dir = path.join(videos, 'Keystep')
  if (!opts.out) fs.mkdirSync(dir, { recursive: true })
  const safe = clip.name.replace(/[^\w .-]+/g, '').trim() || 'clip'
  const out = opts.out || path.join(dir, `${safe} ${(from / 1000).toFixed(3)}s-${(to / 1000).toFixed(3)}s ${speed}x${bg === 'green' ? ' green' : ''}.mp4`)
  const w = new BrowserWindow({
    show: false, width: W, height: H, useContentSize: true, frame: false,
    webPreferences: { preload: path.join(ROOT, 'preload.js'), contextIsolation: true, sandbox: false, offscreen: true, backgroundThrottling: false }
  })
  try {
    w.webContents.setFrameRate(60)
    await w.loadFile(path.join(ROOT, 'renderer', 'export.html'), { query: { id: clip.id, bg, scale: String(scale) } })
    await w.webContents.executeJavaScript('window.__ready')
    const n = Math.max(1, Math.round((to - from) / speed / 1000 * fps))
    const ff = cp.spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-',
      '-vf', `scale=${W}:${H}:flags=lanczos,format=yuv420p`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-movflags', '+faststart', out],
    { stdio: ['pipe', 'ignore', 'pipe'] })
    let err = ''
    ff.stderr.on('data', d => { err += d })
    const done = new Promise((resolve, reject) => { ff.on('error', reject); ff.on('exit', c => c === 0 ? resolve() : reject(new Error('ffmpeg failed: ' + err.trim()))) })
    for (let i = 0; i <= n; i++) {
      const t = Math.min(to, from + i / fps * speed * 1000)
      await w.webContents.executeJavaScript(`__render(${t})`)
      const png = (await w.webContents.capturePage()).toPNG()
      if (!ff.stdin.write(png)) await new Promise(resolve => ff.stdin.once('drain', resolve))
      onProgress((i + 1) / (n + 1))
    }
    ff.stdin.end()
    await done
    return { out, frames: n + 1, seconds: +((n + 1) / fps).toFixed(2), width: W, height: H }
  } finally { if (!w.isDestroyed()) w.destroy() }
}

// ---------- test mode ----------
async function runShots () {
  const wait = ms => new Promise(r => setTimeout(r, ms))
  if (SHOT.size) win.setContentSize(SHOT.size[0], SHOT.size[1])
  await wait(SHOT.settle || 1500)
  for (const s of SHOT.steps) {
    if (s.overlay && !(overlay && !overlay.isDestroyed())) { openOverlay(); await wait(1200) }
    if (s.js) { try { await win.webContents.executeJavaScript(s.js) } catch (e) { console.error('step js failed', s.name, e.message) } }
    await wait(s.wait || 400)
    if (s.name) {
      const target = s.overlay ? overlay : win
      const img = await target.webContents.capturePage()
      fs.writeFileSync(path.join(SHOT.out, s.name + '.png'), img.toPNG())
      console.log('shot', s.name, img.getSize().width + 'x' + img.getSize().height)
    }
  }
  const errs = await win.webContents.executeJavaScript('window.__errs || []')
  if (errs.length) console.log('renderer errors:', JSON.stringify(errs))
  app.exit(0)
}

// ---------- lifecycle ----------
// KS_EXPORT=<json file>: render one video and quit (no windows, no input reader)
const EXPORT = process.env.KS_EXPORT ? JSON.parse(fs.readFileSync(process.env.KS_EXPORT, 'utf8')) : null
if (SHOT) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
// one Keystep at a time (two would both read input and fight over the record hotkey)
if (!EXPORT && !SHOT && !app.requestSingleInstanceLock()) app.exit(0)
app.on('second-instance', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus() } })
findNohBoard()
app.whenReady().then(async () => {
  if (EXPORT) {
    try {
      const r = await exportVideo(EXPORT, p => process.stdout.write('\r' + Math.round(p * 100) + '%   '))
      console.log('\n' + JSON.stringify(r))
      app.exit(0)
    } catch (e) { console.error('\nexport failed:', e.message); app.exit(1) }
    return
  }
  createWindow()
  startHelper()
  if (prefs.overlayWasOpen && !SHOT) openOverlay()
  if (!SHOT && await findNohBoardRunning()) layoutChanged()
})
app.on('before-quit', () => {
  app.isQuitting = true
  try { fs.writeFileSync(PREFS, JSON.stringify(prefs, null, 2)) } catch { }
  if (helper) { try { helper.stdin.end() } catch { } try { helper.kill() } catch { } }
})
app.on('window-all-closed', () => app.quit())
