// Decode a Keystep recording into a movement-key sequence (WASD held-sets) with jump/crouch/scroll markers.
// usage: node tools/decode-pattern.js <recording.json> [...]
const fs = require('fs')
const MOVE = { 87: 'w', 65: 'a', 83: 's', 68: 'd' }
const TAG = { 32: 'JUMP', 162: 'CROUCH', 17: 'CROUCH', 160: 'SHIFT', 16: 'SHIFT', 81: 'Q', 69: 'E', 67: 'C', 82: 'R', 70: 'F' }
const BURST_GAP = 80 // ms between wheel ticks that still counts as one burst

for (const file of process.argv.slice(2)) {
  const r = JSON.parse(fs.readFileSync(file, 'utf8'))
  const ev = r.events.slice().sort((a, b) => a[1] - b[1])

  // 1) movement tokens: every change of the held WASD set (press order)
  const held = []
  const tokens = [] // {t, set, marks:[], dx}
  let cur = { t: 0, set: '', marks: [], dx: 0 }
  tokens.push(cur)
  let burst = null
  const flushBurst = () => {
    if (!burst) return
    const dir = burst.up && burst.down ? 'scroll ↕' : burst.up ? 'scroll ↑' : 'scroll ↓'
    burst.tok.marks.push(`${dir}×${burst.up + burst.down}`)
    burst.tok.bursts = (burst.tok.bursts || []).concat({ t: burst.t0, end: burst.t1, up: burst.up, down: burst.down })
    burst = null
  }
  for (const [type, t, a, b] of ev) {
    if (type === 'w') {
      if (burst && t - burst.t1 > BURST_GAP) flushBurst()
      if (!burst) burst = { t0: t, t1: t, up: 0, down: 0, tok: cur }
      burst.t1 = t; if (a > 0) burst.up++; else burst.down++
      continue
    }
    if (type === 'm') { cur.dx += a; continue }
    if (type === 'b') { if (b) cur.marks.push(['LMB', 'RMB', 'MMB', 'M4', 'M5'][a]); continue }
    if (type !== 'k') continue
    if (MOVE[a]) {
      const k = MOVE[a]; const i = held.indexOf(k)
      if (b && i < 0) held.push(k); else if (!b && i >= 0) held.splice(i, 1); else continue
      flushBurst()
      cur = { t, set: held.join(''), marks: [], dx: 0 }
      tokens.push(cur)
    } else if (b && TAG[a]) cur.marks.push(TAG[a])
  }
  flushBurst()
  // drop the empty lead-in token if nothing happened in it
  if (tokens[0].set === '' && !tokens[0].marks.length && tokens.length > 1) tokens.shift()

  const look = dx => Math.abs(dx) < 40 ? '' : (dx > 0 ? `→${dx}` : `←${-dx}`)
  const name = s => s || '·'

  console.log(`\n### ${r.name}  (${(r.duration / 1000).toFixed(2)} s, ${r.id})`)
  console.log('\nSEQ: ' + tokens.map(k => name(k.set) + (k.marks.length ? ` [${k.marks.join(', ')}]` : '')).join(', '))
  console.log('\n| # | t (ms) | held | for | events | mouse |')
  console.log('|--:|--:|:--|--:|:--|:--|')
  tokens.forEach((k, i) => {
    const next = tokens[i + 1] ? tokens[i + 1].t : r.duration
    console.log(`| ${i + 1} | ${Math.round(k.t)} | **${name(k.set)}** | ${Math.round(next - k.t)} | ${k.marks.join(', ')} | ${look(k.dx)} |`)
  })
  // scroll stats
  const all = tokens.flatMap(k => k.bursts || [])
  if (all.length) {
    const ticks = all.reduce((s, x) => s + x.up + x.down, 0)
    const span = all.reduce((s, x) => s + (x.end - x.t), 0)
    console.log(`\nscroll: ${all.length} bursts, ${ticks} ticks, ~${(ticks / (span / 1000)).toFixed(0)} ticks/s inside bursts`)
  }
}
