function driveJob(root, api) {
  const carry = Number(api.stat.toFixed(1)),
    control = api.control ?? 1,
    powers = [80, 90, 100]
  const rand = (k) => Math.floor(Math.random() * k)
  const sign = rand(2) ? 1 : -1
  const drills = [
    {
      distance: Math.round(carry * (rand(2) ? 0.8 : 0.9)) + rand(5) - 2,
      wind: sign * (4 + rand(3)),
      x: -sign * (3 + rand(4)),
    },
    { distance: carry + rand(5) - 2, wind: -sign * (7 + rand(4)), x: sign * (2 + rand(6)) },
  ]
  const relative = (x) => (x === 0 ? '정면' : (x > 0 ? '오른쪽 ' : '왼쪽 ') + Math.abs(x) + 'm')
  let shot = 0,
    power = 90,
    state = 'plan',
    frame,
    disposed = false
  const results = []
  root.innerHTML = `
    <style>
      .dj-field{flex:1;position:relative;isolation:isolate;overflow:hidden;background:linear-gradient(#071f20bd,transparent 30%,transparent 77%,#071d17a8),var(--course) 50% 42%/cover;user-select:none}
      .dj-hud{position:absolute;inset:12px 14px auto;display:flex;justify-content:space-between;align-items:center;gap:8px;color:#fff;text-shadow:0 1px 4px #08231c;font-size:clamp(14px,3.85vw,17px)}
      .dj-hud b{display:block;color:#fff8d9;font-size:clamp(19px,5.5vw,24px);line-height:1.2}
      .dj-hud span:last-child{text-align:right}
      .dj-flight{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
      .dj-caption{position:absolute;bottom:10px;left:50%;transform:translateX(-50%);background:#052b22ed;border-radius:30px;border:1px solid #ffe2a460;text-align:center;padding:6px 14px;color:#fff8db;font-size:clamp(14px,4vw,16px);font-weight:620;white-space:nowrap}
      .dj-console{background:linear-gradient(170deg,#103a30,#08231d);border-top:1px solid #ffffff25;padding:11px 16px 14px}
      .dj-console .dj-row{display:flex;align-items:center;justify-content:space-between;gap:9px}
      .dj-console .dj-info{font-size:15px;color:#dce9e0;line-height:1.3}
      .dj-console .dj-info b{color:#ffdf9d}
      .dj-console .dj-aim{flex:1;width:0;height:44px;margin:0;accent-color:#f7d697;touch-action:pan-y;cursor:pointer}
      .dj-nudge{width:44px;padding:0;display:grid;place-items:center}
      .dj-nudge svg{width:26px;color:#ffdf9d}
      .dj-power{flex:1;display:grid;place-items:center;padding:5px 0 6px;border-radius:13px;background:#ffffff05;color:#c1d8cc;font-size:14px;border:1px solid #d8fff329;line-height:1.2}
      .dj-power b{font-size:17px;color:#fffdf7}
      .dj-power[aria-pressed=true]{background:#fede8d21;border-color:#ffdb8d;color:#fff6dc}
      .dj-power[aria-pressed=true] b{color:#ffdc96}
      .dj-console .dj-go{margin-top:12px}
      .dj-console .dj-go:disabled{opacity:.66}
      .dj-console .dj-go:disabled,.dj-console input:disabled{cursor:default}
      @media(max-height:660px){.dj-console{padding:8px 12px}.dj-console .dj-go{margin-top:8px}.dj-hud{inset:8px 12px auto}.dj-caption{bottom:6px;padding-block:4px}}
    </style>
    <div class="dj-field">
      <canvas class="dj-flight" aria-hidden="true"></canvas>
      <div class="dj-hud"><span></span><span></span></div>
      <div class="dj-caption" role="status"></div>
    </div>
    <div class="dj-console">
      <div class="dj-row dj-info"><span>조준 <b></b></span><span>드라이버 Lv.${api.level} · ${carry}m</span></div>
      <div class="dj-row">
        <button class="dj-nudge" data-analytics-id="drive-nudge" aria-label="왼쪽으로 1미터"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5l-7 7 7 7M5 12h15"/></svg></button>
        <input type="range" min="-20" max="20" step="1" value="0" aria-label="좌우 조준" class="dj-aim" data-analytics-id="drive-aim">
        <button class="dj-nudge" data-analytics-id="drive-nudge" aria-label="오른쪽으로 1미터"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5l7 7-7 7M19 12H4"/></svg></button>
      </div>
      <div class="dj-row" role="group" aria-label="스윙 세기와 예상 비거리">${powers.map((v) => `<button class="dj-power" data-analytics-id="drive-power"><b>${v}%</b>${Math.round((v * carry) / 100)}m</button>`).join('')}</div>
      <button class="gold dj-go" data-analytics-id="drive-go"></button>
    </div>`
  const $ = (q) => root.querySelector('.dj-' + q)
  const aim = $('aim'),
    go = $('go'),
    cap = $('caption'),
    canvas = $('flight')
  const [target, breeze] = $('hud').children
  const controls = Array.from(root.querySelectorAll('.dj-power,.dj-nudge,.dj-aim'))
  const g = canvas.getContext('2d')
  const distance = () => Math.round((power * carry) / 100)
  let w, h
  function measure() {
    w = canvas.clientWidth
    h = canvas.clientHeight
    canvas.width = w * 2
    canvas.height = h * 2
    g.setTransform(2, 0, 0, 2, 0, 0)
  }
  function line(x, y, a, b, color, width) {
    g.strokeStyle = color
    g.lineWidth = width
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(a, b)
    g.stroke()
  }
  function oval(x, y, a, b, color, stroke, width) {
    g.beginPath()
    g.ellipse(x, y, a, b, 0, 0, Math.PI * 2)
    g.fillStyle = color
    g.fill()
    if (stroke) {
      g.strokeStyle = stroke
      g.lineWidth = width
      g.stroke()
    }
  }
  function ball(x, y, r) {
    const fill = g.createRadialGradient(x - r * 0.42, y - r * 0.52, r * 0.08, x, y, r)
    fill.addColorStop(0, '#fffef0')
    fill.addColorStop(0.55, '#fff')
    fill.addColorStop(0.8, '#d8e1ec')
    fill.addColorStop(0.94, '#93a5af')
    fill.addColorStop(1, '#d2d9ca')
    oval(x, y, r, r, fill, '#15281e8a', 0.65)
    if (r < 8) return
    // Compress the dimple pattern towards the edge of the sphere.
    for (let j = -5; j <= 5; j++) {
      const latitude = j * 0.24,
        radius = r * Math.cos(latitude)
      for (let i = -5; i <= 5; i++) {
        const longitude = (i + (j % 2) * 0.5) * 0.26,
          cx = x + radius * Math.sin(longitude),
          cy = y + r * Math.sin(latitude),
          rx = radius * 0.084 * Math.cos(longitude),
          ry = radius * 0.08
        oval(cx + 0.25, cy + 0.55, rx, ry, '#ffffff9e')
        oval(cx, cy, rx, ry, '#24345526')
      }
    }
  }
  function tee(x, y, r, ready) {
    // Down the target line, with the sun to the left of the tee box.
    g.save()
    g.translate(x, y)
    g.scale(r, r)
    if (ready) {
      g.save()
      g.translate(1.55, 1.95)
      g.scale(1.7, 0.38)
      const shade = g.createRadialGradient(0, 0, 0, 0, 0, 1)
      shade.addColorStop(0, '#081708b3')
      shade.addColorStop(0.65, '#08170880')
      shade.addColorStop(1, '#08170800')
      oval(0, 0, 1, 1, shade)
      g.restore()
    }
    line(0, 1.84, 0.92, 1.91, '#07170f99', 0.17)
    oval(0, 1.84, 0.29, 0.1, '#07170f88')
    const wood = g.createLinearGradient(-0.13, 0, 0.13, 0)
    wood.addColorStop(0, '#fff9db')
    wood.addColorStop(0.62, '#ffdf99')
    wood.addColorStop(1, '#95582e')
    g.fillStyle = wood
    g.fill(new Path2D('M-.32 .94 H.32 Q.12 1.2 .11 1.33 L.08 1.84 H-.08 L-.11 1.33 Q-.12 1.2 -.32 .94'))
    oval(0, 0.95, 0.32, 0.08, '#fff8da')
    g.restore()
  }
  function targetFlag(x, y, unit, wind) {
    // Keep the rings on the grass plane even on short screens.
    const rx = unit * 10.2,
      ry = Math.min(rx * 0.3, h * 0.045)
    oval(x, y + 1, rx, ry, '#392c123d', '#11231455', 2)
    for (let k = 3; k > 0; k--)
      oval(
        x,
        y,
        (rx * k) / 3,
        (ry * k) / 3,
        k === 1 ? '#ffb432ea' : '#ffdd5e36',
        k === 3 ? '#fffceb' : '#ffdc78',
        k === 3 ? 1.6 : 1,
      )
    g.save()
    g.translate(x, y)
    const pin = Math.min(h * 0.115, 46)
    line(0, 0, pin * 0.7, 3, '#38280c61', 1.2)
    line(0, 0, 0, -pin, '#1f281ead', 2.5)
    line(-0.35, 0, -0.35, -pin, '#fffef7', 1.5)
    g.scale(Math.sign(wind) * pin, pin)
    const cloth = g.createLinearGradient(0, 0, 0.57, 0)
    cloth.addColorStop(0, '#c52f16')
    cloth.addColorStop(0.44, '#ff5c34')
    cloth.addColorStop(0.75, '#d93114')
    cloth.addColorStop(1, '#ff8053')
    g.fillStyle = cloth
    g.strokeStyle = '#fff4cd'
    g.lineWidth = 0.018
    const flag = new Path2D('M0 -1 C.22 -1.06 .36 -.84 .59 -.92 L.58 -.62 C.33 -.56 .24 -.78 0 -.68Z')
    g.fill(flag)
    g.stroke(flag)
    g.restore()
  }
  function aimLine(x, y, ax, ay, r) {
    g.save()
    const length = Math.hypot(ax - x, ay - y)
    g.translate(x, y)
    g.rotate(Math.atan2(ax - x, y - ay))
    line(0, -r - 5, 0, -length + 9, '#122f2899', 2)
    g.setLineDash([5, 5])
    line(0, -r - 5, 0, -length + 9, '#fffce7', 1.6)
    g.restore()
    oval(ax, ay, 9, 9, '#04251f75', '#04251f55', 1)
    oval(ax, ay, 7, 7, 'transparent', '#fff', 1.6)
    for (const s of [-1, 1]) {
      line(ax + 4 * s, ay, ax + 11 * s, ay, '#fff', 1.5)
      line(ax, ay + 4 * s, ax, ay + 11 * s, '#fff', 1.5)
    }
    oval(ax, ay, 1.3, 1.3, '#fff')
  }
  function draw(t = 0) {
    const d = drills[shot],
      unit = w * 0.013,
      center = w * 0.5
    const y0 = h * 0.75,
      r = Math.min(16, w * 0.041, h * 0.039),
      tx = center + d.x * unit,
      ty = 0.42 * h + 18
    const ax = center + Number(aim.value) * unit,
      ay = ty + (d.distance - distance()) * h * 0.0024 * control
    const drift = d.wind * unit,
      land = tx + (ax + drift - tx) * control
    g.clearRect(0, 0, w, h)
    targetFlag(tx, ty, unit, d.wind)
    tee(center, y0, r, t === 0)
    if (t === 0) {
      aimLine(center, y0, ax, ay, r)
      ball(center, y0, r)
      return
    }

    // Follow the aim at launch and finish exactly on the scored landing point,
    // including the error reduction from fitted gear.
    const point = (p) => [
      center + (ax - center) * p + (land - ax) * p * p,
      y0 + (ay - y0) * p - h * 0.325 * 4 * p * (1 - p),
    ]
    g.save()
    g.lineJoin = 'round'
    g.lineCap = 'round'
    // Trace the projected parabola up to t. The bright tail stays with the
    // ball, so its descent remains legible on a straight tee shot.
    const trace = (start) => {
      const [x, y] = point(start),
        [endX, endY] = point(t),
        [mx, my] = point((start + t) / 2)
      g.beginPath()
      g.moveTo(x, y)
      g.quadraticCurveTo(2 * mx - (x + endX) / 2, 2 * my - (y + endY) / 2, endX, endY)
    }
    trace(0)
    g.lineWidth = 4
    g.strokeStyle = '#0b322e4a'
    g.stroke()
    const trail = g.createLinearGradient(0, y0, 0, ay)
    trail.addColorStop(0, '#ffe3a04d')
    trail.addColorStop(1, '#ffda74')
    g.lineWidth = 2
    g.strokeStyle = trail
    g.stroke()
    if (t === 1) {
      oval(land, ay + 1, 10, 5, '#07261c88', '#ffefb6', 1.5)
    } else {
      trace(Math.max(0, t - 0.1))
      g.strokeStyle = '#fffee6'
      g.stroke()
      oval(...point(t), 8, 8, '#fff8bf55')
    }
    g.restore()
    ball(...point(t), Math.max(4, r * (1 - t * 1.9)))
  }
  function preview() {
    if (state !== 'plan') return
    const text = relative(Number(aim.value))
    $('info b').textContent = text
    aim.setAttribute('aria-valuetext', text)
    root
      .querySelectorAll('.dj-power')
      .forEach((b, i) => b.setAttribute('aria-pressed', String(power === powers[i])))
    go.dataset.stage = 'drive_hit'
    go.textContent = `티샷 하기 · ${power}%`
    draw()
  }
  function setup() {
    state = 'plan'
    aim.value = 0
    power = 90
    const d = drills[shot]
    target.innerHTML = `${shot + 1} / 2 · ${relative(d.x)}<b>목표 ${d.distance}m</b>`
    breeze.innerHTML = `옆바람<b>${d.wind > 0 ? '→' : '←'} ${Math.abs(d.wind)}m 밀림</b>`
    cap.textContent = '바람을 고려해 방향과 세기를 맞추세요'
    controls.forEach((b) => (b.disabled = false))
    preview()
  }
  root.querySelectorAll('.dj-power').forEach(
    (b, i) =>
      (b.onclick = () => {
        if (state !== 'plan') return
        power = powers[i]
        api.record('drive_power')
        api.sound('tap')
        preview()
      }),
  )
  root.querySelectorAll('.dj-nudge').forEach(
    (b, i) =>
      (b.onclick = () => {
        if (state !== 'plan') return
        aim.value = Number(aim.value) + (i === 0 ? -1 : 1)
        api.record('drive_nudge')
        api.sound('tick')
        preview()
      }),
  )
  aim.oninput = preview
  aim.onchange = () => {
    api.record('drive_aim')
    api.sound('tick')
  }
  go.onclick = () => {
    if (disposed || state === 'flight') return
    if (state === 'land') {
      if (shot === 0) {
        shot++
        api.nextStep()
        api.record('drive_next')
        api.sound('tap')
        setup()
        return
      }
      disposed = true
      const best = Math.max(...results.map((s) => s.distance))
      const score = Math.round((results[0].score + results[1].score) / 2)
      const error = ((results[0].error + results[1].error) / 2).toFixed(1)
      api.record('drive_review')
      api.finish({
        score,
        title: score >= 90 ? '정교한 티샷!' : '드라이버 훈련 완료',
        detail: `최장 ${best}m · 평균 오차 ${error}m`,
      })
      return
    }
    state = 'flight'
    controls.forEach((b) => (b.disabled = true))
    go.disabled = true
    go.textContent = '공이 날아가는 중…'
    cap.textContent = '티샷 궤적'
    api.record('drive_hit')
    api.sound('clink')
    const d = drills[shot],
      error = control * Math.hypot(distance() - d.distance, Number(aim.value) + d.wind - d.x)
    // Judge the same angular error equally as drives get longer.
    const score = Math.max(10, Math.round(100 - Math.max(0, (error * 190) / carry - 3) * 3.2))
    let start
    function fly(time) {
      if (disposed) return
      start ??= time
      const t = api.reduced ? 1 : Math.min(1, (time - start) / 1450)
      draw(1 - (1 - t) ** 1.07)
      if (t < 1) {
        frame = requestAnimationFrame(fly)
        return
      }
      state = 'land'
      results.push({ score, error, distance: distance() })
      cap.textContent = `${distance()}m · 목표까지 ${error.toFixed(1)}m`
      go.disabled = false
      go.dataset.stage = shot ? 'drive_review' : 'drive_next'
      go.textContent = shot ? '훈련 결과 보기' : '두 번째 샷 준비'
      api.sound(score >= 85 ? 'good' : 'tick')
      api.record('drive_land')
    }
    fly(performance.now())
  }
  measure()
  setup()
  const observer = new ResizeObserver(() => {
    if (disposed || (w === canvas.clientWidth && h === canvas.clientHeight)) return
    measure()
    if (state !== 'flight') draw(state === 'land' ? 1 : 0)
  })
  observer.observe(canvas)
  return () => {
    disposed = true
    observer.disconnect()
    cancelAnimationFrame(frame)
  }
}
