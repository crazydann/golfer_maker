'use strict'

// The figure is drawn in the plane of the swing, framed on a 960 × 540 course.
// Coordinates are relative to the midpoint of the player's stance.
const Swing = (() => {
  const impact = 1.25
  const duration = 3.65
  const cups = [
    [703, 267],
    [728, 300],
    [722, 290],
  ]
  const radians = Math.PI / 180
  const clamp = (x) => Math.min(1, Math.max(0, x))
  const ease = (x) => x * x * (3 - 2 * x)
  const mix = (a, b, t) => a + (b - a) * t

  // Second, hips (x,y), shoulders (x,y), hands (x,y), shaft angle, body turn.
  // Delay the club's release until the hips and shoulders have already unwound.
  const poses = [
    [0, 0, -148, 20, -228, 51, -135, 63, 0],
    [0.25, 0, -149, 20, -229, 52, -136, 61, 0],
    [0.39, -1, -148, 19, -228, 51, -135, 63, 0],
    [0.61, -5, -147, 11, -229, 5, -131, 101, -0.23],
    [0.78, -7, -147, 6, -231, -45, -151, 164, -0.55],
    [0.92, -8, -148, 1, -232, -77, -217, 248, -0.82],
    [1.04, -7, -149, -1, -233, -65, -291, 324, -1],
    [1.09, -3, -147, 2, -231, -62, -293, 334, -0.98],
    [1.15, 4, -143, 9, -225, -65, -215, 250, -0.54],
    [1.21, 10, -144, 17, -225, 8, -133, 135, -0.08],
    [impact, 13, -147, 20, -229, 52, -135, 63, 0.25],
    [1.3, 17, -152, 21, -236, 102, -182, 1, 0.5],
    [1.38, 20, -155, 19, -242, 109, -255, -69, 0.75],
    [1.51, 22, -158, 13, -246, 54, -303, -149, 0.96],
    [1.68, 23, -159, 10, -247, -14, -276, -212, 1],
    [1.88, 24, -159, 12, -247, -12, -270, -207, 1],
    [2.35, 24, -157, 15, -244, -10, -267, -203, 0.98],
    [duration, 24, -157, 16, -244, -9, -266, -202, 0.97],
  ]

  // Cubic interpolation with tangents scaled to each interval's length.
  function pose(t) {
    const i = poses.findIndex((k) => k[0] >= t)
    if (i < 1) return poses[i === 0 ? 0 : poses.length - 1].slice(1)
    const a = poses[i - 1],
      b = poses[i]
    const prev = poses[i - 2] || a,
      next = poses[i + 1] || b
    const dt = b[0] - a[0],
      f = (t - a[0]) / dt
    return a
      .map((v, j) => {
        const start = (dt * (b[j] - prev[j])) / (b[0] - prev[0])
        const end = (dt * (next[j] - v)) / (next[0] - a[0])
        return mix(v, b[j], ease(f)) + f * (1 - f) * ((1 - f) * start - f * end)
      })
      .slice(1)
  }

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

  function character(ctx, player) {
    const { draw, oval, local } = artist(ctx)
    const male = player.gender === 'male',
      age = Golf.ageTier(player.age)
    const size = player.body - 1
    const ink = '#463630',
      paper = '#fff6df'
    const skin = '#ffc58a',
      tan = '#cc7a54'
    const hair = male
      ? ['#3e3030', '#33292c', '#433332', '#99928c'][age]
      : ['#633823', '#603222', '#503127', '#7b6a62'][age]
    const sheen = age === 3 ? '#ded6c6' : male ? '#785241' : '#b76a36'
    const [shirt, shade, trim] = male
      ? [
          ['#475c94', '#303b66', '#ffedcc'],
          ['#304569', '#222844', '#f2bd51'],
          ['#253f62', '#1e2942', '#f3deb9'],
          ['#1e5847', '#183934', '#f0dfba'],
        ][age]
      : [
          ['#fff1db', '#c8ad9d', '#3a7248'],
          ['#28857b', '#1b554e', '#fce9bf'],
          ['#205f4b', '#143d36', '#ffda8d'],
          ['#9d4148', '#692635', '#f4e6c0'],
        ][age]
    const shorts = male ? '#f4deb4' : age ? '#fcf0d4' : '#3d6955'
    const folds = male ? '#b89c81' : age ? '#ceb6a6' : '#25473e'
    const width = (male ? 31 : 26) + size * 3

    function head(x, y, t) {
      const rise = ease(clamp((t - impact - 0.03) / 0.48))
      const bow = 0.57 - 0.69 * rise
      const wind = 4 * Math.sin(t * 6) - 24 * Math.sin(Math.PI * clamp((t - 1.12) / 0.68))
      local(x + 9 - 6 * rise, y - 33, bow, () => {
        if (!male && age < 2) {
          local(-19, -16, wind * 0.016 - 0.54 + rise * 0.49, () => {
            draw(
              'M5 0 Q-7 -22 -25 -9 C-45 -1 -30 22 -54 36 Q-43 34 -39 28 Q-48 49 -31 58 Q-39 45 -23 33 Q-17 30 -16 19 Q-10 32 -21 41 Q-3 35 -6 11 L0 5',
              hair,
              ink,
            )
            draw(
              'M-3 -7 C-28 -17 -25 5 -34 20 Q-38 27 -44 31 C-20 23 -31 0 -3 -7 M-14 1 Q-12 24 -29 33 Q-19 22 -14 1',
              sheen,
            )
            const bowColor = age ? '#ffbd4d' : '#649052'
            draw('M0 -2 Q-17 -23 -21 -8 L-18 1 L-30 13 L-15 10 L-12 27 L1 0Z', bowColor, ink, 1.2)
            draw('M-1 0 L-15 -6 L-7 2 L-11 15Z', '#5b3a3380')
          })
        }
        draw('M-15 9 L-17 31 L1 38 L9 29 L5 11Z', tan, ink)
        draw(
          'M-18 -8 C-14 -32 19 -27 21 -7 L21 2 Q23 6 26 8 L22 10 L20 17 Q19 24 14 23 L4 21 L-8 15Z',
          skin,
          ink,
        )
        draw('M-10 -11 L21 -10 L20 -4 L11 -3 L6 8 L0 10 L-3 22 L-13 12Z', '#e69665')
        if (rise < 0.68) {
          draw('M12 -3 Q15 -5 19 -3 M13 2 Q16 0 19 2 M21 14 L17 14', null, ink, 1.1)
          oval(17, 3, 1.65, 2.8, ink)
          oval(17.6, 2.2, 0.6, 0.8, 'white')
          oval(13, 9, 3.5, 1.35, '#ec9165')
        }
        const side = (male ? 2 : 5) + 15 * rise
        draw(
          `M22 -10 Q14 -6 ${side} 9 L${side - 1} 4 L${side - 4} 14 Q${side - 10} 29 -21 17 L-26 18 L-21 12 L-30 9 L-25 6 Q-39 -28 -8 -30 Q16 -34 22 -10`,
          hair,
          ink,
        )
        if (!male && age >= 2) {
          draw(
            'M-19 -18 Q-42 -7 -34 12 Q-43 10 -47 5 Q-39 25 -18 23 L-9 27 L-15 15 Q-24 12 -19 -18',
            hair,
            ink,
          )
        }
        draw(
          'M-27 -5 Q-27 -27 -6 -28 Q-20 -23 -27 -5 M-22 4 Q-17 11 -7 9 Q-12 14 -22 4 M-17 -15 Q-9 -29 11 -21 Q-2 -22 -17 -15',
          sheen,
        )
        if (rise < 0.72) {
          oval(side - 3, 8, 4.5, 6, skin)
          draw(`M${side - 5} 6 q3 -3 3 2 l-1 2`, null, tan, 1.4)
        }
        const cap = male && age === 2 ? '#364e72' : male && age === 3 ? '#d3b992' : paper
        if (male && age !== 1) {
          draw('M-28 -4 Q-31 -32 -7 -33 Q17 -34 21 -13 L14 -8Z', cap, ink)
          draw('M-7 -32 Q5 -29 5 -13 M-25 -11 Q-21 -27 -7 -32', null, '#816a6e', 0.9)
          oval(-6, -33, 3, 2, ink)
        }
        draw('M-27 1 L-29 -7 Q-1 -19 20 -15 L21 -9 C31 -9 38 -6 38 -4 Q38 -2 18 -5 L11 -7Z', cap, ink)
        draw('M-28 -1 Q-12 -8 14 -10 L37 -5 L20 -5 L13 -7 L-27 1Z', male ? shade : '#aa9178')
        draw('M-27 -6 Q-12 -12 1 -12', null, '#ffefb7', 1.9)
      })
    }

    // Tapered limbs are drawn along the bones, with a second ink wash on their underside.
    function limb(x, y, u, v, r, s, color, shadow) {
      const length = Math.hypot(u - x, v - y)
      local(x, y, Math.atan2(y - v, x - u) + Math.PI / 2, () => {
        draw(
          `M${-r} 0 Q${-r - 2} ${length * 0.32} ${-s} ${length} Q0 ${length + s} ${s} ${length} Q${r + 1} ${length * 0.36} ${r} 0 Q0 ${-r * 1.5} ${-r} 0`,
          color,
          ink,
          1.35,
        )
        draw(
          `M${r - 1} 0 Q${r} ${length * 0.29} ${s - 0.6} ${length} L${s * 0.14} ${length} Q${r * 0.82} ${length * 0.37} ${r * 0.05} 0Z`,
          shadow,
        )
      })
    }

    function leg(x, y, front, pivot) {
      const kx = front ? 40 - 6 * pivot : -24 + 43 * pivot
      const ky = front ? -82 : -70 - 9 * pivot
      const ax = front ? 38 : -37 + 16 * pivot
      const ay = front ? -26 : -12 - 11 * pivot
      const thick = size * 1.7 + (male ? 1 : 0)
      limb(x, y, kx, ky, 16 + thick, 10 + thick, skin, tan)
      limb(kx, ky, ax, ay, 10 + thick, 6 + thick * 0.6, skin, tan)
      oval(kx, ky, 9 + thick, 9, skin)
      oval(kx - 5, ky + 1, 2, 3, '#ffe2b2')
      limb(kx * 0.36 + ax * 0.64, ky * 0.36 + ay * 0.64, ax, ay, 9 + thick, 7, paper, '#bcad9b')
      local(ax, ay, front ? 0 : pivot * 1.11, () => {
        draw('M-9 -3 Q-4 1 6 -5 L13 1 Q25 4 22 11 Q6 14 -11 11Z', paper, ink)
        draw('M-10 3 L-3 5 L5 0 L-1 8 L-11 7Z M-10 10 L21 9 L21 11 L-10 12Z', shade)
        draw('M5 0 L1 3 M9 2 L5 5 M13 4 L10 6', null, ink, 1)
      })
    }

    function arm(x, y, hx, hy, near, finish) {
      const length = Math.max(1, Math.hypot(hx - x, hy - y))
      const elbow = Math.min(44, Math.sqrt(Math.max(0, 53 ** 2 - length ** 2 / 4)))
      const bend = elbow * (near ? 0.9 : 0.28) * Math.tanh((hx - x + 7) / 24)
      const ex = mix((x + hx) * 0.5 - ((hy - y) * bend) / length, x + 47, finish)
      const ey = mix((y + hy) * 0.5 + ((hx - x) * bend) / length, y + 12, finish)
      const r = (male ? 10 : 8.7) + 1.5 * size
      limb(x, y, ex, ey, r + 2, r, skin, tan)
      limb(ex, ey, hx, hy, r, 5.6, skin, tan)
      oval(ex, ey, r - 0.5, r * 0.92, skin)
      const sleeve = Math.max(0.32, Math.min(0.74, 30 / Math.hypot(ex - x, ey - y)))
      const sx = mix(x, ex, sleeve),
        sy = mix(y, ey, sleeve)
      limb(x, y, sx, sy, r + 5, r + 3, shirt, shade)
      local(sx, sy, Math.atan2(ey - y, ex - x) - Math.PI / 2, () => {
        draw(`M${-r - 3} -5 Q0 0 ${r + 3} -5 L${r + 3} 0 Q0 6 ${-r - 3} 0Z`, trim, ink, 1)
      })
    }

    function torso(x, y, sx, sy, turn) {
      const bend = Math.atan2(sx - x, y - sy)
      const h = Math.hypot(sx - x, y - sy)
      local(x, y, bend, () => {
        ctx.scale(width / 28, h / 84)
        draw(
          'M-24 1 L-27 -6 L-23 -12 C-34 -41 -33 -70 -26 -83 Q-16 -96 7 -95 Q27 -95 28 -76 Q36 -51 21 -20 L23 -13 L21 -7 L23 0Z',
          shirt,
          ink,
        )
        draw(
          'M-26 -81 L-21 -54 L-23 -44 L-11 -24 L-21 -31 L-15 -14 L6 -15 L-23 -8 L-24 -15 Q-35 -60 -26 -81 M25 -76 Q32 -49 18 -20 L0 -12 L18 -34 L-5 -29 L16 -40Z',
          shade,
        )
        draw('M-20 -83 Q-31 -74 -25 -57 M-24 -9 L-17 -1 L-3 -5', null, '#ffefbc', 1.7)
        draw('M-7 -79 Q-1 -77 5 -79 M-14 -19 L-6 -17', null, shade, 1.3)
        draw('M-21 -91 L-13 -101 L10 -100 L22 -89 L16 -82 L-5 -90Z', trim, ink)
        draw('M-24 -4 Q0 1 23 -4 L24 5 L-25 6Z', '#653f2e', ink)
        draw('M-18 -5 L-18 6 M9 -3 L9 7', null, shorts, 4)
        if (male) {
          draw('M-24 4 Q0 7 24 3 L36 56 L4 58 L0 34 L-5 65 L-35 64Z', shorts, ink)
          draw(
            'M-24 5 L-29 53 L-14 14 L-19 34 L4 11 L-2 21 L-5 64 L0 34 L5 58 L11 56 L10 23 L24 41 L17 17 L27 12 L24 4Z',
            folds,
          )
          draw('M-22 13 L-7 15 L-10 24 L-20 23Z', null, ink, 0.9)
        } else {
          const flare = turn * 13
          draw(`M-24 3 Q0 7 23 3 L${41 + flare} 48 Q3 59 ${-40 + flare} 48 Q-34 32 -24 3`, shorts, ink)
          for (const x of [-25, -12, 4, 20]) {
            draw(`M${x * 0.78} 9 L${x * 1.46 + flare} 49 l9 1Z`, folds)
          }
          draw(`M${-37 + flare} 44 Q3 54 ${38 + flare} 44`, null, age ? trim : '#f7dda1', 2)
        }
      })
    }

    function club(x, y, a) {
      local(x, y, a * radians, () => {
        draw('M-16 0 H133', null, '#2d292e', 3.7)
        draw('M8 -.7 H131', null, '#fffaea', 1.55)
        draw('M-16 0 H16', null, '#413333', 6.2)
        draw('M129 1 L129 -6 Q132 -18 140 -13 Q145 -9 137 2Z', '#364453', ink)
        draw('M131 -7 Q134 -16 138 -11 L137 -5Z', '#b0c3cc')
        draw('M-6 -6 Q1 -9 5 -6 L8 4 L-4 8 Q-9 6 -6 -6', paper, ink)
        draw('M2 -6 Q11 -9 14 -3 L14 4 L7 7 L2 4Z', skin, ink)
        draw('M7 -5 L7 1 M10 -3 L10 2', null, tan, 1)
      })
    }

    return (t) => {
      const [x, y, sx, sy, hx, hy, a, turn] = pose(t)
      const pivot = ease(clamp((t - 1.12) / 0.45))
      const spread = width * (0.66 - 0.45 * Math.abs(turn))
      const tilt = turn * 13
      const follow = t > 1.51
      const finish = ease(clamp((t - 1.41) / 0.24))
      local(246, 463, 0, () => {
        oval(-33, -1, 98, 11, '#36432a61', -0.12)
        oval(38, -15, 25, 4, '#43422680')
        oval(-34, 0, 26, 5, '#43422680')
        leg(x + 14, y + 13, true, pivot)
        leg(x - 15, y + 13, false, pivot)
        if (follow) club(hx, hy, a)
        arm(sx + spread, sy + tilt, hx, hy, false, 0)
        torso(x, y, sx, sy, turn)
        head(sx, sy, t)
        arm(sx - spread, sy - tilt, hx + 3, hy + 2, true, finish)
        if (!follow) club(hx, hy, a)
      })
    }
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
    const along = metres / 8
    return { rx, ry, sunk, dx: rx * along * 0.5, dy: -ry * along * Math.sin(60 * radians) }
  }

  function rings(c, x, y, { rx, ry }) {
    c.save()
    for (const [radius, color] of [
      [8, '#fffef2ed'],
      [3, '#ffda45'],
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

  function scene(canvas, course, player, hole, score, aggressive, near) {
    const c = canvas.getContext('2d')
    const { draw, oval, local } = artist(c)
    const golfer = character(c, player)
    const [cupX, cupY] = cups[hole]
    const target = near && practiceTarget(hole, near)
    const endX = cupX + (target ? target.dx : score === -1 ? 6 : score === 0 ? -36 : -111)
    const endY = cupY + (target ? target.dy - 3 : score === -1 ? 2 : score === 0 ? 12 : 32)
    const loft = (aggressive ? 203 : 155) - 10 * hole
    const flight = (t) => {
      // Perspective compresses both distance and height as the ball recedes.
      const p = clamp(t / 1.25)
      const depth = 1 + 1.25 * p
      const progress = (2.25 * p) / depth
      const roll = clamp((t - 1.25) / 0.42)
      const bounce = Math.abs(Math.sin(2 * Math.PI * roll)) * 17 * (1 - roll)
      const run = (1 - roll) ** 2
      const ground = target ? endY + 5 * run : endY
      return [
        mix(362, endX - 15, progress) + 15 * (1 - run),
        mix(446, ground, progress) - (4 * loft * p * (1 - p)) / depth - bounce,
        6.2 / depth,
        ground,
      ]
    }
    return (seconds) => {
      const t = seconds - impact
      c.drawImage(course, 0, 0, 960, 540)
      if (target) rings(c, cupX, cupY, target)

      // Light moving over the water, or dust caught in the sunbeams under the pines.
      for (let i = 0; i < 38; i++) {
        const phase = i * 132.7
        const glint = Math.max(0, Math.sin(phase + seconds * ((i % 4) + 1.8)))
        if (glint === 0) continue
        const x = 18 + ((i * 71) % 243) + Math.sin(phase + t) * 6
        const y = [243, 108, 315][hole] + ((i * 19) % 26) + 10 * Math.sin(phase)
        if (hole === 1) {
          oval(x + 12 * t, y + 3 * i - 12 * t, 2 * glint, 2 * glint, '#fffacfce')
        } else {
          oval(x, y, 7 * glint, 0.83, hole ? '#ffe496' : '#fffceb')
          if (i % 4 === 0) oval(x, y, 0.8, 5 * glint, '#fffde7')
        }
      }
      // A few leaves on the breeze, with independent drift and tumbling.
      for (let i = 0; i < (hole === 2 ? 17 : 8); i++) {
        const x = ((seconds * (85 + 15 * i) + 314 * i) % 1090) - 60
        const y = 30 + 41 * (i % 9) + 45 * Math.sin(i * 2 + t * 1.8)
        local(hole === 2 ? 960 - x : x, y, i + t * 2, () => {
          c.scale(1, Math.cos(t * 3 + i))
          if (hole === 2) {
            draw('M-7 -4 Q-6 -7 6 -1 Q3 8 -8 3 L-6 0Z', '#ffdad7', '#ee9a9e', 0.8)
            draw('M-7 2 Q-2 0 5 -1 Q-3 5 -7 2', '#f5a5a8')
            return
          }
          draw('M-10 0 Q-2 -9 11 0 Q2 6 -10 0', i % 2 ? '#8db542' : '#ffe193')
          draw('M-9 0 Q0 0 11 0 Q2 7 -9 0', '#768329a0')
        })
      }

      // Sweep the highlights along the actual path of the club head.
      if (t > -0.08 && t < 0.3) {
        c.save()
        c.globalAlpha = Math.sin((Math.PI * (t + 0.08)) / 0.38)
        for (const [length, width] of [
          [133, 4],
          [120, 1.4],
        ]) {
          for (let i = 0; i <= 20; i++) {
            const [, , , , x, y, angle] = pose(seconds - 0.09 + i * 0.0045)
            const a = angle * radians
            const px = 246 + x + length * Math.cos(a),
              py = 463 + y + length * Math.sin(a)
            if (i === 0) {
              c.beginPath()
              c.moveTo(px, py)
            } else c.lineTo(px, py)
          }
          c.lineWidth = width
          c.strokeStyle = '#fffbd5be'
          c.stroke()
        }
        c.restore()
      }
      golfer(seconds)
      const tip = clamp(t / 0.28)
      local(362 + 31 * tip, 460 - 16 * 4 * tip * (1 - tip), tip * 4.6, () => {
        draw('M-3 -8 H3 L0 1Z', '#f5f5ef', '#625f36', 1)
      })
      if (t > 0 && t < 0.48) {
        for (let i = 0; i < 16; i++) {
          const x = 357 + t * (48 + i * 18)
          const y = 451 - ((i % 5) + 2) * t * 34 + 460 * t * t
          if (y < 452) oval(x, y, 4, 1.4, i % 2 ? '#f1dc6f' : '#668136', i + t * 10)
        }
      }
      if (t > 0 && t < 1.61) {
        const [x, y] = flight(t)
        const [u, v] = flight(t - 0.36)
        const stroke = c.createLinearGradient(u, v, x, y)
        stroke.addColorStop(0, '#fffac400')
        stroke.addColorStop(1, '#fffff1')
        let d = 'M' + u + ' ' + v
        for (let j = 1; j <= 18; j++)
          d +=
            ' L' +
            flight(t - 0.36 + 0.02 * j)
              .slice(0, 2)
              .join(' ')
        draw(d, null, stroke, 4.5)
      }
      const [x, y, r, ground] = flight(t)
      const drop = target?.sunk ? ease(clamp((t - 1.6) / 0.09)) : 0
      if (drop) {
        c.save()
        c.globalAlpha = 1 - drop
        c.translate(0, 5 * drop)
      }
      if (t < 0 || t > 1.22) oval(x, t < 0 ? 459 : ground + 4, r * 1.2, 2, '#44472e75')
      if (t > 0 && t < 1.7) oval(x, y, r * 2.1, r * 2.1, '#ffec936e')
      if (target && t >= 1.25) {
        oval(x, y, r + 3.2, r + 3.2, '#183737')
        oval(x, y, r + 1.8, r + 1.8, '#fffdf4')
      }
      oval(x, y, r + 1.2, r + 1.2, '#213b5685')
      oval(x, y, r, r, '#ffffff')
      oval(x, y + r * 0.5, r * 0.75, r * 0.37, '#c2dbe4')
      if (drop) c.restore()
      for (const [at, cx, cy] of [
        [0, 363, 447],
        [1.66, endX, endY],
      ]) {
        const p = (t - at) / 0.34
        if (p < 0 || p > 1) continue
        local(cx, cy, 0, () => {
          c.globalAlpha = 1 - p
          for (let i = 0; i < 9; i++) {
            c.rotate((2 * Math.PI) / 9)
            oval(16 + p * 50, 0, 17 * (1 - p), 2, '#fff6b9')
          }
        })
      }
      if (target && t >= 1.25 && drop < 1) {
        // Point up from the turf so a close shot never hides the flag.
        local(x, ground + 16 + 3 * Math.sin(8 * t), 0, () => {
          c.globalAlpha = (1 - drop) * ease(clamp((t - 1.22) / 0.08))
          const chevron = 'M0 0 L15 17 L10 22 L0 16 L-10 22 L-15 17Z'
          draw(chevron, null, '#193531', 7)
          draw(chevron, '#ff5330', '#fffbea', 3)
        })
      }
    }
  }

  return { scene, duration, impact }
})()
