// The coast is painted on body::before. Keep movement on one transparent layer above it.
;(() => {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  canvas.id = 'breeze'
  canvas.setAttribute('aria-hidden', 'true')
  canvas.style.cssText = `
    position:absolute; left:0; top:var(--head); width:100%; height:calc(100% - var(--head));
    pointer-events:none; z-index:-1;
  `
  document.body.prepend(canvas)

  const { sin, cos, min, max, random } = Math
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const popup = document.getElementById('popup')
  let w, h, sky, ripples, leafCount
  let time = 0
  let last = 0
  let frame = 0

  function resize() {
    const rect = canvas.getBoundingClientRect()
    w = rect.width
    h = rect.height
    if (!w || !h) return
    const scale = min(devicePixelRatio, 1.5, Math.sqrt(2_000_000 / (w * h)))
    canvas.width = Math.round(w * scale)
    canvas.height = Math.round(h * scale)
    ctx.setTransform(scale, 0, 0, scale, 0, 0)

    // Match the cover crop on the creator and the bottom-aligned crops on the home screen.
    const bg = getComputedStyle(document.body, '::before')
    const aspect = 1858 / 846
    const cover = bg.backgroundSize === 'cover'
    const ph = cover
      ? max(h, w / aspect)
      : h * (parseFloat(bg.backgroundSize.split(' ').pop()) / 100)
    const pw =
      cover || bg.backgroundSize.startsWith('auto') ? ph * aspect : max(w, 1.45 * innerHeight)
    const left = ((w - pw) * parseFloat(bg.backgroundPositionX)) / 100
    const top = ((h - ph) * parseFloat(bg.backgroundPositionY)) / 100
    sky = max(36, min(cover ? 112 : 210, top + 0.339 * ph))
    leafCount = min(22, Math.ceil(w / 90) + 6)

    // Strips of open water between the islands in coast.webp, in source pixels.
    ripples = []
    for (const [x, y, dx, dy] of [
      [650, 309, 238, 36],
      [810, 348, 418, 23],
      [1035, 375, 235, 22],
      [1375, 310, 195, 32],
    ]) {
      for (let i = 0; i < dx / 9; i++) {
        const u = left + ((x + random() * dx) * pw) / 1858
        const v = top + ((y + random() * dy) * ph) / 846
        if (u > 0 && u < w && v > 0 && v < h)
          ripples.push({
            u,
            v,
            phase: random() * 6,
            rate: 2 + random() * 3,
            radius: 2 + random() * 4,
          })
      }
    }
  }

  function water() {
    ctx.fillStyle = '#ffffeb'
    for (const { u, v, phase, rate, radius } of ripples) {
      const gleam = sin(time * rate + phase)
      if (gleam <= 0) continue
      const x = u + 4 * sin(time + phase)
      const r = radius * gleam
      ctx.globalAlpha = gleam * gleam
      ctx.fillRect(x - r, v, r * 2, 1.1)
      if (gleam > 0.85 && radius > 4) {
        const ray = (gleam - 0.85) * 5 * r
        ctx.fillRect(x, v - ray, 1.1, 2 * ray)
      }
    }
    ctx.globalAlpha = 1
  }

  function gulls() {
    const size = min(1.15, 0.64 + w / 2800)
    const span = w + 245 * size
    const lead = ((time / 16 + 0.27) % 1) * span - 28
    let i = 0
    for (const [dx, dy, depth] of [
      [0, 0, 1],
      [55, 17, 0.78],
      [97, -12, 0.68],
      [183, 5, 0.53],
    ]) {
      i++
      const x = lead - dx * size + 6 * sin(time + i)
      if (x < -25 || x > w + 25) continue
      // Alternate short runs of wingbeats with gliding. Let each bird bank independently.
      const beat = sin(time * (8 + i / 2) + i) * max(0, cos(time * 1.65 + i))
      const lift = 5 + 12 * beat
      ctx.save()
      ctx.translate(x, sky * (0.49 + 0.16 * sin(time * 0.51)) + size * (dy + 4 * sin(time + i)))
      ctx.scale(size * depth, size * depth)
      ctx.rotate(0.22 * sin(time * 1.5 + i))
      ctx.beginPath()
      ctx.moveTo(-19, -lift)
      ctx.quadraticCurveTo(-9, -lift - 3, 0, -2)
      ctx.quadraticCurveTo(7, -lift - 2, 18, 1 - lift)
      ctx.quadraticCurveTo(10, -lift, 1, 1.8)
      ctx.lineTo(-2, 2)
      ctx.quadraticCurveTo(-10, 1 - lift, -19, -lift)
      ctx.lineWidth = 1.25
      ctx.strokeStyle = '#42749690'
      ctx.stroke()
      ctx.fillStyle = '#fffefa'
      ctx.fill()
      ctx.restore()
    }
  }

  const leaf = new Path2D('M -10 0 Q -3 -8 10 0 Q -1 8 -10 0')
  const light = new Path2D('M -10 0 Q -3 -8 10 0 Q 0 -2 -10 0')
  const colors = [
    ['#609330', '#bada53'],
    ['#438046', '#8abc50'],
    ['#d79731', '#ffe28a'],
  ]
  const seeds = Array.from({ length: 22 }, (_, i) => ({
    phase: (i * 0.618) % 1,
    depth: 0.4 + random() * 0.6,
    height: i % 4 === 1 ? 0.015 : random() ** 2 * 0.8,
    palette: colors[i % 5 === 2 ? 2 : i % 2],
  }))

  function leaves() {
    const gust = time + 0.75 * sin(time * 0.96)
    for (let i = 0; i < leafCount; i++) {
      const { phase, depth, height, palette } = seeds[i]
      const progress = (phase + gust * (0.045 + depth * 0.064)) % 1
      const spin = time * (2 + depth) + phase * 29
      const x = progress * (w + 64) - 32 + 11 * sin(spin)
      const y =
        (height + progress * (i % 4 === 1 ? 0.12 : 0.24)) * h +
        21 * sin(spin * 0.63) +
        8 * cos(spin)
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(spin * 0.68 + 0.9 * cos(spin))
      ctx.scale(depth, depth * (0.24 + 0.76 * cos(spin)))
      ctx.globalAlpha = 0.52 + depth * 0.45
      ctx.fillStyle = palette[0]
      ctx.fill(leaf)
      ctx.fillStyle = palette[1]
      ctx.fill(light)
      ctx.restore()
    }
  }

  function tick(now) {
    frame = requestAnimationFrame(tick)
    if (!w || !h || now - last < 1000 / 24 - 1) return
    time += min(now - last, 100) / 1000
    last = now
    ctx.clearRect(0, 0, w, h)
    water()
    gulls()
    leaves()
  }

  function sync() {
    cancelAnimationFrame(frame)
    if (motion.matches) ctx.clearRect(0, 0, w, h)
    if (document.hidden || motion.matches || popup.open) return
    last = performance.now()
    frame = requestAnimationFrame(tick)
  }

  new ResizeObserver(resize).observe(canvas)
  new MutationObserver(sync).observe(popup, { attributes: true, attributeFilter: ['open'] })
  document.addEventListener('visibilitychange', sync)
  motion.addEventListener('change', sync)
  sync()
})()
