'use strict'

// A player's learned levels and a single pending session follow them across seasons.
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

  function practice(s, now) {
    return s.phase === 'plan' && validTime(now) && practiceDay(trainingLog(s), day(now))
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

  function read(s, now) {
    const today = day(now)
    const { discount } = rhythm(s, today)
    const rows = skills.map((_, index) => form(s, index, today, discount))
    const pending = s.journey?.training?.job
    const job = pending ? { ...pending, ready: now >= pending.end } : null
    const available =
      s.phase === 'plan' && validTime(now) && (job ? job.ready : rows.some((row) => row.duration))
    return { rows, job, available }
  }

  function start(s, index, now) {
    if (!Number.isInteger(index) || !skills[index]) return false
    const { rows, job, available } = read(s, now)
    const { duration, lost } = rows[index]
    if (!available || job || !duration || !validTime(now + duration)) return false
    const log = trainingLog(s)
    log.job = { index, start: now, end: now + duration, restore: lost > 0 }
    return true
  }

  function claim(s, now) {
    const { rows, job, available } = read(s, now)
    if (!available || !job?.ready) return false
    const { index, restore } = job
    const level = rows[index].level + Number(!restore)
    const log = s.journey.training
    const today = day(now)
    log.skills[index] = { level, day: today }
    practiceDay(log, today)
    delete log.job
    return { index, level, restore }
  }

  // Only confirmed activities refresh form. The last slot can also close the week.
  function maintain(s, activity, now) {
    const index = activities.findIndex((ids) => ids.includes(activity))
    if (index < 0 || !validTime(now)) return -1
    const today = day(now)
    const log = trainingLog(s)
    practiceDay(log, today)
    const entry = log.skills[index]
    if (!entry || log.job?.index === index || today < entry.day) return -1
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
