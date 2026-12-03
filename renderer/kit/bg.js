// Animated theme backdrops, copied from apps\audio-player\renderer\bg.js (Stars, Matrix, Aurora,
// Fireplace, Ocean) and trimmed to what Kainz Code uses. Drawn behind everything on two canvases:
//   #bg-canvas: full resolution, for crisp things (stars, glyphs, embers, bubbles)
//   #bg-field:  low resolution, scaled up by the GPU, for soft fields (aurora, caustics)
// The panels over them are translucent tints with no backdrop blur, so a canvas changing every
// frame never forces a blur to be recomputed. Drawing stops while the window is hidden.
// window.Backdrop is the API settings.js uses.
(() => {
  const cv = document.getElementById('bg-canvas')
  const cx = cv.getContext('2d') // transparent: each theme's sky is CSS behind the canvases
  const fcv = document.getElementById('bg-field')
  const fx = fcv.getContext('2d')
  let mode = null
  let M = null // the active mode's definition
  let animate = true
  let raf = 0
  let last = 0
  let W = 0, H = 0, dpr = 1
  let FW = 0, FH = 0 // field size in buffer pixels
  let fieldImg = null

  const rand = (a, b) => a + Math.random() * (b - a)

  // ---------- stars ----------
  let stars = []
  let meteor = null
  let nextMeteor = 0

  // Kainz (2026-10-31): "the themes are kind of boring". Stars got a sky behind the dots: soft nebula clouds and a
  // milky-way band, painted once at low resolution (the GPU scales it up soft) and drifted slowly each frame.
  let nebula = null
  function paintNebula () {
    const nw = Math.ceil(FW * 1.25), nh = Math.ceil(FH * 1.25)
    nebula = document.createElement('canvas')
    nebula.width = nw; nebula.height = nh
    const g = nebula.getContext('2d')
    g.globalCompositeOperation = 'lighter'
    const cloud = (x, y, r, col, a) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(1, `rgba(${col},0)`); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2) }
    // the milky way: a diagonal band of many faint clouds
    for (let i = 0; i < 70; i++) {
      const u = Math.random()
      const x = nw * (-0.05 + u * 1.1) + rand(-0.06, 0.06) * nw
      const y = nh * (0.85 - u * 0.75) + rand(-0.08, 0.08) * nh
      cloud(x, y, rand(0.06, 0.15) * nw, i % 3 ? '120,110,220' : '200,120,210', rand(0.03, 0.07)) // no dust specks: they read as grain
    }
    // a few bigger coloured clouds
    cloud(nw * 0.78, nh * 0.16, nw * 0.32, '110,70,220', 0.22)
    cloud(nw * 0.18, nh * 0.86, nw * 0.3, '40,130,210', 0.16)
    cloud(nw * 0.55, nh * 0.45, nw * 0.22, '210,80,170', 0.08)
  }

  function initStars () {
    paintNebula()
    const n = Math.round((W * H) / 1700)
    stars = Array.from({ length: n }, () => {
      const z = Math.random() ** 1.6 // most stars are far (small, slow, dim)
      const tint = Math.random()
      return {
        x: Math.random() * W, y: Math.random() * H, z,
        r: 0.35 + z * 1.5,
        tw: 0.4 + Math.random() * 2.2,
        ph: Math.random() * Math.PI * 2,
        color: tint < 0.1 ? '190,210,255' : tint < 0.16 ? '255,222,190' : '255,255,255'
      }
    })
  }

  function drawStars (t, dt) {
    // the nebula drifts with the far stars, slowly enough to feel still
    fx.clearRect(0, 0, FW, FH)
    const ox = -((t * 0.0006) % (FW * 0.25)), oy = Math.sin(t * 0.00005) * FH * 0.04 - FH * 0.08
    fx.drawImage(nebula, ox, oy)
    cx.clearRect(0, 0, W, H)
    const step = dt * 0.0065
    for (const s of stars) {
      // drift left and slightly down; nearer stars move faster (parallax)
      s.x -= step * (0.12 + s.z * 1.1)
      s.y += step * 0.22 * (0.12 + s.z * 1.1)
      if (s.x < -4) s.x += W + 8
      if (s.y > H + 4) s.y -= H + 8
      const twinkle = 0.55 + 0.45 * Math.sin(t * 0.001 * s.tw + s.ph)
      const a = (0.25 + s.z * 0.75) * twinkle
      if (s.r > 1.2) {
        cx.fillStyle = `rgba(${s.color},${a * 0.12})`
        cx.beginPath(); cx.arc(s.x, s.y, s.r * 3.2, 0, 6.283); cx.fill()
      }
      cx.fillStyle = `rgba(${s.color},${a})`
      if (s.r < 0.9) cx.fillRect(s.x, s.y, s.r * 1.6, s.r * 1.6)
      else { cx.beginPath(); cx.arc(s.x, s.y, s.r, 0, 6.283); cx.fill() }
      // the brightest few get a four-point glint
      if (s.r > 1.65) {
        const L = s.r * 5 * twinkle
        cx.fillStyle = `rgba(${s.color},${a * 0.5})`
        cx.fillRect(s.x - L, s.y - 0.4, L * 2, 0.8)
        cx.fillRect(s.x - 0.4, s.y - L, 0.8, L * 2)
      }
    }
    // a shooting star every 6-16 s, top half, falling right-to-left
    if (!meteor && t > nextMeteor && dt > 0) {
      meteor = { x: W * (0.35 + Math.random() * 0.6), y: H * Math.random() * 0.35, vx: -0.9 - Math.random() * 0.5, vy: 0.35 + Math.random() * 0.25, life: 0, max: 700 + Math.random() * 500 }
      nextMeteor = t + 6000 + Math.random() * 10000
    }
    if (meteor) {
      meteor.life += dt
      meteor.x += meteor.vx * dt
      meteor.y += meteor.vy * dt
      const p = meteor.life / meteor.max
      const fade = p < 0.2 ? p / 0.2 : 1 - (p - 0.2) / 0.8
      const tx = meteor.x - meteor.vx * 140, ty = meteor.y - meteor.vy * 140
      const g = cx.createLinearGradient(meteor.x, meteor.y, tx, ty)
      g.addColorStop(0, `rgba(255,255,255,${0.9 * fade})`)
      g.addColorStop(1, 'rgba(255,255,255,0)')
      cx.strokeStyle = g
      cx.lineWidth = 1.6
      cx.lineCap = 'round'
      cx.beginPath(); cx.moveTo(meteor.x, meteor.y); cx.lineTo(tx, ty); cx.stroke()
      if (p >= 1) meteor = null
    }
  }

  // ---------- matrix ----------
  const FS = 16
  const GLYPHS = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ012345789Z:.=*+-<>¦'
  let drops = []
  const glyph = () => GLYPHS[(Math.random() * GLYPHS.length) | 0]

  function initMatrix () {
    const cols = Math.ceil(W / FS)
    drops = Array.from({ length: cols }, () => ({
      row: -Math.floor(Math.random() * (H / FS) * 1.4),
      speed: 0.3 + Math.random() * 0.7, // rows per frame
      acc: 0,
      prev: ''
    }))
    cx.fillStyle = '#000'
    cx.fillRect(0, 0, W, H)
  }

  function drawMatrix () {
    cx.fillStyle = 'rgba(0, 0, 0, 0.09)'
    cx.fillRect(0, 0, W, H)
    cx.font = `${FS}px "MS Gothic", "Cascadia Mono", monospace`
    cx.textBaseline = 'top'
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i]
      d.acc += d.speed
      while (d.acc >= 1) {
        d.acc -= 1
        d.row++
        const x = i * FS, y = d.row * FS
        if (y >= 0) {
          // last frame's bright head becomes trail-green; the new head is near-white
          if (d.prev) { cx.fillStyle = '#00d23a'; cx.fillText(d.prev, x, y - FS) }
          d.prev = glyph()
          cx.fillStyle = '#d6ffe0'
          cx.fillText(d.prev, x, y)
        }
        if (y > H && Math.random() > 0.96) { d.row = -Math.floor(Math.random() * 12); d.prev = '' }
      }
      // a glyph mid-trail occasionally flips, so the columns shimmer
      if (Math.random() < 0.02 && d.row > 3) {
        const r = d.row - 2 - ((Math.random() * 10) | 0)
        if (r >= 0) {
          cx.fillStyle = '#000'; cx.fillRect(i * FS, r * FS, FS, FS)
          cx.fillStyle = '#00a82e'; cx.fillText(glyph(), i * FS, r * FS)
        }
      }
    }
  }

  // ---------- aurora ----------
  // Curtains = many thin vertical strips along a wavy line, each a gradient that's brightest at
  // its bottom edge (like the real thing), blended additively on the low-res field.
  let ribbons = []

  function initAurora () {
    const defs = [
      { base: 0.34, amp: 0.07, f1: 1.4, f2: 3.2, s1: 0.00011, s2: 0.00019, h: 0.34, col: '80,255,170' },
      { base: 0.27, amp: 0.06, f1: 2.1, f2: 4.1, s1: -0.00008, s2: 0.00015, h: 0.26, col: '110,230,255' },
      { base: 0.40, amp: 0.05, f1: 1.0, f2: 2.6, s1: 0.00014, s2: -0.0001, h: 0.22, col: '190,110,255' }
    ]
    ribbons = defs.map(d => {
      const sp = document.createElement('canvas')
      sp.width = 1; sp.height = 128
      const g = sp.getContext('2d')
      const gr = g.createLinearGradient(0, 0, 0, 128)
      gr.addColorStop(0, `rgba(${d.col},0)`)
      gr.addColorStop(0.55, `rgba(${d.col},0.16)`)
      gr.addColorStop(0.9, `rgba(${d.col},0.8)`)
      gr.addColorStop(1, `rgba(${d.col},0)`)
      g.fillStyle = gr
      g.fillRect(0, 0, 1, 128)
      return { ...d, sprite: sp }
    })
    // a still sprinkle of stars in the upper sky (full-res canvas, drawn once)
    cx.clearRect(0, 0, W, H)
    for (let i = 0; i < (W * H) / 5000; i++) {
      cx.fillStyle = `rgba(255,255,255,${rand(0.15, 0.7)})`
      const r = rand(0.4, 1.3)
      cx.fillRect(rand(0, W), rand(0, H) ** 1.2 / H ** 0.2 * 0.75, r, r)
    }
    // a horizon to stand on: a far ridge lit faintly by the aurora, then a near ridge with pines
    const ridge = (base, rough, col, rim) => {
      const pts = []
      const n = 64
      let y = base
      for (let i = 0; i <= n; i++) { y += rand(-rough, rough) * H; y = Math.min(base + rough * H * 3, Math.max(base - rough * H * 3, y)); pts.push([W * i / n, y]) }
      cx.beginPath(); cx.moveTo(0, H)
      for (const [x, yy] of pts) cx.lineTo(x, yy)
      cx.lineTo(W, H); cx.closePath()
      cx.fillStyle = col; cx.fill()
      if (rim) { cx.strokeStyle = rim; cx.lineWidth = 1; cx.beginPath(); pts.forEach(([x, yy], i) => i ? cx.lineTo(x, yy) : cx.moveTo(x, yy)); cx.stroke() }
      return pts
    }
    ridge(H * 0.8, 0.012, '#061a1f', 'rgba(120,255,200,0.18)')
    const near = ridge(H * 0.9, 0.008, '#020a0c')
    cx.fillStyle = '#020a0c'
    for (let i = 0; i < W / 9; i++) {
      const x = rand(0, W)
      const p = near[Math.min(near.length - 1, Math.round(x / W * (near.length - 1)))]
      const h = rand(10, 34)
      cx.beginPath(); cx.moveTo(x, p[1] - h); cx.lineTo(x - h * 0.28, p[1] + 2); cx.lineTo(x + h * 0.28, p[1] + 2); cx.closePath(); cx.fill()
    }
  }

  function drawAurora (t) {
    fx.clearRect(0, 0, FW, FH)
    fx.globalCompositeOperation = 'lighter'
    for (const r of ribbons) {
      for (let x = 0; x < FW; x += 2) {
        const u = x / FW
        const y = FH * (r.base + r.amp * Math.sin(u * r.f1 * 6.283 + t * r.s1) + r.amp * 0.5 * Math.sin(u * r.f2 * 6.283 - t * r.s2))
        const hh = FH * r.h * (0.7 + 0.3 * Math.sin(u * 9 + t * 0.0004 + r.f2))
        fx.globalAlpha = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(u * 5.3 + t * 0.00035 + r.f1))
        fx.drawImage(r.sprite, x, y - hh, 2, hh)
      }
    }
    fx.globalAlpha = 1
    fx.globalCompositeOperation = 'source-over'
  }

  // ---------- fireplace ----------
  let embers = []

  function spawnEmber (e, anywhere) {
    e.x = W * (0.5 + (Math.random() + Math.random() - 1) * 0.6)
    e.y = anywhere ? rand(H * 0.3, H + 20) : H + rand(0, 30)
    e.vy = -rand(0.02, 0.075)
    e.vx = rand(-0.01, 0.01)
    e.max = rand(3500, 9000)
    e.life = anywhere ? rand(0, e.max) : 0
    e.size = rand(0.7, 2.4)
    e.ph = rand(0, 6.283)
    return e
  }

  let flameSprite = null
  function initFire () {
    embers = Array.from({ length: 190 }, () => spawnEmber({}, true))
    // one flame tongue: white-yellow at the root, orange, red, then gone
    flameSprite = document.createElement('canvas')
    flameSprite.width = 1; flameSprite.height = 128
    const g = flameSprite.getContext('2d')
    const gr = g.createLinearGradient(0, 128, 0, 0)
    gr.addColorStop(0, 'rgba(255,240,190,0.95)')
    gr.addColorStop(0.18, 'rgba(255,190,80,0.85)')
    gr.addColorStop(0.45, 'rgba(255,110,30,0.55)')
    gr.addColorStop(0.75, 'rgba(200,40,10,0.22)')
    gr.addColorStop(1, 'rgba(120,10,0,0)')
    g.fillStyle = gr; g.fillRect(0, 0, 1, 128)
  }

  // the fire along the bottom: tongues whose heights are a few sines racing past each other
  function drawFlames (t) {
    fx.clearRect(0, 0, FW, FH)
    fx.globalCompositeOperation = 'lighter'
    for (let x = 0; x < FW; x += 1) {
      const u = x / FW
      const centre = Math.exp(-((u - 0.5) ** 2) / 0.09) // tallest in the middle of the hearth
      const n = 0.55 + 0.25 * Math.sin(u * 37 + t * 0.011) + 0.15 * Math.sin(u * 71 - t * 0.017) + 0.1 * Math.sin(u * 13 + t * 0.006)
      const h = FH * (0.06 + 0.24 * centre * n)
      fx.globalAlpha = 0.35 + 0.5 * centre
      fx.drawImage(flameSprite, x, FH - h, 1.5, h)
    }
    fx.globalAlpha = 1
    fx.globalCompositeOperation = 'source-over'
  }

  function drawFire (t, dt) {
    drawFlames(t)
    cx.clearRect(0, 0, W, H)
    // the fire itself is off-screen below: its glow, flickering, lights the room from the bottom
    const flick = 0.78 + 0.1 * Math.sin(t * 0.009) + 0.07 * Math.sin(t * 0.023 + 1) + 0.05 * Math.sin(t * 0.047 + 2)
    const g = cx.createRadialGradient(W / 2, H * 1.08, 0, W / 2, H * 1.08, Math.max(W, H) * 0.8)
    g.addColorStop(0, `rgba(255,140,50,${0.62 * flick})`)
    g.addColorStop(0.35, `rgba(210,70,20,${0.2 * flick})`)
    g.addColorStop(1, 'rgba(60,10,0,0)')
    cx.fillStyle = g
    cx.fillRect(0, 0, W, H)
    cx.globalCompositeOperation = 'lighter'
    for (const e of embers) {
      e.life += dt
      const p = e.life / e.max
      if (p >= 1 || e.y < -10) { spawnEmber(e, false); continue }
      const px = e.x, py = e.y
      e.y += e.vy * dt
      e.x += e.vx * dt + Math.sin(t * 0.0018 + e.ph) * 0.22
      const a = (p < 0.08 ? p / 0.08 : 1 - (p - 0.08) / 0.92) * (0.65 + 0.35 * Math.sin(t * 0.02 + e.ph))
      // white-yellow when fresh, cooling through orange to deep red
      const r = 255, gg = Math.round(230 - 170 * p), b = Math.round(150 - 140 * Math.min(1, p * 1.6))
      // a short glowing trail behind each ember
      cx.strokeStyle = `rgba(${r},${gg},${b},${a * 0.35})`
      cx.lineWidth = e.size * 0.9
      cx.beginPath(); cx.moveTo(e.x, e.y); cx.lineTo(e.x + (e.x - px) * -6, e.y + (e.y - py) * -6); cx.stroke()
      cx.fillStyle = `rgba(${r},${gg},${b},${a * 0.16})`
      cx.beginPath(); cx.arc(e.x, e.y, e.size * 4, 0, 6.283); cx.fill()
      cx.fillStyle = `rgba(${r},${gg},${b},${a})`
      cx.beginPath(); cx.arc(e.x, e.y, e.size, 0, 6.283); cx.fill()
    }
    cx.globalCompositeOperation = 'source-over'
  }

  // ---------- ocean ----------
  let bubbles = []

  function spawnBubble (b, anywhere) {
    b.x = rand(0, W)
    b.y = anywhere ? rand(0, H) : H + rand(5, 40)
    b.r = rand(1.2, 4.5)
    b.vy = rand(0.02, 0.06) * (0.6 + b.r / 4)
    b.ph = rand(0, 6.283)
    return b
  }

  let snow = []
  function initOcean () {
    bubbles = Array.from({ length: 34 }, () => spawnBubble({}, true))
    // now and then a cluster rises together
    for (let k = 0; k < 4; k++) { const cxp = rand(0, W), cyp = rand(0, H); for (let i = 0; i < 5; i++) { const b = spawnBubble({}, true); b.x = cxp + rand(-14, 14); b.y = cyp + rand(-30, 30); b.r = rand(1, 2.6); bubbles.push(b) } }
    // marine snow: tiny specks sinking slowly, they give the water depth
    snow = Array.from({ length: Math.round(W * H / 9000) }, () => ({ x: rand(0, W), y: rand(0, H), z: Math.random(), ph: rand(0, 6.283) }))
  }

  // god rays: a few wide, faint shafts slanting down from the surface, swaying
  function drawRays (t) {
    cx.globalCompositeOperation = 'lighter'
    for (let i = 0; i < 6; i++) {
      const x0 = W * (0.08 + i * 0.17) + Math.sin(t * 0.00023 + i * 1.7) * W * 0.04
      const w = W * (0.035 + 0.025 * Math.sin(i * 2.3 + 1))
      const slant = W * 0.22
      const a = 0.055 + 0.035 * Math.sin(t * 0.0004 + i * 1.3)
      const g = cx.createLinearGradient(0, 0, 0, H * 0.95)
      g.addColorStop(0, `rgba(170,230,255,${a})`)
      g.addColorStop(1, 'rgba(170,230,255,0)')
      cx.fillStyle = g
      cx.beginPath(); cx.moveTo(x0, 0); cx.lineTo(x0 + w, 0); cx.lineTo(x0 + w * 2.4 + slant, H * 0.95); cx.lineTo(x0 + slant, H * 0.95); cx.closePath(); cx.fill()
    }
    cx.globalCompositeOperation = 'source-over'
  }

  function drawOcean (t, dt) {
    // caustics: bright ridges where two warped wave fields cancel out, fading with depth
    const d = fieldImg.data
    let i = 0
    const ta = t * 0.0004, tb = t * 0.00047, tc = t * 0.00055
    for (let y = 0; y < FH; y++) {
      const v = (y / FH) * 5
      const depth = 1 - (y / FH) * 0.8
      for (let x = 0; x < FW; x++) {
        const u = (x / FW) * 8
        const w1 = Math.sin(u * 1.3 + Math.sin(v * 0.9 + tc) * 1.6 + ta)
        const w2 = Math.sin(v * 1.7 + Math.sin(u * 0.8 - tb) * 1.6 - tc)
        const s = 1 - Math.min(1, Math.abs(w1 + w2) * 0.75)
        const c = s * s * s * s * s * s
        d[i] = 170; d[i + 1] = 236; d[i + 2] = 255
        d[i + 3] = c * depth * 200
        i += 4
      }
    }
    fx.putImageData(fieldImg, 0, 0)
    cx.clearRect(0, 0, W, H)
    drawRays(t)
    for (const p of snow) {
      p.y += dt * (0.004 + p.z * 0.01)
      p.x += Math.sin(t * 0.0006 + p.ph) * 0.05
      if (p.y > H + 2) { p.y = -2; p.x = rand(0, W) }
      cx.fillStyle = `rgba(200,235,255,${0.12 + p.z * 0.3})`
      cx.fillRect(p.x, p.y, 0.8 + p.z * 1.2, 0.8 + p.z * 1.2)
    }
    cx.lineWidth = 1
    for (const b of bubbles) {
      b.y -= b.vy * dt
      b.x += Math.sin(t * 0.002 + b.ph) * 0.25
      if (b.y < -10) spawnBubble(b, false)
      cx.strokeStyle = 'rgba(200,240,255,0.35)'
      cx.beginPath(); cx.arc(b.x, b.y, b.r, 0, 6.283); cx.stroke()
      cx.fillStyle = 'rgba(255,255,255,0.5)'
      cx.beginPath(); cx.arc(b.x - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.25, 0, 6.283); cx.fill()
    }
  }

  // ---------- registry + loop ----------
  // fps: frame cap; field: field-canvas downscale (0 = no field); canvas: uses the full-res one;
  // still: frames to simulate for the "animation off" still image.
  const MODES = {
    stars: { fps: 60, field: 4, canvas: true, init: initStars, draw: drawStars, still: 1 },
    matrix: { fps: 30, field: 0, canvas: true, init: initMatrix, draw: drawMatrix, still: 90 },
    aurora: { fps: 30, field: 3, canvas: true, init: initAurora, draw: drawAurora, still: 1 },
    fireplace: { fps: 60, field: 3, canvas: true, init: initFire, draw: drawFire, still: 1 },
    ocean: { fps: 30, field: 6, canvas: true, init: initOcean, draw: drawOcean, still: 1 }
  }

  function resize () {
    dpr = Math.min(devicePixelRatio || 1, 2)
    W = innerWidth; H = innerHeight
    cv.width = Math.round(W * dpr)
    cv.height = Math.round(H * dpr)
    cx.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (M && M.field) {
      FW = Math.ceil(W / M.field)
      FH = Math.ceil(H / M.field)
      fcv.width = FW
      fcv.height = FH
      fieldImg = fx.createImageData(FW, FH)
    }
    if (M) M.init()
    if (M && !animate) drawStill()
  }

  // animation off: one finished-looking frame (some effects need a little history first)
  function drawStill () {
    const t = 20000
    for (let i = 0; i < M.still; i++) M.draw(t + i * 33, i ? 33 : 0)
  }

  function frame (t) {
    raf = requestAnimationFrame(frame)
    if (document.hidden) { last = t; return }
    if (t - last < 1000 / M.fps - 2) return
    const dt = Math.min(50, t - last || 16)
    last = t
    const t0 = performance.now()
    M.draw(t, dt)
    // drawing cost per frame (Backdrop.stats()): the scenes must stay cheap next to a chat
    perf.n++; const ms = performance.now() - t0; perf.sum += ms; if (ms > perf.max) perf.max = ms
  }
  const perf = { n: 0, sum: 0, max: 0 }

  function restart () {
    cancelAnimationFrame(raf)
    raf = 0
    cv.hidden = !(M && M.canvas)
    fcv.hidden = !(M && M.field)
    if (!M) return
    resize()
    if (animate) { last = performance.now(); raf = requestAnimationFrame(frame) }
  }

  let resizeT = 0
  addEventListener('resize', () => { if (M) { clearTimeout(resizeT); resizeT = setTimeout(resize, 120) } })

  window.Backdrop = {
    modes: Object.keys(MODES),
    set (theme) {
      const m = MODES[theme] ? theme : null
      if (m === mode) return
      mode = m
      M = m ? MODES[m] : null
      restart()
    },
    setAnimate (on) { animate = !!on; restart() },
    stats () { const r = { frames: perf.n, avgMs: +(perf.sum / Math.max(1, perf.n)).toFixed(2), maxMs: +perf.max.toFixed(2) }; perf.n = perf.sum = perf.max = 0; return r }
  }
})()
