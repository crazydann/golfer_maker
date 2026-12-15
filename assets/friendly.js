'use strict'

// A friendly round is independent of the season. Only the local seat stores
// its frozen chances. Everyone can compare finished cards without a live save.
const Friendly = (() => {
  const game = typeof module === 'undefined' ? Golf : require('../engine.js')
  const invite = typeof module === 'undefined' ? Invite : require('./invite.js')
  const size = 4
  const validId = (n) => Number.isInteger(n) && n > 0 && n <= 0xffffffff
  const validStat = (n) => Number.isInteger(n) && n >= 0 && n <= 100
  const tactic = (n) => n === 0 || n === 1
  const validScores = (scores) =>
    Array.isArray(scores) && scores.length <= 3 && scores.every((n) => n === -1 || n === 0 || n === 1)

  // MurmurHash3's 32-bit finalizer keeps the draw reproducible across devices.
  function mix(n) {
    n = Math.imul(n ^ (n >>> 16), 0x85ebca6b)
    n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35)
    return (n ^ (n >>> 16)) >>> 0
  }

  function course(roomId) {
    if (!validId(roomId)) return null
    const layout = mix(roomId)
    // Each consecutive three in the invitation has one par 3, 4 and 5.
    const first = (layout % 3) * 3
    return [0, 1, 2].map((i) => {
      const position = first + (layout & 1 ? 2 - i : i)
      return { ...invite.hole(mix(roomId + i + 1) % 6, position), number: i + 1 }
    })
  }

  function start(s, roomId, id, now) {
    if (
      s?.phase !== 'plan' || !validId(roomId) || !validId(id) ||
      !Number.isSafeInteger(now) || now < 0 || !validStat(s.energy) ||
      !Array.isArray(s.stats) || s.stats.length !== 4 || !s.stats.every(validStat)
    ) return null
    const player = game.normalizePlayer(s.player)
    const day = game.life.koreaDay(now)
    const chances = course(roomId).map((hole) =>
      hole.difficulty.map((difficulty, pick) => game.holeOdds(s, hole.id, pick, difficulty, day)),
    )
    return {
      id,
      name: player.name,
      gender: player.gender,
      look: game.lookOf(player),
      body: player.body,
      level: game.level(s),
      scores: [],
      picks: [],
      focus: -1,
      // Local-only details keep the original swing even after a season change.
      roomId,
      age: player.age,
      personality: player.personality,
      stats: [...s.stats],
      energy: s.energy,
      life: { focus: s.life?.focus ?? 60, fatigue: s.life?.fatigue ?? 10 },
      chances,
    }
  }

  function odds(seat, index, focused = false) {
    if (!Number.isInteger(index) || index < 0 || index >= 3 || typeof focused !== 'boolean')
      return null
    const options = seat?.chances?.[index]
    if (!Array.isArray(options) || options.length !== 2 || !options.every((line) =>
      Array.isArray(line) && line.length === 3 && line.every(validStat) &&
      line[0] <= 97 && line[0] + line[1] + line[2] === 100
    )) return null
    return options.map(([birdie, par, bogey]) => {
      if (!focused) return [birdie, par, bogey]
      bogey = Math.max(0, bogey - 5)
      birdie = Math.min(97, 100 - bogey, birdie + 10)
      return [birdie, 100 - birdie - bogey, bogey]
    })
  }

  function play(roomId, seat, pick, focused = false) {
    if (
      !validId(roomId) || seat?.roomId !== roomId || !validId(seat.id) || !tactic(pick) ||
      !validScores(seat.scores) || seat.scores.length >= 3 ||
      !Array.isArray(seat.picks) || seat.picks.length !== seat.scores.length || !seat.picks.every(tactic) ||
      !Number.isInteger(seat.focus) || seat.focus < -1 || seat.focus >= seat.scores.length ||
      (focused && seat.focus !== -1)
    ) return null
    const index = seat.scores.length
    const options = odds(seat, index, focused)
    if (!options) return null
    const [birdie, par] = options[pick]
    // Both lines face the same draw. Focus changes the thresholds, so using
    // it can never make a shot worse. Each seat has its own draw per hole.
    const roll = (mix(mix(roomId) + seat.id + Math.imul(index + 1, 0x9e3779b9)) / 0x100000000) * 100
    const score = roll < birdie ? -1 : roll < birdie + par ? 0 : 1
    return {
      ...seat,
      scores: [...seat.scores, score],
      picks: [...seat.picks, pick],
      focus: focused ? index : seat.focus,
    }
  }

  function finished(players) {
    if (!Array.isArray(players) || players.length > size) return []
    return players.filter((p) => validScores(p?.scores) && p.scores.length === 3)
  }

  function rank(players) {
    const rows = finished(players).map((seat) => ({
      seat,
      total: seat.scores.reduce((sum, score) => sum + score, 0),
    }))
    rows.sort((a, b) => a.total - b.total || a.seat.id - b.seat.id)
    return rows.map((row) => ({
      ...row,
      place: 1 + rows.filter((other) => other.total < row.total).length,
    }))
  }

  function bestBall(players) {
    const group = finished(players)
    if (!group.length) return []
    return [0, 1, 2].map((i) => Math.min(...group.map((player) => player.scores[i])))
  }

  return { size, course, start, odds, play, rank, bestBall }
})()
if (typeof module !== 'undefined') module.exports = Friendly
