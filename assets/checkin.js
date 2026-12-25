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
  const title = (d, k, now) => L.dateInfo(L.planDay(state, d, now)).weekday + '요일 ' + L.times[k]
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
  const status = (now) => DailyActions.read(state, now)
  function todayTasks() {
    const now = Date.now()
    const { items, at, d, k, id, day, session, primary } = status(now)
    const bonus = ((state.lesson?.visits || 0) + 1) % 7 === 0
    const target = Club.target(state, now)
    const options = {
      toSlot: ['calendar', '일정 확인', L.times[k] + ' · ' + name(id)],
      repairSlot: ['calendar', '일정 수정', L.times[k] + ' · 활동을 골라 주세요'],
      training: ['activity', '개인 훈련', TrainingView.teaser(now, session)],
      friends: ['trophy', '대결 라운지', FriendlyView.teaser()],
      invite: ['pair', '하루 한 홀', InviteView.teaser(day)],
      near: ['pinFlag', '오늘의 니어핀', target.distance + ' m · 핀 3 m 안에 도전'],
      lesson: ['book', '오늘의 한 수', bonus ? '일곱 번째 도장 · 최대 260 G' : '공략 고르기 · 최대 60 G'],
      coach: ['golf', '원포인트 레슨', '주 1회 · 능력치 +1'],
      signature: ['wind', '오늘의 샷 기록', '필드 연습에서 핀 3 m 이내'],
      putt: ['putt', '퍼팅 연습', state.practice?.[state.week] ? '그린 리딩 · 오늘의 실전' : '주 1회 · 최대 200 G'],
    }
    const row = (key) => {
      const [glyph, title, tip] = options[key]
      const slot = key === 'repairSlot' ? ` data-day="${d}" data-n="${k}"` : ''
      return `<button data-do="${key}"${slot}>${icon(glyph, 23)}
        <span><b>${title}</b><small>${tip}</small></span>${icon('chevron', 18)}</button>`
    }
    const rest = items.filter((key) => key !== primary)
    const next = [
      session.jobs.length > session.readyCount ? `다음 훈련 완료 · <span class="training-clock">${TrainingView.countdown(now, session)}</span>` : '',
      at > now ? '다음 일정 · ' + koreaTime(at, now) : '',
    ].filter(Boolean)
    show(
      '오늘 할 일',
      `<section id="today-tasks">
        ${primary ? `<div class="task-first"><small>${primary === 'training' && session.readyCount ? '완료 확인' : '지금 추천'}</small>${row(primary)}</div>` : ''}
        ${rest.length ? `<h3>원할 때 즐겨요</h3>${rest.map(row).join('')}` : ''}
        ${items.length ? '' : '<p>지금 할 수 있는 활동을 모두 마쳤어요.</p>'}
        ${next.length ? `<div class="task-later">${next.join('<br>')}</div>` : ''}
      </section>`,
    )
  }
  function toSlot() {
    popup.close()
    // Show the effects before asking the player to confirm.
    Routine.actions.dayTab()
    scrollToStart()
  }
  function refreshTaskList() {
    if (!popup.open) return
    if (popup.querySelector('#today-tasks')) todayTasks()
    if (popup.querySelector('.intro-task')) Clubhouse.actions.markers()
  }
  const rewardLine = (gains, net, energy) =>
    [
      ...gains.map((n, i) => (n ? g.activities[i].stat + ' +' + n : '')),
      net ? signed(net) + ' G' : '',
      energy ? '체력 ' + signed(energy) : '',
    ]
      .filter(Boolean)
      .join(' · ')

  // Promote just one action, keeping the other two in reach. The same clock is
  // used by the plan and home views, including on resume and Korean midnight.
  function todayPanel(now, status, estimate, done) {
    const { d, k, id, at, p, ready } = status
    const target = Club.target(state, now)
    const played = !status.routes.near
    const newPlayer = !state.near && !state.checkin && state.week === 1
    const near = {
      action: 'near',
      label: '니어핀 도전',
      live: status.routes.near,
      glyph: 'pinFlag',
      title: '오늘의 니어핀',
      tag: `${g.holes[target.hole].name}<i></i>${target.distance} m`,
      tip: played
        ? '오늘 최고 ' + Clubhouse.metres(state.near.best)
        : '핀에서 3 m 안에 붙여 보세요.',
      summary: played ? '최고 ' + Clubhouse.metres(state.near.best) : target.distance + ' m',
      cta: played ? '다시 치기' : newPlayer ? '첫 샷 날리기' : '샷 치기',
    }
    const lesson = {
      action: 'lesson',
      label: '오늘의 한 수',
      live: status.routes.lesson,
      glyph: 'book',
      title: RangeLessons[target.day % RangeLessons.length].title,
      tag: '오늘의 한 수',
      tip: '상황에 맞는 공략을 골라 보세요.',
      summary: done
        ? status.routes.coach
          ? '레슨 받기'
          : '완료 · +' + state.lesson.prize + ' G'
        : '오늘의 문제',
      cta: '풀어보기',
    }
    const energy = p.stats && p.energy !== state.energy ? `체력 ${state.energy} → ${p.energy}` : ''
    const detail = p.stats
      ? [rewardLine(p.gains, p.money - state.money, 0), energy].filter(Boolean).join(' · ')
      : ''
    const slot = {
      action: 'step',
      label: name(id),
      live: status.routes.step,
      glyph: ['sunrise', 'sun', 'moon'][k],
      title: name(id),
      tag: (ready ? '지금 확인' : '다음 일정') + '<i></i>' + title(d, k, now),
      tip: !p.stats
        ? '일정을 고쳐 주세요.'
        : ready
          ? [k === 0 ? '수면 포함' : '', detail || '일정 확인'].filter(Boolean).join(' · ')
          : koreaTime(at, now) + '에 확인',
      summary: !p.stats ? '선택 필요' : estimate || '확인하기',
      cta: !ready ? countdown(at - now) : p.stats ? '이어서 플레이' : '선택 필요',
    }
    const { primary, session, repair } = status
    if (repair) {
      slot.action = 'repairSlot'
      slot.live = true
      slot.title = '일정 조정이 필요해요'
      slot.tip = p.tired != null ? '체력이 부족해요. 가벼운 활동을 골라 주세요.'
        : p.short != null ? '잔액이 부족해요. 무료 활동을 골라 주세요.' : '비어 있는 훈련을 골라 주세요.'
      slot.cta = '일정 수정하기'
    }
    function training() {
      const job = session.jobs[0]
      const index = job?.index ?? session.rows.findIndex((row) => row.lost && row.canStart)
      const skill = Training.skills[index]
      const row = session.rows[index]
      return {
        action: 'training', glyph: 'activity', live: true,
        title: session.readyCount > 1 ? `${session.readyCount}종목 훈련 완료` : skill.name + (job ? (job.restore ? ' 복습 완료' : ' 훈련 완료') : ' 감각 되찾기'),
        tag: job ? '개인 훈련<i></i>완료 확인' : '개인 훈련<i></i>1분 복습',
        tip: session.readyCount > 1 ? '종목별로 확인하면 실전에 반영돼요.' : job ? `확인하면 ${skill.name} Lv.${row.level + Number(!job.restore)} 효과가 적용돼요.`
          : `배운 Lv.${row.level}은 그대로예요. 1분이면 회복돼요.`,
        cta: job ? '성장 보상 받기' : '복습하러 가기',
      }
    }
    function invitation() {
      const { current, tally } = Invite.card(state, target.day)
      return {
        action: 'invite', glyph: 'flag', live: true,
        title: '하루 한 홀', tag: `${current.number} / 9 홀<i></i>${current.name} · 파${current.par}`,
        tip: `깃발 ${tally.carry + 1}개를 두고 서진과 겨뤄 보세요.`, cta: '공략 보러 가기',
      }
    }
    const coach = {
      action: 'coach', glyph: 'golf', live: true, title: '원포인트 레슨', tag: '이번 주 레슨',
      tip: '기억에 남는 한 타를 다시 치면 능력치가 1 올라요.', cta: '레슨 받기',
    }
    const recommended = { near, lesson, coach, toSlot: slot, repairSlot: slot }
    if (primary === 'training') recommended.training = training()
    if (primary === 'invite') recommended.invite = invitation()
    const lead = recommended[primary] || GolfStory.home()
    const scenic = ['team', 'trip'].includes(lead.field)
    const waiting = !ready && !repair && lead !== near && lead !== lesson
    const others = [slot, near, lesson].filter((t) => t !== lead && !(waiting && t === slot))
    const attrs = (t) =>
      `data-do="${t.action}"${t.field ? ` data-field="${t.field}"` : ''}${t === slot ? ` data-day="${d}" data-n="${k}" ${t.live ? '' : 'disabled'}` : ''}`
    const item = (t) => `<button class="club-row" ${attrs(t)}>
      ${icon(t.glyph, 23)}
      <span><b>${t.label}</b>
      ${
        t === slot && !ready && !repair
          ? `<small class="next-check">${koreaTime(at, now)}<span class="confirm-slot">${t.cta}</span></small>`
          : `<small>${t.summary}</small>`
      }
      </span></button>`
    return `<section class="checkin club-home" aria-label="오늘의 활동" data-ready="${ready}" data-date="${target.day}" data-claim="${session.readyCount}">
      <div class="club-hero" data-origin="${restoredSeason ? 'restored' : 'new'}" data-intro="${state.introPaid ? 'complete' : 'incomplete'}">
        ${scenic ? `<div class="cover story-landscape"><img src="${lead.image}" alt=""></div>` : `<div class="cover"><img class="player" src="${portrait(state.player)}" alt="골프 선수 ${playerName()}"></div>`}
        <button class="today-link" data-do="todayTasks"><span>오늘 할 일</span> ${status.items.length ? `<b>${status.items.length}</b>` : icon('check', 17)}</button>
        <small class="lead-tag">${icon(lead.glyph, 18)}${lead.tag}</small>
        <h2>${lead.title}</h2>
        <p>${lead.tip}</p>
        <button class="club-main primary ${lead === slot && !repair ? 'confirm-slot' : ''}" ${attrs(lead)}>
          ${lead.cta}${icon('arrow', 23)}
        </button>
        ${waiting ? `<button class="story-wait" ${attrs(slot)}>${icon('calendar', 17)} ${slot.label} · ${koreaTime(at, now)} <small class="confirm-slot">${slot.cta}</small></button>` : ''}
        ${MemberView.guestParticipation()}
      </div>
      <div class="club-details">
        ${profile(target.day)}
        ${PlayerStats.link()}
        ${session.jobs.length && !session.readyCount ? TrainingView.link(now) : ''}
        <div class="club-choices">${others.map(item).join('')}</div>
        <div class="club-events">
          ${FriendlyView.link()}
          ${SocialView.link(true)}
          ${primary === 'invite' ? '' : InviteView.link(target.day, true)}
        </div>
        <div class="club-list">
          ${ClubJobs.link(now)}
          ${primary === 'training' || session.jobs.length ? '' : TrainingView.link(now)}
          ${ShotBook.home(target.day)}
          ${Clubhouse.collectionLink()}
        </div>
        <div class="club-links">
          ${GolfStory.pin()}
          ${swingButton}
          <button data-do="tour">${icon('trophy', 19)}대회 일정</button>
          <button data-do="checkInfo">${icon('info', 19)}${state.checkin ? '확인 내역' : '진행 방법'}</button>
        </div>
        <button id="speech" data-do="talk">${speech(primary)}</button>
      </div>
    </section>`
  }

  function panel(now, current) {
    const { d, k, id, at, p, ready } = current
    const last = state.checkin?.result
    const estimate = p.stats
      ? rewardLine(p.gains, p.money - state.money, p.energy - state.energy)
      : ''
    const message = !p.stats
      ? '활동을 수정해 주세요'
      : ready
        ? [k === 0 ? '수면 포함' : '', estimate || '일정 확인'].filter(Boolean).join(' · ')
        : koreaTime(at, now) + '에 확인'
    const done = !current.routes.answer
    if (Routine.isToday()) return todayPanel(now, current, estimate, done)
    const tag = ready ? '지금 확인' : '다음 일정'
    return `<section class="checkin" aria-label="현재 확인할 일정" data-ready="${ready}" data-date="${L.koreaDay(now)}" data-claim="${current.session.readyCount}">
      <div class="checkin-art">
        <div class="checkin-main">
          <small>${tag} · ${title(d, k, now)}</small>
          <h2>${name(id)}</h2>
          <span>${message}</span>
        </div>
        <button class="confirm-slot" data-do="step" data-day="${d}" data-n="${k}" ${ready && p.stats ? '' : 'disabled'}>${!ready ? countdown(at - now) : p.stats ? '확인하기' : '선택 필요'}${ready && p.stats ? icon('arrow', 18) : ''}</button>
        ${!ready ? '<div class="checkin-track"><i></i></div>' : ''}
      </div>
      <div class="checkin-links">
        <button data-do="checkInfo">${icon('info', 18)}${last ? '확인 내역' : '진행 방법'}</button>
        <button data-do="lesson" class="lesson-link">${icon(done ? 'check' : 'flag', 18)}오늘의 한 수 <b>${current.routes.coach ? '레슨 받기' : done ? '완료' : '최대 60 G'}</b>${icon('chevron', 16)}</button>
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
    if (Number(el.dataset.date) !== L.koreaDay(now)) {
      // The day strip and workout cards sit outside the check-in panel.
      schedule(now)
      Routine.updateDates(now)
      if (popup.open && popup.querySelector('#check-info')) info()
      if (popup.open && popup.querySelector('.lesson-stamps')) lesson()
      if (popup.open) InviteView.midnight()
      refreshTaskList()
      return
    }
    const session = Training.read(state, now)
    if (el.dataset.ready !== String(now >= at) || el.dataset.claim !== String(session.readyCount)) {
      const pending = status(now)
      el.outerHTML = panel(now, pending)
      GolferDirectory.paintOffer()
      el = document.querySelector('#schedule .checkin')
      DailyActions.paint(document, pending)
      refreshTaskList()
    }
    const remaining = at - now
    if (remaining > 0) {
      const timer = el.querySelector('.confirm-slot')
      if (timer) timer.textContent = countdown(remaining)
      const fraction = 1 - remaining / (at - state.checkin.confirmedAt)
      const progress = el.querySelector('.checkin-track i')
      if (progress) progress.style.width = 100 * Math.max(0, Math.min(1, fraction)) + '%'
    }
    const midnight = (L.koreaDay(now) + 1) * 24 * HOUR - 9 * HOUR
    // Use the check-in clock for the course light, without replacing the controls.
    let nextLight = midnight
    if (el.classList.contains('club-home')) {
      const start = midnight - 24 * HOUR
      const hour = (now - start) / HOUR
      const light = hour < 5 || hour >= 16 ? 'dusk' : hour < 10 ? 'dawn' : 'day'
      if (el.dataset.light !== light) el.dataset.light = light
      nextLight = start + [5, 10, 16, 24].find(h => h > hour) * HOUR
    }
    const next =
      remaining > 0
        ? remaining <= 60000
          ? remaining % 1000 || 1000
          : remaining % 60000 || 60000
        : Infinity
    const trainingTick = TrainingView.update(now, session)
    PlayerStats.update(now, session)
    tick = setTimeout(update, Math.min(next, trainingTick, nextLight - now) + 25)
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
      `<div id="check-info" class="routine-scene scene-${k}"><div><span>${title(d, k, now)} · ${name(id)}</span>
      <h2>${ready ? '지금 확인할 수 있어요' : koreaTime(at, now) + '에 확인'}</h2></div></div>
      ${
        last
          ? `<h3>최근 확인</h3><div class="life-note">${L.dateInfo(L.koreaDay(state.checkin.confirmedAt)).label} ${L.times[last.k]} · ${last.id === 'reserved' ? '주간 일정' : name(last.id)}<br>${rewardLine(last.gains, last.net, last.energy)}</div>
      ${last.notes.map((n) => `<p>${n}</p>`).join('')}`
          : ''
      }
      <h3>하루 세 번, 한 번에 한 가지</h3>
      <p>현실의 한국 시간으로 오전 6시, 낮 12시, 오후 6시에 다음 확인 기회가 열려요. 처음에는 바로 시작할 수 있어요.</p>
      <p>날짜와 요일은 한국 시간 자정에 바뀌어요. 자리를 비운 동안에도 미완료 활동은 그대로 기다려요. 직접 확인할 때만 결과가 반영됩니다.</p>
      <p>아침에 전날 수면이 함께 반영돼요. 하루 일정 탭에서 앞으로의 활동은 자유롭게 바꿀 수 있어요.</p>` +
        back(),
    )
  }
  function step(k, d) {
    if (k !== L.cursor(state) || d !== L.today(state)) return
    const before = g.signature.profile(state)
    const now = Date.now()
    const milestones = activityMilestones(now)
    const result = L.confirm(state, now)
    if (!result) return update()
    const bonus = Club.collect(state)
    Routine.reset()
    const shot = g.signature.profile(state)
    if (refresh()) {
      usage.record('schedule_slot_completed')
      milestones()
      playCue(bonus || shot?.level > before?.level ? 'reward' : 'confirm')
    }
    if (state.phase === 'plan') {
      const text = rewardLine(result.gains, result.net, result.energy)
      if (bonus) return toast('입문 미션 완료 · 단풍 마커와 100 G 획득')
      if (shot?.level > before?.level) return toast(shot.title + ' Lv. ' + shot.level + ' 달성!')
      toast(name(result.id) + ' 완료' + (text ? ' · ' + text : ''))
    }
  }
  function lesson(bonus = false) {
    const today = L.koreaDay(Date.now())
    const prior = state.lesson
    const done = prior?.day >= today
    const day = done ? prior.day : today
    const q = RangeLessons[day % RangeLessons.length]
    const visits = prior?.visits || 0
    const stamps = done ? ((visits - 1) % 7) + 1 : visits % 7
    const coached = state.coaching?.week === state.week ? state.coaching : null
    const review = done
      ? `<div class="coach-review" role="status">
        <span>${prior.pick === q.answer ? '좋은 선택이에요' : '코치의 선택'} · +${prior.prize} G</span>
        <h3>${q.choices[q.answer]}</h3>
        ${prior.pick === q.answer ? '' : `<small>내 선택 · ${q.choices[prior.pick]}</small>`}
        <p>${q.why}</p>
      </div>
      ${
        ReturnShot.canCoach(state)
          ? `<button data-do="coach" class="coach-start">
          ${icon('golf', 26)}<span><b>원포인트 레슨</b><small>한 타 치고 실력 +1</small></span>${icon('chevron', 22)}
        </button>`
          : coached
            ? `<div class="coach-earned">${icon('check', 18)} 이번 주 레슨 · ${g.activities[coached.stat].stat} ${coached.before} → ${coached.before + 1}</div>`
            : ''
      }`
      : `<p>${q.question}</p>
        ${q.choices
          .map(
            (choice, i) =>
              `<button class="option lesson-option" data-do="answer" data-day="${day}" data-n="${i}">
            <span><b>${choice}</b></span>${icon('chevron', 18)}</button>`,
          )
          .join('')}
        <p class="life-hint">코치와 같은 선택은 60 G, 다른 선택은 30 G를 받아요. 한국 시간 자정에 새 문제가 열려요.</p>`
    show(
      '오늘의 한 수',
      `<div class="hole course-${q.hole}"><b>PAR ${g.holes[q.hole].par}</b><span>${q.title}</span></div>
      ${review}
      ${bonus ? Clubhouse.badge(5) : ''}
      <div class="lesson-stamps" aria-label="참여 도장 ${stamps}개">
      ${Array.from({ length: 7 }, (_, i) => `<span class="${i < stamps ? 'stamped' : ''}">${i < stamps ? icon('check', 19) : i === 6 ? icon('star', 18) : i + 1}</span>`).join('')}</div>
      <p class="life-hint">${stamps === 7 ? '도장 7개를 모아 보너스 200 G도 받았어요.' : '도장 7개마다 200 G 추가 · 쉬는 날에도 도장이 유지돼요.'}</p>
      ${done ? back() : ''}`,
    )
  }
  function coach() {
    ReturnShot.open(() => lesson(), true)
  }
  function answer(pick, day) {
    let bonus = false
    const now = Date.now()
    const milestones = activityMilestones(now)
    if (g.answerLesson(state, day, pick, now)) {
      Training.practice(state, now, 'lesson')
      bonus = Club.collect(state)
      if (save()) {
        usage.record('daily_lesson_answered')
        milestones()
        playCue(bonus || state.lesson.visits % 7 === 0 ? 'reward' : 'confirm')
      }
      render()
    }
    lesson(bonus)
  }
  return {
    panel,
    update,
    actions: { step, toSlot, todayTasks, checkInfo: info, lesson: () => lesson(), answer, coach },
  }
})()
