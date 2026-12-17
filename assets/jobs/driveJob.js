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
    const fill = g.createRadialGradient(x - r * 0.44, y - r * 0.5, 0, x, y, r)
    fill.addColorStop(0, '#fffef7')
    fill.addColorStop(0.57, '#f7faf6')
    fill.addColorStop(0.91, '#adbcb7')
    fill.addColorStop(1, '#6d857e')
    oval(x, y, r, r, fill, '#102b244e', 0.65)
    if (r < 8) return
    for (let a = -4; a <= 4; a++)
      for (let b = -4; b <= 4; b++) {
        const dx = (b + (a % 2) * 0.5) * r * 0.2,
          dy = a * r * 0.2
        if (Math.hypot(dx, dy) < r * 0.89) {
          oval(x + dx, y + dy + 0.45, r * 0.067, r * 0.06, '#ffffff6f')
          oval(x + dx, y + dy, r * 0.066, r * 0.056, '#39535228')
        }
      }
  }
  function club(x, y, s) {
    g.save()
    g.translate(x, y)
    g.scale(s, s)
    g.rotate(-0.14)
    oval(20, 15, 34, 19, '#0d1d163f')
    line(6, -12, -240, -106, '#1a2523', 6)
    line(6, -13, -240, -107, '#e7d5ae', 1.5)
    line(6, -12, -10, -18, '#10211f', 8)
    line(-6, -16, -9, -17, '#f0be72', 8)
    const shell = new Path2D('M-4 -14 C16 -31 43 -28 46 -2 C50 22 31 29 6 24 Q0 24 -2 18 Q-7 1 -4 -14Z')
    const lustre = g.createLinearGradient(0, -24, 16, 22)
    ;['#95afb2', '#132523', '#314441', '#081415', '#111c1c'].forEach((c, i) =>
      lustre.addColorStop(i / 4, c),
    )
    g.fillStyle = lustre
    g.strokeStyle = '#d9c39c'
    g.lineWidth = 1.4
    g.fill(shell)
    g.stroke(shell)
    g.lineWidth = 1.5
    g.strokeStyle = '#d4af67'
    g.stroke(new Path2D('M12 -18 Q38 -20 39 -1 Q42 15 28 19'))
    line(-3, -11, 0, 19, '#c2cec8', 3)
    line(0, -10, 3, 18, '#718081', 1)
    line(7, 4, 12, 0, '#ffe3a4', 1.5)
    line(12, 0, 7, -4, '#ffe3a4', 1.5)
    g.restore()
  }
  function draw(t = 0) {
    const d = drills[shot],
      unit = w * 0.013,
      center = w * 0.5
    const y0 = h * 0.735,
      r = Math.min(15, w * 0.037),
      tx = center + d.x * unit,
      ty = 0.42 * h + 18
    const ax = center + Number(aim.value) * unit,
      ay = ty + (d.distance - distance()) * h * 0.0024 * control
    const drift = d.wind * unit,
      land = tx + (ax + drift - tx) * control
    g.clearRect(0, 0, w, h)
    for (let k = 3; k > 0; k--)
      oval(
        tx,
        ty,
        k * unit * 3.4,
        k * unit * 1.14,
        k === 1 ? '#ffb432db' : '#ffe06652',
        k === 3 ? '#fffceb' : '#ffdc6f',
        1.8,
      )
    const pin = Math.min(h * 0.11, 45)
    line(tx, ty, tx, ty - pin, '#ffffeb', 2)
    g.beginPath()
    g.moveTo(tx, ty - pin)
    g.lineTo(tx + Math.sign(d.wind) * pin * 0.59, ty - pin * 0.78)
    g.lineTo(tx, ty - pin * 0.59)
    g.closePath()
    g.fillStyle = '#f24e36'
    g.fill()
    g.strokeStyle = '#ffe1b1'
    g.lineWidth = 0.8
    g.stroke()
    oval(center + 13, y0 + r + 9, 23, 4, '#13211987')
    line(center, y0 + 9, center, y0 + r + 8, '#ffe6b6', 3)
    line(center - 4, y0 + r, center + 4, y0 + r, '#fff7e4', 3)
    if (t === 0) {
      line(center, y0, ax, ay, '#0a292599', 3)
      g.setLineDash([5, 5])
      line(center, y0, ax, ay, '#fffcdf', 2)
      g.setLineDash([])
      oval(ax, ay, 7, 7, '#06362f88', '#fff', 2)
      line(ax - 11, ay, ax + 11, ay, '#fff', 1.2)
      line(ax, ay - 11, ax, ay + 11, '#fff', 1.2)
      club(center + r + 11, y0, r / 13)
      ball(center, y0, r)
    } else {
      // Project a rising drive and a late crosswind drift onto the landing zone.
      const point = (p) => [
        center + (ax - center) * p + drift * p * p - drift * 1.75 * p * (1 - p),
        y0 + (ay - y0) * p - h * 0.325 * 4 * p * (1 - p),
      ]
      g.lineJoin = 'round'
      g.lineCap = 'round'
      g.beginPath()
      g.moveTo(center, y0)
      for (let k = 1; k <= 72; k++) g.lineTo(...point((t * k) / 72))
      g.lineWidth = 5
      g.strokeStyle = '#0b322e66'
      g.stroke()
      g.lineWidth = 2.7
      g.strokeStyle = '#ffda74'
      g.stroke()
      if (t === 1) oval(land, ay + 1, 10, 5, '#07261ca8', '#ffefb6', 1.5)
      else oval(...point(t), 8, 8, '#fff8bf55')
      ball(...point(t), Math.max(4, r * (1 - t * 1.9)))
    }
  }
  function preview() {
    if (state !== 'plan') return
    const text = relative(Number(aim.value))
    $('info b').textContent = text
    aim.setAttribute('aria-valuetext', text)
    root
      .querySelectorAll('.dj-power')
      .forEach((b, i) => b.setAttribute('aria-pressed', String(power === powers[i])))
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
