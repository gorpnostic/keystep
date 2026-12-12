// Movement shorthand for a clip: the WASD keys held at each moment, in press order ("a, aw, awd, wd, d, ds"),
// with other presses tagged on ("d [Space]") and the repeating loop pulled out if there is one.
// Works in the browser (window.KSPattern) and in Node (require) so tools can share it.
(function (root) {
  'use strict'
  const MOVE = { 87: 'w', 65: 'a', 83: 's', 68: 'd' }
  const BURST_GAP = 80 // ms between wheel ticks that still count as one scroll burst
  const CROSS = 45 // a held-set shorter than this is a crossover between two real steps ("wa" between "dwa" and "a")
  const OPPOSITE = /(?=.*a)(?=.*d)|(?=.*w)(?=.*s)/ // "awd", "ad": both sides held at once, always a crossover
  const BTN = ['M1', 'M2', 'M3', 'M4', 'M5']
  const VK = { 32: 'Space', 160: 'Shift', 161: 'RShift', 162: 'Ctrl', 163: 'RCtrl', 164: 'Alt', 9: 'Tab', 20: 'Caps' }
  const defLabel = vk => VK[vk] || (vk >= 48 && vk <= 90 ? String.fromCharCode(vk) : 'Key ' + vk)

  // -> [{ t, end, set: 'aw', tags: ['Space', 'scroll ↓3'] }]
  function steps (raw, label = defLabel) {
    const ev = raw.events.slice().sort((a, b) => a[1] - b[1])
    const held = []
    const out = []
    let cur = { t: 0, set: '', tags: [] }
    out.push(cur)
    let burst = null
    const flush = () => {
      if (!burst) return
      const arrow = burst.up && burst.down ? '↕' : burst.up ? '↑' : '↓'
      burst.step.tags.push('scroll ' + arrow + (burst.up + burst.down))
      burst = null
    }
    for (const [type, t, a, b] of ev) {
      if (type === 'w') {
        if (burst && t - burst.last > BURST_GAP) flush()
        if (!burst) burst = { last: t, up: 0, down: 0, step: cur }
        burst.last = t; if (a > 0) burst.up++; else burst.down++
      } else if (type === 'b') {
        if (b) cur.tags.push(BTN[a] || 'M' + (a + 1))
      } else if (type === 'k') {
        const m = MOVE[a]
        if (!m) { if (b) cur.tags.push(label(a)); continue }
        const i = held.indexOf(m)
        if (b && i < 0) held.push(m); else if (!b && i >= 0) held.splice(i, 1); else continue
        flush()
        cur = { t, set: held.join(''), tags: [] }
        out.push(cur)
      }
    }
    flush()
    for (let i = 0; i < out.length; i++) out[i].end = i + 1 < out.length ? out[i + 1].t : raw.duration
    // nothing held and nothing pressed before the first move: drop it
    if (out.length > 1 && !out[0].set && !out[0].tags.length) out.shift()
    // a trailing "nothing held" with no tags adds nothing either
    if (out.length > 1 && !out[out.length - 1].set && !out[out.length - 1].tags.length) out.pop()
    return out
  }

  const name = s => s.set || '·'
  const fmt = s => name(s) + (s.tags.length ? ' [' + mergeScroll(s.tags).join(', ') + ']' : '')
  // "scroll ↓3, scroll ↑2" in one step reads better as "scroll ↕5"
  function mergeScroll (tags) {
    const sc = tags.filter(x => x.startsWith('scroll '))
    if (sc.length < 2) return tags
    const n = sc.reduce((s, x) => s + +x.replace(/\D/g, ''), 0)
    const arrows = new Set(sc.map(x => x[7]))
    const a = arrows.size > 1 || arrows.has('↕') ? '↕' : [...arrows][0]
    return tags.filter(x => !x.startsWith('scroll ')).concat('scroll ' + a + n)
  }

  // the repeating part, found on the cleaned sequence (crossovers dropped, repeats of the same set merged)
  function findLoop (st) {
    const clean = []
    for (const s of st) {
      if (s.end - s.t < CROSS || OPPOSITE.test(s.set)) continue
      if (clean.length && clean[clean.length - 1].set === s.set) continue
      clean.push(s)
    }
    const names = clean.map(s => s.set)
    let best = null
    for (let p = 2; p <= 16; p++) {
      let run = 0
      for (let i = 0; i + p < names.length; i++) {
        run = names[i] === names[i + p] ? run + 1 : 0
        const reps = (run + p) / p
        if (reps >= 3 && (!best || reps > best.reps + 0.01 || (Math.abs(reps - best.reps) < 0.01 && p < best.p))) {
          best = { p, reps, start: i - run + 1 }
        }
      }
    }
    if (!best) return null
    const cyc = clean.slice(best.start, best.start + best.p)
    const full = Math.floor(best.reps)
    // median rep length, so a long opening slide that happens to fit the shape doesn't skew it
    const lens = []
    for (let k = 0; k < full; k++) {
      const a = clean[best.start + k * best.p]; const b = clean[best.start + (k + 1) * best.p]
      lens.push((b ? b.t : clean[best.start + (k + 1) * best.p - 1].end) - a.t)
    }
    lens.sort((x, y) => x - y)
    return { steps: cyc.map(s => s.set || '·'), reps: full, ms: Math.round(lens[lens.length >> 1]) }
  }

  function describe (raw, label) {
    const st = steps(raw, label)
    const lines = [`${raw.name} (${(raw.duration / 1000).toFixed(2)} s)`]
    if (!st.some(s => s.set)) { lines.push('No W/A/S/D in this clip.'); return lines.join('\n') }
    const loop = findLoop(st)
    if (loop) lines.push(`Loop x${loop.reps}, ~${loop.ms} ms each: ${loop.steps.join(', ')}`)
    lines.push('', st.map(fmt).join(', '))
    return lines.join('\n')
  }

  const api = { steps, findLoop, describe }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.KSPattern = api
})(this)
