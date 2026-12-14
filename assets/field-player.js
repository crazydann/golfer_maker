'use strict'

// Down-the-line view, in the same centimetre coordinates as the swing model.
const FieldPlayer = (() => {
  const { X, Y, Z, unit, cross, dot, rotation, rotate, along, mix, add } = SwingMesh
  const { at, ball, smooth, iron, impact } = SwingMotion
  const right = unit([0.19, 0, 1])
  const eye = unit([-1, 0.18, 0.19])
  const up = cross(eye, right)
  const sun = unit([0.61, 0.51, -0.69])
  const addressHeight = 173
  const dx = dot(right, ball)
  const dy = dot(up, ball)

  // Light the mesh once for both backends. Render along the renderer's own
  // sun axis so its separate noon shadow pass doesn't darken the dawn shadows.
  const back = unit([0.12, 0.81, 0.57])
  const across = unit(cross(Y, back))
  const view = { right: across, up: cross(back, across), eye: back }
  const turn = (p) => rotate([view.right, view.up, back], [dot(p, right), dot(p, up), dot(p, eye)])
  const axes = [turn(X), turn(Y), turn(Z)]
  const normal = unit(add(back, across))
  function light(mesh, p) {
    const v = mesh.vertices
    const [a, b, c] = axes
    const trail = p.arms[1]
    const [u, h, w] = p.pelvis
    const [, axis, front] = p.hip
    const cuff = mix(trail.shoulder, trail.elbow, 0.65)
    for (let i = 0; i < mesh.count * 9; i += 9) {
      let x = v[i],
        y = v[i + 1],
        z = v[i + 2]
      const nx = v[i + 3],
        ny = v[i + 4],
        nz = v[i + 5]
      const facing = nx * eye[0] + ny * eye[1] + nz * eye[2]
      const side = facing < 0 ? -1 : 1
      const direct = side * (nx * sun[0] + ny * sun[1] + nz * sun[2])
      const sky = side * ny
      const daylight = smooth((direct + 0.04) / 0.7)
      let rim = (1 - Math.abs(facing)) ** 3 * smooth((direct + 0.11) / 0.53)
      let r = v[i + 6],
        g = v[i + 7],
        blue = v[i + 8]
      const skin = r - blue > 0.24
      const cloth = (r < 0.19 && blue > 0.25) || (r > 0.97 && blue > 0.83 && blue < 0.86)
      // Bring the kit towards the warm, muted palette of the course.
      if (r < 0.19 && blue > 0.25) {
        r = 0.16
        g = 0.21
        blue = 0.21
      }
      // Local occlusion from the shoes, cap, sleeve cuff and the back leg.
      let ao = 0.64 + 0.36 * smooth(y / 8)
      if (skin) {
        const d = (x - cuff[0]) ** 2 + (y - cuff[1]) ** 2 + (z - cuff[2]) ** 2
        ao *= 1 - 0.25 * smooth((148 - d) / 100)
        ao *= 1 - 0.16 * smooth((y - 142) / 11)
      }
      if (cloth) {
        const depth = smooth((x - u + 12) / 26)
        ao *= (1 - 0.4 * depth * smooth((105 - y) / 19)) * (0.76 + 0.24 * smooth((y - 8) / 9))
        const crease = 0.09 + 0.08 * smooth((9 - Math.abs(y - 47)) / 7)
        ao *= 1 + crease * Math.sin(0.77 * y + z * 0.2 - x * 0.15)
        // Soften the rear drape where the seat meets the two trouser legs.
        const high = axis[0] * (x - u) + axis[1] * (y - h) + axis[2] * (z - w)
        const behind = front[0] * (x - u) + front[1] * (y - h) + front[2] * (z - w)
        const taper =
          smooth((-high - 1) / 6) * smooth((high + 15) / 5) * smooth((-behind - 8) / 4) * 2.76
        x += front[0] * taper
        y += front[1] * taper
        z += front[2] * taper
        rim *= 0.6
      }
      if (!skin && r > 0.78 && y > 95 && y < 144) {
        const k = Math.sin(y * 1.7 + z * 0.42 + x * 0.22)
        ao *= 0.94 + k * 0.05
        const d =
          (x - trail.shoulder[0]) ** 2 + (y - trail.shoulder[1]) ** 2 + (z - trail.shoulder[2]) ** 2
        ao *= 1 - 0.23 * smooth((196 - d) / 116) * smooth((x - trail.shoulder[0] + 5) / 3)
      }
      const fill = skin ? 0.61 : 0.79
      const value = Math.max(0.3, fill + 0.183 * sky + 0.21 * direct + 0.19 * daylight)
      const k = value * ao
      v[i + 6] = r * k * 0.971 + rim * 0.55
      v[i + 7] = g * k * 0.946 + rim * 0.46
      v[i + 8] = blue * k * 0.89 + rim * 0.334
      for (let j = 0; j < 3; j++) {
        v[i + j] = x * a[j] + y * b[j] + z * c[j]
        v[i + 3 + j] = normal[j]
      }
    }
    return mesh
  }

  function surface(w, h) {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    return canvas.getContext('2d')
  }

  // Project each limb onto the fairway. Accumulate the silhouette once so
  // overlaps between neighbouring limbs do not double the shadow density.
  function shadow(ctx, mask, p) {
    mask.clearRect(0, 0, mask.canvas.width, mask.canvas.height)
    mask.save()
    mask.translate(48, 21)
    mask.lineCap = mask.lineJoin = 'round'
    mask.strokeStyle = '#09140f'
    const ground = (point) => {
      const q = along(point, sun, -point[1] / sun[1])
      return [dot(q, right), -dot(q, up)]
    }
    const stroke = (width, ...pts) => {
      mask.lineWidth = width
      mask.beginPath()
      for (const q of pts) mask.lineTo(...ground(q))
      mask.stroke()
    }
    stroke(21, p.pelvis, p.chest)
    stroke(8, p.chest, p.head)
    stroke(12, p.head, along(p.head, p.gaze[2], 6))
    for (const leg of p.legs) {
      stroke(11, leg.socket, leg.knee, leg.ankle)
      stroke(5, along(leg.base, leg.shoe[2], -6), along(leg.base, leg.shoe[2], 18))
    }
    for (const arm of p.arms) stroke(6, arm.shoulder, arm.elbow, arm.hand)
    stroke(1.2, p.club.grip, p.club.hosel)
    stroke(2.6, p.club.hosel, along(p.club.hosel, p.club.edge, 10))
    const fade = mask.createLinearGradient(0, 0, 230, 50)
    fade.addColorStop(0, '#000')
    fade.addColorStop(1, '#0009')
    mask.globalCompositeOperation = 'destination-in'
    mask.fillStyle = fade
    mask.fillRect(-48, -21, mask.canvas.width, mask.canvas.height)
    mask.restore()
    ctx.save()
    ctx.globalAlpha *= 0.59
    ctx.drawImage(mask.canvas, -48, -21)
    ctx.restore()
    for (const leg of p.legs) {
      for (const d of [-1, 12]) {
        const q = along(leg.base, leg.shoe[2], d)
        const weight = 1 - smooth(q[1] / 13)
        if (!weight) continue
        ctx.save()
        ctx.translate(dot(q, right), -dot(q, up) + 0.5)
        ctx.scale(15, 3.3)
        const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
        shade.addColorStop(0, '#091006')
        shade.addColorStop(1, '#09100600')
        ctx.globalAlpha *= weight * 0.88
        ctx.fillStyle = shade
        ctx.fillRect(-1, -1, 2, 2)
        ctx.restore()
      }
    }
  }

  // Keep a short exposure of the clubhead over the downswing, sampled
  // backward from the actual pose even on a slow or variable frame rate.
  function release(ctx, t, form) {
    if (t < -0.13 || t > 0.14) return
    const strength = smooth((0.14 - Math.abs(t)) / 0.12)
    const vertex = (point) => ctx.lineTo(dot(right, point), -dot(up, point))
    const trace = []
    for (let i = 0; i <= 8; i++) trace.push(iron(t - (8 - i) * 0.002, form))
    ctx.save()
    ctx.globalAlpha *= strength
    ctx.lineWidth = 2.5
    for (let i = 1; i < trace.length; i++) {
      const a = trace[i - 1],
        b = trace[i]
      ctx.strokeStyle = 'rgba(255,239,213,' + i * 0.041 + ')'
      ctx.fillStyle = 'rgba(254,245,222,' + i * 0.009 + ')'
      ctx.beginPath()
      vertex(a.sweet)
      vertex(b.sweet)
      ctx.stroke()
      vertex(along(b.grip, b.shaft, 14))
      vertex(along(a.grip, a.shaft, 14))
      ctx.fill()
    }
    ctx.restore()
  }

  // A small fixed tile keeps the fine weave of the clothes visible at rest.
  function weave(layer) {
    const swatch = surface(32, 32)
    const pixels = swatch.createImageData(32, 32)
    for (let i = 0; i < 1024; i++) {
      const row = i >> 5,
        column = i % 32
      const thread = Math.cos(((column * 3 - row) * Math.PI) / 4)
      const gray = 128 + Math.sin((i + 5) * i) * 48 + thread * 76
      pixels.data.fill(gray, i * 4, i * 4 + 3)
      pixels.data[i * 4 + 3] = 14
    }
    swatch.putImageData(pixels, 0, 0)
    layer.globalCompositeOperation = 'source-atop'
    layer.fillStyle = layer.createPattern(swatch.canvas, 'repeat')
    layer.fillRect(0, 0, layer.canvas.width, layer.canvas.height)
  }

  // The caller owns the ball and flight. Anchor the address and impact to
  // its supplied centre and return its radius in the same backing pixels.
  function create(player, form) {
    const model = swingPlayer(player, form.stats)
    const mask = surface(328, 102)
    let still
    // Draw only the model's local bounds. Reserve room above the hands for
    // the full arc when moving, supersample the smaller address pose once.
    function figure(p, rest) {
      if (rest && still) return still
      const [left, top, width, height, zoom] = rest
        ? [36, 182, 134, 192, 6]
        : [56, 266, 162, 280, 3]
      const w = width * zoom,
        h = height * zoom
      const camera = { ...view, x: left * zoom, y: top * zoom, scale: zoom }
      const rendered = Swing.golfer(light(model(p), p), camera, w, h)
      if (!rest) return [rendered, -left, -top, width, height]
      // Swing.golfer shares its canvas with studio and tournament replays.
      const layer = surface(w, h)
      layer.drawImage(rendered, 0, 0)
      weave(layer)
      still = [layer.canvas, -left, -top, width, height]
      return still
    }
    return (ctx, seconds, ballX, ballY, desiredHeight) => {
      const p = at(seconds, form)
      // Look down the fairway at rest, then settle the eyes on the ball.
      const peek = 1 - smooth(seconds / (0.45 + form.rhythm))
      if (peek) p.gaze = rotation(54 * peek, 38 - 30 * peek, 3)
      const scale = desiredHeight / addressHeight
      ctx.save()
      ctx.translate(ballX - dx * scale, ballY + dy * scale)
      ctx.scale(scale, scale)
      shadow(ctx, mask, p)
      release(ctx, seconds - impact, form)
      ctx.drawImage(...figure(p, seconds === 0))
      ctx.restore()
      return scale * 2.55
    }
  }
  return { create }
})()
