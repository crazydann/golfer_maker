// Club Jobs · a local, one-club cleaning shift. All illustrations are procedural.
function wedge(root, api) {
  const turn = Math.max(0, Math.floor(api.round || 0))
  const [degree, model] = [
    [56, '샌드 웨지'],
    [52, '갭 웨지'],
    [60, '로브 웨지'],
    [54, '샌드 웨지'],
    [58, '로브 웨지'],
  ][turn % 5]
  root.innerHTML = `
    <style>
      .wg-board{display:flex;flex:1;min-height:0;position:relative;overflow:hidden;background:#133d30}
      .wg-stage{position:absolute;inset:0;width:100%;height:100%;cursor:crosshair;touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
      .wg-head{position:absolute;left:0;top:0;right:0;display:flex;gap:14px;justify-content:space-between;align-items:center;padding:19px 5.5% 30px;color:#fff9ec;pointer-events:none;background:linear-gradient(#051b16ab,transparent)}
      .wg-model{font-size:16px;line-height:1.28;font-weight:620;letter-spacing:-.02em;display:flex;gap:8px;align-items:center;text-shadow:0 2px 7px #061b0f}
      .wg-model b{font:400 33px/1 Georgia,serif;letter-spacing:-.06em;color:#f9df9d}
      .wg-percent{width:38%;max-width:149px;text-shadow:0 1px 4px #041814,0 1px 9px #041814}
      .wg-label{display:flex;align-items:center;justify-content:space-between;gap:4px;font-size:14px;font-weight:560;color:#f4f4e9}
      .wg-counter{font-variant-numeric:tabular-nums;font-weight:700;font-size:17px;color:#ffdfa0}
      .wg-track{height:4px;margin-top:7px;border-radius:20px;overflow:hidden;background:#d4eee44d;box-shadow:0 1px 4px #04181496}
      .wg-fill{display:block;height:100%;width:0;background:#ffda90;transition:width 100ms linear}
      .wg-foot{flex:none;background:linear-gradient(#10332b,#08221e);padding:15px 5% max(15px,env(safe-area-inset-bottom));text-align:center;color:#f8f5e9;border-top:1px solid #e4cc873b}
      .wg-hint{font-weight:540;letter-spacing:-.025em;font-size:clamp(15px,4.3vw,17px);margin:0 0 13px;line-height:1.32;word-break:keep-all}
      .wg-foot button{width:100%;min-height:50px;display:flex;align-items:center;justify-content:center;gap:9px;font-size:16px}
      .wg-foot button[hidden]{display:none!important}
      @media(prefers-reduced-motion:reduce){.wg-fill{transition:none}}
    </style>
    <div class="wg-board">
      <canvas class="wg-stage" role="img" aria-label="흙이 묻은 ${model}. 직접 문지르거나 아래의 한 줄 닦기로 청소하세요."></canvas>
      <div class="wg-head">
        <div class="wg-model"><b>${degree}°</b>${model}</div>
        <div class="wg-percent">
          <div class="wg-label">세척률 <span class="wg-counter">0%</span></div>
          <div class="wg-track" role="progressbar" aria-label="세척률" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i class="wg-fill"></i></div>
        </div>
      </div>
    </div>
    <div class="wg-foot">
      <div class="wg-hint" role="status">흙 묻은 곳을 문지르거나 톡톡 눌러요</div>
      <button class="wg-assist quiet" data-analytics-id="wedge-assist"><svg aria-hidden="true" width="22" height="20" viewBox="0 0 22 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M2 8h18v4H2zM4 12l-2 5h18l-2-5m-7 0v5m-4-5-1 5m9-5 1 5M9 8V4a2 2 0 1 1 4 0v4"/></svg>한 줄 닦기</button>
      <button class="wg-polish gold" data-analytics-id="wedge-polish" hidden>마무리 광택</button>
    </div>`
  const el = (selector) => root.querySelector('.wg-' + selector)
  const canvas = el('stage'),
    ctx = canvas.getContext('2d'),
    assist = el('assist'),
    polish = el('polish')
  const hint = el('hint'),
    counter = el('counter'),
    bar = el('track'),
    fill = el('fill')
  const scale = 2,
    width = 390,
    TAU = Math.PI * 2
  let seed = (turn * 9871 + 71 + Math.random() * 0xffffffff) >>> 0
  function rand() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const range = (a, b) => a + (b - a) * rand()
  const clamp = (a, b, t) => Math.min(b, Math.max(a, t))
  const layer = (w, h) => {
    const c = document.createElement('canvas')
    c.width = Math.ceil(w * scale)
    c.height = Math.ceil(h * scale)
    const g = c.getContext('2d')
    g.scale(scale, scale)
    return g
  }
  function grad(c, x, y, toX, toY, colors) {
    const g = c.createLinearGradient(x, y, toX, toY)
    colors.forEach((v, i) =>
      typeof v === 'string' ? g.addColorStop(i / (colors.length - 1), v) : g.addColorStop(...v),
    )
    return g
  }
  function line(c, x, y, u, v, color, w = 1) {
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(u, v)
    c.strokeStyle = color
    c.lineWidth = w
    c.stroke()
  }
  function dot(c, x, y, r, color) {
    c.beginPath()
    c.arc(x, y, r, 0, TAU)
    c.fillStyle = color
    c.fill()
  }
  function round(c, x, y, w, h, r, color) {
    c.fillStyle = color
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    c.fill()
  }
  function surface(c, path, color, stroke, lw = 1) {
    const p = typeof path === 'string' ? new Path2D(path) : path
    if (color) {
      c.fillStyle = color
      c.fill(p)
    }
    if (stroke) {
      c.lineWidth = lw
      c.strokeStyle = stroke
      c.stroke(p)
    }
  }
  function texture(c, x, y, w, h, pixels, paint) {
    const t = layer(pixels, pixels)
    paint(t, pixels)
    c.save()
    c.translate(x, y)
    const pat = c.createPattern(t.canvas, 'repeat')
    pat.setTransform(new DOMMatrix().scale(1 / scale))
    c.fillStyle = pat
    c.fillRect(0, 0, w, h)
    c.restore()
  }
  const chrome = [
    '#1f292a',
    '#819091',
    '#e0e7df',
    '#fffcf4',
    '#abb5ae',
    '#677574',
    '#343e3e',
    '#171e1d',
    '#838d85',
    '#dcd4bd',
    '#495651',
  ]
  const brass = ['#705124', '#ba9150', '#f0dca6', '#ffefc4', '#dcb67c', '#81562c', '#d9ad6b']
  const satin = ['#515554', '#a7a5a0', '#dddcd5', '#efede5', '#cccac4', '#aaa9a5', '#868787', '#606666']
  const shape =
    'M-165 -47 C-161 -105 -118 -123 -63 -109 C-5 -94 56 -55 93 -51 C126 -48 121 -88 137 -94 L154 -75 Q148 -22 148 40 Q147 93 97 97 L-91 98 C-157 98 -177 41 -165 -47Z'
  const blade = new Path2D(shape)
  const face = new Path2D(
    'M-159 -40 C-154 -100 -113 -115 -64 -101 C9 -80 43 -50 86 -43 Q127 -34 137 5 L137 49 Q135 84 96 86 L-91 87 C-151 87 -169 43 -159 -40Z',
  )
  const angle = -0.205
  let H = 500,
    scene,
    base,
    dirt,
    samples = [],
    total = 0,
    left = 0,
    percent = 0
  let frame = 0,
    done = false,
    inHand,
    swipe,
    lastUsed = -1000,
    particles = [],
    shineStart = 0,
    ready = false
  let pointer = null,
    sweepMotion,
    resizeObserver,
    polishTimer = 0
  // Render static cloth and brass-edged workbench once per size.
  function bench() {
    const c = layer(width, H)
    base = c.canvas
    c.fillStyle = grad(c, 0, 0, width, H, ['#352116', '#97542a', '#bc7b4a', '#5c301c', '#391d0e'])
    c.fillRect(0, 0, width, H)
    for (let i = 0; i < 700; i++) {
      const y = range(0, H)
      c.beginPath()
      c.moveTo(0, y)
      c.bezierCurveTo(85, y + range(-4, 4), 250, y + range(-4, 4), width, y)
      c.strokeStyle = rand() < 0.5 ? '#21090025' : '#f0b0712b'
      c.lineWidth = range(0.2, 1.2)
      c.stroke()
    }
    c.save()
    c.translate(195, H * 0.51)
    c.rotate(-0.13)
    const half = H * 0.54
    c.shadowColor = '#0f0c09cb'
    c.shadowBlur = 18
    c.shadowOffsetX = 7
    c.shadowOffsetY = 11
    round(c, -212, -half, 407, 2 * half, 11, '#20553e')
    c.shadowColor = 'transparent'
    c.clip()
    c.fillStyle = grad(c, -219, -half, 165, half, [
      '#0e2b26',
      '#204d3f',
      '#3c735b',
      '#265944',
      '#144030',
      '#04241d',
    ])
    c.fillRect(-215, -half, 420, half * 2)
    const folds = [
      [-201, -half, 106, half, 0.65],
      [-80, -half, 190, half, 0.55],
      [16, -half, -157, half, 0.8],
    ]
    for (const [a, b, u, v, o] of folds) {
      c.globalAlpha = o
      c.fillStyle = grad(c, a, b, u, v, [
        '#0c241792',
        '#4b947644',
        '#ffffff16',
        '#092e2288',
        '#0326196c',
        '#4f916722',
        '#0b221e68',
      ])
      c.fillRect(-215, -half, 420, 2 * half)
    }
    c.globalAlpha = 1
    texture(c, -212, -half, 407, 2 * half, 117, (t, sz) => {
      for (let k = 0; k < 12100; k++) {
        const x = rand() * sz,
          y = rand() * sz
        line(
          t,
          x,
          y,
          x + range(-1.35, 1.35),
          y + range(-1.5, 1.5),
          rand() < 0.5 ? '#08150951' : '#a7c5a727',
          range(0.35, 1.2),
        )
      }
    })
    for (const x of [-201, -194, 175, 181, 191]) {
      line(c, x, -half, x, half, '#08181265', 1.8)
      line(c, x - 1, -half, x - 1, half, '#b7c49163', 1)
    }
    for (const x of [184, 189])
      for (let y = -half; y < half; y += 3) line(c, x, y, x - 0.5, y + 1.7, '#b7b78d99', 0.75)
    c.restore()
    c.fillStyle = grad(c, 0, 0, 0, H, [
      [0, '#031a1694'],
      [0.25, '#00190500'],
      [0.65, '#20281000'],
      [1, '#09181575'],
    ])
    c.fillRect(0, 0, width, H)
  }
  // Wedge model is also the coordinate space for scratches, soil and erasing.
  function mount(c) {
    c.translate(width * 0.5, H * 0.514)
    c.rotate(angle)
  }
  function makeBlade() {
    const c = layer(width, H)
    scene = c.canvas
    c.drawImage(base, 0, 0, width, H)
    c.save()
    mount(c)
    c.save()
    c.translate(126, -33)
    c.rotate(0.355)
    c.shadowColor = '#020906bc'
    c.shadowBlur = 20
    c.shadowOffsetY = 24
    c.shadowOffsetX = 14
    c.fillStyle = grad(c, -13, 0, 13, 0, chrome)
    c.fillRect(-13, -585, 26, 570)
    c.shadowColor = 'transparent'
    c.fillStyle = grad(c, -15, 0, 15, 0, ['#191917', '#635d55', '#292b2a', '#121416', '#080b0b', '#827c72'])
    c.fillRect(-15, -128, 30, 40)
    for (const y of [-124, -121, -98]) {
      c.fillStyle = grad(c, -15, 0, 15, 0, brass)
      c.fillRect(-15, y, 30, 1.4)
    }
    c.restore()
    c.save()
    c.translate(2, 7)
    c.shadowColor = '#000b06df'
    c.shadowBlur = 36
    c.shadowOffsetY = 33
    c.shadowOffsetX = 9
    surface(c, blade, '#32322f')
    c.restore()
    c.save()
    c.translate(1, 6)
    surface(c, blade, grad(c, -163, 10, 148, 84, chrome), '#161e1b', 0.9)
    c.translate(0, -3)
    surface(c, blade, null, '#f1e8d2aa', 1.5)
    c.restore()
    const hosel = new Path2D(
      'M76 -53 C118 -45 121 -74 144 -129 Q161 -124 174 -117 C149 -51 150 0 147 49 C119 25 119 -43 76 -53Z',
    )
    surface(c, blade, grad(c, -80, -130, 57, 130, chrome), '#393e3b', 0.65)
    surface(c, face, grad(c, -134, -79, 99, 89, satin), '#fcf7eb', 1.5)
    c.save()
    c.clip(face)
    const radial = c.createRadialGradient(-36, -15, 3, -18, 0, 176)
    radial.addColorStop(0, '#fffdf44b')
    radial.addColorStop(0.72, '#cccfcd00')
    radial.addColorStop(1, '#2e313143')
    c.fillStyle = radial
    c.fillRect(-180, -118, 336, 231)
    for (let i = 0; i < 1300; i++) {
      const y = range(-116, 105),
        x = range(-332, 120)
      line(c, x, y, x + range(25, 355), y, rand() > 0.5 ? '#ffffff30' : '#2f333525', range(0.12, 0.53))
    }
    c.save()
    c.beginPath()
    c.rect(-130, -125, 223, 245)
    c.clip()
    c.fillStyle = '#737a792d'
    c.fillRect(-131, -116, 228, 208)
    for (let i = -400; i < 160; i += 1.65) line(c, i, 100, i + 196, -125, '#eff1ed45', 0.45)
    c.restore()
    for (let i = 0; i < 16; i++) {
      const y = 76 - 11.35 * i
      const start = -119 + (i > 12 ? (i - 12) * 2 : 0),
        end = Math.min(82, 102 + (y + 44) * 1.86)
      if (end < start + 12) continue
      round(c, start, y - 0.1, end - start, 3.55, 1.6, '#fff8e9db')
      round(c, start, y - 0.3, end - start, 3.03, 1.3, '#555e5c')
      round(
        c,
        start + 0.25,
        y,
        end - start - 0.5,
        1.99,
        0.95,
        grad(c, start, y, end, y, ['#151c1e', '#3e4544', '#646661', '#454a48', '#212725']),
      )
      line(c, start + 1, y + 2, end - 1, y + 2, '#242424a8', 0.55)
    }
    c.restore()
    surface(c, hosel, grad(c, 125, -83, 158, -70, chrome))
    c.save()
    c.clip(hosel)
    const wash = grad(c, 117, -59, 112, 27, ['#b2b5ae00', '#8f978f44', '#f2efe245', '#d4d4c9dc'])
    c.fillStyle = wash
    c.fillRect(74, -69, 96, 120)
    c.restore()
    c.save()
    c.translate(114, 56)
    c.rotate(-0.05)
    c.textAlign = 'center'
    c.font = 'bold 18px Georgia,serif'
    c.fillStyle = '#fcf5e8d6'
    c.fillText(degree + '°', 0, 1.3)
    c.fillStyle = '#454747'
    c.fillText(degree + '°', 0, 0)
    c.restore()
    c.restore()
  }
  // A thin film with wind-swept clumps, wet grooves and a few pieces of grass.
  function mud() {
    const c = layer(356, 240)
    dirt = c
    c.translate(178, 120)
    c.save()
    c.clip(face)
    const warm = turn % 3
    const paints = [
      ['#402414', '#55321d', '#7a4d2e', '#875938', '#372419'],
      ['#462f18', '#63441a', '#a87940', '#c89857', '#926634'],
      ['#3b2513', '#514223', '#785331', '#7c5a32', '#4a351d'],
    ][warm]
    const clouds = [
      [-99, -57, 42, 35],
      [-76, 33, 65, 34],
      [26, 8, 53, 38],
      [65, 42, 38, 22],
      [-68, -22, 60, 28],
    ]
    for (const [X, Y, a, b] of clouds) {
      const cx = X + range(-18, 24),
        cy = Y + range(-15, 15)
      const stain = c.createRadialGradient(cx, cy, 0, cx, cy, a * 1.29)
      stain.addColorStop(0, '#432d19e8')
      stain.addColorStop(0.68, '#51351994')
      stain.addColorStop(1, '#43241400')
      dot(c, cx, cy, a * 1.29, stain)
      for (let i = 0; i < 106; i++) {
        const r = rand() ** 0.6 * 1.25,
          t = rand() * TAU
        const x = cx + a * Math.cos(t) * r,
          y = cy + b * Math.sin(t) * r
        const size = range(1.8, 8.5) * (1.15 - 0.46 * r)
        const path = new Path2D()
        for (let n = 0; n < 11; n++) {
          const p = (TAU * n) / 11,
            k = range(0.55, 1.52)
          path.lineTo(x + Math.cos(p) * k * size * 1.35, y + Math.sin(p) * k * size)
        }
        path.closePath()
        c.globalAlpha = range(0.58, 1)
        surface(c, path, grad(c, x, y - size, x, y + size, [paints[2], paints[1], paints[4]]))
        c.globalAlpha = 1
        for (let n = 0; n < 23; n++)
          dot(
            c,
            x + range(-1.6, 1.6) * size,
            y + range(-1.2, 1.2) * size,
            range(0.21, 1.24),
            paints[Math.floor(rand() * 5)],
          )
        for (let n = 0; n < 14; n++)
          line(
            c,
            x + range(-13, 10),
            y + range(-3, 3),
            x + range(-6, 16),
            y + range(-2, 2),
            rand() < 0.37 ? '#f8db9f40' : '#17160745',
            0.62,
          )
      }
    }
    for (let i = 0; i < 120; i++) {
      const y = 77 - 11.35 * Math.floor(rand() * 15),
        x = range(-119, 64)
      line(c, x, y, x + range(3, 27), y, paints[Math.floor(rand() * 5)], range(1.3, 2.4))
    }
    for (let n = 0; n < 65; n++) {
      const x = range(-124, 89),
        y = range(-72, 67),
        a = range(-1.4, 1.4)
      const l = range(5, 23)
      c.save()
      c.translate(x, y)
      c.rotate(a)
      surface(c, 'M0 0 Q5 1 ' + l + ' -4 Q4 4 0 1Z', grad(c, 0, 0, l, 0, ['#5e5626', '#83993b', '#bfd777']))
      c.restore()
    }
    c.restore()
    const data = c.getImageData(0, 0, 356 * scale, 240 * scale)
    for (let y = 1; y < 240; y += 1.5)
      for (let x = 1; x < 356; x += 1.5) {
        if (data.data[(y * scale * data.width + x * scale) * 4 + 3] > 72)
          samples.push({ x: x - 178, y: y - 120 })
      }
    total = left = samples.length
  }
  function brush(c, x, y, z) {
    c.save()
    c.translate(x, y)
    c.rotate(-0.83)
    c.scale(z, z)
    c.shadowColor = '#081410a3'
    c.shadowBlur = 14
    c.shadowOffsetY = 12
    round(
      c,
      -15,
      -22,
      210,
      44,
      9,
      grad(c, 0, -22, 0, 22, ['#d99a50', '#f5ce8d', '#d69852', '#7c431e', '#402410']),
    )
    c.shadowColor = 'transparent'
    for (let i = 0; i < 25; i++)
      line(c, 19, -18 + i * 1.4, 194, -18 + i * 1.4, i % 2 ? '#6a371534' : '#e9c08972', 0.55)
    round(c, 2, -23, 37, 46, 3, grad(c, 0, -23, 0, 23, brass))
    round(c, 7, -23, 3, 46, 1, '#1e2419c0')
    round(c, -12, -21, 29, 42, 4, grad(c, 0, -21, 0, 21, ['#634a2e', '#ad9066', '#a28352', '#4e351a']))
    for (let i = 0; i < 52; i++) {
      const y = -21 + i * 0.83
      line(c, -17 - Math.sin(i * 16) * 2, y * 1.12, 3, y, ['#e7d6a0', '#766647', '#ba9b66'][i % 3], 0.87)
    }
    c.restore()
  }
  function sparkle(c, x, y, r) {
    c.save()
    c.translate(x, y)
    c.scale(r, r)
    surface(c, 'M0 -1Q.07 -.05 .85 0Q.07 .04 0 1Q-.05 .06 -.85 0Q-.04 -.06 0 -1Z', '#fffde6')
    c.restore()
  }
  function draw(now) {
    if (done) return
    ctx.clearRect(0, 0, width, H)
    ctx.drawImage(scene, 0, 0, width, H)
    ctx.save()
    mount(ctx)
    if (!ready) {
      ctx.drawImage(dirt.canvas, -178, -120, 356, 240)
      if (!inHand && !sweepMotion && percent >= 70) {
        const a = samples[samples.length >> 1]
        if (a) {
          ctx.beginPath()
          ctx.arc(a.x, a.y, 19, 0, TAU)
          ctx.lineWidth = 2
          ctx.strokeStyle = '#ffdf9f'
          ctx.setLineDash([5, 3])
          ctx.stroke()
          ctx.setLineDash([])
        }
      }
    } else {
      const p = shineStart ? clamp(0, 1, (now - shineStart) / 780) : 0
      ctx.save()
      ctx.clip(face)
      const x = -250 + 520 * p
      ctx.fillStyle = grad(ctx, x - 60, 0, x + 44, 51, [
        '#ffffff00',
        '#fff2cf3a',
        '#fffbe2b9',
        '#fff8e04c',
        '#ffffff00',
      ])
      ctx.fillRect(-180, -127, 350, 254)
      ctx.restore()
      for (const [x, y, r] of [
        [-124, -98, 16],
        [92, 89, 12],
        [138, -82, 6],
      ])
        sparkle(ctx, x, y, r * (1 + Math.sin(p * TAU * 2) * 0.4))
    }
    for (const p of particles) {
      const t = (now - p.t) / 360
      if (t >= 1) continue
      ctx.globalAlpha = 1 - t
      dot(ctx, p.x + p.vx * t, p.y + p.vy * t + 18 * t * t, p.r, p.col)
    }
    ctx.restore()
    ctx.globalAlpha = 1
    if (!ready && !inHand && !sweepMotion) brush(ctx, 310, H - 33, 1.1)
    if (sweepMotion && !ready) {
      ctx.save()
      mount(ctx)
      const t = clamp(0, 1, (now - sweepMotion.start) / 230)
      brush(ctx, -135 + t * 270, sweepMotion.y - 12, 0.7)
      ctx.restore()
    } else if (inHand && !ready) {
      ctx.save()
      mount(ctx)
      const { x, y } = inHand
      ctx.beginPath()
      ctx.arc(x, y, 22, 0, TAU)
      ctx.strokeStyle = '#ffffefcd'
      ctx.lineWidth = 1.6
      ctx.stroke()
      if (!api.reduced) brush(ctx, x + 10, y - 16, 0.7)
      ctx.restore()
    }
  }
  function refresh() {
    if (frame || done) return
    frame = requestAnimationFrame((t) => {
      frame = 0
      particles = particles.filter((p) => t - p.t < 360)
      if (sweepMotion && t - sweepMotion.start >= 230) sweepMotion = null
      draw(t)
      if (particles.length || sweepMotion || (shineStart && t - shineStart < 820)) refresh()
    })
  }
  function resize() {
    if (done || !canvas.clientWidth || !canvas.clientHeight) return
    H = (width * canvas.clientHeight) / canvas.clientWidth
    canvas.width = scale * width
    canvas.height = Math.ceil(H * scale)
    ctx.scale(scale, scale)
    bench()
    makeBlade()
    refresh()
  }
  function local(e) {
    const b = canvas.getBoundingClientRect()
    const dx = ((e.clientX - b.left) * width) / b.width - width * 0.5
    const dy = ((e.clientY - b.top) * H) / b.height - H * 0.514
    return {
      x: dx * Math.cos(angle) + dy * Math.sin(angle),
      y: dy * Math.cos(angle) - dx * Math.sin(angle),
    }
  }
  function update() {
    const now = performance.now()
    percent = clamp(0, 99, Math.floor(((total - left) * 100) / total))
    if (left <= total * 0.1) {
      ready = true
      percent = 100
      inHand = null
      hint.textContent = '깨끗해졌어요. 광택으로 마무리해요'
      canvas.setAttribute('aria-label', '세척을 마친 ' + model)
      const moveFocus = document.activeElement === assist
      assist.hidden = true
      polish.hidden = false
      if (moveFocus) polish.focus({ preventScroll: true })
      api.sound('good')
    } else {
      if (percent >= 70) hint.textContent = '조금만 더! 남은 흙을 닦아 주세요'
      if (now - lastUsed > 140) {
        api.sound('wash')
        lastUsed = now
      }
    }
    bar.setAttribute('aria-valuenow', percent)
    counter.textContent = percent + '%'
    fill.style.width = percent + '%'
    refresh()
  }
  function scrub(a, b, r = 21.5, automatic = false) {
    if (ready || done) return
    const dx = b.x - a.x,
      dy = b.y - a.y,
      sq = dx * dx + dy * dy
    const count = left
    samples = samples.filter((p) => {
      const u = sq ? clamp(0, 1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / sq) : 0
      const x = p.x - (a.x + u * dx),
        y = p.y - (a.y + u * dy)
      return x * x + y * y > r * r
    })
    left = samples.length
    dirt.save()
    dirt.globalCompositeOperation = 'destination-out'
    dirt.lineCap = 'round'
    if (sq < 0.01) dot(dirt, b.x, b.y, r, '#000')
    else line(dirt, a.x, a.y, b.x, b.y, '#000', r * 2)
    dirt.restore()
    if (count > left) {
      const now = performance.now()
      if (!api.reduced) {
        for (let k = 0; k < Math.min(14, Math.ceil((count - left) / 10)); k++) {
          particles.push({
            x: automatic ? range(a.x, b.x) : b.x + range(-16, 16),
            y: b.y + range(-13, 13),
            vx: range(-26, 26),
            vy: range(-35, -6),
            r: range(0.6, 2.7),
            col: rand() < 0.4 ? '#e5efe5' : '#744824',
            t: now,
          })
        }
        if (particles.length > 150) particles.splice(0, particles.length - 150)
      }
      update()
    } else refresh()
  }
  function press(e) {
    if (ready || done || pointer !== null || e.button !== 0 || !e.isPrimary) return
    sweepMotion = null
    pointer = e.pointerId
    canvas.setPointerCapture(pointer)
    inHand = local(e)
    swipe = { before: left, drag: false }
    scrub(inHand, inHand)
  }
  function move(e) {
    if (e.pointerId !== pointer || !inHand || ready) return
    const p = local(e)
    if (Math.hypot(p.x - inHand.x, p.y - inHand.y) < 1.5) return
    swipe.drag = true
    const a = inHand
    inHand = p
    scrub(a, p)
  }
  function end(e) {
    if (pointer !== e.pointerId) return
    if (swipe.before > left) api.record(swipe.drag ? 'wedge_swipe' : 'wedge_tap')
    pointer = null
    inHand = null
    swipe = null
    refresh()
  }
  function sweep() {
    if (done || ready || pointer !== null) return
    // Samples stay sorted top to bottom as the brush removes them.
    const y = samples[Math.min(left - 1, Math.floor(total * 0.064))].y
    if (!api.reduced) sweepMotion = { start: performance.now(), y }
    api.record('wedge_assist')
    scrub({ x: -162, y }, { x: 148, y }, 14.5, true)
  }
  function shine() {
    if (!ready || shineStart || done) return
    api.record('wedge_polish')
    polish.disabled = true
    polish.textContent = '광택을 내고 있어요'
    hint.textContent = '홈 사이까지 반짝반짝!'
    shineStart = performance.now()
    if (!api.reduced) refresh()
    api.sound('clink')
    polishTimer = setTimeout(
      () => {
        if (done) return
        done = true
        api.finish({ title: '새것 같은 ' + model, detail: degree + '° · 세척과 광택 완료', score: 100 })
      },
      api.reduced ? 100 : 920,
    )
  }
  mud()
  resize()
  resizeObserver = new ResizeObserver(() => {
    if (Math.abs((width * canvas.clientHeight) / canvas.clientWidth - H) > 0.2) resize()
  })
  resizeObserver.observe(canvas)
  canvas.addEventListener('pointerdown', press)
  canvas.addEventListener('pointermove', move)
  for (const evt of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(evt, end)
  assist.addEventListener('click', sweep)
  polish.addEventListener('click', shine)
  return () => {
    done = true
    clearTimeout(polishTimer)
    cancelAnimationFrame(frame)
    resizeObserver.disconnect()
    canvas.removeEventListener('pointerdown', press)
    canvas.removeEventListener('pointermove', move)
    for (const evt of ['pointerup', 'pointercancel', 'lostpointercapture'])
      canvas.removeEventListener(evt, end)
    assist.removeEventListener('click', sweep)
    polish.removeEventListener('click', shine)
  }
}
