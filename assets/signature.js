'use strict'

// A golfer's shot book belongs to this season. Previewing a shot or a week
// never adds an entry. Times are measured on the same Korean clock as lessons.
function createSignature(life) {
  const types = [
    {
      id: 'draw',
      name: '드로',
      hole: 0,
      training: [0, 'strength'],
      flight: '오른쪽에서 왼쪽으로 휘어요',
      tactic: '버디를 노리는 장타',
      wind: 1.08,
    },
    {
      id: 'fade',
      name: '페이드',
      hole: 1,
      training: [1, 'balance'],
      flight: '왼쪽에서 오른쪽으로 휘어요',
      tactic: '높게 띄워 핀 공략',
      wind: 1.36,
    },
    {
      id: 'stinger',
      name: '스팅어',
      hole: 2,
      training: [3, 'screen'],
      flight: '낮게 뻗어 바람을 덜 타요',
      tactic: '보기 위험을 줄이는 저탄도 샷',
      wind: 0.62,
    },
  ]
  const find = (id) => types.find((t) => t.id === id)
  // [days on which this shot was recorded, completed training activities]
  const levels = [
    [1, 0],
    [2, 2],
    [5, 6],
    [10, 12],
  ]
  function sessions(s, type) {
    // The final Sunday commits life.log to weeks before the summary appears.
    const days = (s.weeks || []).flatMap((w) => w.days || [])
    if (s.phase === 'plan' && s.life?.log) days.push(...life.history(s.life))
    const previous = s.signature?.book?.[type.id]?.carried || 0
    return days.reduce(
      (count, day) => count + day.slots.filter((x) => type.training.includes(x)).length,
      previous,
    )
  }

  const clean = (value) =>
    typeof value === 'string'
      ? value
          .normalize()
          .replace(/[^가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9 ]/g, '')
          .trim()
          .slice(0, 10)
          .trimEnd()
      : ''
  function profile(s, id = s.signature?.active) {
    const type = find(id)
    if (!type) return null
    const entry = s.signature?.book?.[id]
    const count = entry?.count || 0
    const done = entry?.sessions ?? sessions(s, type)
    const level = levels.filter(([days, n]) => count >= days && done >= n).length
    const nickname = clean(entry?.nickname)
    return {
      ...type,
      count,
      sessions: done,
      level,
      next: levels[level],
      best: entry?.best,
      week: entry?.week,
      firstDay: entry?.firstDay,
      title: nickname || type.name,
      nickname,
    }
  }
  function archive(s) {
    if (!s.signature) return
    const book = {}
    for (const type of types) {
      const entry = s.signature.book[type.id]
      if (entry) book[type.id] = { ...entry, sessions: sessions(s, type) }
    }
    return {
      ...s.signature,
      book,
      rounds: s.signature.rounds.map((r) => ({
        ...r,
        stats: [...r.stats],
        life: { ...r.life },
        player: r.player && { ...r.player },
      })),
    }
  }

  const tenth = (n) => Math.round(n * 10) / 10
  // Positive means to the right of the flag. Aiming adjusts the initial
  // line. The landing point also reflects curvature and crosswind.
  function target(s, id, now) {
    const p = profile(s, id)
    if (!p || p.id !== id || !Number.isSafeInteger(now) || now < 0) return null
    const day = life.koreaDay(now)
    const wind = [4, -5, 7, -3, 6, -6, 3, -4, 5, -7][day % 10]
    const distance = [135, 145, 120, 140, 130, 150, 125][day % 7]
    const scale = distance / 135
    const bend = tenth(
      (id === 'draw' ? -6 - s.stats[0] * 0.025 : id === 'fade' ? 8 - s.stats[1] * 0.02 : 0) * scale,
    )
    const control = id === 'stinger' ? s.stats[3] : s.stats[1]
    const drift = tenth(wind * p.wind * scale * (1.12 - control * 0.002 - p.level * 0.035))
    return { day, wind, distance, bend, drift }
  }
  function attempt(s, id, aim, now) {
    if (!Number.isInteger(aim) || Math.abs(aim) > 22) return null
    const t = target(s, id, now)
    if (!t) return null
    return { ...t, aim, error: tenth(aim + t.bend + t.drift) }
  }
  function record(s, id, aim, day, now) {
    if (s.phase !== 'plan' || s.signature?.savedOn >= day) return false
    const shot = attempt(s, id, aim, now)
    if (!shot || shot.day !== day || Math.abs(shot.error) > 3) return false
    const log = (s.signature ??= { book: {}, rounds: [] })
    const entry = (log.book[id] ??= { count: 0, week: s.week, firstDay: day, best: Infinity })
    entry.count++
    entry.best = Math.min(entry.best, Math.abs(shot.error))
    log.active = id
    log.savedOn = day
    log.last = { id, ...shot }
    return true
  }
  function equip(s, id) {
    if (s.phase !== 'plan' || !find(id) || !profile(s, id)?.level) return false
    s.signature.active = id
    return true
  }
  function rename(s, id, value) {
    if (s.phase !== 'plan' || !find(id) || !profile(s, id)?.level || typeof value !== 'string')
      return false
    const text = value.normalize().trim()
    if (text !== clean(text)) return false
    s.signature.book[id].nickname = text
    return true
  }

  const used = (s) => s.signature?.rounds?.find((r) => r.week === s.week)
  // A third tactical option, spent once per tournament. The two standard
  // tactics retain their original odds, including personality and mastery.
  function odds(s, hole, safe, bold) {
    const p = profile(s)
    if (s.phase !== 'round' || !p?.level || used(s)) return null
    const fit = p.hole === hole ? 5 : 0
    const bonus = p.level + fit
    let birdie, bogey
    if (p.id === 'draw') {
      birdie = bold[0] + 6 + bonus
      bogey = bold[2] + 2
    } else if (p.id === 'fade') {
      birdie = Math.round((safe[0] + bold[0]) / 2) + 3 + bonus
      bogey = Math.round((safe[2] + bold[2]) / 2) - 2
    } else {
      birdie = safe[0] + p.level
      bogey = safe[2] - 4 - bonus
      // A golfer already close to zero bogeys can still gain from this play.
      if (bogey < 0) birdie += Math.ceil(-bogey / 2)
    }
    // Preserve the expected scoring gain near the ceiling. When par is
    // already rare, turn bogeys into birdies instead of squeezing out par.
    const excess = Math.max(0, birdie + bogey - 97)
    birdie = Math.min(97, birdie - Math.floor(excess / 2))
    bogey = Math.max(0, bogey - Math.ceil(excess / 2))
    return [birdie, 100 - birdie - bogey, bogey]
  }
  function spend(s, hole, score) {
    const { id, level } = profile(s)
    // Keep just enough to recreate this stroke after the golfer has grown.
    // No clip, random seed or mutable season reference is needed in the album.
    const { focus = 60, fatigue = 10 } = s.life || {}
    s.signature.rounds.push({
      week: s.week,
      hole,
      id,
      level,
      score,
      index: s.round.length,
      player: s.player ? { ...s.player } : null,
      stats: [...s.stats],
      energy: s.energy,
      life: { focus, fatigue },
    })
  }
  return { types, profile, archive, target, attempt, record, equip, rename, used, odds, spend }
}
if (typeof module !== 'undefined') module.exports = createSignature
