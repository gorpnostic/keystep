// Draws a NohBoard keyboard (keyboard.json + .style + images) the way NohBoard does, and lights it from a set of
// held input ids: "k<vk>" keys, "b<n>" mouse buttons (0 L, 1 R, 2 M, 3 back, 4 forward), "w1"/"w-1" wheel up/down.
// Shared by the app window and the overlay window.
(function () {
  'use strict'
  const PT = 96 / 72
  const rgb = c => c ? `rgb(${c.Red}, ${c.Green}, ${c.Blue})` : 'transparent'

  function bbox (el) {
    const xs = el.Boundaries.map(p => p.X); const ys = el.Boundaries.map(p => p.Y)
    const x = Math.min(...xs); const y = Math.min(...ys)
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
  }

  function styleFor (lay, el) {
    const st = lay.style || {}
    const hit = (st.ElementStyles || []).find(s => s.Key === el.Id)
    if (hit) return hit.Value
    if (el.__type === 'MouseSpeedIndicator') return st.DefaultMouseSpeedIndicatorStyle || null
    return st.DefaultKeyStyle || null
  }

  // which input ids light an element (all of them must be held, like NohBoard's key combos)
  function idsFor (el) {
    const c = el.KeyCodes || []
    if (el.__type === 'KeyboardKey') return c.map(k => 'k' + k)
    if (el.__type === 'MouseKey') return c.map(k => 'b' + k)
    if (el.__type === 'MouseScroll') return c.map(k => k === 0 ? 'w1' : 'w-1')
    return []
  }

  function font (f) {
    if (!f) return '15px "Microsoft Sans Serif", Arial, sans-serif'
    const bold = f.Style & 1 ? '700 ' : ''
    const it = f.Style & 2 ? 'italic ' : ''
    return `${it}${bold}${(f.Size * PT).toFixed(2)}px "${f.FontFamily}", "Microsoft Sans Serif", Arial, sans-serif`
  }

  function paintKey (node, sub, images, isPressed, text) {
    if (!sub) return
    const img = sub.BackgroundImageFileName && images[sub.BackgroundImageFileName]
    node.style.backgroundColor = img ? 'transparent' : rgb(sub.Background)
    node.style.backgroundImage = img ? `url("${img}")` : 'none'
    node.style.boxShadow = sub.ShowOutline ? `inset 0 0 0 ${sub.OutlineWidth || 1}px ${rgb(sub.Outline)}` : 'none'
    const lab = node.firstChild
    lab.style.color = rgb(sub.Text)
    lab.style.font = font(sub.Font)
    if (lab.textContent !== text) lab.textContent = text
    node.classList.toggle('on', isPressed)
    node.style.zIndex = isPressed ? '2' : '' // a pressed key sits above anything it overlaps (middle click under the wheel)
  }

  function mount (host, lay) {
    host.innerHTML = ''
    const root = document.createElement('div')
    root.className = 'nb-root'
    root.style.width = lay.width + 'px'
    root.style.height = lay.height + 'px'
    host.appendChild(root)
    const keys = []
    let speed = null
    for (const el of lay.elements) {
      const st = styleFor(lay, el)
      if (el.__type === 'MouseSpeedIndicator') {
        const s = st || { InnerColor: { Red: 205, Green: 205, Blue: 205 }, OuterColor: { Red: 205, Green: 205, Blue: 205 }, OutlineWidth: 5 }
        const ns = 'http://www.w3.org/2000/svg'
        const svg = document.createElementNS(ns, 'svg')
        svg.setAttribute('class', 'nb-speed')
        svg.setAttribute('width', lay.width); svg.setAttribute('height', lay.height)
        const R = el.Radius; const cx = el.Location.X; const cy = el.Location.Y; const w = s.OutlineWidth || 5
        const ring = document.createElementNS(ns, 'circle')
        ring.setAttribute('cx', cx); ring.setAttribute('cy', cy); ring.setAttribute('r', R - w / 2)
        ring.setAttribute('fill', 'none'); ring.setAttribute('stroke', rgb(s.OuterColor)); ring.setAttribute('stroke-width', w)
        const line = document.createElementNS(ns, 'line')
        line.setAttribute('x1', cx); line.setAttribute('y1', cy); line.setAttribute('x2', cx); line.setAttribute('y2', cy)
        line.setAttribute('stroke', rgb(s.InnerColor)); line.setAttribute('stroke-width', w); line.setAttribute('stroke-linecap', 'round')
        const dot = document.createElementNS(ns, 'circle')
        dot.setAttribute('cx', cx); dot.setAttribute('cy', cy); dot.setAttribute('r', w * 0.9)
        dot.setAttribute('fill', rgb(s.InnerColor))
        svg.append(ring, line, dot)
        root.appendChild(svg)
        speed = { cx, cy, R: R - w, line, dot, last: '' }
        continue
      }
      const b = bbox(el)
      const node = document.createElement('div')
      node.className = 'nb-key'
      Object.assign(node.style, { left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px' })
      // non-rectangular keys (ISO enter...) keep their outline
      const rect = el.Boundaries.length === 4 && el.Boundaries.every(p => (p.X === b.x || p.X === b.x + b.w) && (p.Y === b.y || p.Y === b.y + b.h))
      if (!rect) node.style.clipPath = 'polygon(' + el.Boundaries.map(p => `${p.X - b.x}px ${p.Y - b.y}px`).join(', ') + ')'
      // Keystep's built-in layout has rounded keys (NohBoard layouts are square)
      else if (el.CornerRadius || lay.keyRadius) node.style.borderRadius = el.CornerRadius || lay.keyRadius + 'px'
      const lab = document.createElement('span')
      lab.className = 'nb-lab'
      node.appendChild(lab)
      root.appendChild(node)
      // a style with Loose/Pressed = null means "use the default key style" in NohBoard
      const def = (lay.style && lay.style.DefaultKeyStyle) || {}
      const k = { el, node, loose: (st && st.Loose) || def.Loose, pressed: (st && st.Pressed) || def.Pressed, ids: idsFor(el), on: null, text: null }
      keys.push(k)
      paintKey(node, k.loose, lay.images, false, el.Text || '')
      k.on = false; k.text = el.Text || ''
    }

    const sens = (lay.mouseSensitivity || 50) / 100
    return {
      root,
      ids: [...new Set(keys.flatMap(k => k.ids))],
      // held: Set of ids; mouse: {x, y} raw counts moved over the last ~33 ms
      update (held, mouse) {
        const shift = held.has('k160') || held.has('k161')
        for (const k of keys) {
          const on = k.ids.length > 0 && k.ids.every(id => held.has(id))
          const text = (shift && k.el.ShiftText) ? k.el.ShiftText : (k.el.Text || '')
          if (on !== k.on || text !== k.text) {
            paintKey(k.node, on ? k.pressed : k.loose, lay.images, on, text)
            k.on = on; k.text = text
          }
        }
        if (speed) {
          let x = 0; let y = 0
          if (mouse && (mouse.x || mouse.y)) {
            const len = Math.hypot(mouse.x, mouse.y)
            const l = Math.min(speed.R, len * sens)
            x = mouse.x / len * l; y = mouse.y / len * l
          }
          const key = x.toFixed(1) + ',' + y.toFixed(1)
          if (key !== speed.last) {
            speed.last = key
            speed.line.setAttribute('x2', speed.cx + x); speed.line.setAttribute('y2', speed.cy + y)
            speed.dot.setAttribute('cx', speed.cx + x); speed.dot.setAttribute('cy', speed.cy + y)
            speed.line.style.opacity = (x || y) ? 1 : 0
          }
        }
      }
    }
  }

  // The joao7yt-style images are made for a green chroma-key background: their edges carry green spill. In the app
  // (dark background) key the green out and despill; the overlay keeps the originals so OBS keys them as before.
  async function keyGreen (images) {
    const out = {}
    await Promise.all(Object.entries(images).map(([name, url]) => new Promise(res => {
      const img = new Image()
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0)
        const d = g.getImageData(0, 0, c.width, c.height); const p = d.data
        for (let i = 0; i < p.length; i += 4) {
          const r = p[i]; const gr = p[i + 1]; const b = p[i + 2]
          const m = Math.max(r, b); const spill = gr - m
          if (spill > 24) {
            p[i + 3] = Math.round(p[i + 3] * Math.max(0, 1 - (spill - 24) / 90))
            p[i + 1] = m // despill what's left
          }
        }
        g.putImageData(d, 0, 0)
        out[name] = c.toDataURL('image/png'); res()
      }
      img.onerror = () => { out[name] = url; res() }
      img.src = url
    })))
    return out
  }
  const isGreen = lay => { const c = lay.style && lay.style.BackgroundColor; return !!c && c.Green > 180 && c.Red < 90 && c.Blue < 90 }

  window.NB = { mount, bbox, idsFor, keyGreen, isGreen }
})()
