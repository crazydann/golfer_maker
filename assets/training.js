'use strict'

// A player's learned levels and one timer per skill follow them across seasons.
// Reading the current form never collects the session or writes to an older save.
const Training = (() => {
  const skills = [
    { name: '유연성', effect: '과감한 공략 버디 +1%p', maintain: '균형 운동' },
    { name: '근력', effect: '파워 홀 버디 +1%p', maintain: '근력 운동 · 체력 훈련' },
    { name: '자세', effect: '정확도 홀 버디 +1%p', maintain: '스윙 영상 분석 · 아이언' },
    { name: '기술', effect: '퍼팅 홀 버디 +1%p', maintain: '스크린 라운드 · 드라이버 · 퍼팅' },
    { name: '멘탈', effect: '모든 홀 보기 −1%p', maintain: '라운드 복기' },
  ]
  const activities = [['balance'], ['strength', 3], ['video', 1], ['screen', 0, 2], ['journal']]
  const durations = [1, 15, 60, 240, 480].map((minutes) => minutes * 60000)
  const day = (now) => Math.floor((now + 9 * 3600000) / 86400000)
  const validTime = (now) => Number.isSafeInteger(now) && now >= 0
  // Small corrections from network time are normal. Anything earlier than
  // this is a clock set back, which must not shorten a timer.
  const drift = 10 * 60000

  function trainingLog(s) {
    const journey = (s.journey ??= {})
    return (journey.training ??= { skills: {} })
  }

  // Keep at most seven distinct dates. A day counts once across all skills and slots.
  function practiceDay(log, today) {
    const days = log.days || []
    if (days.at(-1) >= today) return false
    log.days = [...days.filter((date) => date > today - 7), today]
    return true
  }

  // A clock set back cannot fill in earlier days of the rolling week.
  function practice(s, now) {
    if (s.phase !== 'plan' || !validTime(now) || behind(s, now)) return false
    const log = trainingLog(s)
    if (!practiceDay(log, day(now))) return false
    note(log, now)
    return true
  }

  function rhythm(s, today) {
    const days = s.journey?.training?.days || []
    const count = days.filter((date) => date > today - 7 && date <= today).length
    const bonus = count >= 5 ? 2 : count >= 3 ? 1 : 0
    return { count, bonus, discount: 10 * bonus }
  }

  function form(s, index, today, discount = 0) {
    const entry = s.journey?.training?.skills?.[index]
    const level = entry?.level || 0
    const idle = today - (entry?.day ?? today)
    const lost = Math.min(level, idle >= 14 ? 2 : idle >= 7 ? 1 : 0)
    const active = level - lost
    const nextDay = active && lost < 2 ? entry.day + (lost + 1) * 7 : null
    const duration =
      !level || lost ? durations[0] : ((durations[level] || 0) * (100 - discount)) / 100
    return { level, active, lost, duration, nextDay }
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
    const { discount } = rhythm(s, today)
    const playable = s.phase === 'plan' && validTime(now)
    // Finished sessions can still be claimed. Only new ones wait for the clock.
    const late = playable && behind(s, now)
    const jobs = pending(s.journey?.training)
      .map(job => ({ ...job, ready: now >= job.end }))
      .sort((a, b) => a.end - b.end || a.index - b.index)
    const rows = skills.map((_, index) => {
      const skill = form(s, index, today, discount)
      const job = jobs.find(j => j.index === index) ?? null
      return { ...skill, job, canStart: playable && !late && !job && skill.duration > 0 }
    })
    const startCount = rows.filter(row => row.canStart).length
    const readyCount = jobs.filter(job => job.ready).length
    return {
      rows, jobs, startCount, readyCount, available: playable && startCount + readyCount > 0,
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
    const entry = log.skills[index]
    if (!entry || pending(log).some(job => job.index === index) || today < entry.day) return -1
    entry.day = today
    return index
  }

  function bonus(s, id, aggressive, today) {
    const base = form(s, id + 1, today).active
    const flex = aggressive ? form(s, 0, today).active : 0
    return { birdie: base + flex + rhythm(s, today).bonus, bogey: form(s, 4, today).active }
  }

  return { skills, day, read, start, claim, maintain, practice, bonus, rhythm, form }
})()
if (typeof module !== 'undefined') module.exports = Training
