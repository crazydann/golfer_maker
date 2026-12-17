const test = require('node:test')
const assert = require('node:assert/strict')
const golf = require('./engine.js')
const kit = require('./assets/jobs/gear.js')
const life = golf.life
const start = Date.parse('2026-12-17T07:00:00+09:00')

test('every workout preview includes sleep and prior slots exactly once and never grants rewards', () => {
  for (const k of [0, 1, 2]) {
    for (const i of [0, 1, 2, 3, 4]) {
      const player = golf.create({ age: 63 })
      player.energy = 44
      player.owned = [0, 2, 4]
      life.set(player, 0, { training: k, sleep: 8, slots: ['watch', 'video', 'family'] })
      player.life.focus = 90
      player.life.fatigue = 38
      player.life.hardDays = 1
      player.stats[3] = 99
      const before = structuredClone(player)
      const plan = life.nextWorkout(player, i)
      assert.deepEqual(player, before)
      assert.equal(plan.k, k)
      player.plan[0] = i
      for (let step = 0; step <= k; step++) {
        const receipt = life.confirm(player, player.checkin?.readyAt ?? start)
        assert.ok(receipt)
        if (step === 0 && k === 0) assert.equal(plan.before.energy, 53)
        const current = life.nextWorkout(player, i)
        if (step < k) {
          assert.deepEqual(current.before, plan.before)
          assert.deepEqual(current.after.stats, plan.after.stats)
        } else {
          assert.equal(current.d, 1, 'never replace a confirmed workout')
          assert.deepEqual(player.stats, plan.after.stats)
          assert.deepEqual(player.life, plan.after.life)
          assert.equal(player.energy, plan.after.energy)
          assert.equal(player.money, plan.after.money)
        }
      }
    }
  }
})

test('blocked workouts can be replaced with rest after repairing earlier slots', () => {
  const s = golf.create()
  s.plan.fill(null)
  s.energy = 0
  const low = life.nextWorkout(s, 0)
  assert.equal(low.before.energy, 5)
  assert.deepEqual(low.after, { tired: 0, slot: 2 })
  assert.equal(life.nextWorkout(s, 4).after.energy, 40)
  s.owned.push(4)
  assert.equal(life.nextWorkout(s, 4).after.energy, 50)
  s.energy = 100
  assert.equal(life.nextWorkout(s, 4).after.energy, 100)
  s.money = 0
  life.set(s, 0, { slots: ['meal', 'video', 'family'] })
  const blocked = life.nextWorkout(s, 4)
  assert.equal(blocked.before, undefined)
  assert.deepEqual(blocked.after, { short: 0, slot: 1 })
  assert.equal(life.nextWorkout(s, -1), null)
  assert.equal(life.nextWorkout(s, '0'), null)
})

test('a player without further editable workouts can still see remaining life activities', () => {
  const s = golf.create()
  for (let i = 0; i < 15; i++) assert.ok(life.confirm(s, s.checkin?.readyAt ?? start))
  assert.equal(life.nextWorkout(s, 0), null)
  assert.equal(life.today(s), 5)
  assert.equal(s.phase, 'plan')
  assert.ok(golf.preview(s).stats)
})

test('the stats page and fitting room only count equipped pro shop gear', () => {
  const points = kit.bonus([
    { active: false, lv: 9 }, { active: true, lv: 1 },
    { active: true, lv: 2 }, { active: true, lv: 0 }, { active: true, lv: 3 },
  ])
  assert.deepEqual(points, [0, 6, 0, 0, 3, 0])
  assert.equal(kit.effect(1, points[1]), '−3.6%')
  assert.equal(kit.value(0, 1, points), 190)
  assert.equal(kit.value(0, 2, points), 193)
  assert.equal(kit.value(1, 1, points), 7.5 * (1 - 3 * 0.002))
  assert.equal(kit.value(2, 1, points), 46 * (1 - 3 * 0.002))
})

const playerStats = require('./assets/player-stats.js')
const journey = require('./assets/journey.js')
const day = 86400000

test('seven-day stats use Korean day openings, overwrite same-day receipts and carry over skipped days', () => {
  const initial = Date.parse('2026-12-17T23:59:59+09:00')
  const midnight = initial + 1000
  let s = golf.create({ age: 45 })
  playerStats.begin(s, initial)
  const before = structuredClone(s.statHistory)
  s.stats[0]++
  const staged = playerStats.checkpoint(s, null, initial)
  assert.deepEqual(s.statHistory, before, 'a failed write keeps the original snapshots')
  s = staged
  s.stats[1] += 2
  s = playerStats.checkpoint(s, null, initial)
  assert.equal(s.statHistory.changes.length, 1)
  assert.deepEqual(playerStats.trend(s, midnight), { elapsed: 1 })
  s.stats[0] += 3
  s = playerStats.checkpoint(s, null, midnight)
  assert.equal(s.statHistory.changes.length, 2)
  assert.deepEqual(playerStats.trend(s, midnight + 6 * day - 1), { elapsed: 6 })
  assert.deepEqual(playerStats.trend(s, midnight + 6 * day).delta, [4, 2, 0, 0])
  assert.deepEqual(playerStats.trend(s, midnight + 7 * day).delta, [3, 0, 0, 0])
  assert.deepEqual(playerStats.trend(s, midnight + 8 * day).delta, [0, 0, 0, 0])
  assert.equal(playerStats.checkpoint(s, null, midnight + 8 * day), s)
  s.phase = 'end'
  const renewed = journey.nextYear(s)
  assert.deepEqual(renewed.statHistory, s.statHistory)
  assert.notEqual(renewed.statHistory, s.statHistory)
})

test('legacy upgrades establish only known history and bound same-golfer storage across clock changes', () => {
  let s = golf.create()
  assert.equal(playerStats.trend(s, start), null)
  const legacy = JSON.stringify({ game: s })
  s.stats[0] += 2
  s = playerStats.checkpoint(s, legacy, start)
  assert.deepEqual(playerStats.trend(s, start), { elapsed: 0 })
  assert.deepEqual(playerStats.trend(s, start + 7 * day).delta, [2, 0, 0, 0])
  for (let d = 1; d < 26; d++) {
    s.stats[3]++
    s = playerStats.checkpoint(s, null, start + d * day)
    assert.ok(s.statHistory.changes.length <= 8)
  }
  assert.deepEqual(playerStats.trend(s, start + 25 * day).delta, [0, 0, 0, 8])
  assert.deepEqual(playerStats.trend(s, start + 26 * day).delta, [0, 0, 0, 7])
  assert.equal(playerStats.trend(s, start), null, 'hide a comparison to a future snapshot')
  s.stats[0]++
  s = playerStats.checkpoint(s, null, start)
  assert.deepEqual(playerStats.trend(s, start), { elapsed: 0 })
  assert.deepEqual(playerStats.trend(s, start + 7 * day).delta, [1, 0, 0, 0])
})

test('bad optional history never prevents saving and cannot supply made-up deltas', () => {
  const opening = [45, 50, 42, 38]
  for (const statHistory of [null, 'x', {}, { since: 1, opening }, { since: 1, opening, changes: [null] },
    { since: 1, opening, changes: [{ day: 1, stats: ['x'] }] }]) {
    const s = { ...golf.create(), statHistory }
    assert.equal(playerStats.trend(s, start), null)
    const staged = playerStats.checkpoint(s, '{bad', start)
    assert.deepEqual(playerStats.trend(staged, start), { elapsed: 0 })
    assert.deepEqual(staged.statHistory.opening, s.stats)
  }
})
