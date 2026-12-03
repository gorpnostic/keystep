// The replay model (a recorded clip turned into per-input press intervals + a mouse-movement track) and the live
// input state. Times are milliseconds. Event tuples from main: ['k', t, vk, down] ['b', t, btn, down]
// ['w', t, +1|-1, 0] ['m', t, dx, dy].
(function () {
  'use strict'
  const MOUSE_WIN = 33 // NohBoard's update interval: the speed circle shows movement over this window

  const VK = {
    8: 'Backspace', 9: 'Tab', 13: 'Enter', 19: 'Pause', 20: 'Caps Lock', 27: 'Esc', 32: 'Space', 33: 'Page Up', 34: 'Page Down',
    35: 'End', 36: 'Home', 37: 'Left', 38: 'Up', 39: 'Right', 40: 'Down', 44: 'Print Screen', 45: 'Insert', 46: 'Delete',
    91: 'Win', 92: 'Right Win', 93: 'Menu', 106: 'Num *', 107: 'Num +', 108: 'Num Enter', 109: 'Num -', 110: 'Num .', 111: 'Num /',
    144: 'Num Lock', 145: 'Scroll Lock', 160: 'Shift', 161: 'Right Shift', 162: 'Ctrl', 163: 'Right Ctrl', 164: 'Alt', 165: 'Right Alt',
    186: ';', 187: '=', 188: ',', 189: '-', 190: '.', 191: '/', 192: '`', 219: '[', 220: '\\', 221: ']', 222: "'", 226: '\\'
  }
  for (let i = 48; i <= 57; i++) VK[i] = String.fromCharCode(i)
  for (let i = 65; i <= 90; i++) VK[i] = String.fromCharCode(i)
  for (let i = 96; i <= 105; i++) VK[i] = 'Num ' + (i - 96)
  for (let i = 112; i <= 135; i++) VK[i] = 'F' + (i - 111)
  const BTN = ['Left click', 'Right click', 'Middle click', 'Mouse 4', 'Mouse 5']
  const SHORT_BTN = ['M1', 'M2', 'M3', 'M4', 'M5']

  function label (id, short) {
    const kind = id[0]; const n = +id.slice(1)
    if (kind === 'k') return VK[n] || ('Key ' + n)
    if (kind === 'b') return (short ? SHORT_BTN : BTN)[n] || ('Mouse ' + (n + 1))
    if (kind === 'w') return n > 0 ? 'Scroll up' : 'Scroll down'
    return id
  }
  // keyboard order for the timeline: modifiers, then letters/digits, then mouse
  function rank (id) {
    const kind = id[0]; const n = +id.slice(1)
    if (kind === 'b') return 3000 + n
    if (kind === 'w') return 3100 + (n > 0 ? 0 : 1)
    if (n >= 160 && n <= 165) return 100 + n
    return 1000 + n
  }

  function Clip (raw, opts = {}) {
    const hold = opts.scrollHold ?? 50
    const events = raw.events.slice().sort((a, b) => a[1] - b[1])
    const duration = raw.duration || (events.length ? events[events.length - 1][1] : 0)
    const lanes = new Map()
    const lane = id => { if (!lanes.has(id)) lanes.set(id, { id, label: label(id), short: label(id, true), intervals: [] }); return lanes.get(id) }
    const open = new Map()
    const edges = []
    const presses = [] // [t, id] for every press, in order
    const mt = []; const mx = []; const my = []
    for (const e of events) {
      const [type, t] = e
      if (type === 'k' || type === 'b') {
        const id = type + e[2]
        if (e[3]) { if (!open.has(id)) { open.set(id, t); edges.push(t); presses.push([t, id]) } } else if (open.has(id)) { lane(id).intervals.push([open.get(id), t]); open.delete(id); edges.push(t) }
      } else if (type === 'w') {
        const id = 'w' + (e[2] > 0 ? 1 : -1)
        lane(id).intervals.push([t, t + hold]); edges.push(t); presses.push([t, id])
      } else if (type === 'm') { mt.push(t); mx.push(e[2]); my.push(e[3]) }
    }
    for (const [id, t] of open) lane(id).intervals.push([t, duration])
    // prefix sums so "how far did the mouse move in [a, b]" is two binary searches
    const cx = new Float64Array(mt.length + 1); const cy = new Float64Array(mt.length + 1)
    for (let i = 0; i < mt.length; i++) { cx[i + 1] = cx[i] + mx[i]; cy[i + 1] = cy[i] + my[i] }
    const tArr = Float64Array.from(mt)
    const lower = t => { let lo = 0; let hi = tArr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (tArr[m] <= t) lo = m + 1; else hi = m } return lo }
    const laneList = [...lanes.values()].sort((a, b) => rank(a.id) - rank(b.id))
    const uniqEdges = [...new Set(edges.map(t => +t.toFixed(2)))].sort((a, b) => a - b)

    return {
      id: raw.id, name: raw.name, duration, lanes: laneList, edges: uniqEdges, presses, hasMouse: mt.length > 0,
      heldAt (t) {
        const s = new Set()
        for (const l of laneList) for (const [a, b] of l.intervals) if (t >= a && t < b) { s.add(l.id); break }
        return s
      },
      mouseAt (t) { const i = lower(t); const j = lower(t - MOUSE_WIN); return { x: cx[i] - cx[j], y: cy[i] - cy[j] } },
      // the press just before t and the one before that: "Space, 85 ms after W"
      lastPressAt (t) {
        let i = -1
        for (let k = 0; k < presses.length; k++) if (presses[k][0] <= t) i = k; else break
        if (i < 0) return null
        return { t: presses[i][0], id: presses[i][1], gap: i > 0 ? presses[i][0] - presses[i - 1][0] : null, prevId: i > 0 ? presses[i - 1][1] : null, index: i, total: presses.length }
      },
      speedSeries (n) { // mouse speed sampled n times across the clip, for the timeline
        const out = new Float32Array(n)
        for (let i = 0; i < n; i++) { const m = this.mouseAt((i + 1) / n * duration); out[i] = Math.hypot(m.x, m.y) }
        return out
      }
    }
  }

  // live input: what is held right now and how the mouse moved over the last 33 ms
  function Live (opts = {}) {
    const held = new Set()
    const wheel = new Map() // id -> release time (performance.now)
    const moves = [] // [now, dx, dy]
    const hold = () => opts.scrollHold ?? 50
    return {
      push (batch) {
        const now = performance.now()
        for (const e of batch) {
          if (e[0] === 'k' || e[0] === 'b') {
            const id = e[0] + e[2]
            if (e[3]) held.add(id); else held.delete(id)
          } else if (e[0] === 'w') {
            wheel.set('w' + (e[2] > 0 ? 1 : -1), now + hold())
          } else if (e[0] === 'm') {
            moves.push([now, e[2], e[3]])
          }
        }
      },
      state () {
        const now = performance.now()
        const s = new Set(held)
        for (const [id, until] of wheel) { if (until > now) s.add(id); else wheel.delete(id) }
        while (moves.length && moves[0][0] < now - MOUSE_WIN) moves.shift()
        let x = 0; let y = 0
        for (const m of moves) { x += m[1]; y += m[2] }
        return { held: s, mouse: { x, y } }
      },
      clear () { held.clear(); wheel.clear(); moves.length = 0 }
    }
  }

  window.KS = { Clip, Live, label, rank, VK }
})()
