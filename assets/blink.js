// Three cels per blink. Coordinates are in the original 512px portraits.
;(() => {
  // Eye centres and radii, left and right, in age/body order.
  const eyes = {
    '0-0': [263, 147, 14, 12, 307, 156, 9, 11],
    '0-1': [264, 144, 14, 12, 309, 154, 9, 11],
    '0-2': [266, 142, 14, 12, 314, 151, 8, 11],
    '0-3': [240, 109, 14, 12, 286, 120, 8, 11],
    '0-4': [241, 107, 15, 12, 289, 118, 8, 10],
    '0-5': [248, 106, 14, 11, 293, 116, 8, 9],
    '1-0': [261, 149, 14, 10, 304, 156, 9, 9],
    '1-1': [257, 147, 14, 10, 302, 156, 8, 9],
    '1-2': [259, 148, 14, 9, 303, 156, 8, 9],
    '1-3': [247, 114, 14, 9, 288, 123, 7, 8],
    '1-4': [245, 114, 13, 9, 288, 123, 8, 8],
    '1-5': [267, 113, 13, 8, 307, 122, 7, 7],
    '2-0': [271, 102, 13, 5, 311, 97, 10, 5],
    '2-1': [255, 102, 13, 5, 296, 97, 10, 5],
    '2-2': [247, 102, 13, 5, 290, 97, 10, 5],
    '2-3': [284, 84, 13, 4, 323, 83, 10, 4],
    '2-4': [269, 84, 13, 4, 309, 83, 10, 4],
    '2-5': [264, 84, 13, 4, 304, 83, 10, 4],
    '3-0': [267, 108, 12, 5, 306, 101, 10, 5],
    '3-1': [266, 108, 12, 5, 305, 101, 10, 5],
    '3-2': [267, 108, 12, 5, 307, 101, 10, 5],
    '3-3': [274, 85, 12, 4, 312, 93, 10, 4],
    '3-4': [265, 86, 12, 4, 306, 93, 10, 4],
    '3-5': [268, 86, 12, 4, 309, 93, 10, 4],
  }

  function draw(ctx, id, half = false) {
    const coords = eyes[id]
    const mature = Number(id[0]) >= 2
    const woman = Number(id[2]) < 3
    const angle = Math.atan2(coords[5] - coords[1], coords[4] - coords[0])
    const rim = mature ? (woman ? '#f0ac74' : '#dc955e') : (woman ? '#ffc186' : '#f8b87c')
    for (const i of [0, 4]) {
      const [x, y, w, h] = coords.slice(i)
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(mature ? angle : i ? 0.32 : 0.14)
      const arc = half ? -6 : i ? 1 : 3
      const r = w * 0.95
      ctx.save()
      if (half) {
        ctx.beginPath()
        ctx.moveTo(-r, 0)
        ctx.quadraticCurveTo(0, arc + 4, r, 0)
        ctx.lineTo(r + 5, 0)
        ctx.lineTo(r + 5, -h - 5)
        ctx.lineTo(-r - 5, -h - 5)
        ctx.lineTo(-r - 5, 0)
        ctx.clip()
      }
      ctx.scale(w + (i ? 1.4 : 4), h + 2)
      const skin = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
      skin.addColorStop(0, mature ? (woman ? '#d88a56' : '#b97445') : '#f6b175')
      skin.addColorStop(mature ? 0.67 : 0.87, rim)
      skin.addColorStop(1, rim + '00')
      ctx.fillStyle = skin
      ctx.fillRect(-1, -1, 2, 2)
      ctx.restore()
      if (mature) {
        if (!half) ctx.translate(0, 1)
        ctx.globalAlpha = 0.85
      } else if (i) ctx.rotate(-0.13)
      ctx.beginPath()
      ctx.moveTo(-r, 0)
      ctx.quadraticCurveTo(0, arc, r, 0)
      ctx.quadraticCurveTo(i ? 2 : -3, arc + 5, -r, 0)
      ctx.fillStyle = '#43261a'
      ctx.fill()
      ctx.restore()
    }
  }

  // Borrow the image's layout, including contain and bottom alignment on phones.
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx || !window.matchMedia) return
  canvas.width = canvas.height = 512
  canvas.setAttribute('aria-hidden', 'true')
  canvas.style.cssText = 'position:absolute;pointer-events:none'
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const paused = () => document.hidden || reduced.matches || document.querySelector('dialog[open]')
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const frames = [
    { half: true, ms: 32 },
    { half: false, ms: 76 },
    { half: true, ms: 45 },
  ]

  async function blink() {
    if (paused()) return
    const image = document.querySelector('.creating #athlete, #career:not([hidden]) .scene > .player')
    if (!image?.complete || image.naturalWidth !== 512) return
    const src = image.currentSrc
    const id = src.match(/\/players\/(\d-\d)\.webp$/)?.[1]
    if (!eyes[id]) return
    const rect = image.getBoundingClientRect()
    if (!rect.width || rect.bottom <= 0 || rect.top >= innerHeight) return
    const style = getComputedStyle(image)
    for (const key of ['width', 'height', 'left', 'top', 'transform', 'objectFit', 'objectPosition']) {
      canvas.style[key] = style[key]
    }
    image.after(canvas)
    for (const { half, ms } of frames) {
      if (!canvas.isConnected || image.currentSrc !== src || paused()) break
      ctx.clearRect(0, 0, 512, 512)
      draw(ctx, id, half)
      await wait(ms)
    }
    canvas.remove()
  }

  const stop = () => canvas.remove()
  document.addEventListener('visibilitychange', stop)
  document.addEventListener('change', stop)
  document.addEventListener('click', stop, true)
  window.addEventListener('resize', stop)
  reduced.addEventListener?.('change', stop)
  async function schedule() {
    await wait(2200 + Math.random() * 3000)
    await blink()
    schedule()
  }
  schedule()
})()
