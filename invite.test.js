'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const game = require('./engine.js')
const journey = require('./assets/journey.js')
const invite = require('./assets/invite.js')

const midnight = Date.parse('2026-12-16T00:00:00+09:00')
const day = game.life.koreaDay(midnight)
const date = (n) => midnight + n * 86400000
const reload = (s) => JSON.parse(JSON.stringify(s))

test('reading an invitation is free and a shot only writes the golfer’s invitation', () => {
  const s = game.create()
  const legacy = structuredClone(s)
  const first = invite.card(s, day)
  assert.ok(first.ready)
  assert.equal(first.current.number, 1)
  assert.deepEqual(s, legacy)

  journey.choose(s, 'record')
  game.life.confirm(s, midnight)
  const before = structuredClone(s)
  const result = invite.play(s, day, 0, midnight, () => 0)
  assert.deepEqual(result, { day, pick: 0, score: -1, rival: first.current.rival })
  const { invite: log, ...rest } = s.journey
  assert.deepEqual(log.holes, [result])
  assert.deepEqual({ ...s, journey: rest }, before)
})

test('rejects invalid requests and non-planning phases before drawing a score', () => {
  const s = game.create()
  const before = structuredClone(s)
  const never = () => assert.fail('invalid shot rolled a score')
  for (const pick of [-1, 2, 0.5, '0', true, null, NaN])
    assert.equal(invite.play(s, day, pick, midnight, never), false)
  for (const now of [NaN, -1, Infinity, midnight + 0.5, null, ''])
    assert.equal(invite.play(s, game.life.koreaDay(now), 0, now, never), false)
  for (const shown of [day - 1, day + 1, String(day)])
    assert.equal(invite.play(s, shown, 1, midnight, never), false)
  assert.deepEqual(s, before)
  for (const phase of ['round', 'summary', 'choice', 'podium', 'end']) {
    const other = { ...s, phase }
    assert.equal(invite.available(other, day), false)
    assert.equal(invite.card(other, day), null)
    assert.equal(invite.play(other, day, 1, midnight, never), false)
    assert.deepEqual(other, { ...before, phase })
  }
})

test('Korean midnight reopens exactly one hole, even after a break and a season change', () => {
  const s = game.create({ name: '서하', age: 54 })
  assert.ok(invite.play(s, day - 1, 1, midnight - 1, () => 0.95))
  const promised = invite.card(s, day - 1).next
  const next = journey.nextYear({ ...reload(s), phase: 'end' })
  const before = structuredClone(next)
  assert.equal(invite.play(next, day - 1, 0, midnight - 1), false)
  assert.equal(invite.play(next, day - 1, 0, midnight), false)
  assert.equal(invite.play(next, day - 2, 0, date(-2)), false)
  assert.ok(invite.available(next, day))
  assert.deepEqual(invite.card(next, day).current, promised)
  assert.deepEqual(invite.card(next, day + 8).current, promised)
  assert.deepEqual(next, before)
  assert.ok(invite.play(next, day + 8, 0, date(8), () => 0))
  assert.equal(next.journey.invite.holes.length, 2)
  assert.equal(s.journey.invite.holes.length, 1)
  assert.equal(invite.card(game.create(next.player), day + 8).current.number, 1)
})

test('tied flags carry to either side, with no award for a final tie', () => {
  const holes = [
    [0, 0], [1, 1], [-1, 0],
    [0, 0], [-1, -1], [0, 0],
    [1, 0], [0, 0], [0, 0],
  ].map(([score, rival]) => ({ score, rival }))
  assert.deepEqual(invite.tally(holes), {
    mine: 3,
    theirs: 4,
    carry: 2,
    total: 0,
    awards: [0, 0, 3, 0, 0, 0, -4, 0, 0],
  })
})

test('both choices use the displayed probabilities and respond to training and condition', () => {
  const s = game.create()
  const { current, odds } = invite.card(s, day)
  const trained = structuredClone(s)
  trained.stats[current.id] += 20
  const tired = { ...s, energy: 5, life: { focus: 20, fatigue: 70 } }
  for (const pick of [0, 1]) {
    const [birdie, par] = odds[pick]
    assert.ok(invite.card(trained, day).odds[pick][0] > birdie)
    assert.ok(invite.card(tired, day).odds[pick][0] < birdie)
    const counts = [0, 0, 0]
    for (let n = 0; n < 100; n++) {
      const { score } = invite.play(game.create(), day, pick, midnight, () => (n + 0.5) / 100)
      counts[score + 1]++
    }
    assert.deepEqual(counts, [birdie, par, 100 - birdie - par])
  }
  assert.ok(odds[1][0] > odds[0][0] && odds[1][2] > odds[0][2])
})

test('flag wins are separate from the best stroke score and tied flags expire on the ninth', () => {
  const s = game.create()
  // Win the first two, tie five, lose six flags, tie the ninth for an unclaimed flag.
  const scores = [-1, -1, 0, -1, 0, 0, 1, 0, 0]
  for (const [i, target] of scores.entries()) {
    const [birdie, par] = invite.card(s, day + i).odds[0]
    const roll = target < 0 ? 0 : target > 0 ? 0.999 : (birdie + par / 2) / 100
    const entry = invite.play(s, day + i, 0, date(i), () => roll)
    assert.equal(entry.score, target)
  }
  const { mine, theirs, carry } = invite.card(s, day + 8).tally
  assert.deepEqual([mine, theirs, carry], [2, 6, 1])
  assert.equal(s.journey.invite.wins, 0)
  assert.equal(s.journey.invite.best, -2)
  assert.equal(invite.card(s, day + 9).tally.carry, 0)
})

test('a finished nine stays visible until midnight, then the next visit starts the promised card', () => {
  let s = game.create()
  let promised, previous
  // All bogeys, all birdies, all bogeys. Keep the best even after it leaves the two saved cards.
  for (let n = 0; n < 27; n++) {
    const round = Math.floor(n / 9)
    const index = n % 9
    const before = structuredClone(s)
    const card = invite.card(s, day + n)
    assert.deepEqual(s, before)
    if (promised) assert.deepEqual(card.current, promised)
    assert.equal(card.current.number, index + 1)
    assert.equal(card.round, round)
    assert.equal(card.holes.length, index)
    assert.deepEqual(card.previous, previous)
    if (!index) assert.equal(card.tally.carry, 0)
    assert.ok(invite.play(s, day + n, 0, date(n), () => (round === 1 ? 0 : 0.999)))
    s = reload(s)
    const logged = invite.card(s, day + n)
    assert.equal(logged.ready, false)
    assert.deepEqual(logged.current, card.current)
    assert.equal(logged.holes.length, index + 1)
    promised = logged.next
    const snapshot = structuredClone(s)
    assert.equal(invite.play(s, day + n, 1, date(n) + 5), false)
    assert.deepEqual(s, snapshot)
    if (index === 8) {
      const { completed, wins, best } = s.journey.invite
      assert.equal(completed, round + 1)
      assert.equal(wins, round === 0 ? 0 : 1)
      assert.equal(best, round === 0 ? 9 : -9)
      previous = structuredClone(logged.holes)
    }
  }
  assert.equal(s.journey.invite.holes.length + s.journey.invite.previous.length, 18)
})
