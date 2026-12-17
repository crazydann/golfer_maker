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
      t = 0
    // A longer lens keeps the foreground ball below 60% of the cup width
    // even on the longest putt. At the hole both use the same physical scale.
    const camera = 4 + 2 * distance
    const halfCup = clamp(0.061 - (distance - 3.5) * 0.002, 0.042, 0.074)
    function draw() {
      if (!image || !view.present()) return
      const w = canvas.width,
        h = canvas.height
      const compact = canvas.clientHeight <= 700
      const horizon = 0.31 * h
      const by = Math.min(view.maxY, compact ? 0.616 : 0.673) * h
      const cy = Math.min(by - h * 0.10,
        (compact ? 0.412 : 0.44) * h + h * 0.094 * clamp(1 - distance / 1.5) ** 2)
      const cup = w * halfCup
      const lip = cup * (0.39 + 0.12 * clamp(1 - distance / 2))
      const radius = (cup * PuttModel.ball) / PuttModel.cup
      const pixels = 2 * cup
      // Match the last centimetres of roll to the projected depth of the
      // opening. Compress the rest to fit the green, retaining a linear
      // component so a long putt moves visibly from the first frame.
      const length = (2 * lip * distance) / PuttModel.cup
      const span = Math.min(length, by - cy)
      const lens = 2 * (length / span - 1)
      // Give a tap-in enough separation to see the target at address.
      // Ease out this extra space before reaching the front of the hole.
      const entry = distance - (PuttModel.cup - PuttModel.ball) / 2
      const clearance = Math.max(0, lip + 3 * radius - span)
      const project = (x, z) => {
        const scale = (camera + distance) / (camera + z)
        const d = 1 - z / distance
        const near = (d * (1 + lens)) / (1 + Math.abs(d) * lens)
        const offset = span * (d + near) * 0.5 + clearance * clamp(1 - z / entry) ** 2
        const y = offset >= 0 ? cy + offset : cy + offset / (1 - offset / (cy - horizon))
        const r = radius * scale
        const inset = r + w * 0.025
        return { x: clamp(w / 2 + (x * pixels * scale) / PuttModel.cup, inset, w - inset), y, r }
      }
      const point = shot?.point(t) || { x: 0, z: 0, drop: 0 }
      const pos = project(point.x, point.z)
      c.save()
      if (shot && !reducedMotion.matches) {
        // Ease in toward the cup, keeping even a wide miss inside the frame.
        const zoom = 1 + 0.16 * t * t * (3 - 2 * t)
        c.translate(pos.x, cy)
        c.scale(zoom, zoom)
        c.translate(-pos.x, -cy)
      }
      Field.landscape(c, image, 0.5, 0.31, 0.5, 0.3)
      if (!shot) {
        contours(c, w, h, cy, by, drift, grade)
        Field.guide(c, pos.x, pos.y, w / 2 + aim * pixels, cy, w)
      }
      Green.cup(c, w / 2, cy, cup, lip)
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
      if (point.drop < 1) {
        c.save()
        if (point.drop) {
          // Occlude against the curved front rim only on a captured shot.
          c.beginPath()
          c.moveTo(0, 0)
          c.lineTo(w, 0)
          c.lineTo(w, cy)
          c.ellipse(w / 2, cy, cup, lip, 0, 0, Math.PI)
          c.lineTo(0, cy)
          c.closePath()
          c.clip()
        }
        const r = pos.r
        Green.ball(
          c,
          pos.x,
          pos.y - r + point.drop * (2 * r + lip),
          r,
          (point.z * 2) / PuttModel.ball,
          shot?.holed ? clamp((entry - point.z) / Math.min(entry, PuttModel.cup)) : 1,
        )
        c.restore()
      }
      c.restore()
      canvas.dataset.phase = shot ? (t === 1 ? 'rest' : 'roll') : 'address'
    }
    view.load('green', (data) => {
      image = data
      draw()
      ready()
    })
    view.onResize(draw)
    return {
      halfCup: () => canvas.clientWidth * halfCup,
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
    const step = 0.1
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
      <button class="field-utility putt-tip" id="putt-tip" aria-expanded="false" aria-controls="putt-guide">캐디 ${icon('down', 17)}</button>
      <div hidden id="putt-guide" data-private>
        <b>${lineText(-drift)} · 평지 기준 ${metres(distance + grade)}</b>
        <p>좌우로 밀어 조준 · 거리 버튼 ±${metres(step)}</p>
        <small>${follow ? '체력 소모와 주간 보상 없음' : options.previous ? '이번 주 보상 완료 · 자유 연습' : '주 1회 · 홀인 200 G / 도전 100 G'}</small>
      </div>
      <div class="field-bottom putt-controls">
        <div class="putt-line" data-amp-block>
          <button data-aim="-1" aria-label="왼쪽 반 컵">${icon('left', 19)}</button>
          <div><small>잔디를 좌우로 밀어 조준</small><output aria-live="polite"></output></div>
          <button data-aim="1" aria-label="오른쪽 반 컵">${icon('chevron', 19)}</button>
        </div>
        ${Field.ruler('putt-power', '보낼 거리', lo, hi, step, `data-step="-${step}"`, `data-step="${step}"`,
          '<div>평지 기준 <output for="putt-power"></output></div>')}
        <div class="field-strike">
          <button id="putt-reset" aria-label="홀 중앙과 처음 거리로 되돌리기">${icon('reset', 20)}</button>
          <button class="field-button" id="putt-hit" ${follow ? '' : 'data-task="putt"'} disabled>퍼팅하기</button>
        </div>
      </div>
      <div class="field-bottom field-result" id="putt-result" data-amp-block hidden role="status"></div>`,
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
      get('#putt-reset').disabled = aim === 0 && power === distance
      Field.dial(powerInput, power, metres(power))
      art.aim(aim)
    }
    const active = () => !busy
    const line = Field.bind(view, {
      control: 'aim', active, get: () => aim, set: value => adjust(value, power),
      min: -2, max: 2, step: 0.5, pixels: art.halfCup,
    })
    const pace = Field.bind(view, {
      control: 'power', active, get: () => power, set: value => adjust(aim, value),
      min: lo, max: hi, step, input: powerInput,
    })
    for (const b of root.querySelectorAll('[data-aim]'))
      b.onclick = () => line(Number(b.dataset.aim))
    shorter.onclick = () => pace(-1)
    longer.onclick = () => pace(1)
    get('#putt-reset').onclick = () => {
      if (!active() || Field.busy()) return
      adjust(0, distance)
      line.reset()
      pace.reset()
      Field.adjust('reset', 'button')
    }
    adjust(options.setup?.aim ?? 0, options.setup?.power ?? distance)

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
          open({ ...options, setup: { aim, power }, retry: true, previous: options.previous || award?.reward })
      panel.querySelector('.field-button').focus({ preventScroll: true })
    }
    hit.onclick = () => {
      if (!view.present() || busy || Field.busy()) return
      if (staleSeason()) return location.reload()
      busy = true
      guideState(false)
      const shot = PuttModel.play(green, aim, power, stats[2])
      Field.impact()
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
