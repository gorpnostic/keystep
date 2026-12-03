// Offscreen page used by "Export video": main sets a clip time with __render(t), waits, and captures the frame.
(function () {
  const q = new URLSearchParams(location.search)
  const id = q.get('id'); const bg = q.get('bg') || 'dark'; const scale = +q.get('scale') || 2
  let board = null; let clip = null
  const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  window.__ready = (async () => {
    let lay = await ks.layout()
    if (!lay.ok) throw new Error(lay.reason)
    // dark: key the green spill out of the images like the app does; green: NohBoard's own look for chroma keying
    if (bg === 'green') document.body.style.background = lay.bgColor
    else if (NB.isGreen(lay)) lay = { ...lay, images: await NB.keyGreen(lay.images) }
    const host = document.getElementById('host')
    board = NB.mount(host, lay)
    host.style.transform = `scale(${scale})`
    clip = KS.Clip(await ks.get(id), { scrollHold: lay.scrollHold })
    board.update(new Set(), { x: 0, y: 0 })
    await frame()
    return true
  })()
  window.__render = async t => { board.update(clip.heldAt(t), clip.mouseAt(t)); await frame(); return true }
})()
