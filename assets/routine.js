'use strict'
// The calendar selection is a view preference. Only confirmed edits and completed days are saved.
const Routine = (() => {
  const L = Golf.life
  const currentDay = () => L.today(state)
  const weekDates = (now) => L.names.map((_, i) => L.planDay(state, i, now))
  // A late check-in may share its date with the next activity day. Keep
  // the pending (or latest completed) one current and allow either by index.
  const currentIndex = (now, dates = weekDates(now)) => dates.lastIndexOf(L.koreaDay(now))
  const repeated = (dates, day) => day != null && dates.indexOf(day) !== dates.lastIndexOf(day)
  function dateLabel(dates, i) {
    const day = dates[i]
    const order = i + 1 + '일차'
    if (day == null) return order
    return L.dateInfo(day).label + (repeated(dates, day) ? ' · ' + order : '')
  }
  function dateFor(d, now) {
    const day = L.planDay(state, d, now)
    return day == null ? null : L.dateInfo(day)
  }
  const weekday = (d, now) => {
    const date = dateFor(d, now)
    return date ? date.weekday + '요일' : d + 1 + '일차'
  }
  // Date-bearing dialogs can stay open while a home-screen app is suspended.
  const dayName = (d) => `<span data-weekday="${d}">${weekday(d, Date.now())}</span>`
  function updateDates(now) {
    for (const el of popup.querySelectorAll('[data-weekday]'))
      el.textContent = weekday(Number(el.dataset.weekday), now)
    for (const el of popup.querySelectorAll('[data-plan-date]')) {
      const d = Number(el.dataset.planDate)
      el.textContent = dateFor(d, now)?.md || d + 1 + '일차'
    }
  }
  function dayStamp(d, now) {
    const date = dateFor(d, now)
    return date ? `${date.weekday} ${date.number}` : d + 1 + '일차'
  }
  let selected = null
  let view = 'today'
  function reset(newSeason = false) {
    selected = null
    if (newSeason) view = 'today'
  }
  function tabs() {
    return `<div class="schedule-tabs" role="group" aria-label="일정 보기">
      <button data-do="dayTab" aria-pressed="${view === 'daily'}">하루 일정</button>
      <button data-do="weekTab" aria-pressed="${view === 'weekly'}">주간 훈련</button></div>`
  }
  const scene = (k, inside) => `<div class="routine-scene scene-${k}">${inside}</div>`
  const picture = (n) => `<img width="46" height="46" src="assets/daily/${n}.webp" alt="">`
  const lifeArt = (a) => (a.art != null ? picture(a.art) : art(a.item, 46))
  const activityName = (id) =>
    id === 'reserved' ? '주간 일정' : (g.activities[id] || L.actions[id])?.name || '훈련 선택'
  const effectText = (a) =>
    `체력 ${signed(a.energy)} · 집중 ${signed(a.focus)} · 피로 ${signed(a.fatigue)}`
  function summaryEffect(a) {
    if (a.money) return signed(a.money) + ' G'
    if (a.minutes) return a.minutes + '분'
    if (Math.abs(a.energy) >= Math.max(Math.abs(a.focus), Math.abs(a.fatigue)))
      return '체력 ' + signed(a.energy)
    return Math.abs(a.focus) > Math.abs(a.fatigue)
      ? '집중 ' + signed(a.focus)
      : '피로 ' + signed(a.fatigue)
  }
  function error(p) {
    const day = p.missing ?? p.short ?? p.tired
    const issue =
      p.short != null
        ? '비용이 모자라요. 업무로 돈을 벌거나 무료 활동을 골라 주세요.'
        : p.tired != null
          ? '체력이 모자라요. 앞에 휴식이나 식사를 넣어 주세요.'
          : '훈련을 선택해 주세요.'
    return `${dayName(day)} ${L.times[p.slot]} · ${issue}`
  }
  function warning(p) {
    const day = p.missing ?? p.short ?? p.tired
    return `<button class="day-prediction problem" data-do="repairSlot" data-day="${day}" data-n="${p.slot}">${error(p)}${icon('chevron', 18)}</button>`
  }
  function timelineEntry(k, d, label, image, name, tip, readonly) {
    const tag = readonly ? 'div' : 'button'
    const complete = L.locked(state, d, k)
    const active = d === currentDay() && k === L.cursor(state)
    return `<${tag} class="life-entry${complete ? ' confirmed' : active ? ' up-next' : ''}" ${readonly ? '' : `data-do="lifeSlot" data-n="${k}" data-day="${d}"`}>
      <span>${label}</span>${image}<b>${name}</b><small>${complete ? '완료' : tip}</small>${complete ? icon('check', 17) : readonly ? '' : icon('chevron', 17)}</${tag}>`
  }
  function slot(d, k, id, locked) {
    const entry = (image, name, tip, readonly = locked) =>
      timelineEntry(k, d, L.times[k], image, name, tip, readonly)
    if (id === 'reserved') {
      const match = g.isMatch(state)
      return entry(
        art(5, 46),
        match ? g.tour[g.tourIndex(state)].name : g.events[state.week][0],
        match ? '대회' : '이벤트',
        true,
      )
    }
    if (id == null) return entry(icon('plus', 28), '훈련 선택', '비어 있음')
    if (Number.isInteger(id))
      return entry(art(id, 46), activityName(id), '체력 ' + signed(g.cost(state, id)))
    const a = L.activity(id, L.streaks(state))
    return entry(lifeArt(a), a.name, summaryEffect(a))
  }
  function changes(row) {
    return [
      `체력 ${row.before} → ${row.energy}`,
      `집중 ${row.oldFocus} → ${row.focus}`,
      `피로 ${row.oldFatigue} → ${row.fatigue}`,
    ]
      .map((t) => `<span>${t}</span>`)
      .join('')
  }
  function gains(row) {
    return [
      ...row.gains.map((n, i) => (n ? g.activities[i].stat + ' +' + n : '')),
      row.net ? signed(row.net) + ' G' : '',
    ]
      .filter(Boolean)
      .join(' · ')
  }
  function prediction(d, row, p, locked) {
    if (!row) return warning(p)
    return `<button data-do="dayReport" data-day="${d}" class="day-prediction">
      <span><b>${locked ? '하루 기록' : '하루 예상'}</b><strong>${gains(row) || '컨디션 관리'}</strong>${icon('chevron', 18)}</span>
      <span class="life-deltas">${changes(row)}</span></button>`
  }
  function daily(now) {
    const today = currentDay()
    const dates = weekDates(now)
    const actual = L.koreaDay(now)
    const current = currentIndex(now, dates)
    const initial = current < 0 ? today : current
    const d = selected ?? initial
    const locked = d < today
    const plans = L.calendar(state)
    const plan = plans[d]
    const p = g.preview(state, d)
    const row = p.life?.log[d]
    const ids = row?.slots ?? L.times.map((_, k) => L.cell(state, d, plan, k))
    const late =
      d === today && !L.cursor(state)
        ? state.life?.late
        : d > 0 && L.cell(state, d - 1, plans[d - 1], 2) === 'dinner'
    const sleep =
      row?.sleep ??
      (d === today ? state.life?.partial?.sleep : undefined) ??
      (late ? 6 : plan.sleep)
    const date = dateFor(d, now)
    const badges =
      d === today
        ? [state.life?.video ? '영상 복습 대기' : '', state.life?.late ? '늦은 귀가' : '']
        : []
    const caption = [
      d === current
        ? locked
          ? '오늘 완료'
          : '오늘'
        : locked
          ? '기록'
          : dates[d] === actual + 1
            ? '내일'
            : '계획',
      repeated(dates, dates[d]) ? d + 1 + '일차' : badges.some(Boolean) ? '' : state.week + ' / 12주',
      ...badges,
    ]
      .filter(Boolean)
      .join(' · ')
    return (
      tabs() +
      `<div class="routine-scene scene-${locked ? 2 : d === today ? 0 : 1}">
      <div><span>${caption}</span><h2>${date?.label || d + 1 + '일차'}</h2></div>
      <button data-do="manageLife">생활 관리 ${icon('chevron', 17)}</button></div>
      <div class="day-strip" role="group" aria-label="이번 주 일정을 볼 요일">
      ${dates
        .map((day, i) => {
          const stamp = day == null ? null : L.dateInfo(day)
          const label = dateLabel(dates, i) + (i === current ? ' 오늘' : '') + (i < today ? ' 완료' : '')
          return `<button data-do="selectDay" data-n="${i}" data-weekday-name="${stamp?.weekday || ''}" aria-label="${label}" aria-pressed="${d === i}" ${i === current ? 'aria-current="date"' : ''}>${stamp ? `<small>${stamp.weekday}</small>${stamp.number}` : `${i + 1}<small>일차</small>`}${i < today ? icon('check', 14) : ''}</button>`
        })
        .join('')}</div>
      <div class="timeline">
      ${timelineEntry(-1, d, '수면', picture(6), sleep + '시간', late ? '전날 모임' : '체력 +' + L.sleepEffect(state, sleep).energy, L.locked(state, d, -1))}
      ${ids.map((id, k) => slot(d, k, id, L.locked(state, d, k))).join('')}</div>
      ${prediction(d, row, p, locked)}
      ${d === initial ? '' : `<button class="secondary full" data-do="selectDay" data-n="${initial}">${current < 0 ? '다음 일정으로' : '오늘로 돌아가기'} · ${dayName(initial)}</button>`}`
    )
  }
  function report(d) {
    const locked = d < currentDay()
    const p = g.preview(state, d)
    const row = p.life?.log[d]
    if (!row) return
    const notes = [...row.notes]
    if (row.slots.includes('dinner')) notes.push('늦은 귀가로 다음 날은 6시간만 잘 수 있어요.')
    if (p.life.video && !locked)
      notes.push('다음 드라이버·아이언 훈련에 영상 복습 +1이 남아 있어요.')
    show(
      dayName(d) + (locked ? ' 하루 기록' : ' 예상 결과'),
      scene(
        2,
        `<div><span><span data-plan-date="${d}">${dateFor(d, Date.now())?.md || d + 1 + '일차'}</span> · 수면 ${row.sleep}시간</span><h2>${gains(row) || '컨디션을 다듬는 날'}</h2></div>`,
      ) +
        `<div class="life-deltas receipt">${changes(row)}</div>
      <p>${row.slots.map(activityName).join(' → ')}</p>
      ${notes.map((t) => `<div class="life-note">${icon('check', 19)}${t}</div>`).join('')}
      ${back()}`,
    )
  }
  function progressCard(rows, summary = false) {
    const runs = L.streaks(state, summary ? state.week : state.week - 1)
    const bonus = (t) => {
      const weeks = runs[t.id]
      if (!weeks) return ''
      const label =
        summary && state.week === 12
          ? ''
          : weeks >= 2
            ? (summary ? '다음 주 · ' : '') + t.bonus
            : '한 주 더 달성하면 습관 완성'
      return `<small>${weeks}주 연속 달성${label ? ' · ' + label : ''}</small>`
    }
    const goals = L.targets(state, L.progress(rows))
    return `<div class="life-goals">${goals
      .map(
        (t) => `<div><b>${t.label}</b><span>${t.count}/${t.goal}${t.unit}</span>
    <strong>${t.count >= t.goal ? icon('check', 17) : ''}${t.prize}</strong>
    <progress max="${t.goal}" value="${Math.min(t.count, t.goal)}"></progress>${bonus(t)}</div>`,
      )
      .join('')}</div>`
  }
  function details(rows, week = state.week) {
    if (!rows?.length) return ''
    const dates = rows.map((_, d) =>
      week === state.week && d === currentDay() && state.life?.partial && state.checkin
        ? L.koreaDay(state.checkin.confirmedAt)
        : L.completedOn(state, week, d),
    )
    return `<details class="days-log"><summary>하루 기록 · ${rows.length}일</summary>
    ${rows
      .map(
        (r, d) => `<div><b>${dateLabel(dates, d)} · 수면 ${r.sleep}시간</b> ${gains(r)}
    <p>${r.slots.map(activityName).join(' → ')}</p>
    <small>체력 ${r.energy} · 집중 ${r.focus} · 피로 ${r.fatigue}</small>
    ${r.notes.map((t) => `<small>${t}</small>`).join('')}</div>`,
      )
      .join('')}</details>`
  }
  function weekResult(rows) {
    if (!rows?.length) return ''
    const net = rows.reduce((n, r) => n + r.net, 0)
    const last = rows.at(-1)
    return `<div class="life-note">집중 ${last.focus} · 피로 ${last.fatigue} · 생활 수지 ${signed(net)} G</div>
    ${progressCard(rows, true)}${details(rows)}`
  }
  function manage() {
    const rows = state.life ? L.history(state.life) : []
    const extra = L.strain(state) * 2
    const age = L.age(state)
    show(
      '생활 관리',
      scene(
        1,
        `<div><span>${age}세 · 수면 기준 ${L.sleepGuide(state)}</span><h2>이번 주 생활 목표</h2></div>`,
      ) +
        progressCard(rows) +
        `<p class="life-hint">목표를 채우면 바로 보상을 받아요. 2주 연속 달성하면 다음 주에 습관 효과도 생겨요.</p>
      <details class="days-log"><summary>${age}세 선수의 회복과 훈련 효과</summary>
      <p>같은 날 근력이나 균형 운동을 두 번 해도 하루로 계산해요. 지난 두 주 모두 목표를 채웠을 때만 아래 효과를 받아요.</p>
      ${L.targets(state, L.progress(rows))
        .map((t) => `<div>${t.label} · ${t.bonus}</div>`)
        .join('')}
      <p>${extra ? `어제 근력 운동, 체력 훈련, 드라이버 중 하나를 했다면 오늘 드라이버와 체력 훈련에 피로 +${extra}이 붙어요. 오늘 훈련 전에 균형 운동을 넣으면 이 부담을 없앨 수 있어요.` : '연속 강훈련에 따른 추가 피로가 없어요.'}</p>
      <p>훈련 시 집중 80 이상이면 몰입 +1을 주 2회까지 받아요. 집중 40 미만과 피로 35 이상은 각각 훈련 효과 −1이에요. 대회에서도 집중이 높고 피로가 낮으면 유리해요.</p>
      <p>다음 주엔 집중이 60에 가까워지고 피로가 10 줄어요. 전날 모임과 영상 분석 효과는 이어집니다.</p>
      <p>수면과 활동 목표는 CDC·WHO의 일반 지침을 참고했어요. 나이에 따른 피로와 보상은 게임용 설정입니다.</p></details>
      <h3>남은 날 생활 일정 자동 편성</h3>
      ${Object.entries(L.presets)
        .map(
          ([key, p], i) => `<button class="option" data-do="choosePreset" data-field="${key}">
        ${picture([2, 3, 9, 6][i])}<span><b>${p.name}</b><br>${p.tip}</span>${icon('chevron', 18)}</button>`,
        )
        .join('')}`,
    )
  }
  function choosePreset(n, d, key) {
    const name = L.presets[key].name
    show(
      name,
      `<p>남은 기간의 수면과 생활 일정을 바꾸고 훈련은 저녁으로 옮길까요? 훈련 종목과 이미 확인한 활동은 그대로예요. 이 생활 일정은 다음 주에도 이어져요.</p>
      <button class="primary" data-do="applyPreset" data-field="${key}">${name} 적용</button>` +
        back('manageLife'),
    )
  }

  function moveOptions(d) {
    const plan = L.calendar(state)[d]
    return `<div class="move-training" role="group" aria-label="훈련 시간">
    ${L.times.map((name, k) => `<button data-do="moveWorkout" data-n="${k}" data-day="${d}" aria-pressed="${k === plan.training}" ${L.locked(state, d, k) ? 'disabled' : ''}>${name} 훈련</button>`).join('')}</div>
    <p class="life-hint">시간을 바꾸면 해당 시간의 생활 대신 훈련하고, 원래 시간의 생활 일정이 돌아와요.</p>`
  }
  function slotDialog(k, d) {
    if (L.locked(state, d, k)) return
    const plans = L.calendar(state)
    const plan = plans[d]
    if (k === -1) {
      const late =
        d === currentDay() ? state.life?.late : L.cell(state, d - 1, plans[d - 1], 2) === 'dinner'
      show(
        dayName(d) + ' 아침까지의 수면',
        scene(
          2,
          `<div><span>${L.age(state)}세 수면 기준</span><h2>${L.sleepGuide(state)}</h2></div>`,
        ) +
          (late
            ? `<p>전날 저녁 모임으로 늦게 귀가해서 6시간만 잘 수 있어요. ${d > currentDay() ? '수면을 늘리려면 전날 저녁 일정을 바꿔 보세요.' : ''}</p>`
            : '') +
          [6, 7, 8, 9]
            .map(
              (
                h,
              ) => `<button class="option ${(late ? 6 : plan.sleep) === h ? 'selected' : ''}" data-do="sleepHours" data-n="${h}" data-day="${d}" ${late ? 'disabled' : ''}>
        ${picture(6)}<span><b>${h}시간</b><br>${effectText(L.sleepEffect(state, h))}</span></button>`,
            )
            .join('') +
          (late ? back() : ''),
      )
      return
    }
    if (k === plan.training) return edit(d)
    const current = L.cell(state, d, plan, k)
    if (current === 'reserved') return
    const canMove = d >= L.start(state) && d < 5
    show(
      dayName(d) + ' ' + L.times[k],
      scene(k, `<div><span>현재 일정</span><h2>${activityName(current)}</h2></div>`) +
        (canMove
          ? `<button class="secondary full" data-do="moveWorkout" data-n="${k}" data-day="${d}">${L.times[plan.training]} 훈련을 이 시간으로 옮기기</button>`
          : '') +
        L.options[k]
          .map((id) => {
            const a = L.activity(id, L.streaks(state))
            return `<button data-do="pickLife" data-n="${k}" data-day="${d}" data-field="${id}" class="option daily-option ${id === current ? 'selected' : ''}">
        ${lifeArt(a)}<span><b>${a.name} ${a.money ? signed(a.money) + ' G' : ''}</b>
        <small>${effectText(a)}</small>${a.tip}${a.habit ? `<small>${a.habit}</small>` : ''}</span></button>`
          })
          .join(''),
    )
  }
  function changed(success) {
    if (!success) return
    popup.close()
    saveSchedule()
    schedule()
  }
  function switchView(nextView, d = null) {
    view = nextView
    const now = Date.now()
    selected = d != null && d === currentIndex(now) ? null : d
    schedule(now)
  }
  const actions = {
    todayTab: () => switchView('today'),
    dayTab: () => switchView('daily'),
    weekTab: () => switchView('weekly'),
    selectDay: (n) => switchView('daily', n),
    lifeSlot: slotDialog,
    repairSlot: (k, d) => {
      switchView('daily', d)
      slotDialog(k, d)
    },
    dayReport: (_, d) => report(d),
    pickLife: (k, d, id) => {
      const slots = L.calendar(state)[d].slots
      slots[k] = id
      changed(L.set(state, d, { slots }))
    },
    sleepHours: (sleep, d) => changed(L.set(state, d, { sleep })),
    moveWorkout: (training, d) => changed(L.set(state, d, { training })),
    manageLife: manage,
    choosePreset,
    applyPreset: (_, d, key) => {
      reset()
      changed(L.preset(state, key))
    },
  }
  return {
    actions,
    tabs,
    daily,
    dayStamp,
    dayName,
    updateDates,
    isDaily: () => view === 'daily',
    isToday: () => view === 'today',
    moveOptions,
    weekResult,
    details,
    reset,
    warning,
  }
})()
