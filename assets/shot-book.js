'use strict'

const ShotBook = (() => {
  const S = Golf.signature
  const today = () => Golf.life.koreaDay(Date.now())
  const available = (day) => !(state.signature?.savedOn >= day)
  const side = (n) => (n < 0 ? '왼쪽' : n > 0 ? '오른쪽' : '중앙')
  const metres = (n) => Math.abs(n).toFixed(1) + ' m'
  const training = (p) =>
    p.training.map((id) => (g.activities[id] || g.life.actions[id]).name).join(' 또는 ')
  const contour = (id) => {
    const x = id === 'draw' ? 51 : id === 'fade' ? -5 : 23
    return `<svg class="shot-symbol" viewBox="0 0 46 46" fill="none" aria-hidden="true">
      <path d="M4 35Q23 42 42 35" stroke="currentColor" stroke-opacity=".4" stroke-width="1.5"/>
      <path d="M23 37Q${x} 20 23 8" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="23" cy="8" r="4" fill="currentColor"/><circle cx="23" cy="37" r="2.7" fill="currentColor"/>
    </svg>`
  }
  function home(day) {
    const p = S.profile(state)
    const ready = available(day)
    const title = p ? p.title : '나만의 샷 만들기'
    const detail = p ? `Lv. ${p.level} · ${ready ? '오늘의 도전' : '기록 완료'}` : '바람 읽기'
    return `<button class="shot-link" data-do="signature">
      ${contour(p?.id || 'draw')}
      <span><b>${title} ${Clubhouse.flag(ready)}</b><small>${detail}</small></span>
      ${icon('chevron', 18)}</button>`
  }
  function progress(p) {
    if (!p.next)
      return `<div class="shot-progress mastered">${icon('medal', 21)}최고 단계 달성 · 기록 ${p.count}일</div>`
    const [days, n] = p.next
    const metric = (text, value, goal) => `<span>${text} <b>${Math.min(value, goal)} / ${goal}</b>
      <i><i style="width:${100 * Math.min(1, value / goal)}%"></i></i></span>`
    return `<div class="shot-progress">
      <strong>Lv. ${p.level + 1} 조건</strong>
      ${metric('기록일', p.count, days)}
      ${n ? metric('훈련', p.sessions, n) : ''}
    </div>
    <small>${n ? (p.sessions >= n ? '훈련 조건을 채웠어요. ' + (days - p.count) + '일 더 기록해 보세요.' : training(p) + '을 일정에서 완료하세요.') : '핀 3 m 안에 붙이고 오늘의 샷으로 기록하세요.'}</small>`
  }
  function history(s, id) {
    const plays = s.signature.rounds.filter((r) => r.id === id)
    return plays
      .map(
        (
          r,
        ) => `<button class="shot-history" data-do="highlight" data-n="${r.week}" data-day="${graduates.indexOf(s)}">
      ${icon('play', 17)}
      <span>${g.tour[g.tourIndex(r)].name} · ${r.index + 1}H</span>
      <b>${['버디', '파', '보기'][r.score + 1]} · 다시 보기</b></button>`,
      )
      .join('')
  }
  function card(s, p, full = false) {
    return `<div class="shot-card">
      <div class="shot-card-main">${contour(p.id)}
        <span><small>${s.player?.name || '한여름'} · ${p.name} Lv. ${p.level}</small>
        <b>${p.title}</b></span>
      </div>
      <div class="shot-achievements">
        <span>첫 기록<b>${g.date(p.week)}</b></span>
        <span>기록일<b>${p.count}일</b></span>
        <span>핀까지 최단<b>${metres(p.best)}</b></span>
      </div>
      ${full ? progress(p) : ''}
    </div>`
  }
  const tabs = (selected) => `<div class="shot-tabs" role="group" aria-label="구질 선택">
    ${S.types.map((t) => `<button type="button" data-shape="${t.id}" aria-pressed="${selected === t.id}">${contour(t.id)}${t.name}</button>`).join('')}
    </div>`
  function notes(id = state.signature?.active || 'draw', notice = '') {
    const p = S.profile(state, id)
    const active = id === state.signature?.active
    show(
      '나의 샷 노트',
      `<section class="shot-book">
      ${notice ? `<b class="shot-message" role="status">${notice}</b>` : ''}
      ${tabs(id)}
      ${p.level ? card(state, p, true) : `<div class="shot-card">${p.flight}.${progress(p)}</div>`}
      <p>${p.tactic} · 파${g.holes[p.hole].par}에 유리해요.<br>대회마다 주특기 샷을 한 번 쓸 수 있어요.</p>
      ${
        p.level
          ? `<form class="shot-name">
        <input aria-label="샷 이름" value="${p.nickname}" maxlength="10" placeholder="샷 이름 짓기 · 10자 이내" autocomplete="off">
        <button>이름 저장</button></form>`
          : ''
      }
      ${p.level && !active ? `<button id="shot-equip" class="primary">${p.name}를 주특기로 선택</button>` : ''}
      ${active ? `<button class="secondary full" data-do="preview" data-n="${p.hole}">${icon('play', 18)} 주특기 스윙 보기</button>` : ''}
      <button class="${active || !p.level ? 'primary' : 'secondary'} full" id="shot-retry">${icon('wind', 22)} ${p.name} 연습하기</button>
      ${p.level ? history(state, p.id) : ''}
      <small>하루 한 구질만 기록할 수 있어요. 한국 시간 자정에 바람이 바뀌면 다시 기록할 수 있어요.</small>
      </section>`,
    )
    for (const button of popup.querySelectorAll('[data-shape]'))
      button.onclick = () => notes(button.dataset.shape)
    $('shot-retry').onclick = () => practice(id)
    if (!p.level) return
    const form = popup.querySelector('.shot-name')
    form.onsubmit = (e) => {
      e.preventDefault()
      if (staleSeason()) return location.reload()
      if (!S.rename(state, id, form.querySelector('input').value))
        return toast('한글, 영문, 숫자와 공백만 사용할 수 있어요.')
      save()
      render()
      notes(id, '샷 이름을 저장했어요.')
    }
    if (!active)
      $('shot-equip').onclick = () => {
        if (staleSeason()) return location.reload()
        if (S.equip(state, id)) {
          save()
          render()
          notes(id, '주특기를 바꿨어요.')
        }
      }
  }

  // Top-down yardage book. The launch line and the curve are independent.
  // Project 1 m sideways as 4.2 units, exaggerating the break for readability.
  const scale = 4.2
  function path(aim, bend, drift = 0) {
    const control = 200 + (scale * (aim - 2 * bend)) / 2
    return `M200 292 Q${control} 172.5 ${200 + (aim + bend + drift) * scale} 53`
  }
  function map(t) {
    return `<div class="shot-map">
      <svg viewBox="0 0 400 324" aria-hidden="true">
        <circle cx="200" cy="53" r="${3 * scale}" fill="#ecff9659" stroke="#ebff8e" stroke-width="2"/>
        <path d="M200 53V16" stroke="#173e30" stroke-width="4"/>
        <path d="M200 53V16" stroke="#fff" stroke-width="2.6"/>
        <path d="M201 16l21 6-21 7z" fill="#ff654d" stroke="#ffddd1" stroke-width="1"/>
        <ellipse cx="200" cy="53" rx="4.2" ry="2.7" fill="#10241b"/>
        <g fill="none" stroke-linecap="round">
          <path id="shot-previous" stroke="#eaf4ed88" stroke-width="2"/>
          <path id="shot-guide" stroke="white" stroke-dasharray="3 8" stroke-width="2.5"/>
          <path id="shot-trace" stroke="#fff69c" stroke-width="3.3" pathLength="1"/>
          <circle id="shot-landing" cy="53" r="7" stroke="white" stroke-width="2"/>
        </g>
        <circle id="shot-ball" cx="200" cy="292" r="6.5" fill="#fff" stroke="#174336" stroke-width="1"/>
      </svg>
      <span class="shot-wind">${t.wind > 0 ? '→' : '←'} ${Math.abs(t.wind)} m/s</span><span class="shot-length">${t.distance} m</span>

    </div>`
  }
  function practice(id = state.signature?.active || 'draw') {
    const p = S.profile(state, id)
    const t = S.target(state, id, Date.now())
    if (!t || state.phase !== 'plan') return
    const canRecord = available(t.day)
    show(
      '나만의 샷',
      `<section class="shot-book shot-range">
      ${tabs(id)}
      <div class="shot-explain">${p.flight}.<span>무풍 기준</span></div>
      ${map(t)}
      <div class="shot-aim">
        <button type="button" id="shot-left" aria-label="왼쪽으로 1미터">−</button>
        <div><output id="shot-line" for="shot-aim"></output>
        <input type="range" aria-label="좌우 조준" id="shot-aim" min="-22" max="22" value="0"></div>
        <button type="button" id="shot-right" aria-label="오른쪽으로 1미터">+</button>
      </div>
      <div id="shot-hint" aria-live="polite">바람은 ${side(t.wind)}으로 불어요. 조준을 옮겨 핀 3 m 안에 붙여 보세요.</div>
      <div class="shot-buttons">
        <button type="button" id="shot-register" class="primary" hidden>오늘의 샷 기록</button>
        <button type="button" id="shot-hit" class="primary">${p.name} 치기 ${icon('arrow', 22)}</button>
      </div>
      <div class="shot-footer"><span>${canRecord ? '하루 한 번 기록 · 연습 무제한' : '오늘 기록 완료 · 자유 연습'}</span>
        <button type="button" id="shot-notes">샷 노트 ${icon('chevron', 16)}</button></div>
    </section>`,
    )
    const area = popup.querySelector('.shot-map')
    const range = $('shot-aim'),
      hint = $('shot-hint'),
      hit = $('shot-hit'),
      register = $('shot-register')
    const ball = $('shot-ball'),
      trace = $('shot-trace'),
      previous = $('shot-previous')
    let busy = false,
      result
    const isOpen = () => area.isConnected && popup.open
    for (const button of popup.querySelectorAll('[data-shape]'))
      button.onclick = () => practice(button.dataset.shape)
    $('shot-notes').onclick = () => notes(id)
    function aim(value) {
      if (busy) return
      if (result) {
        hint.textContent = `이전 샷은 핀에서 ${metres(result.error)} 거리예요. 옅은 선과 비교해 보세요.`
        previous.setAttribute('d', trace.getAttribute('d'))
        trace.removeAttribute('d')
        hit.className = 'primary'
        register.hidden = true
        result = null
      }
      range.value = value
      const n = range.valueAsNumber
      const line = n ? side(n) + ' ' + Math.abs(n) + ' m' : '핀 중앙'
      $('shot-line').textContent = '조준 · ' + line
      range.setAttribute('aria-valuetext', line)
      $('shot-guide').setAttribute('d', path(n, t.bend))
      $('shot-landing').setAttribute('cx', 200 + (n + t.bend) * scale)
      ball.setAttribute('cx', 200)
      ball.setAttribute('cy', 292)
      $('shot-left').disabled = n === -22
      $('shot-right').disabled = n === 22
    }
    range.oninput = () => aim(range.value)
    $('shot-left').onclick = () => aim(range.valueAsNumber - 1)
    $('shot-right').onclick = () => aim(range.valueAsNumber + 1)
    // Move the no-wind landing ring directly, or use the stepper or keyboard.
    function place(e) {
      const box = area.getBoundingClientRect()
      aim(Math.round((((e.clientX - box.left) * 400) / box.width - 200) / scale - t.bend))
    }
    area.onpointerdown = (e) => {
      if (!busy && e.isPrimary && e.button === 0) {
        area.setPointerCapture(e.pointerId)
        place(e)
      }
    }
    area.onpointermove = (e) => {
      if (area.hasPointerCapture(e.pointerId)) place(e)
    }
    aim(0)
    function finish(shot) {
      const miss = Math.abs(shot.error)
      result = shot
      busy = false
      range.disabled = false
      $('shot-left').disabled = shot.aim === -22
      $('shot-right').disabled = shot.aim === 22
      hit.disabled = false
      hit.textContent = '다시 치기'
      const landed = miss === 0 ? '홀인원!' : `핀 ${side(shot.error)} ${metres(miss)}`
      if (miss <= 3) {
        hint.textContent = landed + (canRecord ? ' · 성공!' : ' · 성공! 오늘은 이미 기록했어요.')
        if (canRecord) {
          register.hidden = false
          hit.className = 'secondary'
        }
      } else {
        hint.textContent =
          landed + ` · 조준을 ${side(-shot.error)}으로 ${Math.round(miss)} m 옮겨 보세요.`
      }
    }
    function start() {
      if (busy || !isOpen()) return
      const shot = S.attempt(state, id, range.valueAsNumber, Date.now())
      if (shot.day !== t.day) return changed()
      swingSound(0, 'iron')
      busy = true
      hit.disabled = range.disabled = $('shot-left').disabled = $('shot-right').disabled = true
      hit.textContent = '샷을 날리는 중…'
      register.hidden = true
      hit.className = 'primary'
      hint.textContent = '바람을 타고 공이 날아가요.'
      trace.setAttribute('d', path(shot.aim, shot.bend, shot.drift))
      const length = trace.getTotalLength()
      const start = performance.now()
      function frame(now) {
        if (!isOpen()) return
        const progress = reducedMotion.matches ? 1 : Math.min(1, Math.max(0, now - start) / 950)
        const u = 1 - (1 - progress) ** 1.5
        const pt = trace.getPointAtLength(u * length)
        trace.style.strokeDasharray = u + ' 1'
        ball.setAttribute('cx', pt.x)
        ball.setAttribute('cy', pt.y)
        ball.setAttribute('r', 6.5 + 3 * Math.sin(Math.PI * u))
        if (progress < 1) requestAnimationFrame(frame)
        else finish(shot)
      }
      frame(start)
    }
    function changed() {
      practice(id)
      toast('바람이 바뀌었어요. 다시 조준해 보세요.')
    }
    hit.onclick = start
    register.onclick = () => {
      if (busy || !isOpen() || !result || !canRecord) return
      if (staleSeason()) return location.reload()
      if (!S.record(state, id, result.aim, t.day, Date.now())) return changed()
      save()
      render()
      const next = S.profile(state, id)
      playCue('confirm')
      notes(
        id,
        next.level > p.level
          ? `${p.name} Lv. ${next.level} 달성! 주특기로 선택했어요.`
          : `${p.name} 기록 완료 · 주특기로 선택했어요.`,
      )
    }
  }

  function tournament() {
    const p = S.profile(state)
    if (!p?.level) return ''
    const used = S.used(state)
    if (used) return result(state)
    const [birdie, par, bogey] = g.odds(state, 2)
    const fit = p.hole === g.holeId(state)
    return `<button class="option signature-option" data-do="shot" data-n="2">
      ${contour(p.id)}<span><b>${p.title} · Lv. ${p.level}</b>
      <small>${p.nickname ? p.name + ' · ' : ''}대회 1회 · ${fit ? '이 홀에 유리' : p.tactic}</small>
      버디 ${birdie}% · 파 ${par}% · 보기 ${bogey}%</span></button>`
  }
  function result(s) {
    const r = S.used(s)
    if (!r) return ''
    return `<div class="shot-result">${contour(r.id)}<span>${S.profile(s, r.id).title} 사용 · ${r.index + 1}H ${['버디', '파', '보기'][r.score + 1]}</span></div>`
  }
  function season(s) {
    const p = S.profile(s)
    if (!p?.level) return ''
    return (
      card(s, p) +
      S.types
        .map((t) => {
          const other = S.profile(s, t.id)
          if (!other.level) return ''
          const detail =
            other.id === p.id
              ? ''
              : `<div class="shot-history">${other.title}<b>Lv. ${other.level} · ${metres(other.best)}</b></div>`
          return detail + history(s, t.id)
        })
        .join('')
    )
  }
  function trainingNote(s) {
    const p = S.profile(s)
    if (!p?.level) return ''
    return `<div class="shot-result">${contour(p.id)}<span>${p.title} · Lv. ${p.level}
      <small>${p.next ? `${training(p)} · ${p.sessions}회 완료` : '최고 단계 달성'}</small></span></div>`
  }
  return {
    home,
    tournament,
    result,
    season,
    trainingNote,
    actions: {
      signature: () => (available(today()) ? practice() : notes()),
      shotBook: () => notes(),
    },
  }
})()
