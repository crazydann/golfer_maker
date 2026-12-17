// One short putt. The read, club dispersion and advice are stable until settlement.
function puttJob(root, api) {
  const n = Math.max(0, Math.floor(api.round || 1) - 1)
  const D = [5, 4, 5.5, 3.5, 4.5, 6, 4, 5][n % 8]
  const rise = [1, -1, 2, -1, -2, 1, 1, -2, 2][n % 9]
  const bend = [1, -2, 2, -1, 1, 2, -2][n % 7]
  const target = D + rise * 0.5
  const lineName = (v) =>
    !v ? '정중앙' : (v > 0 ? '오른쪽 ' : '왼쪽 ') + (Math.abs(v) === 2 ? '한 컵' : '반 컵')
  let aim = 0,
    length = D,
    rolling = false,
    done = false,
    timer = 0,
    frame = 0,
    progress = 0,
    result
  const step = (cls, label, symbol) => `<div class="pj-step pj-${cls}" role="group" aria-label="${label}">
    <span>${label}</span>
    <button type="button" data-delta="-1" aria-label="${cls === 'line' ? '왼쪽 반 컵' : '0.5m 줄이기'}">${symbol[0]}</button>
    <output></output>
    <button type="button" data-delta="1" aria-label="${cls === 'line' ? '오른쪽 반 컵' : '0.5m 늘리기'}">${symbol[1]}</button>
    </div>`
  root.innerHTML = `<style>
    .pj-field{position:relative;flex:1;min-height:205px;overflow:hidden;background:linear-gradient(#04201dcb,transparent 42%,transparent 67%,#071b18a8),var(--green) center 30.6%/100% auto no-repeat,#557527}
    .pj-field canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
    .pj-info{position:absolute;inset:0 0 auto;display:flex;align-items:center;justify-content:space-between;padding:15px 5.2%;font-size:15px;line-height:1.5;font-weight:550;color:#fffef3;text-shadow:0 1px 5px #182b1e}
    .pj-info strong{display:block;font:36px/1.15 Georgia,serif;color:#ffe5a7;letter-spacing:-.04em}
    .pj-info strong small{font-size:22px;margin-left:3px}
    .pj-info b{font-weight:650;font-size:16px;color:#ffedb4}
    .pj-read{text-align:right}
    .pj-panel{position:relative;background:linear-gradient(#102f28,#08231e);padding:0 5% max(13px,env(safe-area-inset-bottom));border-top:1px solid #d7eace27}
    .pj-note{position:relative;height:54px;display:grid;align-items:center}
    .pj-status{position:absolute;inset:0;pointer-events:none;display:grid;place-items:center;color:#f6d89e;font-weight:650;font-size:16px}
    .pj-step{display:grid;align-items:center;grid-template-columns:1fr 44px minmax(104px,37%) 44px;min-height:52px;gap:3px;font-size:16px;font-weight:550;border-top:1px solid #d3f5ee1f;color:#c6dcd1}
    .pj-step output{text-align:center;color:#fff8e9;font-size:17px;font-weight:700;line-height:1.2;font-variant-numeric:tabular-nums}
    .pj-step button{width:44px;height:44px;font:24px/1 Arial,sans-serif;display:grid;place-items:center;border:1px solid #c9e9d044;border-radius:50%;background:#bed2b80b;color:#fce0a1}
    .pj-step button:disabled{opacity:.32}
    .pj-panel .pj-hit{margin-top:10px}
    @media(max-width:350px){.pj-info,.pj-info b{font-size:14px}.pj-step output{font-size:16px}}
    </style>
    <div class="pj-field"><canvas aria-hidden="true"></canvas>
      <div class="pj-info"><div><strong>${D}<small>m</small></strong>퍼터 Lv.${api.level}</div>
        <div class="pj-read"><b>${bend > 0 ? '오른쪽' : '왼쪽'}으로 ${Math.abs(bend) === 1 ? '약하게' : '크게'}</b><br>
        ${rise > 0 ? '오르막' : '내리막'} ${Math.abs(rise) * 5}cm</div></div>
    </div>
    <div class="pj-panel">
      <div class="pj-note"><div class="advisor"></div><div class="pj-status" role="status"></div></div>
      ${step('line', '방향', ['←', '→'])}${step('length', '세기', ['−', '+'])}
      <button type="button" class="gold pj-hit" data-analytics-id="putt-hit">퍼팅하기</button>
    </div>`
  const get = (s) => root.querySelector(s)
  const canvas = get('.pj-field canvas'),
    c = canvas.getContext('2d'),
    hit = get('.pj-hit')
  const advisor = get('.advisor'),
    status = get('.pj-status')
  api.advisor(advisor, lineName(-bend) + ' · ' + target + 'm 세기로 쳐요')
  let W, H
  const circle = (x, y, r, h, color) => {
    c.fillStyle = color
    c.beginPath()
    c.ellipse(x, y, r, h, 0, 0, 2 * Math.PI)
    c.fill()
  }
  const grad = (x, y, u, v, colors) => {
    const g = c.createLinearGradient(x, y, u, v)
    colors.forEach((col, i) => g.addColorStop(i / (colors.length - 1), col))
    return g
  }
  function pin(x, y, r) {
    const top = Math.max(12, y * 0.16),
      flagW = Math.min(W * 0.118, y * 0.4)
    c.save()
    c.translate(x, y)
    c.rotate(0.22)
    circle(r * 1.85, 1, r * 1.97, 1.7, '#171e163d')
    c.restore()
    circle(x, y, r + 1, r * 0.36 + 1.5, '#e1dc989a')
    circle(x, y, r, r * 0.36, '#0b1710')
    circle(x, y + 1.4, r - 0.7, r * 0.31, grad(x, y - 4, x, y + 6, ['#39472b', '#101a0f', '#10190b']))
    c.beginPath()
    c.ellipse(x, y, r - 0.35, r * 0.35, 0, 0, Math.PI)
    c.strokeStyle = '#ebede4'
    c.lineWidth = 2.2
    c.stroke()
    c.fillStyle = grad(x - 2, 0, x + 2, 0, ['#615641', '#fff8d9', '#f2ead5', '#8f8272'])
    c.fillRect(x - 1.65, top, 3.3, y - top + 1)
    c.fillStyle = '#30382b'
    c.fillRect(x - 1.6, top + 0.55 * (y - top), 3.2, 0.16 * (y - top))
    c.fillRect(x - 1.6, y - 0.13 * (y - top), 3.2, 0.13 * (y - top))
    c.save()
    c.translate(x + 1, top + 2)
    c.scale(flagW / 40, flagW / 40)
    c.beginPath()
    c.moveTo(0, 0)
    c.bezierCurveTo(14, -5, 23, 11, 42, 5)
    c.bezierCurveTo(28, 14, 11, 15, 0, 24)
    c.closePath()
    c.fillStyle = grad(0, 0, 42, 7, ['#b22317', '#f54e2d', '#ff8250', '#ce2718', '#de3122'])
    c.fill()
    c.strokeStyle = '#ffbc71'
    c.lineWidth = 0.7
    c.stroke()
    c.restore()
    circle(x, top, 2.7, 2.7, '#fff0b7')
  }
  function ball(x, y, r, roll) {
    circle(x + r * 0.36, y + r * 0.92, r * 1.19, r * 0.35, '#1521166b')
    circle(x, y + r * 0.96, r * 0.85, r * 0.22, '#0e190c86')
    const light = c.createRadialGradient(x - r * 0.47, y - r * 0.6, 0, x - r * 0.23, y - r * 0.29, r * 1.36)
    const tones = ['#fffef4', '#fffef5', '#e8e6de', '#afb3a8', '#70796b']
    tones.forEach((v, i) => light.addColorStop(i / 4, v))
    circle(x, y, r, r, light)
    c.save()
    c.translate(x, y)
    c.scale(r, r)
    c.beginPath()
    c.arc(0, 0, 1, 0, Math.PI * 2)
    c.clip()
    for (let i = -4; i <= 4; i++)
      for (let j = -4; j <= 4; j++) {
        const a = (i + 0.5 * (j % 2)) * 0.25,
          b = (j - ((roll * 22) % 1)) * 0.23
        if (a * a + b * b > 0.88) continue
        circle(a, b, 0.072, 0.054, '#6b675329')
        circle(a + 0.018, b + 0.02, 0.056, 0.042, '#fff8ee86')
      }
    c.rotate(0.18)
    c.fillStyle = '#425057'
    c.fillRect(-0.06, -0.64, 0.12, 1.28)
    c.restore()
  }
  function draw() {
    if (!W || !H || done) return
    c.clearRect(0, 0, W, H)
    const x = W / 2,
      y = H * 0.43,
      start = H * 0.875,
      run = start - y,
      r = Math.min(16.8, W * 0.044)
    pin(x, y, r)
    // A straight dashed line shows the selected direction, not the break.
    const X = aim * r,
      endY = y - ((length - D) * run) / D
    if (!rolling) {
      c.save()
      c.setLineDash([4, 5])
      c.lineCap = 'round'
      c.strokeStyle = '#fff9cfe6'
      c.lineWidth = 2
      c.beginPath()
      c.moveTo(x, start)
      c.lineTo(x + X, endY)
      c.stroke()
      c.restore()
      circle(x + X, endY, 4, 3.2, '#ffd269')
      const mid = start - run * 0.52
      for (let side of [-1, 1]) {
        c.save()
        c.translate(x + side * W * 0.25, mid)
        c.scale(Math.sign(bend), 1)
        for (let i = 0; i <= Math.abs(bend); i++) {
          c.beginPath()
          c.moveTo(i * 10 - 10, -4)
          c.lineTo(i * 10 - 5, 0)
          c.lineTo(i * 10 - 10, 4)
          c.strokeStyle = '#ffffeac7'
          c.lineWidth = 1.8
          c.stroke()
        }
        c.restore()
      }
      ball(x, start - 11, Math.min(12, r * 0.8), 0)
      return
    }
    const at = (t) => {
      const d = t * result.travel
      const projected = d <= 1 ? d : 1 + (d - 1) / (1 + 3 * (d - 1))
      const px = x + (result.angle * t + result.curve * t * t * t) * (r / 5.4)
      return [px, start - run * projected, Math.min(12, r * 0.8) * (1 - 0.47 * d)]
    }
    c.beginPath()
    for (let i = 0; i <= 48; i++) {
      const [a, b] = at((progress * i) / 48)
      c.lineTo(a, b)
    }
    c.lineWidth = 2.3
    c.strokeStyle = '#fff0aa99'
    c.stroke()
    const [u, v, z] = at(progress)
    if (!(progress === 1 && result.holed)) ball(u, v - z, z, progress)
    else {
      circle(x, y, r + 6, r * 0.42 + 4, '#fffed731')
      c.strokeStyle = '#ffeb9c'
      c.lineWidth = 1.7
      c.stroke()
    }
  }
  function resize() {
    W = canvas.clientWidth
    H = canvas.clientHeight
    canvas.width = W * 2
    canvas.height = H * 2
    c.scale(2, 2)
    draw()
  }
  function display() {
    get('.pj-line output').textContent = lineName(aim)
    get('.pj-length output').textContent = length + 'm'
    get('.pj-line [data-delta="-1"]').disabled = rolling || aim === -2
    get('.pj-line [data-delta="1"]').disabled = rolling || aim === 2
    get('.pj-length [data-delta="-1"]').disabled = rolling || length === D - 1
    get('.pj-length [data-delta="1"]').disabled = rolling || length === D + 1
    draw()
  }
  function change(e) {
    const button = e.target.closest('.pj-step [data-delta]')
    if (!button || rolling || done || button.disabled) return
    if (button.closest('.pj-line')) {
      aim += Number(button.dataset.delta)
      api.record('putt_line')
    } else {
      length += Number(button.dataset.delta) * 0.5
      api.record('putt_length')
    }
    api.sound('tick')
    display()
  }
  function settle() {
    const { holed, cm } = result
    const title = holed ? '나이스 퍼트!' : '홀까지 ' + cm + 'cm'
    const detail = D + 'm 퍼트 · ' + lineName(aim) + ' · ' + length + 'm 세기'
    const score = holed ? 100 : Math.max(10, 98 - Math.round(cm * 0.53))
    api.record(holed ? 'putt_sunk' : 'putt_missed')
    api.sound(holed ? 'good' : 'tick')
    hit.textContent = title
    status.textContent = holed
      ? '컵 안으로 쏙!'
      : result.travel < 0.98
        ? '조금 짧았어요'
        : result.travel > 1.02
          ? '조금 길었어요'
          : '컵 옆을 스쳤어요'
    timer = setTimeout(() => {
      if (done) return
      done = true
      api.finish({ score, title, detail })
    }, 1200)
  }
  function putt() {
    if (rolling || done) return
    rolling = true
    hit.disabled = true
    advisor.style.visibility = 'hidden'
    hit.textContent = '공이 굴러가요'
    api.record('putt_hit')
    api.sound('clink')
    // The same stroke has less dispersion with a finer putter. Distances in cm.
    const spread = (api.stat * D) / 5
    const lateral = aim * 5.4 + Math.sin(n * 3.72 + 0.52) * spread * 0.046
    const curve = bend * 5.4
    const depth = (length - target) * 100 + Math.sin(n * 1.76 + 0.18) * spread * 0.43
    const travel = 1 + depth / (D * 100)
    const drift = lateral + curve
    const cm = Math.round(Math.hypot(depth, drift))
    const holed = Math.abs(drift) < 2.7 && depth >= -6 && depth <= 22
    result = { travel: holed ? 1 : travel, angle: lateral, curve, holed, cm }
    display()
    const start = performance.now()
    function animate(now) {
      if (done) return
      const t = api.reduced ? 1 : Math.min(1, Math.max(0, (now - start) / 1360))
      progress = t * (2 - t)
      draw()
      if (t < 1) frame = requestAnimationFrame(animate)
      else settle()
    }
    frame = requestAnimationFrame(animate)
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  display()
  root.addEventListener('click', change)
  hit.addEventListener('click', putt)
  return () => {
    done = true
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    observer.disconnect()
    root.removeEventListener('click', change)
    hit.removeEventListener('click', putt)
  }
}
