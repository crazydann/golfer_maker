'use strict'

const Putting = (() => {
  const { clamp, gap, side } = Field
  const precision = (n) => (Math.round(n * 100) % 10 ? 2 : 1)
  const metres = (n) => n.toFixed(precision(n)) + ' m'
  const lineText = (value) =>
    value
      ? side(value) + ' ' + (Math.abs(value) === 0.5 ? '반' : Math.abs(value)) + ' 컵'
      : '홀 중앙'
  const score = (n) => ['버디', '파', '보기', '더블 보기'][n - 1] || n + '퍼트'
  const last = new WeakMap()

  // The camera is low and central. Project the same metre coordinates for
  // aiming, the roll and the lip so the read survives any viewport change.
  function scene(view, green, ready) {
    const { canvas, ctx: c } = view
    const { distance, drift, grade } = green
    let image,
      aim = 0,
      shot,
      t = 0,
      pixels
    const depth = clamp(0.65 + distance * 0.18, 0.66, 2.2)
    function draw() {
      if (!image || !view.present()) return
      const w = canvas.width,
        h = canvas.height
      const compact = canvas.clientHeight <= 700
      Field.landscape(c, image, 0.5, 0.31, 0.5, 0.3)
      const horizon = 0.31 * h
      const cy = (compact ? 0.412 : 0.44) * h + h * 0.094 * clamp(1 - distance / 1.5) ** 2
      const by = (compact ? 0.616 : 0.673) * h
      const cup = w * clamp(0.061 - (distance - 3.5) * 0.002, 0.042, 0.074)
      // Leave enough pixels at the lip to tell a short putt from a hole-out.
      // A smooth secondary scale expands the last few centimetres without
      // moving either the address point or the cup between camera views.
      const lens = clamp(distance * 2.5, 1.35, 12)
      const radius = (cup * PuttModel.ball) / PuttModel.cup
      pixels = 2 * cup
      const project = (x, z) => {
        const f = z / distance
        const scale = (depth + 1) / (1 + depth * Math.max(f, 0))
        const d = 1 - f
        const near = (d * lens) / (1 + Math.abs(d) * (lens - 1))
        const offset = (by - cy) * (0.48 * d + 0.52 * near)
        const y = offset >= 0 ? cy + offset : cy + offset / (1 - offset / (cy - horizon))
        const r = radius * scale
        const inset = r + w * 0.025
        return { x: clamp(w / 2 + (x * pixels * scale) / PuttModel.cup, inset, w - inset), y, r }
      }
      if (!shot) contours(c, w, h, cy, by, drift, grade)
      Green.cup(c, w / 2, cy, cup, cup * 0.265)
      if (!shot) {
        // A reticle is the start line, never a preview of the solved putt.
        const x = w / 2 + aim * pixels
        c.save()
        c.strokeStyle = '#fffbee'
        c.shadowColor = '#102319'
        c.shadowBlur = 5
        c.lineWidth = w * 0.003
        c.beginPath()
        c.arc(x, cy, w * 0.013, 0, Math.PI * 2)
        c.stroke()
        c.restore()
      }
      const point = shot?.point(t) || { x: 0, z: 0, drop: 0 }
      const pos = project(point.x, point.z)
      if (point.drop < 1) {
        c.save()
        if (point.drop) {
          const bottom = cy + cup * 0.2
          c.beginPath()
          c.rect(0, 0, w, bottom)
          c.clip()
        }
        const r = pos.r
        Green.ball(
          c,
          pos.x,
          pos.y - r + point.drop * r * 2.45,
          r,
          (point.z * 2) / PuttModel.ball,
          1 - point.drop,
        )
        c.restore()
      }
      canvas.dataset.phase = shot ? (t === 1 ? 'rest' : 'roll') : 'address'
    }
    view.load('green', (data) => {
      image = data
      draw()
      ready()
    })
    view.onResize(draw)
    return {
      at: (x) => (pixels ? Math.round((((x - 0.5) * canvas.width) / pixels) * 2) / 2 : 0),
      aim(n) {
        aim = n
        draw()
      },
      roll(result) {
        shot = result
        let cupPlayed = false
        return {
          frame(elapsed) {
            t = clamp(elapsed / result.duration)
            draw()
            if (result.holed && t >= result.dropAt && !cupPlayed) {
              playCue('cup')
              cupPlayed = true
            }
          },
          end() {
            t = 1
            draw()
            if (result.holed && !cupPlayed) playCue('cup')
          },
        }
      },
    }
  }

  function contours(c, w, h, cy, by, drift, grade) {
    c.save()
    c.lineWidth = w * 0.00165
    for (const [i, y] of [cy - h * 0.056, cy + (by - cy) * 0.33, cy + (by - cy) * 0.67].entries()) {
      const amount = drift * w * 0.064
      const offset = (x) => y + amount * (x - 0.5) + w * 0.021 * Math.sin(x * 5 + i * 0.8)
      c.strokeStyle = 'rgba(255,253,225,.47)'
      c.beginPath()
      for (let j = 0; j <= 70; j++) c.lineTo((w * j) / 70, offset(j / 70))
      c.stroke()
      if (!drift && !grade) continue
      c.lineWidth = w * 0.0026
      c.strokeStyle = '#fcf6d9cf'
      for (const x of [0.17, 0.785]) {
        c.save()
        c.translate(x * w, offset(x))
        c.rotate(Math.atan2(grade, drift))
        c.beginPath()
        c.moveTo(-w * 0.009, -w * 0.009)
        c.lineTo(w * 0.003, 0)
        c.lineTo(-w * 0.009, w * 0.009)
        c.stroke()
        c.restore()
      }
      c.lineWidth = w * 0.00165
    }
    c.restore()
  }

  function open(options) {
    const { week, stats, follow } = options
    const back = follow && (follow.back || Field.backToResult())
    const stroke = follow?.stroke || 1
    const green =
      stroke > 1
        ? PuttModel.continuation(week, follow.distance)
        : PuttModel.green(week, follow?.distance)
    const { distance, drift, grade } = green
    const slope = [
      grade > 0 ? '오르막' : grade < 0 ? '내리막' : '평지',
      drift ? side(drift) + ' 경사' : '',
    ]
      .filter(Boolean)
      .join(' · ')
    const { lo, hi } = PuttModel.ruler(distance)
    // A short approach can need a 10 cm adjustment. Weekly greens are
    // calibrated to half metres, while the slider always allows fine tuning.
    const step = follow ? 0.1 : 0.5
    const heading = follow
      ? stroke === 1
        ? '버디 퍼트'
        : stroke === 2
          ? '파 퍼트'
          : stroke + '번째 퍼트'
      : '퍼팅 연습'
    const view = Field.open(
      'putting',
      heading,
      `
      ${Field.header(follow ? '02' : '', heading, distance.toFixed(precision(distance)), slope)}
      ${back ? '<button class="field-utility" id="putt-back">' + icon('left', 16) + ' 샷 결과</button>' : ''}
      <button class="field-utility putt-tip" aria-expanded="false" aria-controls="putt-guide">캐디 ${icon('down', 17)}</button>
      <div hidden id="putt-guide">
        <b>${lineText(-drift)} · ${metres(distance + grade)}</b>
        <p>좌우로 밀어 조준 · 거리 버튼 ±${metres(step)}</p>
        <small>${follow ? '체력 소모와 주간 보상 없음' : options.previous ? '이번 주 보상 완료 · 자유 연습' : '주 1회 · 홀인 200 G / 도전 100 G'}</small>
      </div>
      <div class="field-bottom putt-controls">
        <div class="putt-line">
          <button data-aim="-1" aria-label="왼쪽 반 컵">${icon('left', 19)}</button>
          <output aria-live="polite"></output>
          <button data-aim="1" aria-label="오른쪽 반 컵">${icon('chevron', 19)}</button>
          <i></i>
          <output for="putt-power"></output>
        </div>
        ${Field.ruler('putt-power', '보낼 거리', lo, hi, 0.1, `data-step="-${step}"`, `data-step="${step}"`)}
        <button class="field-button" id="putt-hit" ${follow ? '' : 'data-task="putt"'} disabled>퍼팅하기</button>
      </div>
      <div class="field-bottom field-result" id="putt-result" hidden role="status"></div>`,
    )
    if (stroke === 1) practiceStarted(options.retry)
    const { get, root } = view
    if (back) get('#putt-back').onclick = back
    const guide = get('#putt-guide')
    const tip = get('.putt-tip')
    const powerInput = get('#putt-power')
    const shorter = get(`[data-step="-${step}"]`)
    const longer = get(`[data-step="${step}"]`)
    shorter.setAttribute('aria-label', `보낼 거리 ${metres(step)} 줄이기`)
    longer.setAttribute('aria-label', `보낼 거리 ${metres(step)} 늘리기`)
    const controls = get('.putt-controls')
    const hit = get('#putt-hit')
    const art = scene(view, green, () => {
      hit.disabled = false
      DailyActions.paint(root)
    })
    const panel = get('#putt-result')
    let aim = 0,
      power = distance,
      busy = false
    const guideState = (visible) => {
      tip.setAttribute('aria-expanded', String(visible))
      guide.hidden = !visible
    }
    tip.onclick = () => guideState(guide.hidden)
    function adjust(nextAim, nextPower) {
      if (busy) return
      aim = clamp(nextAim, -2, 2)
      power = Math.round(clamp(nextPower, lo, hi) * 100) / 100
      get('.putt-line output').textContent = lineText(aim)
      get('[for=putt-power]').textContent = metres(power)
      get('[data-aim="-1"]').disabled = aim <= -2
      get('[data-aim="1"]').disabled = aim >= 2
      shorter.disabled = power <= lo
      longer.disabled = power >= hi
      Field.dial(powerInput, power, metres(power))
      art.aim(aim)
    }
    function nudge(direction, strength) {
      if (busy) return
      adjust(aim + direction, power + strength)
      shotSetupChanged()
    }
    root
      .querySelectorAll('[data-aim]')
      .forEach((b) => (b.onclick = () => nudge(Number(b.dataset.aim) / 2, 0)))
    shorter.onclick = () => nudge(0, -step)
    longer.onclick = () => nudge(0, step)
    powerInput.oninput = () => adjust(aim, powerInput.valueAsNumber)
    view.drag((x) => {
      guideState(false)
      adjust(art.at(x), power)
    }, () => aim)
    adjust(0, distance)

    function result(shot, award, prior) {
      tip.hidden = true
      controls.hidden = true
      panel.hidden = false
      const { holed, miss, lateral, depth, lipOut } = shot
      const read =
        Math.abs(depth) > Math.abs(lateral)
          ? (depth < 0 ? '짧게' : '길게') + ' ' + gap(depth)
          : side(lateral) + ' ' + gap(lateral)
      const title = holed
        ? follow
          ? score(stroke) + '!'
          : '나이스 퍼트!'
        : lipOut
          ? '홀컵을 돌고 나왔어요'
          : read
      const suggestion = holed
        ? follow
          ? follow.label + ' · ' + stroke + '퍼트로 홀아웃'
          : lineText(aim) + ' · ' + metres(power) + '로 홀인'
        : (lipOut ? read + ' · ' : '') +
          (follow
            ? '다음은 ' +
              (stroke === 1 ? '파 퍼트' : stroke === 2 ? '보기 퍼트' : stroke + 1 + '번째 퍼트') +
              '예요.'
            : lineText(-drift) + ' · ' + metres(distance + grade) + '로 다시 도전해 보세요.')
      const delta = prior && Math.round((prior.miss - miss) * 100)
      const comparison =
        delta > 0 && !holed ? '직전보다 ' + gap(delta / 100) + ' 더 가까워요.' : null
      const keepPlaying = follow && !holed
      const next = keepPlaying ? PuttModel.continuation(week, miss).distance : null
      panel.innerHTML = `
        <h3>${title}${award?.reward ? ' · +' + award.reward.prize + ' G' : ''}</h3>
        <p class="field-summary">${suggestion}</p>
        ${comparison ? `<p class="field-comparison">${comparison}</p>` : ''}
        <div class="field-figures">
          <span>조준<b>${lineText(aim)}</b></span>
          <span>세기<b>${metres(power)}</b></span>
          <span>남은 거리<b>${holed ? '0 cm' : gap(miss)}</b></span>
        </div>
        ${award?.unlocked ? '<div class="putt-marker">' + Clubhouse.marker(3, 24) + ' 볼 마커 획득</div>' : ''}
        ${
          keepPlaying
            ? `<button class="field-button" id="putt-next">이어 치기 · ${next < 1 ? gap(next) : metres(next)}</button>`
            : follow
              ? `<button class="field-button" id="putt-restart">${follow.label} 다시 치기</button>`
              : '<button id="putt-retry" class="field-button">다시 연습</button>'
        }
        <div class="field-links">
          ${follow ? (follow.register ? `<button id="putt-record" data-task="signature" data-task-day="${follow.day}">오늘의 샷 기록</button>` : keepPlaying ? '<button id="putt-restart">샷부터 다시</button>' : '') : ''}
          <button data-do="close">마치기</button>
        </div>`
      shotResultViewed()
      DailyActions.paint(panel)
      if (get('#putt-record')) get('#putt-record').onclick = () => follow.register(false)
      if (get('#putt-restart')) get('#putt-restart').onclick = follow.replay
      if (keepPlaying)
        get('#putt-next').onclick = () =>
          open({ ...options, follow: { ...follow, back, distance: next, stroke: stroke + 1 } })
      if (!follow)
        get('#putt-retry').onclick = () =>
          open({ ...options, retry: true, previous: options.previous || award?.reward })
      panel.querySelector('.field-button').focus({ preventScroll: true })
    }
    hit.onclick = () => {
      if (!view.present() || busy) return
      if (staleSeason()) return location.reload()
      busy = true
      guideState(false)
      const shot = PuttModel.play(green, aim, power, stats[2])
      shotPlayed()
      const award = follow ? null : options.resolve(shot.holed)
      const prev = last.get(state)
      const prior = prev && prev.week === week && prev.distance === distance ? prev : null
      last.set(state, { week, distance, miss: shot.miss })
      const roll = art.roll(shot)
      if (!reducedMotion.matches || !shot.holed) playCue('putt')
      view.animate(shot.duration, roll.frame, () => {
        roll.end()
        result(shot, award, prior)
      })
    }
  }
  return { open }
})()
