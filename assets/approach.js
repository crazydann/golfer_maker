'use strict'

// A shot is a preview until the player explicitly saves it. Holding the
// previous attempt in memory keeps free practice out of the season save.
const Approach = (() => {
  const S = Golf.signature
  const { side, gap, metres } = Field
  const attempts = new WeakMap()
  // Side view sampled directly from the two ball flights. Both traces share
  // the same scales, including their bounces and rollout past first contact.
  function analysis(shot, prior) {
    const width =
      300 /
      Math.max(shot.distance, shot.distance + shot.depth, prior ? prior.distance + prior.depth : 0)
    const height = 78 / Math.max(shot.height, prior?.height || 0)
    const x = (z) => 10 + z * width
    function trace(s) {
      const points = Array.from({ length: 101 }, (_, i) => {
        const { z, y } = s.point(i / 100)
        return x(z).toFixed(2) + ',' + (90 - y * height).toFixed(2)
      })
      return `<polyline points="${points.join(' ')}" /><circle cx="${x(s.carry)}" cy="90" r="3" fill="currentColor"/>`
    }
    const label = (s) =>
      (s.depth ? (s.depth < 0 ? '짧게' : '길게') + ' ' + gap(s.depth) + ' · ' : '') +
      (s.error ? side(s.error) + ' ' + gap(s.error) : '핀 중앙')
    const delta = prior && Math.round(10 * (shot.miss - prior.miss)) / 10
    return `<div id="flight-report" hidden>
      <div class="flight-legend"><b>이번 샷 · ${S.profile(state, shot.id).name}</b>
      ${prior ? `<span>직전 · ${S.profile(state, prior.id).name}</span>` : ''}</div>
      <svg viewBox="0 0 320 100" fill="none" role="img" aria-label="옆에서 본 탄도와 첫 착지점">
        <path d="M10 90H310M10 50H310M10 12H310" stroke="#fff3" stroke-width=".8"/>
        <path d="M${x(shot.distance)} 90v-27h10l-10 5" stroke="#fff" stroke-width="1.5"/>
        ${prior ? `<g stroke="currentColor" stroke-width="1.5" opacity=".67" stroke-dasharray="4 4">${trace(prior)}</g>` : ''}
        <g stroke="currentColor" color="var(--brass)" stroke-width="2.4">${trace(shot)}</g>
      </svg>
      <div class="field-figures">
        <span>발사각<b>${shot.launch.toFixed(1)}°</b></span>
        <span>최고점<b>${metres(shot.height)}</b></span>
        <span>비행 시간<b>${shot.flight.toFixed(1)} 초</b></span>
      </div>
      <p>핀 기준 · ${label(shot)}</p>
      ${prior ? `<p class="flight-prev">${delta ? '직전보다 ' + gap(delta) + (delta > 0 ? ' 더 멀어요' : ' 더 가까워요') : '직전과 같은 거리예요'}</p>` : ''}
    </div>`
  }

  function open(id, notes, contour, club = 1, aim = 0, notice = '', retry = false) {
    const initialShape = id
    const target = S.target(state, id, Date.now())
    if (!target || state.phase !== 'plan') return
    const { day, distance, wind } = target
    const options = ApproachModel.clubs(state, distance)
    const available = !(state.signature?.savedOn >= day)
    const view = Field.open(
      'approach',
      '필드 연습',
      `
      ${Field.header('01', '어프로치', distance, notice || (available ? '좌우로 밀어 조준 · 목표 3 m 이내' : '좌우로 밀어 조준 · 자유 연습'))}
      <button class="field-utility" id="shot-notes">샷 노트 ${icon('chevron', 15)}</button>
      <div class="approach-wind" aria-label="${side(wind)} 바람 초속 ${Math.abs(wind)}미터">
        <i class="${wind < 0 ? 'west' : ''}">${icon('arrow', 24)}</i>${Math.abs(wind)} m/s
      </div>
      <div class="field-bottom approach-controls">
        ${Field.ruler('shot-aim', '좌우 조준', -22, 22, 1, 'id="shot-left"', 'id="shot-right"',
          '<div><output id="shot-line" for="shot-aim"></output></div>')}
        <div class="quick-bag" data-amp-block role="group" aria-label="클럽과 구질">
          ${options.map((c, i) => `<button data-quick-club="${i}" aria-label="${c.name} ${c.length}미터">${c.number === 10 ? 'PW' : c.number + '번'}<small>${c.length} m</small></button>`).join('')}
          <button id="shot-bag" aria-controls="approach-bag" aria-expanded="false"><small>구질</small><span></span>${icon('down', 14)}</button>
        </div>
        <div class="field-strike">
          <button id="shot-reset" aria-label="핀 중앙과 처음 클럽, 구질로 되돌리기">${icon('reset', 20)}</button>
          <button class="field-button" id="shot-hit" data-task="signature" data-task-day="${day}" disabled>샷 하기</button>
        </div>
      </div>
      <div class="field-bottom" id="approach-bag" data-amp-block hidden>
        <h3>클럽</h3>
        <div class="bag-row" role="group" aria-label="클럽">
        ${options.map((c, i) => `<button data-club="${i}">${c.name}<b>${c.length} m</b></button>`).join('')}
        </div>
        <h3>구질</h3>
        <div class="bag-row" role="group" aria-label="구질">
        ${S.types.map((t) => `<button data-shape="${t.id}">${contour(t.id)}${t.name}</button>`).join('')}
        </div>
        <p id="bag-hint" aria-live="polite"></p>
        <button class="field-button" id="shot-ready" data-task="signature" data-task-day="${day}">조준하기</button>
      </div>
      <div class="field-bottom field-result" id="shot-result" data-amp-block hidden role="status"></div>`,
    )
    const { get, root } = view
    const hit = get('#shot-hit'),
      line = get('#shot-aim'),
      bag = get('#approach-bag')
    const toggle = get('#shot-bag'),
      controls = get('.approach-controls'),
      panel = get('#shot-result')
    const scene = ApproachScene.create(view, () => {
      hit.disabled = false
      DailyActions.paint(root)
    })
    if (!notice) practiceStarted(retry)
    const restart = () => open(id, notes, contour, club, aim, '', true)
    const changed = () => open(id, notes, contour, 1, 0, '바람이 바뀌었어요. 다시 조준해 보세요.')
    let busy = false
    function adjust(n) {
      if (busy) return
      aim = Field.clamp(n, -22, 22)
      const label = aim ? side(aim) + ' ' + Math.abs(aim) + ' m' : '핀 중앙'
      get('#shot-line').textContent = label
      get('#shot-reset').disabled = !aim && club === 1 && id === initialShape
      Field.dial(line, aim, label)
      get('#shot-left').disabled = aim <= -22
      get('#shot-right').disabled = aim >= 22
      scene.aim(aim, options[club].depth, wind)
    }
    function selection() {
      const p = S.profile(state, id)
      for (const b of root.querySelectorAll('[data-club]'))
        b.setAttribute('aria-pressed', Number(b.dataset.club) === club)
      for (const b of root.querySelectorAll('[data-shape]'))
        b.setAttribute('aria-pressed', b.dataset.shape === id)
      for (const b of root.querySelectorAll('[data-quick-club]'))
        b.setAttribute('aria-pressed', Number(b.dataset.quickClub) === club)
      get('#shot-bag span').textContent = p.name
      get('#bag-hint').textContent = p.name + ' · ' + p.flight + '.'
      adjust(aim)
    }
    function choose(visible) {
      if (busy || Field.busy()) return
      controls.hidden = visible
      bag.hidden = !visible
      toggle.setAttribute('aria-expanded', visible)
      const focus = visible ? get('[data-club][aria-pressed=true]') : toggle
      focus.focus({ preventScroll: true })
    }
    toggle.onclick = () => choose(true)
    get('#shot-ready').onclick = () => choose(false)
    for (const b of root.querySelectorAll('[data-club], [data-quick-club]'))
      b.onclick = () => {
        if (busy || Field.busy()) return
        const next = Number(b.dataset.club ?? b.dataset.quickClub)
        if (club === next) return
        club = next
        selection()
        Field.adjust('club', 'button')
      }
    for (const b of root.querySelectorAll('[data-shape]'))
      b.onclick = () => {
        if (busy || Field.busy() || id === b.dataset.shape) return
        id = b.dataset.shape
        selection()
        Field.adjust('shape', 'button')
      }
    get('#shot-notes').onclick = () => notes(id)
    const nudge = Field.bind(view, {
      control: 'aim', active: () => !busy && bag.hidden,
      get: () => aim, set: adjust, step: 1, min: -22, max: 22,
      pixels: () => 10, input: line,
    })
    get('#shot-left').onclick = () => nudge(-1)
    get('#shot-right').onclick = () => nudge(1)
    get('#shot-reset').onclick = () => {
      if (busy || Field.busy()) return
      id = initialShape
      club = 1
      aim = 0
      selection()
      nudge.reset()
      Field.adjust('reset', 'button')
    }
    selection()

    function result(shot) {
      const { error, miss, depth, holed } = shot
      const eligible = available && miss <= 3
      const canPutt = !holed && miss <= 15
      const p = S.profile(state, id)
      const prev = attempts.get(state)
      const prior = prev?.day === day ? prev : null
      attempts.set(state, shot)
      const delta = prior ? Math.round((prior.miss - miss) * 10) / 10 : 0
      controls.hidden = true
      get('.approach-wind').hidden = true
      get('.field-eyebrow').textContent = holed ? '이글' : canPutt ? '홀까지' : '핀까지'
      get('.field-distance').innerHTML = Field.measure(miss.toFixed(1))
      get('.field-read').textContent = shot.club + ' · ' + p.name
      const title = holed
        ? '샷 이글!'
        : miss <= 3
          ? '나이스 온!'
          : canPutt
            ? '버디 기회'
            : '한 번 더 도전해 보세요'
      const tip = depth
        ? options[1].name + '으로 거리를 맞춰 보세요.'
        : miss > 3
          ? '조준을 ' + side(-error) + '으로 ' + Math.round(miss) + ' m 옮겨 보세요.'
          : eligible
            ? '오늘의 샷으로 기록할 수 있어요.'
            : '오늘의 샷을 이미 기록했어요.'
      const details = delta > 0 && canPutt ? '직전보다 ' + gap(delta) + ' 더 가까워요.' : tip
      panel.dataset.miss = miss
      panel.innerHTML = `
        ${analysis(shot, prior)}
        <div id="flight-brief">
        <h3>${title}</h3>
        <p class="field-summary">${details}</p>
        <div class="field-figures">
          <span>볼 스피드<b>${shot.speed.toFixed(1)} m/s</b></span>
          <span>캐리<b>${metres(shot.carry)}</b></span>
          <span>런<b>${metres(shot.run)}</b></span>
        </div>
        </div>
        ${canPutt ? '<button class="field-button" id="shot-putt">이어서 퍼팅 · ' + gap(miss) + '</button>' : ''}
        <div class="${canPutt ? 'field-links' : 'approach-end'}">
          ${eligible ? `<button id="shot-register" data-task="signature" data-task-day="${day}">오늘의 샷 기록</button>` : ''}
          <button id="shot-again" ${eligible ? '' : 'data-task="signature"'} data-task-day="${day}">다시 치기</button>
        </div>`
      panel.hidden = false
      shotResultViewed()
      DailyActions.paint(panel)
      const report = get('#flight-report')
      const inspect = get('#shot-notes')
      inspect.id = 'shot-analysis'
      inspect.setAttribute('aria-controls', report.id)
      function review(on) {
        inspect.setAttribute('aria-expanded', on)
        inspect.innerHTML = (on ? '샷 결과' : '탄도 분석') + icon('chevron', 15)
        report.hidden = !on
        get('#flight-brief').hidden = on
        panel.classList.toggle('reviewing', on)
        panel.scrollTop = 0
      }
      inspect.onclick = () => review(report.hidden)
      review(false)
      if (!canPutt) get('.approach-end button').classList.add('field-button')
      if (!holed && miss <= 3) playCue('birdie')
      else if (miss > 3 && reducedMotion.matches) swingSound(0, 'iron')
      function putt(saveable) {
        Putting.open({
          week: state.week,
          stats: state.stats,
          follow: {
            distance: miss,
            label: '어프로치',
            day,
            replay: restart,
            register: saveable ? register : null,
          },
        })
      }
      function register(resume) {
        if (!eligible) return
        if (staleSeason()) return location.reload()
        const now = Date.now()
        const draft = trainingDraft()
        draft.signature = structuredClone(state.signature)
        if (!S.record(draft, id, shot.aim, day, now)) return changed()
        const milestones = activityMilestones(now)
        Training.practice(draft, now, 'shot')
        if (!commitAction(draft, '#shot-register, #putt-record')) return
        const next = S.profile(state, id)
        usage.record('signature_saved')
        milestones()
        playCue(next.level > p.level ? 'reward' : 'confirm')
        render()
        notes(
          id,
          next.level > p.level
            ? `${p.name} Lv. ${next.level} 달성! 주특기로 선택했어요.`
            : `${p.name} 기록 완료 · 주특기로 선택했어요.`,
          resume && canPutt ? () => putt(false) : null,
        )
      }
      if (canPutt) get('#shot-putt').onclick = () => putt(eligible)
      if (eligible) get('#shot-register').onclick = () => register(true)
      get('#shot-again').onclick = restart
      panel.querySelector('.field-button').focus({ preventScroll: true })
    }
    hit.onclick = () => {
      if (busy || Field.busy() || !view.present()) return
      if (staleSeason()) return location.reload()
      const shot = ApproachModel.play(state, id, aim, Date.now(), club)
      if (!shot || shot.day !== day) return changed()
      busy = true
      shotPlayed()
      scene.play(shot, () => result(shot))
    }
  }
  return { open }
})()
