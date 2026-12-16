'use strict'

// Two real swing snapshots, a shared clock and a fixed camera. Studio playback
// is read-only, including when seeking backwards or comparing a training example.
const SwingStudio = (() => {
  const { dot, unit, cross, rad, along } = SwingMesh
  const { at, iron, top, impact, finish, ball } = SwingMotion
  const colors = ['#f5d28f', '#95edce']
  const phases = [
    { key: 'turn', time: top, label: '백스윙', metric: '어깨 회전' },
    { key: 'open', time: impact, label: '임팩트', metric: '골반 회전' },
    { key: 'heel', time: finish, label: '피니시', metric: '뒤꿈치 각도' },
  ]
  let cleanup
  function stop() {
    cleanup?.()
    cleanup = null
  }

  // The two lanes have identical scale. In overlay mode align the origins and
  // rotate towards a face-on view for clearer separation of the two clubheads.
  function camera(overlay) {
    const yaw = (overlay ? -22 : -66) * rad
    const right = [Math.cos(yaw), 0, -Math.sin(yaw)]
    const eye = unit([Math.sin(yaw), 0.115, Math.cos(yaw)])
    return {
      right,
      eye,
      up: cross(eye, right),
      scale: 1,
      x: overlay ? 178 : 67,
      y: 260,
      center: overlay ? 184 : 90,
    }
  }
  const project = (view, point) => [view.x + dot(point, view.right), view.y - dot(point, view.up)]
  function ellipse(c, [x, y], rx, ry, color) {
    c.beginPath()
    c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    c.fillStyle = color
    c.fill()
  }
  function floor(c, view, p) {
    const x = view.center
    const y = view.y
    c.save()
    c.translate(x, y)
    c.scale(1, 0.14)
    const light = c.createRadialGradient(0, 0, 0, 0, 0, 92)
    light.addColorStop(0, '#b9fddd47')
    light.addColorStop(1, '#b9fddd00')
    ellipse(c, [0, 0], 92, 92, light)
    c.restore()
    c.beginPath()
    c.ellipse(x, y, 78, 10, 0, 0, Math.PI * 2)
    c.strokeStyle = '#deffea47'
    c.lineWidth = 0.8
    c.stroke()
    c.save()
    c.shadowBlur = 7
    c.shadowColor = '#061810'
    for (const leg of p.legs) {
      const toe = along(leg.base, leg.shoe[2], 14)
      ellipse(c, project(view, [toe[0], 0, toe[2]]), 15, 2.3, '#03140eaa')
    }
    c.restore()
  }

  function trace(c, view, form, t, color) {
    // The backswing and follow-through run in opposite directions. Fade
    // between their complete arcs through impact rather than jumping trails.
    function stroke(start, end, alpha) {
      if (alpha <= 0 || end <= start) return
      c.beginPath()
      const n = Math.ceil(100 * (end - start))
      for (let j = 0; j <= n; j++) {
        const pose = iron(start + ((end - start) * j) / n - impact, form)
        c.lineTo(...project(view, pose.sweet))
      }
      c.globalAlpha = alpha
      c.strokeStyle = color
      c.lineWidth = 1.3
      c.lineJoin = 'round'
      c.stroke()
      c.globalAlpha = 1
    }
    const ease = SwingMotion.smooth
    stroke(0.3, Math.min(t, top), 0.74 * (1 - ease((t - top) / (impact - top))))
    stroke(top, Math.min(t, impact), 0.64 * (1 - ease((t - impact) / 0.15)))
    stroke(impact, t, 0.64)
  }

  function frame(canvas, pair) {
    const c = canvas.getContext('2d')
    const width = 360,
      height = 282
    return (t, overlay, playing) => {
      // Avoid paying the cost of detailed stills on every animation frame.
      const scale = playing ? 1.5 : 3
      if (canvas.width !== width * scale) {
        canvas.width = width * scale
        canvas.height = height * scale
      } else c.clearRect(0, 0, canvas.width, canvas.height)
      const lane = overlay ? width : width / 2
      const view = camera(overlay)
      const screen = { ...view, scale, x: view.x * scale, y: view.y * scale }
      const target = pair.map(({ form }) => at(t, form))
      for (let i = 0; i < 2; i++) {
        const { model, form } = pair[i]
        const p = target[i]
        const ghost = overlay && !i
        c.save()
        c.scale(scale, scale)
        if (!overlay) c.translate(i * lane, 0)
        if (!ghost) floor(c, view, p)
        trace(c, view, form, t, colors[i])
        const figure = Swing.golfer(model(p), screen, lane * scale, height * scale)
        c.drawImage(figure, 0, 0, lane, height)
        if (ghost) {
          // Tint only the earlier pose so the solid player is always current.
          c.globalCompositeOperation = 'source-in'
          c.fillStyle = colors[0] + 'a6'
          c.fillRect(0, 0, lane, height)
        }
        if (!ghost && t <= impact) ellipse(c, project(view, ball), 2.5, 2.5, '#fff')
        c.restore()
      }
      // A pause marker follows the corresponding joint at each checkpoint.
      for (const [i, pose] of target.entries()) {
        c.save()
        c.scale(scale, scale)
        if (!overlay) c.translate(i * lane, 0)
        let point = pose.club.sweet
        if (!playing && t === impact) point = along(pose.pelvis, pose.hip[2], 14)
        if (!playing && t === finish) {
          const foot = pose.legs[1]
          point = along(foot.base, foot.shoe[2], -5)
        }
        const anchor = project(view, point)
        ellipse(c, anchor, 6, 6, colors[i] + '4a')
        ellipse(c, anchor, 2.7, 2.7, colors[i])
        c.restore()
      }
    }
  }

  function coaching(phase, delta, forecast) {
    if (forecast)
      return [
        '파워를 키우면 어깨를 더 깊게 감아 올릴 수 있어요.',
        '정확도를 키우면 골반이 먼저 돌면서 클럽을 이끌어요.',
        '지구력을 키우면 왼발에 체중을 싣고 마무리해요.',
      ][phase]
    if (!delta)
      return [
        '샤프트 끝을 따라가며 백스윙의 크기를 비교해 보세요.',
        '공을 맞히는 순간 벨트가 어디를 향하는지 보세요.',
        '마지막 자세에서 오른발 뒤꿈치의 높이를 비교해 보세요.',
      ][phase]
    if (delta < 0)
      return [
        '어깨 회전이 줄었어요. 드라이버 연습으로 파워를 키워 보세요.',
        '골반이 덜 열렸어요. 아이언 연습으로 정확도를 키워 보세요.',
        '오른발 뒤꿈치가 덜 들렸어요. 체력 훈련으로 지구력을 길러 보세요.',
      ][phase]
    return [
      '어깨가 더 깊게 돌면서 백스윙이 커졌어요.',
      '공을 맞힐 때 골반이 목표 쪽으로 더 열렸어요.',
      '오른발 뒤꿈치가 더 들리며 왼발에 체중이 실렸어요.',
    ][phase]
  }

  function open({ before, after, show, onBack }) {
    stop()
    const pair = [before, after].map((sample) => {
      const form = SwingMotion.form(sample.player, sample)
      return {
        form,
        model: swingPlayer(sample.player, form.stats),
        metrics: SwingMotion.measure(form),
      }
    })
    const values = phases.map(({ key }) => pair.map((side) => +side.metrics[key].toFixed(1)))
    const deltas = values.map(([first, second]) => +(second - first).toFixed(1))
    // Normalise the observed changes by typical movement in each joint.
    const changes = deltas.map((delta, i) => Math.abs(delta) / [27, 22, 34][i])
    const intro = after.forecast ? 0 : changes.indexOf(Math.max(...changes))
    show(
      '스윙 비교',
      `<div class="studio">
        <div class="studio-scene">
          <div class="studio-labels">
            <span></span><span></span>
          </div>
          <canvas width="360" height="282" role="img"></canvas>
          <div class="studio-readout" aria-live="polite" aria-atomic="true">
            <b></b><span></span><b></b>
          </div>
        </div>
        <div class="studio-tools">
          <div class="studio-player">
            <button class="studio-play" aria-label="스윙 재생">${icon('play', 20)}</button>
            <input type="range" aria-label="두 스윙의 재생 위치" min="0" max="${finish}" step="0.01">
            <button class="studio-rate" aria-label="느리게 재생" aria-pressed="true">0.5배속</button>
          </div>
          <div class="studio-stops" role="group" aria-label="자세별 비교">
            ${phases.map(({ label }) => `<button>${label}</button>`).join('')}
          </div>
          <p class="studio-note"></p>
        </div>
      </div>`,
    )
    const studio = document.querySelector('#popup .studio')
    const head = studio.closest('dialog').querySelector('.dialog-head')
    const title = head.querySelector('h2')
    if (onBack) {
      title.insertAdjacentHTML(
        'beforebegin',
        `<button class="studio-back" aria-label="돌아가기">${icon('left', 22)}</button>`,
      )
      head.querySelector('.studio-back').onclick = () => onBack()
    }
    title.insertAdjacentHTML(
      'afterend',
      `<button aria-pressed="false" class="studio-layer">
        <svg class="glyph" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <rect x="2" y="6" width="12" height="12" rx="3"/>
          <rect x="6" y="2" width="12" height="12" rx="3"/>
        </svg>겹쳐 보기
      </button>`,
    )
    const layer = head.querySelector('.studio-layer')
    const canvas = studio.querySelector('canvas')
    canvas.setAttribute(
      'aria-label',
      `${after.player.name} 선수의 ${before.label}, ${after.label} 스윙 비교`,
    )
    studio.querySelectorAll('.studio-labels span').forEach((tag, i) => {
      tag.textContent = i ? after.label : before.label
    })
    const render = frame(canvas, pair)
    const play = studio.querySelector('.studio-play')
    const seek = studio.querySelector('input')
    const speed = studio.querySelector('.studio-rate')
    const buttons = studio.querySelectorAll('.studio-stops button')
    const numbers = studio.querySelectorAll('.studio-readout b')
    const metric = studio.querySelector('.studio-readout span')
    const note = studio.querySelector('.studio-note')
    let t, phase, animation, last
    let rate = 0.5,
      overlay = false,
      restart = true

    function describe(i) {
      if (phase === i) return
      phase = i
      // Between the three specific poses show the same impact speed as
      // during playback, not a joint measurement from another frame.
      const checkpoint = phases[i]
      metric.textContent = checkpoint ? checkpoint.metric : '헤드 속도 (m/s)'
      numbers.forEach((value, j) => {
        value.textContent = checkpoint
          ? values[i][j].toFixed(1) + '°'
          : pair[j].metrics.speed.toFixed(1)
        value.setAttribute('aria-label', (j ? after.label : before.label) + ' ' + value.textContent)
      })
      buttons.forEach((button, j) => button.setAttribute('aria-pressed', i === j))
      note.textContent = checkpoint
        ? coaching(i, deltas[i], after.forecast)
        : '공을 맞힐 때의 속도예요. 자세를 눌러 멈춰 보세요.'
    }
    function draw(time, playing) {
      t = time
      render(t, overlay, playing)
      seek.value = t
      seek.style.setProperty('--at', (100 * t) / finish + '%')
      seek.setAttribute('aria-valuetext', `${t.toFixed(2)}초`)
      if (!playing) describe(phases.findIndex((item) => item.time === t))
    }
    function pause(time, replay = false) {
      cancelAnimationFrame(animation)
      animation = last = null
      play.setAttribute('aria-label', replay || time >= finish ? '처음부터 재생' : '이어서 재생')
      play.removeAttribute('data-playing')
      restart = replay
      draw(time, false)
    }
    function tick(now) {
      // Keep the two players in lockstep even when software rendering on a phone.
      const next = t + (Math.min(80, now - (last ?? now)) * rate) / 1000
      last = now
      if (next >= finish) return pause(finish, true)
      draw(next, true)
      animation = requestAnimationFrame(tick)
    }
    play.onclick = () => {
      swingPlaybackChanged()
      if (animation != null) return pause(t)
      if (restart || t >= finish) {
        t = 0
        swingViewed()
      }
      play.setAttribute('aria-label', '일시 정지')
      play.toggleAttribute('data-playing', true)
      describe(-1)
      animation = requestAnimationFrame(tick)
    }
    speed.onclick = () => {
      swingPlaybackChanged()
      rate = rate === 1 ? 0.5 : 1
      speed.textContent = rate + '배속'
      speed.setAttribute('aria-pressed', rate < 1)
    }
    layer.onclick = () => {
      swingPlaybackChanged()
      overlay = !overlay
      layer.setAttribute('aria-pressed', overlay)
      studio.classList.toggle('studio-overlay', overlay)
      if (animation == null) draw(t, false)
    }
    buttons.forEach((button, i) => {
      button.onclick = () => {
        swingPlaybackChanged()
        pause(phases[i].time, true)
      }
    })
    seek.onpointerdown = () => pause(t)
    seek.oninput = () => pause(seek.valueAsNumber)
    const hide = () => {
      if (document.hidden && animation != null) pause(t)
    }
    document.addEventListener('visibilitychange', hide)
    cleanup = () => {
      cancelAnimationFrame(animation)
      document.removeEventListener('visibilitychange', hide)
      // The app keeps a closed dialog in the DOM. Release its model buffers.
      seek.onpointerdown = seek.oninput = layer.onclick = play.onclick = speed.onclick = null
      buttons.forEach((button) => {
        button.onclick = null
      })
      if (onBack) head.querySelector('.studio-back').onclick = null
      canvas.width = 0
    }
    pause(phases[intro].time, true)
    if (!head.querySelector('[data-do=close]')) {
      const focusTarget = head.querySelector('.studio-back') || play
      focusTarget.focus({ preventScroll: true })
    }
  }
  return { open, stop }
})()
