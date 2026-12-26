'use strict'

// Two stationary cameras look along the same flight. The second is beside
// the green, where the roll and the final separation are easier to judge.
const ApproachScene = (() => {
  const { clamp } = Field
  const tau = 2 * Math.PI
  function flag(c, x, y, h, wind, time, cup) {
    if (cup) Green.cup(c, x, y, cup, cup * 0.37)
    c.save()
    c.translate(x, y)
    c.scale(h / 100, h / 100)
    c.lineCap = 'round'
    c.strokeStyle = '#19210e65'
    c.lineWidth = 2
    c.beginPath()
    c.moveTo(0, 0)
    c.lineTo(115, 19)
    c.stroke()
    c.strokeStyle = '#2e241da6'
    c.lineWidth = 2.6
    c.beginPath()
    c.moveTo(0, 0)
    c.lineTo(0, -100)
    c.stroke()
    c.strokeStyle = '#f9f4dd'
    c.lineWidth = 1.35
    c.stroke()
    if (!cup) {
      c.fillStyle = '#222d1c'
      c.beginPath()
      c.ellipse(0, 0, 3.2, 0.92, 0, 0, tau)
      c.fill()
    }
    if (wind < 0) c.scale(-1, 1)
    const red = c.createLinearGradient(0, 0, 32, 0)
    red.addColorStop(0, '#fff3db')
    red.addColorStop(0.07, '#df644a')
    red.addColorStop(0.3, '#b83420')
    red.addColorStop(0.6, '#ff774f')
    red.addColorStop(0.83, '#c4432a')
    red.addColorStop(1, '#f4734b')
    c.fillStyle = red
    const breeze = clamp(Math.abs(wind) / 7)
    const fold = (1 + 3 * breeze) * Math.sin(time * (4 + 5 * breeze))
    c.beginPath()
    c.moveTo(0, -99)
    c.bezierCurveTo(10, -101, 19, -92 + fold, 32, -96 + fold)
    c.lineTo(30, -79 + fold)
    c.bezierCurveTo(17, -76 + fold, 10, -84, 0, -81)
    c.fill()
    c.restore()
  }

  function sight(c, x, y, w) {
    const r = w * 0.015
    c.save()
    c.shadowColor = '#0a1816'
    c.shadowBlur = r * 0.45
    c.strokeStyle = '#fff4ce'
    c.lineWidth = Math.max(1.4, r * 0.2)
    c.beginPath()
    for (const direction of [1, -1]) {
      c.moveTo(x + r * 0.5 * direction, y)
      c.lineTo(x + r * 1.72 * direction, y)
      c.moveTo(x, y + r * 0.5 * direction)
      c.lineTo(x, y + r * 1.72 * direction)
    }
    c.stroke()
    c.restore()
  }

  function create(view, ready, golfer = state) {
    const { canvas, ctx: c } = view
    const player = g.normalizePlayer(golfer.player)
    const renderGolfer = c && FieldPlayer.create(player, SwingMotion.form(player, golfer))
    let course,
      green,
      aim = 0,
      depth = 0,
      wind = 0,
      shot,
      time = 0,
      redraw = true
    let finishAt, arrival, strike
    function geometry() {
      const w = canvas.width,
        h = canvas.height
      const short = canvas.clientHeight < 710
      const y = h * Math.min(view.maxY, short ? 0.66 : 0.708)
      const stature = Math.min(w * 0.855, h * (short ? 0.394 : 0.427), y - 0.23 * h)
      return { w, h, stature, x: w * 0.566, y }
    }

    // Project world positions with perspective. The scope has a narrower
    // vertical angle than the breathing room around the golfer at address.
    function drawFairway() {
      const { w, h, x, y, stature } = geometry()
      const [px, py] = Field.landscape(c, course, 0.667, 0.353, 0.671, 0.352)
      flag(c, px, py, 0.057 * h, wind, time)
      if (!shot) {
        const tx = px + aim * w * 0.0124
        const ty = py - h * 0.043 - clamp(depth, -20, 20) * h * 0.001
        Field.guide(c, x, y, tx, ty, w)
        sight(c, tx, ty, w)
      }
      const r = renderGolfer(c, time, x, y, stature)
      if (time <= Swing.impact || !shot) return Green.ball(c, x, y, r)
      const t = (time - Swing.impact) / arrival
      // Frame the height of the shot below the wind indicator, including
      // high-lofted clubs. Keep the measured trajectory and timing intact.
      const headroom = canvas.clientHeight < 710 ? 0.165 : 0.19
      const vertical = Math.min(0.0102, headroom / shot.height)
      const project = (t) => {
        const p = shot.point(t)
        const d = p.z / shot.distance
        const f = (d * 3) / (1 + 2 * d)
        return {
          x: x + (px - x) * f + (p.x * w * 0.0124 * 3) / (1 + 2 * d),
          y: y + (py - y) * f - (p.y * h * vertical * 3) / (1 + 2 * d),
          r: r / (1 + 2 * d),
        }
      }
      const end = project(t)
      const start = Math.max(0, t - 0.38)
      const from = project(start)
      const line = c.createLinearGradient(from.x, from.y, end.x, end.y)
      line.addColorStop(0, '#fffde500')
      line.addColorStop(0.6, '#fff1b2db')
      line.addColorStop(1, 'white')
      c.save()
      c.beginPath()
      for (let i = 0; i <= 32; i++) {
        const point = project(start + ((t - start) * i) / 32)
        c.lineTo(point.x, point.y)
      }
      c.shadowColor = '#13200fa6'
      c.shadowBlur = 5
      c.strokeStyle = line
      c.lineWidth = w * 0.0044
      c.stroke()
      c.restore()
      Green.ball(c, end.x, end.y, end.r, t * 200, 0)
    }

    function drawGreen() {
      const { w, h } = geometry()
      const t = clamp((time - Swing.impact) / arrival)
      const p = shot.point(t)
      Field.landscape(c, green, 0.5, 0.31, 0.5, 0.304)
      const width = Math.max(7.5, Math.abs(shot.error) * 1.4, Math.abs(shot.depth) * 0.94)
      const pinX = w * (0.5 - (0.18 * shot.error) / width)
      const pinY = h * 0.399
      const scale = (w * 0.44) / width
      const m = p.z - shot.distance
      const zoom = 1 / (1 + clamp((m / width) * 0.13, -0.49, 0.4))
      const cup = clamp(w * 0.026, 8, 22)
      // The enlarged cup must not swallow a close miss. Magnify the final
      // few centimetres on the ground plane, keeping the direction intact.
      const gap = Math.hypot(p.x, m)
      const extra = shot.holed ? 0 : Math.max(0, cup * 1.6 - shot.miss * scale)
      const groundScale = scale + extra / Math.max(0.1, shot.miss, gap)
      const x = pinX + p.x * groundScale * zoom
      const floor = pinY - m * groundScale * 0.37 * zoom
      const y = floor - p.y * scale * zoom * 1.35
      const r = (cup * PuttModel.ball * zoom) / PuttModel.cup
      const sunken = shot.holed ? clamp((t - 0.954) / 0.046) : 0
      flag(c, pinX, pinY, h * 0.142, shot.wind, time, cup)
      if (p.y > 0) {
        c.fillStyle = 'rgba(12,24,6,' + clamp(0.5 - p.y * 0.24, 0, 0.5) + ')'
        c.beginPath()
        c.ellipse(x + p.y * scale, floor, r * 1.12, r * 0.37, 0, 0, tau)
        c.fill()
      }
      if (sunken < 1)
        Green.ball(c, x, y - r + sunken * r, r * (1 - sunken), p.z * 3, clamp(1 - p.y * 3))
      canvas.dataset.phase = t >= 1 ? 'rest' : 'landing'
    }
    function draw() {
      if (!c || !course || !green || !view.present()) return
      if (shot && time >= Swing.impact + arrival * 0.584) {
        drawGreen()
      } else {
        drawFairway()
        canvas.dataset.phase = shot ? 'swing' : 'address'
      }
    }
    function loaded() {
      if (!course || !green) return
      draw()
      ready?.()
    }
    view.load('lake', (image) => {
      course = image
      loaded()
    })
    view.load('green', (image) => {
      green = image
      loaded()
    })
    view.onResize(draw)
    return {
      aim(n, z = 0, breeze = 0) {
        if (!shot && n === aim && z === depth && breeze === wind && !redraw) return
        redraw = false
        aim = n
        depth = z
        wind = breeze
        time = 0
        shot = null
        draw()
      },
      play(result, done) {
        shot = result
        wind = shot.wind
        arrival = clamp(shot.flight * 0.64, 2.1, 3.25)
        finishAt = Swing.impact + arrival + 0.18
        const contact = Swing.impact + arrival * shot.carryAt
        const drop = Swing.impact + arrival
        let cupPlayed = false
        strike = false
        view.animate(
          finishAt,
          (t) => {
            if (time < contact && t >= contact && t < contact + 0.12) playCue('grass')
            if (shot.holed && !cupPlayed && t >= drop) {
              playCue('cup')
              cupPlayed = true
            }
            if (time < Swing.impact && t >= Swing.impact) Field.impact()
            time = t
            draw()
            if (!strike && t >= Swing.impact - 0.15) {
              strike = true
              if (t < Swing.impact + 0.06) return swingSound(Swing.impact - t, 'iron')
            }
          },
          () => {
            time = finishAt
            draw()
            if (shot.holed && !cupPlayed) playCue('cup')
            done()
          },
        )
      },
    }
  }
  return { create }
})()
