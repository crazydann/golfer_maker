'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const game = require('./engine.js')
const friendly = require('./assets/friendly.js')

const now = Date.parse('2026-12-15T23:59:59+09:00')
const day = game.life.koreaDay(now)
const golfer = () => game.create({ name: '수연', gender: 'female', personality: 0 })
const reload = (s) => JSON.parse(JSON.stringify(s))
const finish = (seat) => [1, 0, 1].reduce(
  (p, pick, i) => friendly.play(p.roomId, p, pick, i === 1), seat,
)

test('the same room always has the same 3 holes in order, with par 12', () => {
  const orders = new Set()
  for (const id of [...Array.from({ length: 100 }, (_, i) => i + 1), 0xffffffff]) {
    const holes = friendly.course(id)
    assert.deepEqual(holes, friendly.course(id))
    assert.deepEqual(holes.map((h) => h.number), [1, 2, 3])
    assert.deepEqual(holes.map((h) => h.par).sort(), [3, 4, 5])
    assert.ok(holes.every((h) => game.holes[h.id].name === h.name && h.choices.length === 2))
    orders.add(holes.map((h) => h.id).join())
  }
  assert.equal(orders.size, 6)
})

test('legacy rules — the entry snapshot includes personality, practice, conditioning and skills as of tee-off', () => {
  const s = golfer()
  s.player.look = 3
  s.player.age = 48
  s.player.personality = 1
  s.life = { focus: 90, fatigue: 15 }
  s.stats = [75, 64, 46, 62]
  s.journey = { training: {
    skills: { 0: { level: 4, day }, 4: { level: 2, day: day - 6 } },
    days: [day - 6, day - 3, day],
  } }
  const before = structuredClone(s)
  const seat = friendly.start(s, 33, 12, now, 1)
  assert.deepEqual(s, before)
  assert.equal(seat.name, '수연')
  assert.equal(seat.look, 3)
  assert.equal(seat.age, 48)
  assert.equal(seat.personality, 1)
  assert.equal(seat.level, game.level(s))
  assert.deepEqual(seat.stats, s.stats)
  assert.equal(seat.energy, s.energy)
  assert.deepEqual(seat.life, { focus: 90, fatigue: 15 })
  assert.deepEqual(seat.scores, [])
  assert.equal(seat.focus, -1)
  const afterMidnight = friendly.start(s, 33, 12, now + 1000, 1)
  for (const [i, hole] of friendly.course(33).entries()) {
    const values = friendly.odds(seat, i, false)
    const expected = hole.difficulty.map((difficulty, pick) =>
      game.holeOdds(s, hole.id, pick, difficulty, day))
    assert.deepEqual(values, expected)
    // Losing the third practice day changes new entries, never an ongoing match.
    assert.equal(friendly.odds(afterMidnight, i, false)[0][0], values[0][0] - 1)
  }
  const captured = reload(seat)
  s.stats[1] = 100
  s.energy = 20
  s.life.focus = 20
  s.life.fatigue = 80
  s.player.name = '우섭'
  s.player.age++
  s.player.personality = 2
  s.journey.training.skills[0].level++
  const values = friendly.odds(seat, 0, false)
  values[0][0] = 99
  assert.deepEqual(seat, captured)
  assert.deepEqual(finish(seat), finish(captured))
  const legacy = game.create({ name: '담', age: 70 })
  assert.equal(friendly.start(legacy, 1, 1, now).look, game.ageTier(70))
})

test('legacy rules — the seeded draw survives a reload and is independent for host and guest', () => {
  const s = golfer()
  const before = structuredClone(s)
  const host = friendly.start(s, 1, 1, now, 1)
  const guest = friendly.start(s, 1, 2, now, 1)
  const first = friendly.play(1, host, 1, false)
  assert.deepEqual(first, friendly.play(1, reload(host), 1, false))
  assert.deepEqual(host.scores, [])
  assert.deepEqual(first.scores, [0])
  assert.deepEqual(first.picks, [1])
  const second = friendly.play(1, reload(first), 0, true)
  assert.equal(second.focus, 1)
  assert.equal(friendly.play(1, reload(second), 1, true), null)
  const last = friendly.play(1, reload(second), 1, false)
  assert.equal(friendly.play(1, reload(last), 1, false), null)
  assert.deepEqual(last.scores, [0, -1, 1])
  assert.deepEqual(last.picks, [1, 0, 1])
  assert.deepEqual(last, finish(host))
  assert.deepEqual(finish(guest).scores, [1, 0, 1])
  assert.deepEqual(s, before)
})

test('legacy rules — focus boosts the stated odds without invalid probabilities or worse shots', () => {
  const seat = friendly.start(golfer(), 1, 1, now, 1)
  const base = friendly.odds(seat, 0, false)
  const boost = friendly.odds(seat, 0, true)
  for (const [i, [birdie, par, bogey]] of base.entries())
    assert.deepEqual(boost[i], [birdie + 10, par - 5, bogey - 5])
  const capped = reload(seat)
  capped.chances[0] = [[96, 0, 4], [85, 0, 15]]
  assert.deepEqual(friendly.odds(capped, 0, true), [[97, 3, 0], [90, 0, 10]])
  for (const pick of [0, 1]) {
    const counts = [0, 0, 0]
    for (let id = 1; id <= 4000; id++) {
      const p = { ...seat, id }
      const plain = friendly.play(1, p, pick, false).scores[0]
      const focused = friendly.play(1, p, pick, true).scores[0]
      assert.ok(focused <= plain)
      counts[focused + 1]++
    }
    assert.ok(counts.every((n, i) => Math.abs(n / 40 - boost[pick][i]) < 3))
  }
})

test('invalid ids, game states and malformed or mismatched cards are rejected', () => {
  const s = golfer()
  const seat = friendly.start(s, 1, 2, now)
  for (const invalid of [0, -1, 3.5, '1', true, 0x100000000, NaN, Infinity, null]) {
    assert.equal(friendly.course(invalid), null)
    assert.equal(friendly.start(s, 1, invalid, now), null)
    assert.equal(friendly.start(s, invalid, 1, now), null)
  }
  for (const badState of [null, { ...s, phase: 'round' }, { ...s, stats: [42] }, { ...s, energy: -1 }])
    assert.equal(friendly.start(badState, 1, 3, now), null)
  assert.equal(friendly.start(s, 1, 3, -1), null)
  assert.equal(friendly.play(2, seat, 0, false), null)
  for (const invalid of [null, { ...seat, picks: [0] }, { ...seat, focus: 0 }, { ...seat, chances: [] }])
    assert.equal(friendly.play(1, invalid, 1, false), null)
  for (const invalid of ['1', 2, -1, 0.5, false, NaN, null])
    assert.equal(friendly.play(1, seat, invalid, false), null)
  assert.equal(friendly.play(1, seat, 0, 1), null)
  assert.equal(friendly.odds(seat, 3, false), null)
  assert.deepEqual(seat, friendly.start(s, 1, 2, now))
})

test('a pending friend only exposes the holes both have finished', () => {
  const mine = { id: 1, scores: [0, 0, -1] }
  const other = { id: 2, scores: [-1, 0] }
  assert.deepEqual(friendly.turningPoint(mine, other), { kind: 'waiting', leads: [-1, -1] })
  assert.deepEqual(friendly.turningPoint(mine, { scores: [] }), { kind: 'waiting', leads: [] })
  assert.equal(friendly.turningPoint(other, mine), null)
  assert.equal(friendly.turningPoint(mine, { scores: [2] }), null)
  assert.equal(friendly.turningPoint(mine, null), null)
})

test('turning points follow the lasting lead, even through a tied middle hole', () => {
  const mine = { id: 1, scores: [0, 0, -1] }
  const other = { id: 2, scores: [-1, 0, 1] }
  assert.deepEqual(friendly.turningPoint(mine, other),
    { kind: 'comeback', leads: [-1, -1, 1], outcome: 'win', at: 2 })
  assert.deepEqual(friendly.turningPoint(other, mine),
    { kind: 'comeback', leads: [1, 1, -1], outcome: 'loss', at: 2 })
  assert.deepEqual(friendly.turningPoint(mine, { id: 2, scores: [-1, 1, 0] }),
    { kind: 'comeback', leads: [-1, 0, 1], outcome: 'win', at: 2 })
  assert.deepEqual(friendly.turningPoint(mine, { id: 2, scores: [1, -1, 0] }),
    { kind: 'lead', leads: [1, 0, 1], outcome: 'win', at: 2 })
  assert.deepEqual(friendly.turningPoint(mine, { id: 2, scores: [-1, 0, 0] }),
    { kind: 'draw', leads: [-1, -1, 0], outcome: 'tie', at: 2 })
  assert.deepEqual(friendly.turningPoint(mine, { ...mine, id: 2 }),
    { kind: 'draw', leads: [0, 0, 0], outcome: 'tie', at: 0 })
})

test('handicap and playoff can both overturn the raw lead without changing the scorecard', () => {
  const me = { id: 2, scores: [0, 0, -1], playoff: 220, allowance: 0 }
  const other = { id: 1, scores: [0, 0, 0], playoff: 50, allowance: 3 }
  const cards = reload([me, other])
  assert.deepEqual(friendly.turningPoint(me, other),
    { kind: 'adjusted', leads: [0, 0, 1], outcome: 'loss', net: -.5 })
  assert.deepEqual(friendly.turningPoint(me, { ...other, allowance: 2 }),
    { kind: 'playoff', leads: [0, 0, 1], outcome: 'loss' })
  assert.deepEqual(friendly.turningPoint(me, { ...other, allowance: 2, playoff: 220 }),
    { kind: 'playoff', leads: [0, 0, 1], outcome: 'tie' })
  assert.deepEqual([me, other], cards)
})

test('stroke rankings are stable across arrival order, tied scores share place, and best ball uses every hole', () => {
  const players = [
    { id: 2, scores: [0, -1, 0] },
    { id: 4, scores: [0, 0, 1] },
    { id: 1, scores: [-1, 0, 0] },
    { id: 3, scores: [1, 0, -1] },
  ]
  assert.equal(friendly.size, 4)
  const board = friendly.rank(players)
  assert.deepEqual(board, friendly.rank([...players].reverse()))
  assert.deepEqual(board.map((row) => [row.seat.id, row.total, row.place]), [
    [1, -1, 1], [2, -1, 1], [3, 0, 3], [4, 1, 4],
  ])
  assert.deepEqual(friendly.bestBall(players), [-1, -1, -1])
  assert.deepEqual(players.map((p) => p.id), [2, 4, 1, 3])
  const partial = [{ id: 5, scores: [-1] }, { id: 6, scores: [-2, 0, 0] }]
  assert.deepEqual(friendly.bestBall(partial), [])
  assert.deepEqual(friendly.rank(partial), [])
  assert.deepEqual(friendly.bestBall([...partial, players[0]]), players[0].scores)
  assert.deepEqual(friendly.rank([...partial, players[0]]), [{ seat: players[0], total: -1, place: 1 }])
  assert.deepEqual(friendly.rank([...players, { id: 5, scores: [0, 0, 0] }]), [])
})
