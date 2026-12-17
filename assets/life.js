// A day is resolved in order, first the sleep leading into it and then three waking slots.
// All numbers below are simulation rules. No sensor data or calendar permissions are needed.
function createLife({ activities, cost, gain, clamp, events, isMatch, training }) {
  const names = ['월', '화', '수', '목', '금', '토', '일']
  const times = ['아침', '낮', '저녁']
  const options = [
    ['walk', 'balance', 'meal', 'watch', 'strength'],
    ['work', 'chores', 'family', 'screen', 'video', 'walk', 'balance'],
    ['family', 'dinner', 'journal', 'screen', 'video', 'strength'],
  ]
  const actions = {
    walk: {
      name: '빠르게 걷기',
      art: 0,
      energy: -3,
      focus: 3,
      fatigue: 1,
      minutes: 30,
      tip: '활동 30분을 채우고 집중을 다져요.',
    },
    balance: {
      name: '균형 운동',
      art: 1,
      energy: -2,
      focus: 4,
      fatigue: -5,
      tip: '피로를 풀고 무게중심을 잡아요.',
    },
    meal: {
      name: '아침 식사',
      art: 2,
      energy: 4,
      focus: 1,
      fatigue: -1,
      tip: '훈련할 체력을 채워요.',
    },
    work: {
      name: '업무 집중',
      art: 3,
      energy: -6,
      focus: -6,
      fatigue: 7,
      money: 50,
      tip: '장비와 레슨에 쓸 돈을 벌어요.',
    },
    family: {
      name: '가족과 차 한잔',
      art: 4,
      energy: 2,
      focus: 4,
      fatigue: -4,
      tip: '일상의 긴장을 풀어요.',
    },
    chores: {
      name: '집안일',
      art: 5,
      energy: -2,
      focus: 2,
      fatigue: 1,
      tip: '가벼운 정리로 집중을 되찾아요.',
    },
    video: {
      name: '스윙 영상 분석',
      art: 7,
      energy: -2,
      focus: 4,
      fatigue: 1,
      money: -60,
      tip: '다음 드라이버·아이언 훈련에 +1. 한 번만 쌓여요.',
    },
    screen: {
      name: '스크린 라운드',
      art: 8,
      energy: -8,
      focus: 2,
      fatigue: 8,
      money: -80,
      tip: '이번 주 첫 두 번은 정확도와 퍼팅 중 낮은 능력 +1.',
    },
    watch: {
      name: '워치 걷기',
      art: 9,
      energy: -5,
      focus: 4,
      fatigue: 3,
      minutes: 40,
      tip: '시계로 페이스를 맞추며 활동 40분을 채워요.',
    },
    journal: {
      name: '라운드 복기',
      art: 10,
      energy: 0,
      focus: 6,
      fatigue: -2,
      tip: '오늘 훈련을 돌아보며 내일을 준비해요.',
    },
    dinner: {
      name: '저녁 모임',
      art: 11,
      energy: 1,
      focus: 15,
      fatigue: 3,
      late: true,
      tip: '기분을 전환해요. 귀가가 늦어 다음 날 수면은 최대 6시간이에요.',
    },
    strength: {
      name: '근력 운동',
      item: 3,
      energy: -7,
      focus: 1,
      fatigue: 7,
      tip: '주 2일 이상 하면 지구력 +1.',
    },
  }
  const presets = {
    balanced: { name: '균형 생활', tip: '세 번의 출근과 운동, 가족 시간을 고르게 배분해요.' },
    office: { name: '직장 생활', tip: '5일은 퇴근 후 훈련하고, 6일째에는 저녁 모임이 있어요.' },
    active: { name: '필드 준비', tip: '걷기와 균형 운동, 영상 분석, 스크린 라운드를 섞어요.' },
    rest: { name: '회복 주간', tip: '수면과 가족 시간을 확보하고 피로를 낮춰요.' },
  }
  const today = (s) => s.life?.log?.length ?? 0
  const age = (s) => s.player?.age ?? 45
  const sleepGuide = (s) => (age(s) >= 65 ? '7~8시간' : age(s) >= 61 ? '7~9시간' : '7시간 이상')
  // Older players can offset accumulated physical strain with balance work.
  const strain = (s) => (age(s) < 40 ? 0 : age(s) < 55 ? 1 : age(s) < 65 ? 2 : 3)
  function sleepEffect(s, sleep) {
    const rested = sleep >= 7
    const preferred = rested && (age(s) < 65 || sleep <= 8)
    return {
      energy: [2, 7, 9, 10][sleep - 6],
      focus: preferred ? (sleep === 7 ? 3 : 2) : rested ? 0 : -8,
      fatigue: rested ? -8 : 6,
    }
  }
  const scheduled = (s, d) => d === 6 && (isMatch(s) || !!events[s.week])
  const base = () => ({ focus: 60, fatigue: 10, late: false, video: false, hardDays: 0, log: [] })
  function routine(key, d) {
    const weekday = d < 5
    let morning = ['meal', 'balance', 'watch', 'walk', 'walk', 'watch', 'balance'][d]
    let noon = ['work', 'work', 'family', 'work', 'chores', 'family', 'family'][d]
    let evening = d === 5 ? 'journal' : 'family'
    let sleep = 7
    if (key === 'office') {
      morning = ['meal', 'walk', 'meal', 'balance', 'walk', 'watch', 'meal'][d]
      noon = weekday ? 'work' : 'family'
      evening = d === 5 ? 'dinner' : 'family'
      sleep = weekday ? 7 : 8
    } else if (key === 'active') {
      morning = ['watch', 'balance', 'watch', 'balance', 'watch', 'strength', 'watch'][d]
      noon = ['video', 'work', 'balance', 'work', 'work', 'screen', 'family'][d]
      evening = d === 5 ? 'strength' : 'journal'
      sleep = 8
    } else if (key === 'rest') {
      morning = d % 2 ? 'balance' : 'meal'
      noon = d === 2 ? 'chores' : 'family'
      sleep = 8
    }
    return { slots: [morning, noon, evening], training: weekday ? 2 : -1, sleep }
  }
  function calendar(s) {
    return Array.from({ length: 7 }, (_, d) => {
      const saved = s.life?.calendar?.[d]
      const p = saved && valid(saved, d) ? saved : routine('balanced', d)
      return { ...p, slots: [...p.slots] }
    })
  }
  function cell(s, d, plan, k) {
    if (scheduled(s, d) && k === 2) return 'reserved'
    return plan.training === k ? s.plan[d] : plan.slots[k]
  }
  function valid(p, d) {
    return (
      Number.isInteger(p.training) &&
      (d < 5 ? p.training >= 0 && p.training <= 2 : p.training === -1) &&
      [6, 7, 8, 9].includes(p.sleep) &&
      Array.isArray(p.slots) &&
      p.slots.length === 3 &&
      options.every((values, k) => values.includes(p.slots[k]))
    )
  }
  // The partial row is a receipt for the slots already confirmed today.
  const cursor = (s) => s.life?.partial?.slots.length ?? 0
  const history = (life) => (life.partial ? [...life.log, life.partial] : life.log)
  function start(s) {
    const d = today(s)
    if (d >= 5) return 5
    return d + Number(calendar(s)[d].training < cursor(s))
  }
  function locked(s, d, k) {
    return d < today(s) || (d === today(s) && cursor(s) > 0 && k < cursor(s))
  }
  function set(s, d, patch) {
    if (s.phase !== 'plan' || !Number.isInteger(d) || d < today(s) || d > 6 || !patch) return false
    const plans = calendar(s)
    const p = { ...plans[d], ...patch }
    if (!valid(p, d) || (scheduled(s, d) && p.slots[2] !== plans[d].slots[2])) return false
    const old = plans[d]
    if (
      locked(s, d, -1) &&
      (old.sleep !== p.sleep ||
        old.slots.some((id, k) => locked(s, d, k) && id !== p.slots[k]) ||
        (p.training !== old.training && (locked(s, d, p.training) || locked(s, d, old.training))))
    )
      return false
    plans[d] = { sleep: p.sleep, slots: [...p.slots], training: p.training }
    s.life = { ...(s.life || base()), calendar: plans }
    return true
  }
  function preset(s, key) {
    if (s.phase !== 'plan' || !Object.hasOwn(presets, key)) return false
    const plans = calendar(s)
    for (let d = today(s); d < 7; d++) {
      const next = routine(key, d)
      const old = plans[d]
      if (locked(s, d, -1)) {
        next.sleep = old.sleep
        next.slots = next.slots.map((id, k) => (locked(s, d, k) ? old.slots[k] : id))
        if (locked(s, d, old.training)) next.training = old.training
      }
      plans[d] = next
    }
    s.life = { ...(s.life || base()), calendar: plans }
    return true
  }
  function nextWeek(s) {
    if (!s.life) return
    const { focus, fatigue, late, video, hardDays } = s.life
    // The week starts with a fresh, editable copy of the previous routine.
    s.life = {
      ...base(),
      focus: Math.round((focus + 60) / 2),
      fatigue: Math.max(0, fatigue - 10),
      late,
      video,
      hardDays,
      calendar: calendar(s),
    }
  }
  // Fatigue and concentration also change the actual tournament, within a narrow range.
  function edge(s) {
    if (!s.life) return 0
    const { focus, fatigue } = s.life
    return (focus >= 80 ? 2 : focus < 40 ? -2 : 0) - (fatigue >= 60 ? 4 : fatigue >= 35 ? 2 : 0)
  }
  function progress(rows) {
    const totals = { minutes: 0, strength: 0, balance: 0, screen: 0 }
    for (const row of rows) {
      for (const id of row.slots) {
        totals.minutes += actions[id]?.minutes || 0
        if (id === 'screen') totals.screen++
      }
      if (row.slots.includes(3) || row.slots.includes('strength')) totals.strength++
      if (row.slots.includes('balance')) totals.balance++
    }
    return totals
  }
  function targets(s, totals) {
    return [
      {
        id: 'minutes',
        label: '빠르게 걷기',
        count: totals.minutes,
        goal: 150,
        unit: '분',
        prize: '지구력 +1',
        skill: 3,
        bonus: '걷기 체력 소모 2 감소',
      },
      {
        id: 'strength',
        label: '근력·체력 훈련',
        count: totals.strength,
        goal: 2,
        unit: '일',
        prize: '지구력 +1',
        skill: 3,
        bonus: '드라이버·체력 훈련 피로 2 감소',
      },
      {
        id: 'balance',
        label: '균형 운동',
        count: totals.balance,
        goal: 3,
        unit: '일',
        prize: age(s) >= 65 ? '정확도 +2' : '정확도 +1',
        skill: 1,
        bonus: '균형 운동 시 집중 2 추가',
      },
    ]
  }

  // Count only closed weeks. Replaying or previewing a day cannot advance a streak.
  function streaks(s, through = s.week - 1) {
    const runs = { minutes: 0, strength: 0, balance: 0 }
    for (let i = 0; i < through; i++) {
      const totals = progress(s.weeks[i]?.days || [])
      for (const t of targets(s, totals)) runs[t.id] = t.count >= t.goal ? runs[t.id] + 1 : 0
    }
    return runs
  }
  function activity(id, runs) {
    const a = actions[id]
    if (a.minutes && runs.minutes >= 2)
      return { ...a, energy: a.energy + 2, habit: '걷기 습관 · 체력 소모 2 감소' }
    if (id === 'balance' && runs.balance >= 2)
      return { ...a, focus: a.focus + 2, habit: '균형 습관 · 집중 2 추가' }
    return a
  }

  // Forecast and commit share one reducer. Invalid weeks never partially spend gold or energy.
  function preview(s, end = 6, endSlot = 2) {
    return simulate(s, end, endSlot)
  }

  // Sleep, earlier activities and completed slots can all change the starting
  // values. Capture them immediately before the first editable workout.
  function nextWorkout(s, choice) {
    const d = start(s)
    if (s.phase !== 'plan' || d >= 5 || !Number.isInteger(choice) || !activities[choice]) return null
    const k = calendar(s)[d].training
    const plan = [...s.plan]
    plan[d] = choice
    let before
    const after = simulate({ ...s, plan }, d, k, snapshot => { before = snapshot })
    return { d, k, before, after }
  }

  function simulate(s, end, endSlot, capture) {
    if (!Number.isInteger(endSlot) || endSlot < 0 || endSlot > 2) return { missing: today(s) }
    if (!Number.isInteger(end) || end < 0 || end > 6) return { missing: today(s) }

    const plans = calendar(s)
    const life = { ...(s.life || base()), calendar: plans, log: [...(s.life?.log || [])] }
    const runs = streaks(s)
    const stats = [...s.stats]
    let { energy, money } = s
    for (let d = today(s); d <= end; d++) {
      const plan = plans[d]
      const prior = life.partial
      const slots = [...(prior?.slots || [])]
      const notes = [...(prior?.notes || [])]
      const cash = money,
        previous = [...stats]
      const before = prior?.before ?? energy,
        oldFocus = prior?.oldFocus ?? life.focus,
        oldFatigue = prior?.oldFatigue ?? life.fatigue
      const sleep = prior?.sleep ?? (life.late ? 6 : plan.sleep)
      if (!prior) {
        const rest = sleepEffect(s, sleep)
        energy = clamp(energy + rest.energy)
        life.focus = clamp(life.focus + rest.focus)
        life.fatigue = clamp(life.fatigue + rest.fatigue)
        if (sleep < 7)
          notes.push((life.late ? '전날 모임으로 ' : '') + '수면 6시간 · 집중 −8, 피로 +6')
        life.late = false
      }
      let immersed = prior?.immersed ?? false
      function improve(i, v, why) {
        const change = clamp(stats[i] + v) - stats[i]
        stats[i] += change
        notes.push(`${why} · ${activities[i].stat} ${change ? '+' + change : '최고치'}`)
      }
      const until = d === end ? endSlot : 2
      for (let k = slots.length; k <= until; k++) {
        if (capture && d === end && k === endSlot)
          capture({ energy, focus: life.focus, fatigue: life.fatigue, stats: [...stats] })
        const id = cell(s, d, plan, k)
        const last = progress([...life.log, { slots }])
        slots.push(id)
        if (id === 'reserved') continue
        if (id == null || (Number.isInteger(id) ? !activities[id] : !Object.hasOwn(actions, id)))
          return { missing: d, slot: k }
        const workout = Number.isInteger(id)
        const a = workout ? activities[id] : activity(id, runs)
        const de = workout ? cost(s, id) : a.energy
        if (energy + de < 0) return { tired: d, slot: k }
        if (money + (a.money || 0) < 0) return { short: d, slot: k }
        energy = clamp(energy + de)
        if (!workout) {
          if (a.habit && !notes.includes(a.habit)) notes.push(a.habit)
          money += a.money || 0
          life.focus = clamp(life.focus + a.focus)
          life.fatigue = clamp(life.fatigue + a.fatigue)
          if (a.late) life.late = true
          if (id === 'video') life.video = true
          if (id === 'screen' && last.screen < 2)
            improve(stats[1] <= stats[2] ? 1 : 2, 1, '스크린 실전')
        } else if (id === 4) {
          life.focus = clamp(life.focus + 6)
          life.fatigue = clamp(life.fatigue - 20)
        } else {
          const reasons = []
          let amount = gain(s, id)
          if (id <= 1 && life.video) {
            amount++
            reasons.push('영상 복습 +1')
            life.video = false
          }
          if (life.focus >= 80 && life.log.filter((row) => row.immersed).length < 2) {
            amount++
            immersed = true
            reasons.push('몰입 +1')
          } else if (life.focus < 40) {
            amount--
            reasons.push('집중 부족 −1')
          }
          if (life.fatigue >= 35) {
            amount--
            reasons.push('피로 누적 −1')
          }
          const heavy = id === 0 || id === 3
          const sequence = heavy && life.hardDays > 0 && !slots.slice(0, k).includes('balance')
          const extra = sequence ? strain(s) * 2 : 0
          if (extra) notes.push(`연속 강훈련 · 피로 +${extra}`)
          const relief = heavy && runs.strength >= 2 ? 2 : 0
          if (relief) notes.push('근력 습관 · 훈련 피로 2 감소')
          life.fatigue = clamp(life.fatigue + [11, 7, 4, 10][id] + extra - relief)
          life.focus = clamp(life.focus - 3)
          improve(id, Math.max(1, amount), [a.name, ...reasons].join(' · '))
        }
        // Grant weekly goals at the slot that reaches the threshold, even before evening.
        const after = progress([...life.log, { slots }])
        for (const t of targets(s, after)) {
          if (last[t.id] < t.goal && t.count >= t.goal)
            improve(t.skill, t.id === 'balance' && age(s) >= 65 ? 2 : 1, t.label + ' 달성')
        }
      }
      const row = {
        slots,
        sleep,
        immersed,
        notes,
        before,
        energy,
        oldFocus,
        oldFatigue,
        focus: life.focus,
        fatigue: life.fatigue,
        net: (prior?.net || 0) + money - cash,
        gains: stats.map((v, i) => (prior?.gains[i] || 0) + v - previous[i]),
      }
      if (slots.length === 3) {
        life.hardDays = slots.some((id) => id === 0 || id === 3 || id === 'strength')
          ? life.hardDays + 1
          : 0
        life.log.push(row)
        delete life.partial
      } else life.partial = row
    }
    return { energy, money, stats, life, gains: stats.map((v, i) => v - s.stats[i]) }
  }
  function commit(s, end, slot = 2) {
    if (s.phase !== 'plan' || today(s) > end || end > 6) return false
    const p = preview(s, end, slot)
    if (!p.stats) return false
    s.energy = p.energy
    s.money = p.money
    s.stats = p.stats
    s.life = p.life
    if (end === 6 && slot === 2) {
      const days = p.life.log
      const gains = s.stats.map((_, i) => days.reduce((n, day) => n + day.gains[i], 0))
      const week = { plan: [...s.plan], days, gains, before: days[0].before, energy: s.energy }
      // The optional lesson is already in the golfer's live stats, outside the
      // schedule. Count it in the weekly report only, never as another workout.
      if (s.coaching?.week === s.week) {
        week.coaching = s.coaching.stat
        gains[week.coaching]++
      }
      s.weeks.push(week)
      s.phase = 'summary'
    }
    return true
  }
  // One opportunity per real-world time window. A missed window never consumes an activity.
  const hour = 3600000
  const dayMs = 24 * hour
  const koreaDay = training.day
  // Day numbers use the same Korean midnight as the daily rewards. UTC
  // accessors keep a travelling player's calendar independent of device zone.
  function dateInfo(day) {
    const date = new Date(day * dayMs)
    const number = date.getUTCDate()
    const weekday = names[(date.getUTCDay() + 6) % 7]
    const md = `${date.getUTCMonth() + 1}월 ${number}일`
    return {
      md,
      number,
      weekday,
      label: md + ' ' + weekday + '요일',
      iso: date.toISOString().slice(0, 10),
    }
  }
  const dayIndex = (week, d) => (week - 1) * 7 + d
  function completedOn(s, week, d) {
    if (week < 1) return
    const index = dayIndex(week, d)
    const saved = s.completedOn?.[index]
    if (Number.isInteger(saved)) return saved
    // Older seasons kept only the most recent receipt. Never guess old dates.
    const last = s.checkin
    if (index === dayIndex(s.week, today(s)) - 1 && last?.result?.k === 2 && last.result.d === d)
      return koreaDay(last.confirmedAt)
  }
  // Advance the date independently of the queue. Missing a window must
  // never skip a pending activity or give the golfer an automatic reward.
  function planDay(s, d, now) {
    const current = today(s)
    if (d < current) return completedOn(s, s.week, d)
    const day = koreaDay(now)
    // A delayed evening can be confirmed before 6 AM, so the next morning
    // can still open on the same date. The gate survives a season rollover.
    const last = s.checkin
    const start =
      last?.result?.k === 2 && Number.isSafeInteger(last.readyAt)
        ? Math.max(day, koreaDay(last.readyAt))
        : day
    return start + d - current
  }
  function nextOpening(now) {
    const midnight = koreaDay(now) * dayMs - 9 * hour
    return midnight + [6, 12, 18, 30].find((h) => midnight + h * hour > now) * hour
  }
  function confirm(s, now) {
    if (
      s.phase !== 'plan' ||
      !Number.isSafeInteger(now) ||
      now < 0 ||
      now < (s.checkin?.readyAt ?? 0)
    )
      return false
    const d = today(s),
      k = cursor(s)
    const before = s.energy,
      cash = s.money,
      stats = s.stats,
      seen = s.life?.partial?.notes.length ?? 0
    const previous = s.checkin
    if (!commit(s, d, k)) return false
    const row = s.life.partial ?? s.life.log[d]
    const result = {
      d,
      k,
      id: row.slots[k],
      energy: s.energy - before,
      net: s.money - cash,
      gains: s.stats.map((v, i) => v - stats[i]),
      notes: row.notes.slice(seen),
    }
    const practice = training.maintain(s, result.id, now)
    if (practice >= 0) result.notes.push(training.skills[practice].name + ' · 실전 감각 유지')
    // Keep calendar metadata outside the deterministic training simulation.
    const index = dayIndex(s.week, d)
    if (k === 0 && index > 0 && previous?.result?.k === 2 && !s.completedOn) {
      s.completedOn = { [index - 1]: koreaDay(previous.confirmedAt) }
    }
    if (k === 2) {
      s.completedOn ??= {}
      s.completedOn[index] = koreaDay(now)
    }
    s.checkin = { confirmedAt: now, readyAt: nextOpening(now), result }
    return result
  }
  return {
    names,
    times,
    options,
    actions,
    presets,
    base,
    age,
    sleepGuide,
    sleepEffect,
    strain,
    scheduled,
    cell,
    today,
    calendar,
    set,
    preset,
    progress,
    targets,
    preview,
    nextWorkout,
    nextWeek,
    edge,
    streaks,
    activity,
    cursor,
    history,
    start,
    locked,
    confirm,
    koreaDay,
    dateInfo,
    planDay,
    completedOn,
    nextOpening,
    // Batch simulation remains available to compare forecasts in deterministic tests.
    step: (s) => !s.checkin && commit(s, today(s)),
    train: (s) => !s.checkin && commit(s, 6),
  }
}
if (typeof module !== 'undefined') module.exports = createLife
