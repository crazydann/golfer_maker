'use strict'

const Swing = (() => {
  const { dot, unit, cross, along } = SwingMesh
  const { at, top, impact, finish, ball, iron, smooth: ease } = SwingMotion
  const settleZoom = 1.09
  const travel = 2.18
  const landing = impact + travel
  const duration = 4.3
  const cups = [
    [703, 267],
    [728, 300],
    [722, 290],
  ]
  const radians = Math.PI / 180
  const clamp = (x) => Math.min(1, Math.max(0, x))
  const mix = (a, b, t) => a + (b - a) * t

  function artist(c) {
    c.lineCap = c.lineJoin = 'round'
    function draw(d, fill, stroke, width = 1.5) {
      const shape = new Path2D(d)
      if (fill) {
        c.fillStyle = fill
        c.fill(shape)
      }
      if (stroke) {
        c.strokeStyle = stroke
        c.lineWidth = width
        c.stroke(shape)
      }
    }
    function oval(x, y, w, h, fill, angle = 0) {
      c.beginPath()
      c.ellipse(x, y, w, h, angle, 0, Math.PI * 2)
      c.fillStyle = fill
      c.fill()
    }
    function local(x, y, theta, paint) {
      c.save()
      c.translate(x, y)
      c.rotate(theta)
      paint()
      c.restore()
    }
    return { draw, oval, local }
  }

  // The green is foreshortened in each painting. Project the shot line onto
  // the same ellipses as the two scoring zones so their boundaries agree.
  function practiceTarget(hole, { distance, error }) {
    const scale = Math.sqrt(120 / distance)
    const rx = [62, 55, 73][hole] * scale
    const ry = [11, 10, 13][hole] * scale
    const sunk = Math.abs(error) <= 0.1
    // Beyond the far edge of the green, the remaining ground recedes quickly.
    const metres = sunk ? 0 : error > 8 ? 8 + 3 * Math.log1p((error - 8) / 3) : error
    const offset = metres / 8
    return { rx, ry, sunk, dx: rx * offset * 0.5, dy: -ry * offset * Math.sin(60 * radians) }
  }

  function rings(c, x, y, { rx, ry }, limit) {
    c.save()
    for (const [radius, color] of [
      [8, '#fffef2ed'],
      [limit, '#ffda45'],
    ]) {
      const w = (rx * radius) / 8
      const gap = 2 / w // Leave the flagstick in front of both lines.
      c.beginPath()
      c.ellipse(x, y, w, (ry * radius) / 8, 0, -Math.PI / 2 + gap, 1.5 * Math.PI - gap)
      c.strokeStyle = '#24402a66'
      c.lineWidth = 4
      c.stroke()
      c.strokeStyle = color
      c.lineWidth = 2.2
      c.stroke()
    }
    c.restore()
  }

  let renderer
  function golfer(mesh, camera, w, h) {
    if (!renderer) {
      // A software WebGL implementation incurs a GPU readback for every
      // frame. Prefer our direct rasterizer on machines without acceleration.
      try {
        renderer = swingGPU()
      } catch {
        renderer = null
      }
      renderer ||= swingCPU()
    }
    const layer = renderer(mesh, camera, w, h)
    if (layer) return layer
    // Mobile browsers may release contexts while the app is in the background.
    renderer = swingCPU()
    return renderer(mesh, camera, w, h)
  }

  const position = (camera, point) => [
    camera.x + camera.scale * dot(point, camera.right),
    camera.y - camera.scale * dot(point, camera.up),
  ]

  // Block the standing figure, full arc and landing zone in the course's
  // original 960 x 540 space, then pan the portrait crop with the shot.
  function framing(seconds, w, h, near, hit, point) {
    const after = seconds - impact
    const settle = ease((after - 0.27) / 0.69)
    const height = 540
    const wide = (height * w) / h
    const ratio = h / height
    const yaw = (-50 - 11 * settle) * radians
    const right = [Math.cos(yaw), 0, -Math.sin(yaw)]
    const eye = unit([Math.sin(yaw), 0.145, Math.cos(yaw)])
    const up = cross(eye, right)
    // Pull back into the swing plane before the takeaway. Lock framing
    // through impact so the feet, ball and target don't slide on the grass.
    const zoom = 1 + 0.19 * (1 - ease(seconds / 0.73)) + (settleZoom - 1) * settle
    const scale = 1.78 * zoom
    const x = near ? 260 : 292
    const y = 470
    // Track the projected ball with a slight lag. Limit the pan on short
    // shots so the camera cannot pass the ball and make it fly backwards.
    const crop = 960 - wide
    let origin = crop * 0.042
    let follow = 0
    if (after > 0) {
      const span = mix(x, hit.endX, settleZoom) - hit.startX
      const progress = clamp((mix(x, point.x, zoom) - hit.startX) / span)
      follow = progress * (1 - 0.36 * (1 - progress) ** 2)
      origin += Math.min(crop * 0.57, span * 0.70) * follow
    }
    const camera = { right, eye, up, scale, x, y }
    const screen = { right, eye, up, scale: scale * ratio, x: (x - origin) * ratio, y: y * ratio }
    return { camera, screen, ratio, origin, follow, zoom }
  }
  function surface(w, h) {
    const layer = document.createElement('canvas')
    layer.width = w
    layer.height = h
    return layer.getContext('2d')
  }

  // A light depth-of-field pass for the distant landscape. Keep the turf
  // detailed at the player's feet, then pull focus to the flag during flight.
  function backdrop(course) {
    const layer = surface(960, 540)
    const soft = surface(215, 121)
    soft.drawImage(course, 0, 0, 215, 121)
    if ('filter' in layer) layer.filter = 'blur(2px)'
    layer.drawImage(soft.canvas, -4, -3, 968, 546)
    layer.filter = 'none'
    layer.fillStyle = '#1b444729'
    layer.fillRect(0, 0, 960, 540)
    const fade = layer.createLinearGradient(0, 300, 0, 430)
    fade.addColorStop(0, 'black')
    fade.addColorStop(1, 'transparent')
    layer.globalCompositeOperation = 'destination-in'
    layer.fillStyle = fade
    layer.fillRect(0, 0, 960, 540)
    return layer.canvas
  }
  function castShadow(ctx, camera, p, shadow) {
    const project = (point) =>
      position(camera, [point[0] - 0.148 * point[1], 0, point[2] - 0.704 * point[1]])
    const s = shadow
    s.setTransform(0.5, 0, 0, 0.5, 0, -187)
    s.clearRect(0, 374, 960, 166)
    s.strokeStyle = '#102d2a'
    s.lineCap = 'round'
    s.lineJoin = 'round'
    function stroke(r, ...points) {
      s.beginPath()
      for (const a of points) s.lineTo(...project(a))
      s.lineWidth = r * camera.scale
      s.stroke()
    }
    stroke(27, p.pelvis, p.chest)
    stroke(17, p.chest, p.head)
    stroke(21, p.head, along(p.head, p.gaze[2], 4))
    for (const leg of p.legs) {
      stroke(15, leg.socket, leg.knee, leg.ankle)
      stroke(10, along(leg.base, leg.shoe[2], -5), along(leg.base, leg.shoe[2], 16))
    }
    for (const arm of p.arms) stroke(9, arm.shoulder, arm.elbow, arm.hand)
    stroke(1.65, p.club.grip, p.club.sweet)
    stroke(4, p.club.hosel, p.club.sweet)
    ctx.globalAlpha = 0.3
    ctx.drawImage(s.canvas, 0, 374, 960, 166)
    ctx.globalAlpha = 1
    for (const leg of p.legs) {
      const [x, y] = project(along(leg.base, leg.shoe[2], leg.side === 1 ? 6 : 15))
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(leg.side === 1 ? 38 : 28, 6.2)
      const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
      shade.addColorStop(0, '#1b2615ad')
      shade.addColorStop(1, '#1b261500')
      ctx.fillStyle = shade
      ctx.fillRect(-1, -1, 2, 2)
      ctx.restore()
    }
  }

  // A short shutter exposure for the fast-moving club. Every point comes
  // from the same swing as the visible shaft; no painted, fixed-path arc.
  function release(ctx, camera, t, form) {
    if (t < -0.19 || t > 0.29) return
    const alpha = ease((t + 0.19) / 0.17) * ease((0.29 - t) / 0.26)
    const trace = []
    for (let i = 0; i <= 11; i++) trace.push(iron(t - (11 - i) * 0.002, form))
    for (let i = 1; i < trace.length; i++) {
      const a = trace[i - 1],
        b = trace[i]
      ctx.fillStyle = 'rgba(248,255,240,' + ((0.19 * i) / 11) * alpha + ')'
      ctx.beginPath()
      for (const k of [a, b]) ctx.lineTo(...position(camera, k.sweet))
      for (const k of [b, a]) ctx.lineTo(...position(camera, along(k.grip, k.shaft, 16)))
      ctx.fill()
      ctx.strokeStyle = 'rgba(255,255,227,' + (0.68 * alpha * i) / 11 + ')'
      ctx.lineWidth = 3.5
      ctx.beginPath()
      ctx.moveTo(...position(camera, a.sweet))
      ctx.lineTo(...position(camera, b.sweet))
      ctx.stroke()
    }
  }

  // Air time and run share one clock. A fade lands softly, while a low
  // stinger gets down early and uses more of the same green to roll out.
  const stock = { curve: 0, height: 1, carry: 1.68, run: 14, bounce: 6 }
  const shapes = {
    draw: { curve: 65, height: 0.93, carry: 1.62, run: 19, bounce: 5 },
    fade: { curve: -60, height: 1.09, carry: 1.78, run: 7, bounce: 4 },
    stinger: { curve: 0, height: 0.62, carry: 1.43, run: 29, bounce: 3 },
  }

  // Power and accuracy determine carry and dispersion in free practice.
  // A scored shot already has a result. Its arc may change but the endpoint
  // must still describe exactly that result, including a sunk near-pin shot.
  function shot(hole, form, { score, aggressive = true, near, shape }) {
    const [cupX, cupY] = near?.pin || cups[hole]
    const target = near && practiceTarget(hole, near)
    const short = 78 * clamp((1.13 - form.speed) / 0.52)
    const side = hole === 1 ? -1 : 1
    const miss = 20 * form.drift ** 1.35 * side
    let dx, dy
    if (target) {
      dx = target.dx
      dy = target.dy - 3
    } else if (score != null) {
      ;[dx, dy] = score === -1 ? [6, 2] : score === 0 ? [-36, 12] : [-111, 32]
    } else {
      // Keep lateral misses perpendicular to the carry line.
      dx = -short + miss * 0.42
      dy = short * 0.42 + miss - 3
    }
    const endX = cupX + dx
    const endY = cupY + dy
    const arc = Object.hasOwn(shapes, shape) ? shapes[shape] : stock
    const [startX, startY] = position(framing(impact, 960, 540, near).camera, ball)
    // Loft is a projected height. Compensate for the slope under the apex
    // so even a trained fade over a raised green stays inside the sky.
    const rise = (aggressive ? 232 : 212) + (form.speed - 0.85) * 54
    const loft = (rise + (endY - 300) * 0.53) * arc.height
    // Keep some dispersion from accuracy without reversing a deliberate curve.
    const bend = arc.curve + 46 * form.drift * side * (arc === stock ? 1 : 0.23)
    const pace = 0.4 + 0.4 * form.speed
    return { cupX, cupY, target, startX, startY, endX, endY, loft, bend, pace, arc }
  }

  // Work in the painting's coordinates for the entire path, including the
  // tracer. Apply the camera once, just as for the flag and the green.
  function flight({ startX, startY, endX, endY, loft, bend, pace, arc }, time) {
    const f = clamp(time / arc.carry)
    const progress = Math.expm1(-pace * f) / Math.expm1(-pace)
    const curve = 2 * progress * (1 - progress) * bend
    const lift = 4 * loft * f * (1 - f) * (0.84 + 0.32 * f)
    const roll = clamp((time - arc.carry) / (travel - arc.carry))
    const remaining = arc.run * (1 - roll) ** 2
    // Two progressively shorter, lower hops, then only rolling resistance.
    const hop = roll < 0.42 ? roll / 0.42 : clamp((roll - 0.42) / 0.21)
    const bounce = 4 * hop * (1 - hop) * arc.bounce * (roll < 0.42 ? 1 : 0.25)
    const ground = mix(startY, endY + remaining / 3, progress)
    return {
      x: mix(startX, endX - remaining, progress) + curve,
      y: ground - lift - bounce,
      r: (1.78 * 2.45) / (1 + 0.64 * progress),
      ground,
    }
  }

  function scene(canvas, course, player, hole, options) {
    const c = canvas.getContext('2d')
    const { draw, oval, local } = artist(c)
    const { near, form } = options
    const model = swingPlayer(player, form.stats)
    const soft = backdrop(course)
    const shadow = surface(480, 83)
    const hit = shot(hole, form, options)
    const { cupX, cupY, target, startX, startY, arc } = hit
    const trail = arc.carry * (arc === stock ? 0.28 : 0.42)

    function paint(seconds) {
      const t = seconds - impact
      const point = flight(hit, t)
      const { camera, screen, origin, ratio, follow, zoom } = framing(
        seconds, canvas.width, canvas.height, near, hit, point,
      )
      const p = at(seconds, form)
      c.save()
      c.setTransform(ratio, 0, 0, ratio, -ratio * origin, 0)
      c.save()
      c.translate(camera.x * (1 - zoom), camera.y * (1 - zoom))
      c.scale(zoom, zoom)
      c.drawImage(course, 0, 0, 960, 540)
      c.globalAlpha = (near ? 0.53 : 1) * (1 - follow)
      c.drawImage(soft, 0, 0)
      c.globalAlpha = 1
      if (target) rings(c, cupX, cupY, target, near.limit ?? 3)
      if (near?.partner) {
        // The partner has already played. Set her gold ball opposite the
        // approach line so a perfect shot never obscures her contribution.
        const x = cupX - (target.rx * near.partner) / 8
        oval(x, cupY + 2, 5, 1.9, '#1e352a99')
        oval(x, cupY - 2, 4.5, 4.5, '#173829')
        oval(x, cupY - 2, 3.5, 3.5, '#ffc431')
        oval(x - 1, cupY - 3.3, 1.8, 1.5, '#fff9d0')
      }
      c.restore()
      castShadow(c, camera, p, shadow)
      release(c, camera, t, form)
      const layer = golfer(model(p), screen, canvas.width, canvas.height)
      c.save()
      c.resetTransform()
      c.drawImage(layer, 0, 0)
      c.restore()

      c.translate(camera.x * (1 - zoom), camera.y * (1 - zoom))
      c.scale(zoom, zoom)
      if (t > 0 && t < 0.42) {
        // A small divot, not a flash over the player's hands.
        for (let i = 0; i < 12; i++) {
          const x = startX + t * (40 + i * 17)
          const y = startY + 5 - ((i % 5) + 2) * t * 33 + 540 * t * t
          if (y < startY + 5) oval(x, y, 3.3, 1.3, i % 2 ? '#bec259' : '#586823', i + t * 10)
        }
      }
      const { x, y, r, ground } = point
      if (t > 0 && t < arc.carry) {
        // Taper by time rather than a straight gradient across the chord.
        // The tail stays faint even where the path curls over the summit.
        const length = Math.min(t, trail)
        const alpha = ease((arc.carry - t) / 0.19)
        let previous = flight(hit, t - length)
        for (let j = 1; j <= 20; j++) {
          const u = j / 20
          const next = flight(hit, t - length * (1 - u))
          c.beginPath()
          c.moveTo(previous.x, previous.y)
          c.lineTo(next.x, next.y)
          c.globalAlpha = u * alpha
          c.lineWidth = 2 + 2 * u
          c.strokeStyle = '#19446438'
          c.stroke()
          c.lineWidth = 0.5 + 2 * u
          c.strokeStyle = '#fffef1df'
          c.stroke()
          previous = next
        }
        c.globalAlpha = 1
      }
      const drop = target?.sunk ? ease((t - travel + 0.07) / 0.09) : 0
      if (drop) {
        c.save()
        c.globalAlpha = 1 - drop
        c.translate(0, 5 * drop)
      }
      if (ground - y < 36) {
        c.save()
        c.globalAlpha *= 1 - (ground - y) / 36
        oval(x, ground + r + 1, r * 1.2, r * 0.4, '#33422899')
        c.restore()
      }
      if (target && t >= arc.carry) {
        oval(x, y, r + 3.2, r + 3.2, '#183737')
        oval(x, y, r + 1.8, r + 1.8, '#fffdf4')
      }
      oval(x, y, r + 0.85, r + 0.85, '#213b5699')
      oval(x, y, r, r, '#ffffff')
      oval(x, y + r * 0.5, r * 0.75, r * 0.37, '#c2dbe4')
      if (drop) c.restore()
      if (target && t >= arc.carry && drop < 1) {
        local(x, ground + 16 + 2 * Math.sin(8 * t), 0, () => {
          c.globalAlpha = (1 - drop) * ease((t - (arc.carry - 0.03)) / 0.08)
          const chevron = 'M0 0 L15 17 L10 22 L0 16 L-10 22 L-15 17Z'
          draw(chevron, null, '#193531', 7)
          draw(chevron, '#ff5330', '#fffbea', 3)
        })
      }
      c.restore()
    }
    paint.contact = impact + arc.carry
    return paint
  }

  return { scene, shot, flight, duration, top, impact, finish, landing, golfer }
})()
