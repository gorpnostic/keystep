// Overlay window: your NohBoard layout, nothing else, on the style's background colour (green = chroma key in OBS).
// Shows live input; while the app's player is engaged (playing, scrubbing, stepping) it shows the replay instead.
(async function () {
  const host = document.getElementById('host')
  const msg = document.getElementById('msg')
  let board = null
  let lay = null
  let live = Live()
  let replay = null // last frame from the player, or null = live

  function Live () { return KS.Live({ scrollHold: lay ? lay.scrollHold : 50 }) }

  function fit () {
    if (!lay || !lay.ok) return
    const s = Math.min(innerWidth / lay.width, innerHeight / lay.height)
    host.style.transform = `translate(${(innerWidth - lay.width * s) / 2}px, ${(innerHeight - lay.height * s) / 2}px) scale(${s})`
  }

  async function load () {
    lay = await ks.layout()
    live = Live()
    if (!lay.ok) { board = null; host.innerHTML = ''; msg.hidden = false; msg.textContent = lay.reason; return }
    msg.hidden = true
    document.body.style.background = lay.bgColor
    board = NB.mount(host, lay)
    fit()
  }

  ks.onInput(b => live.push(b))
  ks.onOverlayFrame(f => { replay = f && f.engaged ? f : null })
  ks.onLayout(load)
  addEventListener('resize', fit)
  // double-click snaps the window back to the layout's exact size (x scale from settings)
  addEventListener('dblclick', () => ks.fitOverlay())

  function frame () {
    if (board) {
      if (replay) board.update(new Set(replay.held), replay.mouse)
      else { const s = live.state(); board.update(s.held, s.mouse) }
    }
    requestAnimationFrame(frame)
  }
  await load()
  requestAnimationFrame(frame)
})()
