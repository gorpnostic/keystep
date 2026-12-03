// Liquid Glass refraction for the floating controls (the top bar and each composer box).
//
// Real Liquid Glass isn't frosted blur: it's mostly clear glass whose rounded bezel bends what
// scrolls underneath it (lensing), with a bright rim. CSS blur can't move pixels, so each glass
// element gets its own SVG filter: a displacement map, drawn on a canvas for that element's exact
// size and corner radius, that pushes samples inward across the bezel (strongest right at the
// edge). Chromium applies SVG filters in backdrop-filter, which is all Electron needs.
// Technique after the CSS/SVG write-ups on recreating Apple's Liquid Glass (LogRocket, ekino,
// liquid-glass-js); the map is generated here instead of shipped as an image.
(() => {
  const NS = 'http://www.w3.org/2000/svg'
  const SELECTOR = '#top, .sv .box'
  const BEZEL = 22 // px of curved edge that refracts
  const SCALE = 90 // max sample shift = SCALE / 2 px, at the very edge
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('width', '0')
  svg.setAttribute('height', '0')
  svg.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none'
  document.body.appendChild(svg)

  let on = false
  let n = 0
  const glass = new Map() // element -> { id, filter, img, key }
  const ro = new ResizeObserver(entries => { for (const e of entries) refresh(e.target) })
  const composerRo = new ResizeObserver(entries => {
    for (const e of entries) {
      const sv = e.target.closest('.sv')
      if (sv) sv.style.setProperty('--composer-h', Math.ceil(e.target.getBoundingClientRect().height) + 'px')
    }
  })

  // signed distance from p to a rounded rectangle (negative inside)
  function sdf (x, y, hw, hh, r) {
    const qx = Math.abs(x) - (hw - r), qy = Math.abs(y) - (hh - r)
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0)
    return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r
  }

  // R/G = x/y displacement around 128; samples move inward across the bezel, so the edge
  // shows content from further in, stretched: the "lens" look of a thick rounded rim
  function displacementMap (w, h, r) {
    const c = document.createElement('canvas')
    c.width = w; c.height = h
    const g = c.getContext('2d')
    const img = g.createImageData(w, h)
    const d = img.data
    const hw = w / 2, hh = h / 2
    r = Math.min(r, hw, hh)
    let i = 0
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i += 4) {
        const px = x + 0.5 - hw, py = y + 0.5 - hh
        const inside = -sdf(px, py, hw, hh, r)
        let dx = 0, dy = 0
        if (inside < BEZEL) {
          const t = 1 - Math.max(0, inside) / BEZEL // 1 at the edge, 0 where the bezel ends
          const mag = t * t * (3 - 2 * t) * t // eased, steepest near the rim
          // outward normal from the distance field's gradient
          const nx = sdf(px + 0.5, py, hw, hh, r) - sdf(px - 0.5, py, hw, hh, r)
          const ny = sdf(px, py + 0.5, hw, hh, r) - sdf(px, py - 0.5, hw, hh, r)
          const len = Math.hypot(nx, ny) || 1
          dx = -nx / len * mag
          dy = -ny / len * mag
        }
        d[i] = 128 + dx * 127
        d[i + 1] = 128 + dy * 127
        d[i + 2] = 128
        d[i + 3] = 255
      }
    }
    g.putImageData(img, 0, 0)
    return c.toDataURL()
  }

  function refresh (el) {
    const st = glass.get(el)
    if (!st || !on) return
    const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight)
    if (!w || !h) return
    const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0
    const key = w + 'x' + h + 'r' + r
    if (st.key === key) return
    st.key = key
    for (const node of [st.filter, st.img]) { node.setAttribute('width', w); node.setAttribute('height', h) }
    st.img.setAttribute('href', displacementMap(w, h, r))
    // Apple's "regular" glass (bars that hold text): frosted enough that the content under it
    // never competes with the controls, with the lens still bending light at the rim. The clear
    // variant (blur ~1.5px) looked busy: sharp mirrored text behind the title.
    el.style.backdropFilter = `url(#${st.id}) blur(6px) saturate(170%) brightness(.82)`
  }

  function attach (el) {
    if (glass.has(el)) return
    const id = 'lg' + (++n)
    const filter = document.createElementNS(NS, 'filter')
    filter.id = id
    for (const [k, v] of [['filterUnits', 'userSpaceOnUse'], ['primitiveUnits', 'userSpaceOnUse'], ['x', 0], ['y', 0], ['color-interpolation-filters', 'sRGB']]) filter.setAttribute(k, v)
    const img = document.createElementNS(NS, 'feImage')
    img.setAttribute('x', 0); img.setAttribute('y', 0)
    img.setAttribute('preserveAspectRatio', 'none')
    img.setAttribute('result', 'map')
    const disp = document.createElementNS(NS, 'feDisplacementMap')
    for (const [k, v] of [['in', 'SourceGraphic'], ['in2', 'map'], ['scale', SCALE], ['xChannelSelector', 'R'], ['yChannelSelector', 'G']]) disp.setAttribute(k, v)
    filter.append(img, disp)
    svg.appendChild(filter)
    glass.set(el, { id, filter, img, key: '' })
    el.classList.add('lg-on')
    ro.observe(el)
    refresh(el)
  }

  function detach (el) {
    const st = glass.get(el)
    if (!st) return
    ro.unobserve(el)
    st.filter.remove()
    el.style.backdropFilter = ''
    el.classList.remove('lg-on')
    glass.delete(el)
  }

  function scan () {
    if (!on) return
    for (const el of document.querySelectorAll(SELECTOR)) attach(el)
    for (const el of document.querySelectorAll('.sv .composer')) composerRo.observe(el)
    for (const el of [...glass.keys()]) if (!el.isConnected) detach(el)
  }

  // new session views arrive whenever a chat is opened
  const mo = new MutationObserver(() => { if (on) scan() })

  window.LiquidGlass = {
    set (want) {
      if (want === on) return
      on = want
      if (on) {
        mo.observe(document.getElementById('views'), { childList: true })
        scan()
      } else {
        mo.disconnect()
        composerRo.disconnect()
        for (const el of [...glass.keys()]) detach(el)
      }
    }
  }
})()
