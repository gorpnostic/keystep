// Keystep's own keyboard + mouse layout, in NohBoard's keyboard.json / .style shape, so the app works on a PC
// without NohBoard. Left half of a keyboard (the part games use) and a mouse with side buttons and a speed circle.
'use strict'

const P = 44 // key pitch
const K = 42 // key size
const X0 = 8; const Y0 = 8

const c = (r, g, b) => ({ Red: r, Green: g, Blue: b })
const font = { FontFamily: 'Inter', Size: 9.5, Style: 1 }

const STYLES = {
  Dark: { loose: [c(30, 32, 38), c(170, 176, 188), c(62, 66, 76)], pressed: [c(217, 119, 87), c(255, 255, 255), c(239, 150, 120)], ring: [c(62, 66, 76), c(217, 119, 87)] },
  Mono: { loose: [c(24, 25, 29), c(150, 156, 166), c(54, 57, 65)], pressed: [c(240, 242, 245), c(18, 19, 23), c(255, 255, 255)], ring: [c(54, 57, 65), c(240, 242, 245)] },
  Light: { loose: [c(238, 240, 244), c(70, 74, 84), c(196, 200, 208)], pressed: [c(40, 44, 54), c(255, 255, 255), c(40, 44, 54)], ring: [c(196, 200, 208), c(40, 44, 54)] }
}
const STYLE_NAMES = Object.keys(STYLES)

function elements () {
  const els = []
  let id = 0
  const box = (x, y, w, h) => [{ X: x, Y: y }, { X: x + w, Y: y }, { X: x + w, Y: y + h }, { X: x, Y: y + h }]
  const key = (text, vk, x, y, w = K, h = K, extra = {}) => els.push({ __type: 'KeyboardKey', Id: id++, Text: text, KeyCodes: vk == null ? [] : [vk], Boundaries: box(x, y, w, h), ...extra })
  const row = (y, x, keys) => { for (const [t, vk, u = 1] of keys) { const w = Math.round(u * P) - (P - K); key(t, vk, x, y, w); x += Math.round(u * P) } }

  row(Y0, X0, [['esc', 27], ['1', 49], ['2', 50], ['3', 51], ['4', 52], ['5', 53], ['6', 54]])
  row(Y0 + P, X0, [['tab', 9, 1.5], ['Q', 81], ['W', 87], ['E', 69], ['R', 82], ['T', 84]])
  row(Y0 + P * 2, X0, [['caps', 20, 1.75], ['A', 65], ['S', 83], ['D', 68], ['F', 70], ['G', 71]])
  row(Y0 + P * 3, X0, [['shift', 160, 2.25], ['Z', 90], ['X', 88], ['C', 67], ['V', 86], ['B', 66]])
  // bottom row: space runs to the end of the shift row
  const right = X0 + Math.round(2.25 * P) + 5 * P - (P - K)
  key('ctrl', 162, X0, Y0 + P * 4, Math.round(1.25 * P) - (P - K))
  key('alt', 164, X0 + Math.round(1.25 * P), Y0 + P * 4, Math.round(1.25 * P) - (P - K))
  const sx = X0 + Math.round(2.5 * P)
  key('', 32, sx, Y0 + P * 4, right - sx)

  // mouse: two buttons with the wheel between them, a body with the speed circle, side buttons on the left
  const mx = right + 26; const mw = 118; const my = Y0
  const btnH = 98; const wheelW = 12; const half = (mw - wheelW - 4) / 2
  key('', 0, mx, my, half, btnH, { __type: 'MouseKey', CornerRadius: '26px 4px 4px 6px' })
  key('', 1, mx + half + wheelW + 4, my, half, btnH, { __type: 'MouseKey', CornerRadius: '4px 26px 6px 4px' })
  const wx = mx + half + 2
  key('', 2, wx, my + 14, wheelW, 52, { __type: 'MouseKey', CornerRadius: '6px' })
  els.push({ __type: 'MouseScroll', Id: id++, Text: '', KeyCodes: [0], Boundaries: box(wx, my + 14, wheelW, 26), CornerRadius: '6px 6px 0 0' })
  els.push({ __type: 'MouseScroll', Id: id++, Text: '', KeyCodes: [1], Boundaries: box(wx, my + 40, wheelW, 26), CornerRadius: '0 0 6px 6px' })
  const by = my + btnH + 2; const bh = Y0 + P * 4 + K - by
  const bodyId = id
  key('', null, mx, by, mw, bh, { CornerRadius: '6px 6px 46px 46px' })
  key('', 4, mx - 9, by + 8, 6, 30, { __type: 'MouseKey', CornerRadius: '3px' }) // forward (upper)
  key('', 3, mx - 9, by + 42, 6, 30, { __type: 'MouseKey', CornerRadius: '3px' }) // back
  els.push({ __type: 'MouseSpeedIndicator', Id: id++, Location: { X: mx + mw / 2, Y: by + bh / 2 - 4 }, Radius: 38 })
  return { els, width: mx + mw + X0, height: Y0 + P * 4 + K + Y0, bodyId }
}

function style (name, bodyId) {
  const s = STYLES[name] || STYLES.Dark
  const sub = ([bg, text, outline]) => ({ Background: bg, Text: text, Outline: outline, ShowOutline: true, OutlineWidth: 1, Font: font, BackgroundImageFileName: null })
  const body = sub(s.loose); body.Background = { ...body.Background }
  return {
    BackgroundColor: c(0, 255, 0), // the overlay window shows this; key it out in OBS like NohBoard's green
    DefaultKeyStyle: { Loose: sub(s.loose), Pressed: sub(s.pressed) },
    DefaultMouseSpeedIndicatorStyle: { OuterColor: s.ring[0], InnerColor: s.ring[1], OutlineWidth: 4 },
    // the mouse body never lights up
    ElementStyles: [{ Key: bodyId, Value: { Loose: body, Pressed: body } }]
  }
}

function builtinLayout (styleName) {
  const name = STYLE_NAMES.includes(styleName) ? styleName : 'Dark'
  const { els, width, height, bodyId } = elements()
  return {
    ok: true,
    builtin: true,
    pick: { builtin: true, category: 'Keystep', keyboard: 'Built-in', style: name },
    width, height, elements: els, style: style(name, bodyId), images: {},
    bgColor: 'rgb(0, 255, 0)', mouseSensitivity: 50, scrollHold: 50, keyRadius: 6
  }
}

module.exports = { builtinLayout, STYLE_NAMES }
