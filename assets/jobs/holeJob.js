function holeJob(root, api) {
  const round = Math.max(1, api.round | 0)
  const [cross, short] = [
    [5, 9],
    [-5, -8],
    [0, 8],
    [5, -9],
    [-5, 8],
    [0, -9],
  ][(round - 1) % 6]
  const miss = Math.min(7.5, Math.max(1.5, Number(api.stat) || 7.5))
  const pin = 9
  const options = [-10, -5, 0, 5],
    aims = ['그린 중앙', '왼쪽 5m', '핀 정면', '오른쪽 5m']
  const arrow =
    short > 0 ? (cross > 0 ? '↘' : cross < 0 ? '↙' : '↓') : cross > 0 ? '↗' : cross < 0 ? '↖' : '↑'
  const wind =
    (cross ? (cross > 0 ? '오른쪽' : '왼쪽') + ' 5m · ' : '') +
    (short > 0 ? '짧게 ' : '길게 ') +
    Math.abs(short) +
    'm'
  const advice =
    (short > 0 ? '7' : '9') +
    '번으로 핀 ' +
    (cross > 0 ? '왼쪽 5m' : cross < 0 ? '오른쪽 5m' : '정면') +
    '를 노리세요.'
  let aim = 0,
    club = 8,
    active = true,
    hit = false,
    animation,
    timer,
    flight = -1,
    landing
  root.innerHTML = `
  <style>
    .hj-job{flex:1;display:flex;flex-direction:column;container-type:size;min-height:510px;background:linear-gradient(#113a30,#092520);color:#fffaf0}
    .hj-view{position:relative;flex:1;min-height:0;isolation:isolate;overflow:hidden;background:#547745}
    .hj-view canvas{position:absolute;inset:0;width:100%;height:100%;z-index:-1}
    .hj-hud,.hj-wind{position:absolute;display:flex;justify-content:space-between;align-items:center;gap:5px;left:0;right:0;padding:clamp(8px,1.9cqh,17px) 4.8%;font-size:clamp(14px,4.1cqw,17px);text-shadow:0 1px 3px #03281d;font-weight:610}
    .hj-hud{top:0;background:linear-gradient(#06281afa,#06281a99 55%,transparent);padding-bottom:27px}
    .hj-hud b{font-weight:740;color:#ffe1a3;font-size:1.08em}
    .hj-wind{bottom:0;background:linear-gradient(transparent,#092921b8 38%,#092921f5);padding-top:26px}
    .hj-wind b{color:#fce5ae;display:flex;align-items:center;gap:6px}
    .hj-wind b i{font-size:1.4em;font-style:normal;line-height:1}
    .hj-panel{padding:0 4.6% clamp(9px,1.8cqh,16px);border-top:1px solid #fcf5dc33}
    .hj-panel .advisor{height:54px}
    .hj-line{display:flex;justify-content:space-between;align-items:center;font-size:clamp(14px,4cqw,16px);color:#cbddd3;min-height:clamp(29px,4.9cqh,41px);font-weight:550}
    .hj-line strong{color:#f3dbad;font-weight:600}
    .hj-line small{font-size:inherit;color:#d3e4da;font-weight:450}
    .hj-set{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:5px}
    .hj-set button{display:flex;align-items:center;justify-content:center;flex-direction:column;background:#ffffff0b;border:1px solid #c8dcc739;border-radius:12px;color:#f4f9f5;min-height:clamp(45px,7.7cqh,59px);font-size:clamp(14px,4.1cqw,17px);font-weight:610;line-height:1.21;gap:2px;white-space:nowrap;letter-spacing:-.035em}
    .hj-set button small{font-weight:450;color:#c7d5cc;line-height:1.05}
    .hj-set button[aria-pressed=true]{background:#ffda8520;border-color:#eed196;color:#ffe4a9}
    .hj-set button[aria-pressed=true] small{color:#f4dbb1}
    .hj-panel .gold{width:100%;margin-top:clamp(8px,1.8cqh,16px)}
    .hj-advice{position:relative;margin-top:4px}
    .hj-note{position:absolute;inset:0;display:grid;place-items:center;color:#ffe2a1;font-size:17px;font-weight:650;pointer-events:none}
  </style>
  <section class="hj-job">
    <div class="hj-view">
      <canvas role="img" aria-label="그린 오른쪽 핀 옆에는 연못, 왼쪽에는 벙커가 있어요."></canvas>
      <div class="hj-hud"><span>PAR 4 · 두 번째 샷</span><b>핀까지 130m</b></div>
      <div class="hj-wind"><b><i aria-hidden="true">${arrow}</i> 바람 영향</b><span>${wind}</span></div>
    </div>
    <div class="hj-panel">
      <div class="hj-advice"><div class="advisor"></div><div class="hj-note" role="status"></div></div>
      <div class="hj-line"><strong>아이언 선택</strong><small>Lv.${api.level} · 평균 오차 ${miss.toFixed(1)}m</small></div>
      <div class="hj-set" role="group" aria-label="아이언 선택">${[9, 8, 7].map((n) => `<button data-hj-club="${n}">${n}번 <small>${210 - n * 10}m</small></button>`).join('')}</div>
      <div class="hj-line"><strong>조준점</strong><small>점선 원은 바람이 없을 때</small></div>
      <div class="hj-set" role="group" aria-label="조준점">${options.map((x, i) => `<button data-hj-aim="${x}">${aims[i]}</button>`).join('')}</div>
      <button class="gold" data-hj-hit>세컨드 샷 치기</button>
    </div>
  </section>`
  const find = (s) => root.querySelector(s)
  const board = find('.hj-job'),
    canvas = find('canvas'),
    tip = find('.advisor'),
    go = find('[data-hj-hit]'),
    note = find('.hj-note')
  const ctx = canvas.getContext('2d'),
    land = document.createElement('canvas'),
    base = land.getContext('2d')
  const green = new Path2D(
    'M-16 0C-17 -8 -11 -14 -4 -13C2 -12 3 -14 8 -11C15 -8 15.5 -3 13 1C11 5 7 4 5 8C2 13 -6 15 -10 10C-14 6 -11 3 -16 0Z',
  )
  const water = new Path2D(
    'M17 -1C21 -7 29 -4 31 -12S50 -10 55 -9L80 -12V82H21Q36 49 16 32C10 27 18 21 10 15C4 11 7 8 12 6C15 5 15 2 17 -1Z',
  )
  const bunker = new Path2D(
    'M-17 3C-19 2 -22 4 -21 8C-21 11 -17 12 -17 15C-17 18 -13 19 -11 16C-9 13 -14 12 -14 8C-14 6 -15 4 -17 3Z M7 -15C9 -13 14 -14 15 -10C17 -7 21 -8 20 -12C19 -17 13 -19 9 -19C6 -19 4 -17 7 -15Z',
  )
  const fairway = new Path2D(
    'M-17 -17Q4 -27 19 -13L19 1C9 8 6 8 9 16C16 32 -8 47 9 74L-18 74C-32 44 -12 29 -18 18C-23 6 -28 -9 -17 -17Z',
  )
  const tau = Math.PI * 2
  let scale, centreX, centreY
  function oval(c, x, y, rx, ry, paint) {
    c.fillStyle = paint
    c.beginPath()
    c.ellipse(x, y, rx, ry, 0, 0, tau)
    c.fill()
  }
  function line(c, path, color, size) {
    c.lineWidth = size
    c.strokeStyle = color
    c.stroke(path)
  }
  function gradient(c, y, colors) {
    const g = c.createLinearGradient(-22, y - 18, 14, y + 19)
    colors.forEach((col, i) => g.addColorStop(i / (colors.length - 1), col))
    return g
  }
  function scene() {
    const ratio = Math.min(devicePixelRatio || 1, 2.5)
    const w = (canvas.width = land.width = Math.round(canvas.clientWidth * ratio))
    const h = (canvas.height = land.height = Math.round(canvas.clientHeight * ratio))
    scale = Math.min(w / 58, h / 54)
    centreX = w / 2
    centreY = h * 0.51
    if (!scale) return
    if (landing) {
      centreX = Math.max(0.07 * w - landing.x * scale, Math.min(0.93 * w - landing.x * scale, centreX))
      centreY = Math.max(0.21 * h - landing.y * scale, Math.min(0.79 * h - landing.y * scale, centreY))
    }
    let seed = 693
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const c = base
    c.setTransform(scale, 0, 0, scale, centreX, centreY)
    c.fillStyle = gradient(c, 0, ['#224b32', '#547d3a', '#31582e'])
    c.fillRect(-80, -90, 160, 180)
    function turf(path, colors, angle, width) {
      c.save()
      c.fillStyle = gradient(c, 0, colors)
      c.fill(path)
      c.clip(path)
      c.rotate(angle)
      c.fillStyle = '#f1ffad16'
      for (let i = -70; i < 70; i += width * 2) c.fillRect(i, -75, width, 150)
      c.restore()
    }
    line(c, fairway, '#7392448f', 2.8)
    turf(fairway, ['#627e36', '#7e9d3f', '#5f8432'], 0.42, 4.6)
    line(c, green, '#405e27', 3.2)
    line(c, green, '#5b8734', 2.65)
    line(c, green, '#97ad4a', 0.85)
    turf(green, ['#c7d75f', '#a4c350', '#7daa42'], -0.65, 3.4)
    line(c, bunker, '#425825', 1.4)
    line(c, bunker, '#d4af70', 0.55)
    c.fillStyle = gradient(c, 0, ['#b58951', '#f8deb2', '#ffeac6'])
    c.fill(bunker)
    c.save()
    c.clip(bunker)
    c.translate(0.58, 0.63)
    line(c, bunker, '#78533880', 0.8)
    c.restore()
    for (let i = 0; i < 13500; i++) {
      const x = rand() * 110 - 55,
        y = rand() * 110 - 55
      c.fillStyle = i % 2 ? '#fffbaa24' : '#322c141e'
      c.fillRect(x, y, 0.05 + rand() * 0.22, 0.09 + rand() * 0.09)
    }
    line(c, water, '#52582f', 1.6)
    line(c, water, '#baaa72', 0.93)
    line(c, water, '#8bc5a5', 0.54)
    c.fillStyle = gradient(c, 7, ['#8bc7b5', '#378e82', '#116165', '#093b42'])
    c.fill(water)
    c.save()
    c.clip(water)
    for (let i = 0; i < 1100; i++) {
      c.fillStyle = i % 2 ? '#c4f9d536' : '#002f4436'
      c.fillRect(7 + rand() * 50, -17 + rand() * 64, rand() * 2.4, 0.03 + rand() * 0.12)
    }
    c.restore()
    for (let i = 0; i < 85; i++) {
      let x = rand() * 106 - 53,
        y = rand() * 102 - 51
      if ((x > -24 && x < 25 && y > -22 && y < 21) || (x > -21 && y > 0) || (x > 19 && y > -12)) continue
      const r = 2 + rand() * 3
      oval(c, x + r * 0.48, y + r * 0.62, r, r * 0.98, '#0d341da3')
      oval(c, x, y, r * 0.85, r * 0.91, '#214930')
      for (let k = 0; k < 90; k++) {
        const a = rand() * tau,
          d = Math.sqrt(rand()) * r * 0.85,
          bx = d * Math.cos(a),
          by = d * Math.sin(a)
        const light = 30 + rand() * 12 - (14 * (bx + by)) / r
        oval(c, x + bx, y + by, 0.13 * r, 0.16 * r, `hsl(${76 + rand() * 32} 43% ${light}%)`)
      }
    }
    render()
  }
  function render() {
    if (!scale || !active) return
    const c = ctx
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.drawImage(land, 0, 0)
    c.setTransform(scale, 0, 0, scale, centreX, centreY)
    c.lineCap = 'round'
    const ax = pin + aim,
      ay = (club - 8) * 10
    if (!hit) {
      const aimPath = new Path2D(`M-3 70 L${ax} ${ay}`)
      c.setLineDash([0.95, 0.98])
      line(c, aimPath, '#fffde4e0', 0.29)
      const circle = new Path2D()
      circle.arc(ax, ay, miss, 0, tau)
      c.fillStyle = '#f7ec8329'
      c.fill(circle)
      line(c, circle, '#294213ca', 0.6)
      line(c, circle, '#fffed4', 0.32)
      c.setLineDash([])
      const target = new Path2D()
      target.arc(ax, ay, 1.35, 0, tau)
      line(c, target, '#163625', 0.86)
      line(c, target, '#ffffff', 0.52)
    }
    const x = pin
    oval(c, x, 0, 0.63, 0.37, '#28381a')
    line(c, new Path2D(`M${x} 0l4 2`), '#38412488', 0.23)
    line(c, new Path2D(`M${x} 0v-7`), '#3d5327', 0.5)
    line(c, new Path2D(`M${x} 0v-7`), 'white', 0.28)
    c.fillStyle = '#d13b29'
    c.fill(new Path2D(`M${x} -7q2 -.8 4 .3L${x + 1} -4Z`))
    c.fillStyle = '#fc6847'
    c.fill(new Path2D(`M${x} -7q2 -.8 4 .3l-4 .8Z`))
    if (hit) {
      const t = Math.min(1, flight)
      const tx = landing.x,
        ty = landing.y
      const y = ty + (1 - t) ** 2 * 64,
        bx = tx * t + (1 - t) * (-4 - cross * t * 1.6)
      c.lineWidth = 0.31
      c.strokeStyle = '#ffffeee3'
      c.beginPath()
      for (let i = 0; i <= 32; i++) {
        const a = (t * i) / 32
        c.lineTo(tx * a + (1 - a) * (-4 - cross * a * 1.6), ty + (1 - a) ** 2 * 64)
      }
      c.stroke()
      const bounce = Math.max(0, Math.sin((flight - 1) * Math.PI * 4))
      oval(c, bx + 0.28, y + 0.26, 0.87, 0.51, '#123b28a3')
      const rr = 0.78 + 1.1 * (1 - t)
      oval(c, bx, y - bounce, rr + 0.19, rr + 0.19, '#15302f')
      oval(c, bx, y - bounce, rr, rr, '#d2dee0')
      oval(c, bx - 0.15, y - bounce - 0.15, rr * 0.78, rr * 0.78, 'white')
    }
  }
  function pick() {
    for (const b of board.querySelectorAll('[data-hj-club]'))
      b.setAttribute('aria-pressed', Number(b.dataset.hjClub) === club)
    for (const b of board.querySelectorAll('[data-hj-aim]'))
      b.setAttribute('aria-pressed', Number(b.dataset.hjAim) === aim)
    render()
  }
  function shoot() {
    hit = true
    api.record('hole_shot')
    api.sound('clink')
    tip.style.visibility = 'hidden'
    for (const b of board.querySelectorAll('button')) b.disabled = true
    note.textContent = '그린을 향해 날아가는 중'
    go.textContent = '샷 진행 중'
    // Low-discrepancy directions and radii make the same round reproducible.
    const a = (round * 0.381966011 + 0.008) * tau
    const distance = miss * (0.47 + 1.06 * ((round * 0.41421356) % 1))
    const x = pin + aim + cross + Math.cos(a) * distance
    const y = (club - 8) * 10 + short + Math.sin(a) * distance
    landing = { x, y }
    const d = Math.hypot(x - pin, y)
    const inside = (path) => ctx.isPointInPath(path, centreX + x * scale, centreY + y * scale)
    const on = inside(green),
      wet = inside(water),
      sand = inside(bunker)
    const place = on
      ? '그린 안착'
      : wet
        ? '연못에 빠졌어요'
        : sand
          ? '벙커에 들어갔어요'
          : inside(fairway)
            ? '그린 주변'
            : '러프'
    const rescue = !on && !wet && !inside(fairway) ? api.rescue || 0 : 0
    const score = wet ? 12 : Math.max(18, Math.round((on ? 103 : sand ? 61 : 73) - d * 3.35))
    const title = on && d < 3 ? '버디 기회!' : place
    const detail =
      club + '번 아이언 · 핀과 ' + d.toFixed(1) + 'm 차이' + (rescue ? ' · 위기 탈출 +' + rescue : '')
    const start = performance.now()
    flight = 0
    if (Math.abs(x) * scale > canvas.width * 0.43 || Math.abs(y) * scale > canvas.height * 0.28) scene()
    function move(now) {
      if (!active) return
      flight = api.reduced ? 1.25 : Math.min(1.25, (now - start) / 840)
      render()
      if (flight < 1.25) {
        animation = requestAnimationFrame(move)
        return
      }
      api.sound(on ? 'good' : wet ? 'wash' : 'tick')
      api.record(on ? 'hole_green' : wet ? 'hole_water' : sand ? 'hole_bunker' : 'hole_miss')
      note.textContent =
        place + ' · 핀과 ' + d.toFixed(1) + 'm 차이' + (rescue ? ' · 위기 탈출 +' + rescue : '')
      go.textContent = '샷 완료'
      timer = setTimeout(() => {
        if (active) api.finish({ title, detail, score: Math.min(100, score + rescue) })
      }, 1160)
    }
    animation = requestAnimationFrame(move)
  }
  function clicked(e) {
    if (!active || hit) return
    const b = e.target.closest('button')
    if (!b) return
    if (b === go) return shoot()
    if (b.hasAttribute('data-hj-aim')) {
      aim = Number(b.dataset.hjAim)
      api.record('hole_aim')
    } else if (b.hasAttribute('data-hj-club')) {
      club = Number(b.dataset.hjClub)
      api.record('hole_club')
    } else return
    api.sound('tick')
    pick()
  }
  api.advisor(tip, advice)
  board.addEventListener('click', clicked)
  const resize = new ResizeObserver(scene)
  resize.observe(canvas)
  scene()
  pick()
  return () => {
    active = false
    resize.disconnect()
    board.removeEventListener('click', clicked)
    clearTimeout(timer)
    cancelAnimationFrame(animation)
  }
}
