'use strict'
const Clubhouse = (() => {
  const marker = (id, size = 48) =>
    `<img class="ball-marker" width="${size}" height="${size}" src="assets/markers/${id}.${id === 6 ? 'svg' : 'webp'}" alt="">`
  const count = (s) => Club.tasks(s).filter(Boolean).length
  const metres = (d) => d.toFixed(1) + ' m'
  const signed = (error) => (error < 0 ? '−' : error > 0 ? '+' : '') + metres(Math.abs(error))
  const offset = (error) =>
    error === 0 ? '핀 정중앙' : (error < 0 ? '핀 앞 ' : '핀 뒤 ') + signed(error)
  const tasks = ['니어핀 한 번 치기', '일정 한 번 확인하기', '오늘의 한 수 풀기']
  const aimKey = 'golfer-maker-near-aim'
  let manualChoice
  try {
    if (localStorage.getItem(aimKey) === 'manual') manualChoice = true
  } catch {
    // A blocked store still allows switching modes for this session.
  }
  const playerPin = () =>
    Club.worn(state) === null ? icon('medal', 21) : marker(Club.worn(state), 29)
  function collectionLink() {
    const worn = Club.worn(state)
    const done = state.introPaid
    return `<button class="club-mission" data-do="markers">
      ${marker(done ? worn : 5, 48)}
      <span><b>${done ? '나의 볼 마커' : '입문 미션 ' + count(state) + ' / 3'}</b>
      <small>${done ? Club.markers[worn][0] + ' 사용 중' : '세 가지를 마치면 100 G와 단풍 마커'}</small></span>
      ${
        done
          ? `<strong>${Club.owned(state).length} / ${Club.markers.length}</strong>`
          : `<span class="mission-progress" aria-hidden="true">${Club.tasks(state)
              .map((v) => `<i class="${v ? 'filled' : ''}"></i>`)
              .join('')}</span>`
      }
      ${icon('chevron', 17)}</button>`
  }
  function collection() {
    const owned = Club.owned(state)
    const worn = Club.worn(state)
    const { routes, repair, d, k } = DailyActions.read(state, Date.now())
    const paths = ['near', repair ? 'repairSlot' : 'toSlot', 'lesson']
    show(
      `나의 볼 마커 · ${owned.length} / ${Club.markers.length}`,
      `
      ${
        !state.introPaid
          ? `<div class="intro-task"><b>입문 미션 · ${count(state)} / 3</b>
      <p>순서는 자유예요. 세 가지를 마치면 단풍 마커와 100 G를 받아요.</p>
      ${Club.tasks(state)
        .map((done, i) => {
          const key = paths[i]
          if (done || !(routes[key] || key === 'repairSlot'))
            return `<span>${icon(done ? 'check' : 'flag', 19)}${tasks[i]}${done ? ' · 완료' : ''}</span>`
          const slot = key === 'repairSlot' ? ` data-day="${d}" data-n="${k}"` : ''
          return `<button data-do="${key}"${slot}>${icon('flag', 19)}${tasks[i]}${icon('chevron', 16)}</button>`
        })
        .join('')}</div>`
          : ''
      }
      <p>모은 마커를 골라 선수 카드에 달아 보세요.</p>
      <div class="pin-grid">${Club.markers
        .map(([label, condition], i) => {
          const earned = owned.includes(i)
          return `<button data-do="equip" data-n="${i}" aria-pressed="${i === worn}" ${earned ? '' : 'disabled'}>
          ${marker(i, 78)}<b>${label}</b>
          <small>${i === worn ? '사용 중' : earned ? '선수 카드에 달기' : condition}</small></button>`
        })
        .join('')}</div>
      ${state.near ? `<div class="life-note">니어핀 최고 기록 · 핀까지 ${metres(state.near.record)}</div>` : ''}
      ${back()}`,
    )
  }
  function equip(n) {
    if (!Club.equip(state, n)) return
    if (save()) usage.record('marker_equipped')
    render()
    popup.close()
    toast(Club.markers[n][0] + ' 마커를 달았어요.')
  }
  function newMarkers(previous) {
    return Club.owned(state).filter((n) => !previous.includes(n))
  }
  const badge = (id) =>
    `<div class="new-pin">${marker(id, 43)}<span>${Club.markers[id][0]} 마커 획득${id === 5 ? ' · +100 G' : ''}</span></div>`
  function near(trip) {
    if (state.phase !== 'plan') return
    const target = trip ? Journey.tee(state, trip.i, trip.duo) : Club.target(state, Date.now())
    if (!target) return
    const resort = trip && Journey.courses[trip.i]
    const limit = target.limit ?? 3
    const { hole, center, width, distance, day } = target
    if (!trip && state.near?.day > day) {
      show(
        '니어핀 도전',
        '<p>오늘보다 나중에 기록된 샷이 있어요. 기기의 날짜와 시간을 확인해 주세요.</p>' + back(),
      )
      return
    }
    const retry = popup.open && popup.querySelector('.near-result:not([hidden]), #putt-result:not([hidden])')
    const today = state.near?.day === day ? state.near : null
    const card = trip && Journey.card(state, hole)
    const last = trip ? (card?.last?.duo === trip.duo ? card.last.error : null) : today?.last
    const reference = Number.isFinite(last) ? Club.aimAt(target, last) : null
    // A stat increase can move a very wide miss outside the available scale.
    const comparable = reference != null && Club.errorAt(target, reference / 1000) === last
    const priorBest = trip ? (trip.duo ? card?.team : card?.solo) : today?.best
    const scale = `<div class="${trip ? 'shot-scale' : 'field-scale'}" style="--spot:${center * 100}%;--size:${(width * 100 * limit) / 3}%">
      <div class="target-zone"></div>
      ${comparable ? `<span class="last-shot" style="left:${reference / 10}%" aria-hidden="true"></span>` : ''}
      <i class="needle"></i>
      <input type="range" min="0" max="1000" id="near-aim" aria-label="샷 세기 조절" aria-describedby="near-read" hidden>
    </div>`
    const shorter = `<button id="near-less" aria-label="10 cm 짧게">${icon('minus', 21)}</button>`
    const longer = `<button id="near-more" aria-label="10 cm 길게">${icon('plus', 21)}</button>`
    const readout = '<div id="near-read" aria-atomic="true"><b></b><small></small></div>'
    const lastLabel = comparable ? `<span class="last-label">직전 ${signed(last)}</span>` : ''
    let view
    if (trip) {
      const heading = trip.duo ? '서진과 합계 ' + resort.goal + ' m 이내' : '핀에서 3 m 안에 붙이기'
      show(
        resort.name + (trip.duo ? ' · 팀 도전' : ' · 티오프'),
        `<section class="closest">
        <div class="pin-landscape" style="background-image:url(assets/escape-${hole}.svg)">
          <canvas width="960" height="540" role="img" aria-label="${playerName()} 선수의 니어핀 샷"></canvas>
          <strong><span>${resort.time} · </span>핀까지 ${distance} m</strong>
        </div>
        <div class="near-play">
          <div class="near-copy"><h3>${heading}</h3>${trip.duo ? `<div class="team-target">서진 ${resort.friend} m · 내 공은 ${limit} m 이내</div>` : ''}<p></p></div>
          ${scale}
          <div class="shot-scale-label">
            <span>짧게</span>${shorter}${readout}${longer}<span>길게</span>
          </div>
          <button class="primary" id="near-hit">샷 하기 ${icon('arrow', 22)}</button>
          <div class="near-controls">
            ${lastLabel || `<span>내 최고 · ${priorBest == null ? '도전 전' : metres(priorBest)}</span>`}
            <button id="near-mode"></button>
          </div>
          <button class="trip-back" data-do="travel" data-n="${hole}" data-day="${Number(trip.duo)}">${icon('left', 18)} 초대장으로</button>
        </div>
        <div class="near-result" role="status" hidden></div>
      </section>`,
      )
    } else {
      const next = Club.nextReward(priorBest)
      const info = `<details class="near-guide field-utility">
        <summary aria-label="점수와 보상">${icon('info', 20)}</summary>
        <div>
          <b>${g.holes[hole].name} · 핀에서 3 m 안에 붙이기</b>
          ${priorBest == null ? '' : `<p>오늘 최고 ${metres(priorBest)}${next ? ` · ${next.goal} m 이내 +${next.prize} G` : ''}</p>`}
          <p>핀에 가까울수록 좋아요. 정확도가 오르면 초록 구간이 넓어져요.</p>
          <p>기본 20 G · 8 m 이내 40 G · 3 m 이내 60 G · 1 m 이내 80 G · 0.1 m 이내 홀인원 100 G</p>
          <p>한국 시간 하루 최고 보상까지 차액만 받아요. 여러 번 쳐도 일정과 체력은 그대로예요.</p>
        </div>
      </details>`
      view = Field.open(
        'closest pin-landscape daily-pin',
        '오늘의 니어핀',
        `${Field.header(
          '01',
          '니어핀 · 3 m 이내' + info,
          distance,
          `<div class="near-copy field-utility"><p></p>${lastLabel}</div>`,
        )}
        <button class="field-utility" id="near-mode"></button>
        <div class="near-play field-bottom">
          ${readout}
          <div class="field-dial">${shorter}${scale}${longer}</div>
          <button class="field-button" id="near-hit" data-task="near" data-task-day="${day}" disabled>샷 하기</button>
        </div>
        <div class="near-result field-result field-bottom" role="status" hidden></div>`,
      )
      view.get('.field-skip').id = 'near-skip'
      const guide = view.get('.near-guide')
      view.root.addEventListener('pointerdown', (e) => {
        if (!guide.contains(e.target)) guide.open = false
      })
    }
    const root = popup.querySelector('.closest')
    const find = (q) => root.querySelector(q)
    const hit = find('#near-hit')
    const aim = find('#near-aim')
    const needle = find('.needle')
    const mode = find('#near-mode')
    const label = find('#near-read')
    const carry = find('#near-read b')
    const margin = find('#near-read small')
    const less = find('#near-less')
    const more = find('#near-more')
    const approach =
      view &&
      ApproachScene.create(view, () => {
        hit.disabled = false
        DailyActions.paint(root)
      })
    const present = () => root.isConnected && popup.open
    // Start within five taps of the zone. Timed play keeps its own moving
    // needle, so switching modes doesn't erase a carefully adjusted shot.
    let manualAim = comparable ? reference : Club.aimAt(target, -limit - 0.5)
    let manual = manualChoice ?? reducedMotion.matches,
      fired = false,
      frame,
      paint,
      position = 0
    let scene
    if (trip) {
      const player = g.normalizePlayer(state.player)
      const form = typeof Swing !== 'undefined' && SwingMotion.form(player, state)
      const course = new Image()
      scene = (error) => {
        if (typeof Swing !== 'undefined' && window.Path2D && course.naturalWidth) {
          paint = Swing.scene(find('canvas'), course, player, hole, {
            form,
            near: { error, distance, limit, pin: target.pin, partner: target.partner },
          })
        }
      }
      course.onload = () => {
        if (!present() || fired) return
        scene(0)
        paint?.(0)
      }
      course.src = `assets/escape-${hole}.svg`
    }
    function move(x) {
      position = x
      needle.style.left = 100 * x + '%'
      const error = Club.errorAt(target, x)
      const inside = Math.abs(error) <= limit
      needle.classList.toggle('inside', inside)
      label.classList.toggle('inside', inside)
      carry.textContent = '예상 ' + metres(distance + error)
      margin.textContent = offset(error)
      if (manual) {
        less.disabled = error === Club.errorAt(target, 0)
        more.disabled = error === Club.errorAt(target, 1)
        aim.setAttribute('aria-valuetext', carry.textContent + ', ' + margin.textContent)
      }
    }
    function adjust(value) {
      manualAim = value
      aim.value = String(value)
      move(Number(aim.value) / 1000)
    }
    function setup() {
      cancelAnimationFrame(frame)
      aim.hidden = !manual
      root.classList.toggle('manual', manual)
      mode.textContent = manual ? '타이밍으로 치기' : '직접 조절하기'
      label.setAttribute('aria-live', manual ? 'polite' : 'off')
      find('.near-copy p').textContent = manual
        ? '끌어서 조준 · ±로 10 cm씩'
        : '초록 구간에서 샷을 눌러요.'
      if (manual) {
        adjust(manualAim)
        return
      }
      const start = performance.now()
      function run(now) {
        if (!present() || fired) return
        const cycle = ((now - start) / 2200) % 2
        move(Math.max(0, 1 - Math.abs(1 - cycle)))
        frame = requestAnimationFrame(run)
      }
      run(start)
    }
    mode.onclick = () => {
      manual = !manual
      manualChoice = manual
      try {
        if (manual) localStorage.setItem(aimKey, 'manual')
        else localStorage.removeItem(aimKey)
      } catch {
        // Keep the current session preference.
      }
      setup()
    }
    aim.oninput = () => adjust(aim.valueAsNumber)
    function nudge(by) {
      adjust(Club.aimAt(target, Club.errorAt(target, position) + by))
      shotSetupChanged()
    }
    less.onclick = () => nudge(-0.1)
    more.onclick = () => nudge(0.1)
    setup()
    practiceStarted(!!retry)
    hit.onclick = () => {
      if (fired || !present()) return
      if (staleSeason()) return location.reload()
      const previous = Club.owned(state)
      const previousBest = state.near?.record
      const now = Date.now()
      const milestones = activityMilestones(now)
      const receipt = trip
        ? Journey.play(state, hole, trip.duo, position)
        : Club.hit(state, day, position, now)
      if (!receipt) {
        near()
        findExpired()
        return
      }
      // Keep the green anchored when the controls give way to the downswing.
      const details = find('details')
      if (details) details.open = false
      if (trip) {
        root.style.minHeight = root.offsetHeight + 'px'
        root.classList.add('in-flight')
      }
      fired = true
      shotPlayed()
      cancelAnimationFrame(frame)
      if (!trip) {
        Training.practice(state, now, 'near')
        Journey.remember(state, target, receipt)
        Club.collect(state)
      }
      if (save()) {
        if (trip) usage.record('journey_completed')
        else milestones()
      }
      render()
      const unlocked = newMarkers(previous)
      const { error, best, prize } = receipt
      const miss = Math.abs(error)
      const won = miss <= limit
      const feedback =
        miss <= 0.1 ? '홀인원!' : won ? '나이스 온!' : error < 0 ? '짧았어요' : '길었어요'
      const next = Club.nextReward(best)
      const record = receipt.improved && priorBest != null ? '오늘 최고 갱신' : '오늘 최고'
      const tip = '방금보다 ' + metres(miss) + (error < 0 ? ' 더 길게' : ' 더 짧게') + ' 쳐 보세요.'
      const result = find('.near-result')
      let finished = false
      let silence
      function stop() {
        cancelAnimationFrame(frame)
        silence?.()
        popup.removeEventListener('close', stop)
      }
      function finish() {
        if (finished || !present()) return
        finished = true
        stop()
        if (paint) paint(Swing.duration)
        find('.near-play').hidden = true
        result.hidden = false
        result.innerHTML = trip
          ? GolfStory.roundResult(hole, trip.duo, receipt)
          : `<h3>${feedback}</h3>
          <div class="field-figures">
            <span>${record}<b>${metres(best)}</b></span>
            <span>이번 보상<b>${prize ? '+' + prize : 0} G</b></span>
            ${next ? `<span class="near-goal">다음 +${next.prize} G<b>${next.goal} m 이내</b></span>` : ''}
          </div>
          ${GolfStory.friendly(previousBest, miss, tip, priorBest)}
          <div class="near-options">
            <div class="near-end">
              <button class="${won ? 'secondary' : 'primary field-button'}" data-do="near">다시 치기</button>
              <button class="${won ? 'primary field-button' : 'secondary'}" data-do="close">육성 홈</button>
            </div>
            ${miss > 0.1 && miss <= 15 ? `<button class="near-putt">${metres(miss)} 퍼팅 ${icon('chevron', 16)}</button>` : ''}
          </div>
          ${unlocked.length ? `<div class="earned-pins">${unlocked.map((i) => marker(i, 31)).join('')}<small>${unlocked.map((i) => Club.markers[i][0]).join(' · ')} 마커 획득${unlocked.includes(5) ? ' · +100 G' : ''}</small></div>` : ''}`
        result
          .querySelector('h3')
          .insertAdjacentHTML(
            'afterend',
            `<div class="near-distance field-summary">${metres(distance + error)} · ${offset(error)}</div>`,
          )
        shotResultViewed()
        GolfStory.keepShot(result, target, receipt, !!trip)
        const putt = find('.near-putt')
        if (putt) {
          putt.onclick = () => {
            if (staleSeason()) return location.reload()
            Putting.open({
              week: state.week,
              stats: state.stats,
              follow: { distance: miss, replay: () => near(), label: '니어핀', par: 3 },
            })
          }
        }
        if (won) playCue('birdie')
        result.querySelector('.primary').focus({ preventScroll: true })
      }
      if (view) {
        root.querySelectorAll('.field-utility').forEach((el) => (el.hidden = true))
        return approach.play(ApproachModel.near(state, distance, error), finish)
      }
      scene(error)
      if (reducedMotion.matches || !paint) return finish()
      find('.near-play').innerHTML = `
        <div class="flight-cue"><small>${trip ? resort.name : g.holes[hole].name} · ${distance} m</small>
        <h3>${playerName()}의 샷</h3><div><i></i></div></div>
        <button class="secondary full" id="near-skip">바로 결과 보기</button>`
      find('#near-skip').onclick = finish
      popup.addEventListener('close', stop, { once: true })
      const progress = find('.flight-cue i')
      let start,
        impact = false
      function swing(now) {
        if (finished) return
        if (!present()) return stop()
        start ??= now
        const t = (now - start) / 1000
        if (!impact && t >= Swing.impact - 0.15) {
          impact = true
          if (t < Swing.impact + 0.06) silence = swingSound(Swing.impact - t, 'iron')
        }
        if (t > Swing.duration) return finish()
        paint(t)
        progress.style.width = (100 * t) / Swing.duration + '%'
        frame = requestAnimationFrame(swing)
      }
      frame = requestAnimationFrame(swing)
    }
    function findExpired() {
      const copy = popup.querySelector('.near-copy p')
      if (copy) copy.textContent = '새 코스가 열렸어요. 3 m 안에 붙여 보세요.'
    }
  }
  return {
    marker,
    playerPin,
    collectionLink,
    badge,
    metres,
    trip: (i, duo) => near({ i, duo }),
    actions: { near: () => near(), markers: collection, equip },
  }
})()
