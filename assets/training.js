'use strict'

// A player's learned levels and one timer per skill follow them across seasons.
// Reading the current form never collects the session or writes to an older save.
const Training = (() => {
  const styles = typeof module === 'undefined' ? PlayStyles : require('./play-styles.js')
  const skills = [
    { name: '유연성', effect: '과감한 공략 버디 +1%p', maintain: '균형 운동' },
    { name: '근력', effect: '파워 홀 버디 +1%p', maintain: '근력 운동 · 체력 훈련' },
    { name: '자세', effect: '정확도 홀 버디 +1%p', maintain: '스윙 영상 분석 · 아이언' },
    { name: '기술', effect: '퍼팅 홀 버디 +1%p', maintain: '스크린 라운드 · 드라이버 · 퍼팅' },
    { name: '멘탈', effect: '모든 홀 보기 −1%p', maintain: '라운드 복기' },
  ]
  const activities = [['balance'], ['strength', 3], ['video', 1], ['screen', 0, 2], ['journal']]
  const durations = [1, 15, 60, 240, 480].map((minutes) => minutes * 60000)
  // Earliest day, practice days and field days to START each milestone.
  // The 12-week tournament calendar is independent of this golfer's first year.
  const milestones = [
    { level: 6, elapsed: 3, practice: 2, field: 1, hours: 9 },
    { level: 10, elapsed: 14, practice: 8, field: 3, hours: 10 },
    { level: 15, elapsed: 35, practice: 20, field: 6, hours: 12 },
    { level: 20, elapsed: 65, practice: 36, field: 10, hours: 14 },
    { level: 25, elapsed: 100, practice: 56, field: 16, hours: 16 },
    { level: 30, elapsed: 140, practice: 80, field: 24, hours: 18 },
    { level: 35, elapsed: 185, practice: 105, field: 32, hours: 20 },
    { level: 40, elapsed: 240, practice: 136, field: 42, hours: 22 },
    { level: 45, elapsed: 300, practice: 170, field: 52, hours: 23 },
    { level: 50, elapsed: 365, practice: 200, field: 64, hours: 24 },
  ]
  const maxLevel = milestones.at(-1).level
  const boosts = [10, 20, 35, 50]
  const effect = (level) => Math.min(5, level) + boosts.filter(n => n <= level).length
  const goals = Array.from({ length: maxLevel + 1 }, (_, level) => {
    if (level < 6) return null
    const end = milestones.findIndex(t => level <= t.level)
    const to = milestones[end]
    const from = milestones[end - 1] || to
    const ratio = end ? (level - from.level) / (to.level - from.level) : 1
    const target = key => Math.ceil(from[key] + ratio * (to[key] - from[key]))
    return { level, elapsed: target('elapsed'), practice: target('practice'), field: target('field'), hours: to.hours }
  })
  const day = (now) => Math.floor((now + 9 * 3600000) / 86400000)
  const validTime = (now) => Number.isSafeInteger(now) && now >= 0
  // Small corrections from network time are normal. Anything earlier than
  // this is a clock set back, which must not shorten a timer.
  const drift = 10 * 60000

  function trainingLog(s) {
    const journey = (s.journey ??= {})
    return (journey.training ??= { skills: {} })
  }

  // Older saves have only their last week. Credit known dates, never assume a streak.
  function progress(log, today) {
    const first = log?.first ?? log?.days?.[0]
    return {
      elapsed: first == null ? 0 : Math.max(0, today - first + 1),
      practice: log?.total ?? log?.days?.length ?? 0,
      field: log?.field?.count ?? 0,
    }
  }

  // Keep just seven dates and a lifetime counter across all skills and slots.
  function practiceDay(log, today) {
    const days = log.days || []
    if (days.at(-1) >= today) return false
    log.first ??= days[0] ?? today
    log.total = (log.total ?? days.length) + 1
    log.days = [...days.filter((date) => date > today - 7), today]
    return true
  }

  // A clock set back cannot fill in earlier days of the rolling week.
  function practice(s, now, source) {
    if (s.phase !== 'plan' || !validTime(now) || behind(s, now)) return false
    const today = day(now)
    const track = source == null ? null : styles.list(s.journey?.training, today).find(t => t.source === source)
    if (source != null && !track) return false
    const log = trainingLog(s)
    const credited = practiceDay(log, today)
    const field = track && styles.record(log, source, today)
    if (field) for (const index of track.pair) refresh(log, index, today)
    if (!credited && !field) return false
    note(log, now)
    return true
  }

  function selectStyle(s, index, now) {
    if (s.phase !== 'plan' || !validTime(now) || behind(s, now)) return false
    const log = s.journey?.training
    if (!styles.select(log, index, day(now))) return false
    note(log, now)
    return true
  }

  function rhythm(s, today) {
    const days = s.journey?.training?.days || []
    const count = days.filter((date) => date > today - 7 && date <= today).length
    const bonus = count >= 5 ? 2 : count >= 3 ? 1 : 0
    return { count, bonus, discount: 10 * bonus }
  }

  function form(s, index, today, discount = 0, style = styles.chosen(s.journey?.training)) {
    const log = s.journey?.training
    const entry = log?.skills?.[index]
    const level = entry?.level || 0
    const idle = today - (entry?.day ?? today)
    const lost = Math.min(level, idle >= 14 ? 2 : idle >= 7 ? 1 : 0)
    const active = level - lost
    const nextDay = active && lost < 2 ? entry.day + (lost + 1) * 7 : null
    const goal = goals[level + 1]
    const year = progress(log, today)
    const locked = !!goal && (year.elapsed < goal.elapsed || year.practice < goal.practice || year.field < goal.field)
    const focused = !!style?.pair.includes(index)
    const base = goal ? goal.hours * 3600000 : durations[level] || 0
    const duration = !level || lost ? durations[0] : locked ? 0 :
      base * (100 - discount - (focused ? 10 : 0)) / 100
    return { level, active, lost, duration, nextDay, goal, locked, focused, power: effect(level) - lost }
  }

  // v21 saves have a single job. Reading the old shape never changes a save
  // or resets the start time, discount or end time of a running lesson.
  function pending(log) {
    return log?.jobs ?? (log?.job ? [log.job] : [])
  }

  // The latest time this save has recorded: a training change, a session
  // start or a confirmed check-in. Older saves fall back to what they have.
  function latest(s) {
    const log = s.journey?.training
    const times = [log?.seen, s.checkin?.confirmedAt, ...pending(log).map(job => job.start)]
    return Math.max(0, ...times.filter(validTime))
  }
  const behind = (s, now) => now < latest(s) - drift
  function note(log, now) {
    log.seen = Math.max(validTime(log.seen) ? log.seen : 0, now)
  }

  function read(s, now) {
    const today = day(now)
    const log = s.journey?.training
    const style = styles.chosen(log)
    const { discount } = rhythm(s, today)
    const playable = s.phase === 'plan' && validTime(now)
    // Finished sessions can still be claimed. Only new ones wait for the clock.
    const late = playable && behind(s, now)
    const jobs = pending(s.journey?.training)
      .map(job => ({ ...job, ready: now >= job.end }))
      .sort((a, b) => a.end - b.end || a.index - b.index)
    const rows = skills.map((_, index) => {
      const skill = form(s, index, today, discount, style)
      const job = jobs.find(j => j.index === index) ?? null
      return { ...skill, job, canStart: playable && !late && !job && skill.duration > 0 }
    })
    const startCount = rows.filter(row => row.canStart).length
    const readyCount = jobs.filter(job => job.ready).length
    const options = styles.list(log, today)
    const styleReady = playable && !late && !style && options.some(t => t.canSelect)
    return {
      rows, jobs, startCount, readyCount, available: playable && (startCount + readyCount > 0 || styleReady),
      style, styleReady, options, year: progress(log, today),
      behind: late, resume: late ? latest(s) - drift : 0,
    }
  }

  function start(s, index, now) {
    if (!Number.isInteger(index) || !skills[index]) return false
    const { duration, lost, canStart } = read(s, now).rows[index]
    // Within the allowed drift, a session still starts from the latest time.
    const at = Math.max(now, latest(s))
    if (!canStart || !validTime(at + duration)) return false
    const log = trainingLog(s)
    log.jobs = [...pending(log), { index, start: at, end: at + duration, restore: lost > 0 }]
    delete log.job
    note(log, at)
    return true
  }

  function claim(s, now, index) {
    const { rows, jobs, available } = read(s, now)
    // A claim without a skill can only refer to a single session.
    if (index === undefined && jobs.length === 1) index = jobs[0].index
    if (!available || !Number.isInteger(index) || !rows[index]?.job?.ready) return false
    const { restore } = rows[index].job
    const level = rows[index].level + Number(!restore)
    const log = s.journey.training
    const today = day(now)
    log.skills[index] = { level, day: today }
    practiceDay(log, today)
    log.jobs = pending(log).filter(job => job.index !== index)
    delete log.job
    note(log, now)
    return { index, level, restore }
  }

  // Only confirmed activities refresh form. The last slot can also close the week.
  function maintain(s, activity, now) {
    const index = activities.findIndex((ids) => ids.includes(activity))
    if (index < 0 || !validTime(now) || behind(s, now)) return -1
    const today = day(now)
    const log = trainingLog(s)
    if (practiceDay(log, today)) note(log, now)
    return refresh(log, index, today)
  }

  function refresh(log, index, today) {
    const entry = log.skills[index]
    if (!entry || pending(log).some(job => job.index === index) || today < entry.day) return -1
    entry.day = today
    return index
  }

  function bonus(s, id, aggressive, today) {
    const base = form(s, id + 1, today).power
    const flex = aggressive ? form(s, 0, today).power : 0
    const extra = styles.bonus(s.journey?.training, id, aggressive)
    return {
      birdie: base + flex + rhythm(s, today).bonus + extra.birdie,
      bogey: form(s, 4, today).power + extra.bogey,
    }
  }

  return { skills, day, read, start, claim, maintain, practice, bonus, rhythm, form,
    milestones, maxLevel, boosts, effect, selectStyle }
})()
if (typeof module !== 'undefined') module.exports = Training
