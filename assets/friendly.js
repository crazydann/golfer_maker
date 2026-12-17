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

  // Missing rules on existing seats mean the original tournament odds.
  // New invitations carry their host's rules through every join and reload.
  function start(s, roomId, id, now, rules = 2, format = rules, playoff) {
    if (
      (rules !== 1 && rules !== 2) ||
      s?.phase !== 'plan' || !validId(roomId) || !validId(id) ||
      !Number.isSafeInteger(now) || now < 0 || !validStat(s.energy) ||
      !Array.isArray(s.stats) || s.stats.length !== 4 || !s.stats.every(validStat)
    ) return null
    const player = game.normalizePlayer(s.player)
    const day = game.life.koreaDay(now)
    const calculate = rules === 2 ? game.friendlyOdds : game.holeOdds
    const standard = format === 4
    const golfer = standard ? game.create({ age: 45, body: 1, personality: 2 }) : s
    const chances = course(roomId).map((hole) =>
      hole.difficulty.map((difficulty, pick) => calculate(golfer, hole.id, pick, difficulty, day)),
    )
    return {
      ...(rules === 2 ? { rules } : {}),
      ...(format >= 3 ? { playoff } : {}),
      ...(standard ? { standard } : {}),
      ...(format === 5 ? { allowance: handicap(chances) } : {}),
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

  // Expected strokes relative to par in half strokes. Assume the lower
  // expectation line on each hole and one focus. Actual picks cannot alter it.
  function handicap(chances) {
    const delta = chances.reduce((sum, options) =>
      sum + Math.min(...options.map(([birdie, , bogey]) => bogey - birdie)), -6)
    return Math.round(delta / 50)
  }

  function odds(seat, index, focused = false) {
    if (!Number.isInteger(index) || index < 0 || index >= 3 || typeof focused !== 'boolean')
      return null
    const options = seat?.chances?.[index]
    if (seat?.rules !== undefined && seat.rules !== 2) return null
    const courseRules = seat?.rules === 2
    if (!Array.isArray(options) || options.length !== 2 || !options.every((line) =>
      Array.isArray(line) && line.length === 3 && line.every(validStat) &&
      (courseRules ? line[0] <= 45 && line[2] >= 6 : line[0] <= 97) &&
      line[0] + line[1] + line[2] === 100
    )) return null
    return options.map(([birdie, par, bogey]) => {
      if (!focused) return [birdie, par, bogey]
      bogey = Math.max(0, bogey - (courseRules ? 2 : 5))
      birdie = Math.min(courseRules ? 49 : 97, 100 - bogey, birdie + (courseRules ? 4 : 10))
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
    // it can never make a shot worse. Standard matches share the same draw.
    const roll = (mix(mix(roomId) + (seat.standard ? roomId : seat.id) + Math.imul(index + 1, 0x9e3779b9)) / 0x100000000) * 100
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
    const net = row => row.total - (row.seat.allowance ?? 0) / 2
    const compare = (a, b) => net(a) - net(b) || (a.seat.playoff ?? 0) - (b.seat.playoff ?? 0)
    rows.sort((a, b) => compare(a, b) || a.seat.id - b.seat.id)
    return rows.map((row) => ({
      ...row,
      place: 1 + rows.filter((other) => compare(other, row) < 0).length,
    }))
  }

  function bestBall(players) {
    const group = finished(players)
    if (!group.length) return []
    return [0, 1, 2].map((i) => Math.min(...group.map((player) => player.scores[i])))
  }

  // Only a pair can have a single lead. Compare raw scores after each shared
  // hole, then use the same allowance and tiebreak ordering as the standings.
  function turningPoint(me, other) {
    if (!validScores(me?.scores) || !validScores(other?.scores) || me.scores.length !== 3) return null
    let lead = 0
    const leads = other.scores.map((shot, i) => (lead += shot - me.scores[i]))
    if (leads.length < 3) return { leads, kind: 'waiting' }
    const net = lead + ((me.allowance ?? 0) - (other.allowance ?? 0)) / 2
    const [first, second] = rank([me, other])
    const outcome = second.place === 1 ? 'tie' : first.seat === me ? 'win' : 'loss'
    if (!net && me.playoff !== undefined) return { leads, kind: 'playoff', outcome }
    if (lead !== net) return { leads, kind: 'adjusted', outcome, net }
    // Walk back from the finish to find when the lasting lead (or final
    // tie) began. A comeback can pass through a tied hole.
    const side = Math.sign(lead)
    let at = 2
    while (at && Math.sign(leads[at - 1]) === side) at--
    const kind = !lead ? 'draw' : leads.some(n => side * n < 0) ? 'comeback' : 'lead'
    return { leads, kind, outcome, at }
  }

  return { handicap, size, course, start, odds, play, rank, bestBall, turningPoint }
})()
if (typeof module !== 'undefined') module.exports = Friendly
