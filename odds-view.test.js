'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const game = require('./engine.js')
const invite = require('./assets/invite.js')
const odds = require('./assets/odds-view.js')

const now = Date.parse('2026-12-16T00:00:00+09:00')
const day = game.life.koreaDay(now)
function trained() {
  const s = game.create({ personality: 0 })
  s.journey = {
    training: {
      skills: { 0: { level: 4, day: day - 7 }, 2: { level: 5, day }, 4: { level: 3, day } },
      days: [day - 4, day - 3, day - 2, day - 1, day],
    },
  }
  return s
}

test('hide the comparison on old saves and when training does not concern this hole', () => {
  const s = game.create()
  assert.equal(odds.compare(s, 1, day, true), null)
  s.journey = { training: { skills: { 1: { level: 4, day } }, days: [day] } }
  assert.equal(odds.compare(s, 1, day, true), null)
})

test('daily hole shows effective form, consistency and the exact gains for each tactic', () => {
  const s = trained()
  const original = structuredClone(s)
  const { rows, skills, rhythm, limited } = odds.compare(s, 1, day, true)
  assert.equal(limited, false)
  assert.equal(rhythm.bonus, 2)
  assert.deepEqual(skills.map(({ index, level, active }) => [index, level, active]), [
    [2, 5, 5], [0, 4, 3], [4, 3, 3],
  ])
  assert.deepEqual(rows.map((r) => r.before), invite.card(game.create({ personality: 0 }), day).odds)
  assert.deepEqual(rows.map((r) => r.after), invite.card(s, day).odds)
  assert.deepEqual(rows.map((r) => [r.birdie, r.bogey]), [[7, 3], [10, 3]])
  assert.deepEqual(s, original)
})

test('keep the current daily hole and its individual difficulty in both simulations', () => {
  const s = trained()
  assert.ok(invite.play(s, day, 0, now, () => 0))
  const { current, odds: chances } = invite.card(s, day + 1)
  const { rows } = odds.compare(s, current.id, day + 1, true)
  const base = game.create({ personality: 0 })
  assert.deepEqual(rows.map((r) => r.before), current.difficulty.map((difficulty, i) =>
    game.holeOdds(base, current.id, i, difficulty, day + 1),
  ))
  assert.deepEqual(rows.map((r) => r.after), chances)
})

test('tournament uses the locked day, capped odds and available signature play', () => {
  const s = trained()
  s.phase = 'round'
  s.week = 4
  s.roundDay = day
  s.stats.fill(100)
  s.energy = 100
  const id = game.holeId(s)
  assert.equal(odds.compare(s, id).rows.length, 2)
  s.signature = { active: 'fade', book: { fade: { count: 2 } }, rounds: [] }
  const { limited, rows } = odds.compare(s, id)
  assert.ok(limited)
  assert.deepEqual(rows.map((r) => r.after), [0, 1, 2].map((i) => game.odds(s, i)))
  assert.deepEqual(rows.map((r) => [r.birdie, r.bogey]), [[7, 0], [1, 0], [0, 0]])
  assert.deepEqual(s.signature.rounds, [])
})
