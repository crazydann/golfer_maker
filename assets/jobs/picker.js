function picker(root, api) {
  const W = 400,
    H = 470,
    goal = 20,
    budget = 180
  const dock = { x: 67, y: 406 }
  const places = [
    [147, 124],
    [250, 122],
    [80, 211],
    [196, 216],
    [314, 205],
    [114, 307],
    [268, 301],
    [219, 396],
  ]
  let seed = Math.floor(Math.random() * 4294967295) || 97
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const pick = (list) => list[Math.floor(rand() * list.length)]
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
  const measure = (path) =>
    path.reduce((acc, p, i) => acc + Math.round(0.39 * dist(path[i - 1] || dock, p)), 0)
  const load = (path) => path.reduce((acc, p) => acc + p.count, 0)
  const full = (path) => load(path) >= goal && measure(path) <= budget
  const choices = [4, 4, 5, 6, 6, 7, 8, 9]
  let spots
  // Only offer shifts where several routes can earn a perfect rating.
  for (let tries = 0; ; tries++) {
    let bag = choices.slice()
    if (tries > 40) bag = [4, 5, 4, 7, 6, 9, 6, 8]
    spots = places.map(([x, y], i) => ({
      x: x + (tries > 40 ? 0 : rand() * 13 - 6.5),
      y: y + (tries > 40 ? 0 : rand() * 12 - 6),
      count: tries > 40 ? bag[i] : bag.splice(Math.floor(rand() * bag.length), 1)[0],
      i,
    }))
    const winners = spots
      .flatMap((a) => spots.flatMap((b) => spots.map((c) => [a, b, c])))
      .filter((p) => new Set(p).size === 3 && full(p))
    if (winners.length >= 5 || tries > 40) break
  }
  for (const p of spots) {
    p.balls = []
    const phase = rand() * 6.28
    for (let i = 0; i < p.count; i++) {
      const t = phase + ((i + rand() * 0.42) * Math.PI * 2) / p.count
      const r = 31 + rand() * 10
      p.balls.push([Math.cos(t) * r, Math.sin(t) * r * 0.96])
    }
  }
  root.innerHTML = `
    <style>
    .pk-scene {position:relative;overflow:hidden;isolation:isolate;background:#49733c;flex:1;min-height:340px;touch-action:manipulation;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}
    .pk-scene canvas {position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none}
    .pk-target {position:absolute;left:50%;top:14px;transform:translateX(-50%);border-radius:40px;letter-spacing:-.025em;display:flex;align-items:center;gap:7px;padding:9px 16px;color:#fffdf1;white-space:nowrap;background:#072b21ed;border:1px solid #ffedba9c;font-size:clamp(14px,3.95vw,17px);line-height:1.3;box-shadow:0 3px 14px #12231e50;font-weight:600}
    .pk-target svg {color:#ffc85c;width:17px;height:18px}
    .pk-target b {color:#ffe3a2;font-weight:730}
    button.pk-stop {position:absolute;transform:translate(-50%,-50%);border:0;background:transparent;display:grid;place-items:center;font:inherit;color:white;cursor:pointer;padding:0;margin:0;width:clamp(53px,17vw,72px);height:clamp(53px,17vw,72px);border-radius:50%;touch-action:none;line-height:1;text-shadow:0 1px 3px #1114}
    button.pk-stop:active {transform:translate(-50%,-50%) scale(.94)}
    .pk-stop b {position:relative;display:grid;place-items:center;border-radius:50%;width:clamp(33px,9.25vw,42px);height:clamp(33px,9.25vw,42px);background:linear-gradient(170deg,#205044,#082921 75%);box-shadow:inset 0 0 0 1.5px #ecffcff0,0 2px 4px #08180bbb,0 2px 12px #143c25ab;color:#fffef6;font-size:clamp(18px,5.2vw,23px);font-weight:680;letter-spacing:-.02em}
    .pk-stop[aria-pressed=true] b {background:linear-gradient(180deg,#fff1bb,#ffc55a);color:#2b2a15;text-shadow:none;box-shadow:inset 0 0 0 2px #fff4d0,0 0 0 3px #856014,0 2px 12px #151e14bb}
    .pk-stop em {display:none}
    .pk-stop[aria-pressed=true] em {display:grid;place-items:center;position:absolute;right:-6px;top:-6px;width:18px;height:18px;border-radius:50%;background:#092d24;color:white;font:750 12px/1 system-ui;border:1px solid #ffecb0}
    .pk-route button.pk-stop[aria-pressed=false] b {opacity:.7}
    .pk-moving button.pk-stop {pointer-events:none;opacity:0}
    .pk-moving button.pk-stop[aria-pressed=true] {opacity:1}
    .pk-moving button.pk-stop[hidden] {display:none}
    .pk-bottom {background:linear-gradient(175deg,#103a2e,#092520 72%);border-top:1px solid #f4e0a855;color:#fffaea;flex:none;padding:12px 16px 14px;font-size:15px}
    .pk-summary {display:flex;align-items:center;justify-content:space-around;letter-spacing:-.03em;line-height:1.28;gap:5px;color:#cedcd6;white-space:nowrap;font-weight:540;font-size:clamp(13px,3.6vw,15px)}
    .pk-summary span {flex:1;text-align:center}
    .pk-summary b {padding-left:4px;color:#fffbf1;font-size:clamp(16px,4.6vw,20px);font-variant-numeric:tabular-nums}
    .pk-summary .pk-gold {color:#f7d38b}
    .pk-summary span+span {border-left:1px solid #fff2}
    .pk-summary span:last-child {flex:1.2}
    .pk-tip {text-align:center;letter-spacing:-.025em;line-height:1.4;margin:9px 0 10px;color:#e7eddb;word-break:keep-all;font-size:clamp(14px,3.9vw,16px)}
    .pk-actions {display:flex;align-items:center;gap:8px}
    .pk-actions .pk-go {flex:1;width:auto}
    .pk-actions .pk-undo {min-height:46px;flex:none;width:48px;padding:0;border-radius:50%;display:grid;place-items:center;color:#ffeabe}
    .pk-actions button:disabled {opacity:.5;cursor:default}
    .pk-stop:focus-visible {outline:3px solid #fff}
    @media(max-height:640px){.pk-bottom {padding:8px 12px}.pk-tip {margin:7px 0}.pk-target{top:8px}}
    </style>
    <div class="pk-scene" role="group" aria-label="공이 있는 곳을 모을 순서대로 세 곳 고르세요">
      <canvas aria-hidden="true"></canvas>
      <div class="pk-target"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 18V2M4 3l12 3-12 4" fill="currentColor"/><path d="M1 18h7"/></svg><b>만점 목표</b> ${goal}개 이상 · ${budget}m 이내</div>
      ${spots.map((p) => `<button class="pk-stop" data-analytics-id="picker-stop" type="button" data-i="${p.i}" aria-pressed="false" style="left:${(100 * p.x) / W}%;top:${(100 * p.y) / H}%"><b>${p.count}<em></em></b></button>`).join('')}
    </div>
    <div class="pk-bottom">
      <div class="pk-summary" aria-live="polite"><span>선택 <b>0/3</b></span><span>수거 <b>0개</b></span><span>거리 <b>0m</b></span></div>
      <div class="pk-tip" role="status"></div>
      <div class="pk-actions"><button type="button" class="quiet pk-undo" data-analytics-id="picker-undo" aria-label="한 곳 되돌리기"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.9" aria-hidden="true"><path d="M4 11a8 8 0 1 1 .7 4M4 5v6h6"/></svg></button>
      <button type="button" class="gold pk-go" data-analytics-id="picker-start">수거 시작</button></div>
    </div>`
  const $ = (selector) => root.querySelector(selector)
  const field = $('.pk-scene'),
    canvas = $('canvas'),
    go = $('.pk-go'),
    undo = $('.pk-undo')
  const stops = Array.from(field.querySelectorAll('button'))
  const stats = root.querySelectorAll('.pk-summary b'),
    hint = $('.pk-tip')
  const back = document.createElement('canvas')
  const scale = 2.5
  for (const c of [back, canvas]) {
    c.width = W * scale
    c.height = H * scale
  }
  let g = back.getContext('2d')
  g.scale(scale, scale)
  function fill(color, x, y, w, h) {
    g.fillStyle = color
    g.fillRect(x, y, w, h)
  }
  function box(color, x, y, w, h, r) {
    g.fillStyle = color
    g.beginPath()
    g.roundRect(x, y, w, h, r)
    g.fill()
  }
  function oval(x, y, w, h, color, tilt = 0) {
    g.fillStyle = color
    g.beginPath()
    g.ellipse(x, y, w, h, tilt, 0, 2 * Math.PI)
    g.fill()
  }
  function line(points, color, width) {
    g.beginPath()
    g.moveTo(points[0], points[1])
    for (let i = 2; i < points.length; i += 2) g.lineTo(points[i], points[i + 1])
    g.strokeStyle = color
    g.lineWidth = width
    g.stroke()
  }
  function poly(points, color) {
    g.beginPath()
    g.moveTo(points[0], points[1])
    for (let i = 2; i < points.length; i += 2) g.lineTo(points[i], points[i + 1])
    g.closePath()
    g.fillStyle = color
    g.fill()
  }
  function ramp(x, y, X, Y, ...colors) {
    const v = g.createLinearGradient(x, y, X, Y)
    colors.forEach((c, i) => v.addColorStop(i / (colors.length - 1), c))
    return v
  }
  function glow(x, y, r, inside, outside) {
    const d = g.createRadialGradient(x, y, 0, x, y, r)
    d.addColorStop(0, inside)
    d.addColorStop(1, outside)
    return d
  }
  function pine(x, y, s, pale) {
    g.save()
    g.translate(x, y)
    g.scale(s, s)
    fill('#3a301e', -1.3, -25, 2.6, 25)
    for (let a = 0; a < 11; a++) {
      const h = -10 - a * 3.45,
        wide = (13 - a * 1.06) * (0.83 + rand() * 0.3)
      poly(
        [-wide, h + rand() * 3, -1.2, h - 9, 0.3, h - 15, 2, h - 9, wide, h + 2, 1, h - 1],
        pale ? '#25513b' : '#0f352d',
      )
      poly([0, h - 11, 2, h - 9, wide, h + 1, rand() * 3, h - 3], pale ? '#71864a' : '#506a39')
      for (let i = 0; i < 6; i++) {
        const px = wide * rand()
        line(
          [px, h - 7 + px * 0.45, px + wide * 0.22, h - 5 + px * 0.55],
          pick(['#b3be5b', '#90a44b', '#607d3e']),
          0.85,
        )
      }
    }
    g.restore()
  }
  function crown(x, y, r) {
    oval(x - r * 0.56, y + r * 0.49, r * 1.45, r * 0.94, '#153c2459', -0.55)
    const leaves = ['#0d3329', '#1e4b32', '#467135', '#749033', '#9eaa47', '#c4bf60']
    oval(x, y, r, r * 0.93, leaves[0])
    for (let i = 0; i < 155; i++) {
      const t = rand() * 6.283,
        d = rand() ** 0.5,
        a = Math.cos(t) * d,
        b = Math.sin(t) * d
      const index = Math.max(0, Math.min(5, Math.floor(1.75 + 1.6 * (a - b) + rand() * 1.9)))
      oval(
        x + r * a,
        y + r * b,
        r * (0.03 + 0.18 * rand()),
        r * (0.065 + 0.12 * rand()),
        leaves[index],
        rand() * 3,
      )
    }
  }
  function bunker(x, y, w, h, theta) {
    g.save()
    g.translate(x, y)
    g.scale(w, h)
    g.rotate(theta)
    const path = new Path2D(
      'M-.95 .3 Q-1 .68 -.45 .72 C0 .73 .09 1  .48 .85 Q1 .6 .9 -.04 Q.7 -1 .18 -.53 C-.2 -.12 -.88 -.55 -.95 .3Z',
    )
    for (const [i, c] of [
      '#426335',
      '#a2af59',
      '#4c642d',
      '#756439',
      '#b4975c',
      '#dfc78f',
      '#fae4ac',
    ].entries()) {
      g.fillStyle = c
      g.fill(path)
      g.scale(i < 2 ? 0.91 : 0.95, i < 2 ? 0.9 : 0.93)
      g.translate(0.008, 0.013)
    }
    g.restore()
  }
  function ball(x, y, r) {
    oval(x - r * 0.48, y + r * 0.63, r * 1.4, r * 0.85, '#10271791', -0.46)
    oval(x, y, r, r, glow(x + 0.32 * r, y - 0.45 * r, r * 1.6, '#fffef4', '#939986'))
    oval(x + r * 0.24, y - 0.3 * r, r * 0.53, r * 0.43, '#fffdf4')
  }

  function paintCourse() {
    fill(ramp(0, 0, 0, H, '#fed98c', '#9da954', '#4e873b', '#205635'), 0, 0, W, H)
    // Morning mist and layered ridges behind a private driving range.
    fill(ramp(0, 0, W, 45, '#9fbee0', '#ffdea8', '#f9e8c7'), 0, 0, 400, 68)
    for (let i = 0; i < 3; i++) {
      const ridge = [0, 95]
      for (let j = 0; j <= 405; j += 3)
        ridge.push(j, 36 + i * 15 + 13 * Math.sin(j / 60 + i * 2) + 6 * Math.sin(j / 23) + rand() * 3)
      poly([...ridge, 405, 95], ['#809698', '#578078', '#396451'][i])
    }
    for (let i = 0; i < 104; i++) pine(405 * rand(), 72 + 9 * rand(), 0.18 + 0.49 * rand(), true)
    // A striped fairway widening gently towards the clubhouse.
    const fairway = new Path2D(
      'M131 78 Q200 71 270 77 C338 85 308 171 362 192 S356 294 418 359 L430 500 L-40 500 Q42 385 29 266 C17 173 77 190 96 120 Q105 82 131 78Z',
    )
    g.lineWidth = 30
    g.strokeStyle = '#74a04b'
    g.stroke(fairway)
    g.save()
    g.clip(fairway)
    fill(ramp(100, 75, 344, 474, '#94b74b', '#80ac43', '#5a9c45', '#428348', '#317346'), 0, 75, 400, 400)
    for (let i = -6; i <= 6; i++) {
      const x = 200 + i * 43,
        X = 197 + i * 22
      poly([X, 71, X + 22, 71, x + 44, 470, x, 470], i % 2 ? '#133d251e' : '#ffe9661b')
    }
    for (let i = 0; i < 80; i++) line([116 + i * 2.3, 76, 10 + i * 4.97, 470], '#dafa7a0e', 0.55)
    g.restore()
    for (let i = 0; i < 9000; i++) {
      const x = rand() * 400,
        y = rand() * 396 + 74
      line([x, y, x + rand() * 1.5, y - 0.1 - rand() * 1.3], i % 2 ? '#fff3ae33' : '#10381622', 0.62)
    }
    // A distant target flag and a second green facing the cart.
    for (const [x, y, r] of [
      [201, 154, 18],
      [286, 422, 42],
    ]) {
      oval(x, y, r + 3, r * 0.7 + 2, '#335c34')
      oval(x, y, r + 1, r * 0.7 + 1, '#92bd51')
      oval(x, y, r * 0.78, r * 0.56, '#699e3f')
      oval(x, y, r * 0.49, r * 0.35, '#a3ca61')
      oval(x, y, r * 0.21, r * 0.15, '#d6df71')
      line([x, y, x - r * 0.74, y + r * 0.38], '#1a391c99', 1.4)
      line([x, y, x, y - r * 0.97], '#eff4dd', 1.6)
      poly([x, y - r * 0.97, x + 0.54 * r, y - r * 0.8, x, y - r * 0.61], '#dc453a')
    }
    bunker(42, 155, 38, 25, -0.35)
    bunker(354, 269, 34, 27, 0.8)
    bunker(170, 354, 31, 18, -0.22)
    // Dappled diagonal shadows and low wooden rails.
    for (const side of [-1, 1]) {
      const edge = (y) => 200 + side * (102 + (y - 72) * 0.37 + Math.sin(y / 56) * 10)
      for (let i = 0; i < 13; i++) {
        const y = 96 + i * 28
        if (side === 1) {
          const x = edge(y)
          oval(x - 26, y + 23, 44 + i * 1.7, 11 + i * 0.6, '#082c202b', -0.55)
          oval(x - 31, y + 20, 49 + i * 1.6, 9 + i * 0.56, '#15391c22', -0.52)
        }
      }
      for (let j = 0; j < 9; j++) {
        const y = 83 + j * 32,
          x = edge(y)
        if (j < 8) {
          line([x, y - 8, edge(y + 32), y + 23], '#634b2efa', 2)
          line([x, y - 9, edge(y + 32), y + 22], '#dfb875', 1)
        }
        line([x, y, x, y - 12], '#6b593e', 2.5)
        line([x + 1, y, x + 1, y - 12], '#e6dfac', 0.8)
      }
      for (let i = 0; i < 55; i++) {
        const y = 88 + i * 7.25
        const x = 200 + side * Math.max(100, Math.min(198 + rand() * 27, 98 + y * 0.3 + rand() * 60))
        if (i % 4 === 0) crown(x, y - 12, 10 + y * 0.045)
        else pine(x, y, 0.39 + y * 0.002 + rand() * 0.5, i % 5 === 0)
      }
      for (let i = 0; i < 20; i++) {
        const y = 102 + rand() * 367
        crown(side === -1 ? -12 + rand() * 23 : 411 - rand() * 26, y, 9 + rand() * 14)
      }
    }
    // Low sunlight filters over the pines.
    fill(glow(332, 0, 305, '#ffde83ac', '#ffdf8100'), 0, 0, 400, 350)
    fill(glow(322, 15, 96, '#fff2c3d6', '#ffdf8100'), 0, 0, 400, 130)
    oval(320, 17, 13, 13, '#fffaec')
    for (let i = 0; i < 5; i++) {
      const x = 297 + rand() * 33
      poly([x, 20, x + 3, 20, x - 158, 212, x - 175, 210], '#fff3ad0e')
    }
    fill(ramp(0, 405, 0, 471, '#061f1800', '#04231e68'), 0, 405, 400, 65)
    // Fine grain keeps the surface readable without repainting during idle.
    const im = g.getImageData(0, 0, back.width, back.height),
      data = im.data
    for (let i = 0; i < data.length; i += 4) {
      const n = (rand() - 0.5) * 18
      data[i] += n
      data[i + 1] += n
      data[i + 2] += n
    }
    g.putImageData(im, 0, 0)
  }
  paintCourse()
  g = canvas.getContext('2d')
  g.scale(scale, scale)

  function cart(x, y, angle, cargo) {
    g.save()
    g.translate(x, y)
    g.rotate(angle)
    // Tires, long picker arms and disc roller.
    g.lineJoin = 'round'
    g.save()
    g.translate(-5, 8)
    box('#082b1faa', -20, -25, 40, 57, 9)
    box('#082b1f83', -37, -45, 74, 14, 4)
    g.restore()
    for (const k of [-1, 1]) {
      for (const v of [-21, 12]) {
        box('#151d1a', k * 18 - 3, v, 7, 14, 2)
        for (let i = 0; i < 5; i++) fill('#364234', k * 18 - 2, v + 1 + i * 2.5, 5, 0.72)
      }
      line([k * 9, -14, k * 25, -40], '#273527', 4)
      line([k * 10, -14, k * 26, -40], '#dcc8a5', 1)
    }
    const metal = ramp(0, -46, 0, -32, '#93621c', '#ffcb4a', '#fff3ae', '#ffc82e', '#916626')
    box('#1c2f22', -39, -46, 78, 15, 3)
    for (let i = 0; i < 23; i++) box(metal, -37 + i * 3.27, -45, 2.65, 12.4, 1)
    for (const x of [-37, -20, 17, 35]) fill('#333933', x, -47, 2, 16)
    box('#142421', -18, -27, 36, 59, 6)
    box(ramp(-20, -25, 22, 21, '#e3ce7d', '#819650', '#456b38', '#203e2b'), -17, -26, 34, 50, 6)
    box('#213a2b', -14, 20, 28, 12, 3)
    for (let i = 0; i < Math.min(cargo, 14); i++) ball(-11 + (i % 7) * 3.5, 24 + Math.floor(i / 7) * 4, 1.8)
    box(ramp(0, -24, 0, -5, '#a7e4cb', '#264638', '#112a23'), -16, -21, 32, 18, 3)
    for (let x = -16; x <= 16; x += 4) line([x, -20, x, -9], '#1c332c80', 1)
    box('#1d3028', -19, -11, 38, 30, 5)
    box(ramp(-13, 15, 17, -12, '#b09968', '#e8d8b4', '#fff3c9', '#fffdea'), -19, -14, 38, 30, 4)
    for (let i = 0; i < 3; i++) {
      box('#81673255', -15, -9 + i * 8, 30, 2, 1)
      box('#fffaea', -15, -8 + i * 8, 30, 1.3, 0.65)
    }
    line([-13, 17, 15, 17], '#eee2c4', 1.1)
    g.restore()
  }

  const path = []
  let moving = false,
    done = false,
    frame,
    pointer = null
  let aspect = 1
  const paint = (position = dock, angle = 0.42, index = 0, progress = 0, cargo = 0) => {
    if (!moving && field.clientHeight) aspect = (field.clientWidth * H) / (field.clientHeight * W)
    g.drawImage(back, 0, 0, W, H)
    if (path.length) {
      const route = [dock, ...path].flatMap((p) => [p.x, p.y])
      g.lineJoin = 'round'
      g.lineCap = 'round'
      line(route, '#182f20a3', 5.4)
      g.setLineDash([5, 7])
      line(route, '#ffdf75', 3.5)
      g.setLineDash([])
    }
    g.save()
    g.scale(1, aspect)
    for (const stop of spots) {
      const at = path.indexOf(stop)
      if (at >= 0 && at < index) continue
      const f = moving && at === index ? Math.max(0, 1 - Math.max(0, progress - 0.57) / 0.4) : 1
      if (f > 0)
        for (const [dx, dy] of stop.balls)
          ball(stop.x + dx * f, (stop.y + dy * f) / aspect, (3.15 + stop.y * 0.0036) * (0.65 + f * 0.35))
    }
    cart(position.x, position.y / aspect, angle, cargo)
    g.restore()
    if (moving && index > 0 && progress < 0.6) {
      const last = path[index - 1]
      g.save()
      g.globalAlpha = Math.min(1, (0.6 - progress) * 3)
      const y = last.y - 34 - progress * 44
      box('#0a3129ed', last.x - 24, y - 13, 48, 26, 12)
      g.fillStyle = '#ffdfa3'
      g.font = 'bold 16px sans-serif'
      g.textAlign = 'center'
      g.fillText('+' + last.count, last.x, y + 5)
      g.restore()
    }
  }

  function preview() {
    const length = measure(path),
      count = load(path),
      ready = path.length === 3
    field.classList.toggle('pk-route', ready)
    stats[0].textContent = path.length + '/3'
    stats[1].textContent = count + '개'
    stats[2].textContent = length + 'm'
    stats[1].classList.toggle('pk-gold', count >= goal)
    stats[2].classList.toggle('pk-gold', ready && length <= budget)
    for (const [i, el] of stops.entries()) {
      const p = spots[i],
        order = path.indexOf(p)
      el.setAttribute('aria-pressed', String(order !== -1))
      el.setAttribute(
        'aria-label',
        `${i + 1}번 구역, 공 ${p.count}개` + (order < 0 ? '' : `, ${order + 1}번째 방문, 선택 취소`),
      )
      el.querySelector('em').textContent = order < 0 ? '' : order + 1
    }
    hint.textContent = ready
      ? full(path)
        ? '만점 경로예요. 이제 출발해요!'
        : [
            count < goal && `공 ${goal - count}개 부족`,
            length > budget && `${length - budget}m 초과`,
            '지금도 출발 가능',
          ]
            .filter(Boolean)
            .join(' · ')
      : path.length
        ? `남은 ${3 - path.length}곳을 골라 주세요`
        : '모을 공의 개수를 보고 세 곳을 누르세요'
    undo.disabled = !path.length
    go.disabled = !ready
    paint()
  }
  function action(p, extendOnly) {
    if (moving || done) return
    const index = path.indexOf(p)
    if (index !== -1) {
      if (extendOnly) return
      path.splice(index, 1)
      api.record('picker_remove')
    } else if (path.length < 3) {
      path.push(p)
      api.record('picker_add')
    } else if (!extendOnly) {
      path[2] = p
      api.record('picker_swap')
    } else return
    api.sound('tick')
    preview()
  }
  // A tap selects one cluster. Sliding across circles is an optional shortcut.
  for (const [i, b] of stops.entries()) {
    let dragged = false
    b.onclick = (e) => {
      if (!dragged || e.detail === 0) action(spots[i])
    }
    b.onpointerdown = (e) => {
      if (moving || !e.isPrimary || e.button !== 0) return
      dragged = false
      pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, old: path.slice() }
      b.setPointerCapture(e.pointerId)
    }
    b.onpointermove = (e) => {
      if (!pointer || e.pointerId !== pointer.id || moving) return
      const p = pointer
      if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 12) {
        p.moved = true
        action(spots[i], true)
      }
      if (!p.moved) return
      const hit = stops.find((t) => {
        const r = t.getBoundingClientRect()
        return (
          Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) < r.width * 0.61
        )
      })
      if (hit) action(spots[Number(hit.dataset.i)], true)
    }
    b.onpointerup = (e) => {
      if (pointer?.id !== e.pointerId) return
      dragged = pointer.moved
      pointer = null
    }
    b.onpointercancel = (e) => {
      if (pointer?.id !== e.pointerId || moving) return
      path.splice(0, path.length, ...pointer.old)
      pointer = null
      preview()
    }
  }
  undo.onclick = () => {
    if (moving || !path.length) return
    path.pop()
    api.sound('tap')
    api.record('picker_undo')
    preview()
  }
  go.onclick = () => {
    if (moving || done || path.length !== 3 || pointer) return
    moving = true
    api.sound('good')
    api.record('picker_start')
    undo.disabled = go.disabled = true
    field.classList.add('pk-moving')
    for (const b of stops) b.disabled = true
    go.textContent = '수거 중…'
    hint.textContent = '카트가 정한 순서대로 공을 모으고 있어요'
    const count = load(path),
      meters = measure(path)
    const progress = (idx, amount) => {
      stats[0].textContent = idx + '/3'
      stats[1].textContent = amount + '개'
    }
    function finish() {
      if (done) return
      done = true
      const score = Math.max(
        35,
        100 - Math.max(0, goal - count) * 5 - Math.ceil(Math.max(0, meters - budget) * 0.38),
      )
      api.finish({
        score,
        title: score === 100 ? '완벽한 수거 경로!' : '볼 수거 완료',
        detail: `공 ${count}개 수거 · ${meters}m 주행`,
      })
    }
    if (api.reduced) return finish()
    let start,
      segment = 0,
      payload = 0,
      heading = 0.42
    stats[0].parentNode.firstChild.nodeValue = '완료 '
    stats[1].classList.remove('pk-gold')
    progress(0, 0)
    function travel(now) {
      if (done) return
      start ??= now
      if (segment >= 3) {
        const t = Math.min(1, (now - start) / 440)
        paint(path[2], heading, 3, t * 0.5, payload)
        if (t === 1) return finish()
      } else {
        const a = path[segment - 1] || dock,
          b = path[segment]
        const t = Math.min(1, (now - start) / (710 + dist(a, b) * 1.25))
        const s = t * t * (3 - 2 * t)
        const angle = Math.atan2((b.x - a.x) * aspect, a.y - b.y)
        const turn = Math.min(1, t * 4.2)
        const change = Math.atan2(Math.sin(angle - heading), Math.cos(angle - heading))
        const bearing = heading + change * turn * turn * (3 - 2 * turn)
        if (s > 0.28) stops[b.i].hidden = true
        paint({ x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s }, bearing, segment, s, payload)
        if (t === 1) {
          payload += b.count
          segment++
          start = now
          heading = angle
          progress(segment, payload)
          api.sound('clink')
        }
      }
      frame = requestAnimationFrame(travel)
    }
    frame = requestAnimationFrame(travel)
  }
  preview()
  return () => {
    done = true
    cancelAnimationFrame(frame)
  }
}
