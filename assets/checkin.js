'use strict'
// Time unlocks a single opportunity. Only an explicit press can change a golfer.
const Checkin = (() => {
  const L = Golf.life
  const HOUR = 3600000
  const pad = (n) => String(n).padStart(2, '0')
  const name = (id) =>
    id === 'reserved'
      ? g.isMatch(state)
        ? g.tour[g.tourIndex(state)].name
        : g.events[state.week][0]
      : (g.activities[id] || L.actions[id])?.name || '훈련을 선택하세요'
  const title = (d, k) => L.names[d] + '요일 ' + L.times[k]
  function koreaTime(time, now) {
    const delta = L.koreaDay(time) - L.koreaDay(now)
    const day =
      delta === 0
        ? '오늘'
        : delta === 1
          ? '내일'
          : new Date(time + 9 * HOUR).toISOString().slice(5, 10).replace('-', '/')
    const t = new Date(time + 9 * HOUR)
    return `${day} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`
  }
  function countdown(ms) {
    const seconds = Math.ceil(ms / 1000)
    if (seconds < 60) return seconds + '초 후'
    const minutes = Math.ceil(seconds / 60)
    return (
      (minutes >= 60 ? Math.floor(minutes / 60) + '시간 ' : '') +
      (minutes % 60 ? (minutes % 60) + '분 ' : '') +
      '후'
    )
  }
  function status(now) {
    const d = L.today(state),
      k = L.cursor(state),
      at = state.checkin?.readyAt || 0
    const id = L.cell(state, d, L.calendar(state)[d], k)
    const p = g.preview(state, d, k)
    const ready = now >= at
    return { d, k, id, at, p, ready }
  }
  const rewardLine = (gains, net, energy) =>
    [
      ...gains.map((n, i) => (n ? g.activities[i].stat + ' +' + n : '')),
      net ? signed(net) + ' G' : '',
      energy ? '체력 ' + signed(energy) : '',
    ]
      .filter(Boolean)
      .join(' · ')
  function panel(now = Date.now()) {
    const { d, k, id, at, p, ready } = status(now)
    const last = state.checkin?.result
    const estimate = p.stats ? rewardLine(p.gains, p.money - state.money, p.energy - state.energy) : ''
    const message = !p.stats
      ? '활동을 수정해 주세요'
      : ready
        ? [k === 0 ? '수면 포함' : '', estimate || '일정 확인'].filter(Boolean).join(' · ')
        : koreaTime(at, now) + '에 확인'
    const done = state.lesson?.day >= L.koreaDay(now)
    const tag = ready ? '지금 확인' : '다음 일정'
    return `<section class="checkin" aria-label="현재 확인할 일정" data-ready="${ready}" data-date="${L.koreaDay(now)}">
      <div class="checkin-art">
        <div class="checkin-main">
          <small>${tag} · ${title(d, k)}</small>
          <h2>${name(id)}</h2>
          <span>${message}</span>
        </div>
        <button class="confirm-slot" data-do="step" data-day="${d}" data-n="${k}" ${ready && p.stats ? '' : 'disabled'}>${!ready ? countdown(at - now) : p.stats ? '확인하기' : '선택 필요'}${ready && p.stats ? icon('arrow', 18) : ''}</button>
        ${!ready ? '<div class="checkin-track"><i></i></div>' : ''}
      </div>
      <div class="checkin-links">
        <button data-do="checkInfo">${icon('info', 18)}${last ? '확인 내역' : '진행 방법'}</button>
        <button data-do="lesson" class="lesson-link">${icon(done ? 'check' : 'flag', 18)}오늘의 한 수 <b>${done ? '완료' : '최대 60 G'}</b>${icon('chevron', 16)}</button>
      </div>
      ${p.stats ? '' : Routine.warning(p)}
    </section>`
  }
  let tick
  function update() {
    clearTimeout(tick)
    let el = document.querySelector('#schedule .checkin')
    if (!el || document.hidden || creating || state.phase !== 'plan') return
    const now = Date.now()
    const at = state.checkin?.readyAt || 0
    if (el.dataset.ready !== String(now >= at) || Number(el.dataset.date) !== L.koreaDay(now)) {
      el.outerHTML = panel(now)
      el = document.querySelector('#schedule .checkin')
    }
    const remaining = at - now
    if (remaining > 0) {
      el.querySelector('.confirm-slot').textContent = countdown(remaining)
      const fraction = 1 - remaining / (at - state.checkin.confirmedAt)
      el.querySelector('.checkin-track i').style.width = 100 * Math.max(0, Math.min(1, fraction)) + '%'
    }
    const midnight = (L.koreaDay(now) + 1) * 24 * HOUR - 9 * HOUR
    const next =
      remaining > 0
        ? remaining <= 60000
          ? remaining % 1000 || 1000
          : remaining % 60000 || 60000
        : Infinity
    tick = setTimeout(update, Math.min(next, midnight - now) + 25)
  }
  document.addEventListener('visibilitychange', update)
  window.addEventListener('pageshow', update)
  window.addEventListener('focus', update)
  function info() {
    const last = state.checkin?.result
    const now = Date.now()
    const { d, k, id, at, ready } = status(now)
    show(
      '일정 확인',
      `<div class="routine-scene scene-${k}"><div><span>${title(d, k)} · ${name(id)}</span>
      <h2>${ready ? '지금 확인할 수 있어요' : koreaTime(at, now) + '에 확인'}</h2></div></div>
      ${
        last
          ? `<h3>최근 확인</h3><div class="life-note">${title(last.d, last.k)} · ${last.id === 'reserved' ? '주말 일정' : name(last.id)}<br>${rewardLine(last.gains, last.net, last.energy)}</div>
      ${last.notes.map((n) => `<p>${n}</p>`).join('')}`
          : ''
      }
      <h3>하루 세 번, 한 번에 한 가지</h3>
      <p>현실의 한국 시간으로 오전 6시, 낮 12시, 오후 6시에 다음 확인 기회가 열려요. 처음에는 바로 시작할 수 있어요.</p>
      <p>게임 속 요일과 현실의 날짜는 따로 흘러요. 오래 자리를 비워도 확인을 기다리던 활동은 그대로예요. 직접 확인할 때만 결과가 반영됩니다.</p>
      <p>아침에 전날 수면이 함께 반영돼요. 아래 일정표에서 앞으로의 활동은 자유롭게 바꿀 수 있어요.</p>` +
        back(),
    )
  }
  function step(k, d) {
    if (k !== L.cursor(state) || d !== L.today(state)) return
    const result = L.confirm(state, Date.now())
    if (!result) return update()
    Routine.reset()
    refresh()
    if (state.phase === 'plan') {
      const text = rewardLine(result.gains, result.net, result.energy)
      toast(name(result.id) + ' 완료' + (text ? ' · ' + text : ''))
    }
  }
  function lesson() {
    const today = L.koreaDay(Date.now())
    const prior = state.lesson
    const done = prior?.day >= today
    const day = done ? prior.day : today
    const q = RangeLessons[day % RangeLessons.length]
    const visits = prior?.visits || 0
    const stamps = done ? ((visits - 1) % 7) + 1 : visits % 7
    show(
      '오늘의 한 수',
      `<div class="hole course-${q.hole}"><b>PAR ${g.holes[q.hole].par}</b><span>${q.title}</span></div>
      <p>${q.question}</p>
      ${q.choices
        .map(
          (
            choice,
            i,
          ) => `<button class="option lesson-option ${done && i === q.answer ? 'selected' : ''}" data-do="answer" data-day="${day}" data-n="${i}" ${done ? 'disabled' : ''}>
        <span><b>${choice}</b></span>${done ? (i === prior.pick ? '내 선택' : '') + (i === q.answer ? icon('check', 22) : '') : icon('chevron', 18)}</button>`,
        )
        .join('')}
      ${
        done
          ? `<div class="life-note">${prior.pick === q.answer ? '좋은 선택이에요' : '코치의 추천'} · +${prior.prize} G</div>
        <p>${q.why}</p>`
          : '<p class="life-hint">코치와 같은 선택은 60 G, 다른 선택은 30 G를 받아요. 실제 한국 시간 자정에 새 문제가 열려요.</p>'
      }
      <div class="lesson-stamps" aria-label="참여 도장 ${stamps}개">
      ${Array.from({ length: 7 }, (_, i) => `<span class="${i < stamps ? 'stamped' : ''}">${i < stamps ? icon('check', 19) : i === 6 ? icon('star', 18) : i + 1}</span>`).join('')}</div>
      <p class="life-hint">${stamps === 7 ? '도장 7개를 모아 보너스 200 G도 받았어요.' : '참여 도장 7개마다 200 G 추가 · 쉬는 날에도 도장이 유지돼요.'}</p>
      ${done ? back() : ''}`,
    )
  }
  function answer(pick, day) {
    if (g.answerLesson(state, day, pick, Date.now())) {
      save()
      render()
    }
    lesson()
  }
  return { panel, update, actions: { step, checkInfo: info, lesson, answer } }
})()
