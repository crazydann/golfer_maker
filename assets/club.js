'use strict'

// All distances are in metres. The input is the displayed needle position in [0, 1].
const Club = (() => {
  const life = (typeof module === 'undefined' ? Golf : require('../engine.js')).life
  const markers = [
    ['첫 티샷', '니어핀에 한 번 도전하기'],
    ['핀 옆에 착', '니어핀에서 3 m 안에 붙이기'],
    ['첫 버디', '대회에서 버디 잡기'],
    ['나이스 퍼트', '퍼팅 연습에서 홀인하기'],
    ['챔피언', '대회에서 우승하기'],
    ['단풍 클럽', '입문 미션 3개 끝내기'],
    ['골든 나인', '하루 한 홀에서 9홀 완주하기'],
  ]
  function tasks(s) {
    return [!!s.near, !!s.checkin, !!s.lesson]
  }
  function owned(s) {
    const list = []
    if (s.near) list.push(0)
    if (s.near?.record <= 3) list.push(1)
    if (s.round?.includes(-1) || s.results.some((r) => r.holes?.includes(-1))) list.push(2)
    if (s.puttHoled || Object.values(s.practice || {}).some((r) => r.holed)) list.push(3)
    if (s.results.some((r) => r.rank === 1)) list.push(4)
    if (tasks(s).every(Boolean)) list.push(5)
    if (s.journey?.invite?.completed >= 1) list.push(6)
    return [...new Set([...list, ...(s.journey?.pins || [])])].sort((a, b) => a - b)
  }
  function worn(s) {
    const available = owned(s)
    return available.includes(s.marker) ? s.marker : (available[0] ?? null)
  }
  function equip(s, n) {
    if (s.phase !== 'plan' || !owned(s).includes(n)) return false
    s.marker = n
    return true
  }
  function collect(s) {
    if (s.phase !== 'plan' || s.introPaid || !tasks(s).every(Boolean)) return 0
    s.introPaid = true
    s.money += 100
    return 100
  }

  function target(s, now) {
    const day = life.koreaDay(now)
    const hole = day % 3
    const distance = [105, 130, 120, 115, 140, 100, 135][day % 7]
    // Alternate the timing of the shot, but keep the same green all day.
    const center = [0.48, 0.6, 0.55, 0.41, 0.64, 0.5, 0.57][day % 7]
    const width = 0.15 + 0.0016 * s.stats[1]
    return { day, hole, distance, center, width }
  }
  const tier = (m) => (m <= 0.1 ? 100 : m <= 1 ? 80 : m <= 3 ? 60 : m <= 8 ? 40 : 20)
  function nextReward(best) {
    const goal = [8, 3, 1, 0.1].find((m) => best > m)
    return goal ? { goal, prize: tier(goal) - tier(best) } : null
  }
  const errorAt = ({ center, width }, position) =>
    Math.round((60 * (position - center)) / width) / 10
  // The manual slider has 1,000 steps. Invert the scoring function so a nudge
  // means the same 10 cm even when a golfer's accuracy changes the green.
  const aimAt = ({ center, width }, error) =>
    Math.max(0, Math.min(1000, Math.round(1000 * (center + (error * width) / 6))))
  function hit(s, day, position, now) {
    if (
      s.phase !== 'plan' ||
      !Number.isSafeInteger(now) ||
      now < 0 ||
      !Number.isFinite(position) ||
      position < 0 ||
      position > 1 ||
      day !== life.koreaDay(now) ||
      s.near?.day > day
    )
      return false
    const error = errorAt(target(s, now), position)
    const miss = Math.abs(error)
    const previous = s.near?.day === day ? s.near : null
    const best = Math.min(previous?.best ?? Infinity, miss)
    const record = Math.min(s.near?.record ?? Infinity, best)
    const prize = tier(best) - (previous ? tier(previous.best) : 0)
    const improved = miss < (previous?.best ?? Infinity)
    s.near = { day, best, record, last: error, shots: (previous?.shots || 0) + 1 }
    s.money += prize
    return { error, prize, best, record, improved }
  }
  return {
    markers,
    tasks,
    owned,
    worn,
    equip,
    collect,
    target,
    tier,
    nextReward,
    errorAt,
    aimAt,
    hit,
  }
})()
if (typeof module !== 'undefined') module.exports = Club
