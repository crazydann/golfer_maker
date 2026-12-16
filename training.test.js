'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const game = require('./engine.js')
const journey = require('./assets/journey.js')
const invite = require('./assets/invite.js')
const training = require('./assets/training.js')

const midnight = Date.parse('2026-12-16T00:00:00+09:00')
const date = (n) => midnight + n * 86400000
const day = game.life.koreaDay(midnight)
const minute = 60000
const durations = [1, 15, 60, 240, 480].map((minutes) => minutes * minute)

// Build a save using the same starts, elapsed time and claims as a player.
function learn(s, levels) {
  let now = midnight
  for (const [i, target] of levels.entries()) {
    for (let level = 0; level < target; level++) {
      const discount = level ? training.rhythm(s, training.day(now)).discount : 0
      const duration = (durations[level] * (100 - discount)) / 100
      assert.equal(training.read(s, now).rows[i].duration, duration)
      assert.ok(training.start(s, i, now))
      now += duration
      assert.deepEqual(training.claim(s, now), { index: i, level: level + 1, restore: false })
    }
  }
  return now
}

test('old saves have the same odds and stay untouched until a valid start', () => {
  const s = game.create()
  const before = structuredClone(s)
  const { rows, jobs, available } = training.read(s, midnight)
  assert.equal(rows.length, 5)
  assert.ok(rows.every((r) => r.level === 0 && r.active === 0 && r.duration === minute))
  assert.deepEqual(jobs, [])
  assert.ok(available)
  assert.deepEqual(game.holeOdds(s, 1, false, 50, day), [28, 62, 10])
  assert.deepEqual(game.holeOdds(s, 1, true, 50, day), [52, 16, 32])
  assert.equal(training.maintain(s, 'walk', midnight), -1)
  assert.equal(training.claim(s, midnight), false)
  for (const index of [-1, 5, 0.5, '1', true, null, NaN])
    assert.equal(training.start(s, index, midnight), false)
  for (const now of [-1, NaN, Infinity, null, 0.5])
    assert.equal(training.start(s, 0, now), false)
  assert.deepEqual(s, before)
})

test('one job survives a reload and requires a single explicit claim, even days later', () => {
  const s = game.create()
  journey.choose(s, 'record')
  const before = structuredClone(s)
  assert.ok(training.start(s, 2, midnight))
  const saved = JSON.parse(JSON.stringify(s))
  const end = midnight + minute
  assert.equal(training.read(saved, end - 1).startCount, 4)
  assert.equal(training.claim(saved, end - 1), false)
  assert.equal(training.claim(saved, NaN), false)
  assert.equal(training.start(saved, 2, end - 1), false)
  assert.equal(training.start(saved, 2, end), false)
  const ready = training.read(saved, end)
  assert.ok(ready.available && ready.rows[2].job.ready)
  assert.equal(ready.rows[2].level, 0)
  assert.equal(training.read(saved, date(30)).rows[2].active, 0)
  assert.deepEqual(saved, s)
  assert.deepEqual(training.claim(saved, date(30)), { index: 2, level: 1, restore: false })
  assert.equal(training.claim(saved, date(30)), false)
  assert.equal(training.read(saved, date(30)).rows[2].active, 1)
  const { training: log, ...rest } = saved.journey
  assert.ok(log)
  assert.deepEqual({ ...saved, journey: rest }, before)
  assert.ok(training.start(saved, 2, date(30)))
  assert.equal(training.read(saved, date(30)).jobs[0].end, date(30) + 15 * minute)
})

test('only planning allows training and the same golfer carries the timer into a new season', () => {
  const s = game.create({ name: '정민', age: 54 })
  const now = learn(s, [1])
  assert.ok(training.start(s, 0, now))
  const end = now + durations[1]
  for (const phase of ['summary', 'round', 'choice', 'podium', 'end']) {
    assert.equal(training.start({ ...game.create(), phase }, 0, now), false)
    assert.equal(training.claim({ ...s, phase }, end), false)
  }
  const next = journey.nextYear({ ...s, phase: 'end' })
  assert.equal(training.read(next, end).jobs[0].end, end)
  assert.equal(training.claim(next, end).level, 2)
  assert.equal(training.read(s, end).rows[0].level, 1)
  assert.equal(training.read(game.create(next.player), end).rows[0].level, 0)
})

test('form slips at Korean midnight after one and two weeks, and a short refresher works at cap', () => {
  const s = game.create()
  const now = learn(s, [5, 1])
  const before = structuredClone(s)
  assert.equal(training.day(date(7) - 1), day + 6)
  assert.equal(training.read(s, now).rows[0].duration, 0)
  assert.equal(training.start(s, 0, now), false)
  for (const [time, active, next] of [
    [date(7) - 1, 5, day + 7],
    [date(7), 4, day + 14],
    [date(14) - 1, 4, day + 14],
    [date(14), 3, null],
    [date(365), 3, null],
  ]) {
    const row = training.read(s, time).rows[0]
    assert.deepEqual([row.level, row.active, row.lost, row.nextDay], [5, active, 5 - active, next])
  }
  assert.equal(training.read(s, date(365)).rows[1].active, 0)
  assert.deepEqual(s, before)
  assert.ok(training.start(s, 0, date(365)))
  assert.equal(training.maintain(s, 'balance', date(365)), -1)
  assert.equal(training.rhythm(s, day + 365).count, 1)
  assert.equal(training.read(s, date(365)).rows[0].active, 3)
  assert.equal(training.claim(s, date(365) + minute - 1), false)
  assert.deepEqual(training.claim(s, date(365) + minute), { index: 0, level: 5, restore: true })
  assert.equal(training.read(s, date(365) + minute).rows[0].active, 5)
})

test('each practice maintains only its related skill and restores its next full upgrade', () => {
  const s = game.create()
  learn(s, [2, 2, 2, 2, 2])
  const activities = [['balance'], ['strength', 3], ['video', 1], ['screen', 0, 2], ['journal']]
  for (const [index, list] of activities.entries()) {
    for (const action of list) {
      const copy = structuredClone(s)
      assert.equal(training.maintain(copy, action, date(14)), index)
      const { rows } = training.read(copy, date(14))
      assert.deepEqual(rows.map((r) => r.active), activities.map((_, i) => i === index ? 2 : 0))
      assert.equal(rows[index].duration, durations[2])
    }
  }
  assert.equal(training.maintain(s, 4, date(14)), -1)
  assert.equal(training.maintain(s, 'walk', date(14)), -1)
})

test('a scheduled exercise refreshes form on confirmation only, never on preview or failure', () => {
  const s = game.create()
  learn(s, [2, 0, 2])
  assert.ok(game.life.set(s, 0, { slots: ['balance', 'video', 'family'] }))
  const active = () => training.read(s, date(14)).rows.map((row) => row.active)
  game.preview(s)
  assert.deepEqual(active(), [0, 0, 0, 0, 0])
  assert.equal(training.rhythm(s, day + 14).count, 0)
  assert.equal(game.life.confirm(s, date(14)).id, 'balance')
  assert.deepEqual(active(), [2, 0, 0, 0, 0])
  assert.equal(game.life.confirm(s, date(14)), false)
  s.money = 0
  assert.equal(game.life.confirm(s, s.checkin.readyAt), false)
  assert.deepEqual(active(), [2, 0, 0, 0, 0])
  s.money = 100
  assert.equal(game.life.confirm(s, s.checkin.readyAt).id, 'video')
  assert.deepEqual(active(), [2, 0, 2, 0, 0])
  assert.equal(training.rhythm(s, day + 14).count, 1)
})

test('the normal schedule alone earns consistency without unlocking any skills', () => {
  const s = game.create()
  for (let d = 0; d < 5; d++) {
    assert.ok(game.life.set(s, d, { slots: ['balance', 'video', 'family'] }))
    for (const hour of [6, 12, 18]) assert.ok(game.life.confirm(s, date(d) + hour * 3600000))
    const bonus = d === 4 ? 2 : d >= 2 ? 1 : 0
    assert.deepEqual(training.rhythm(s, day + d), { count: d + 1, bonus, discount: bonus * 10 })
    assert.ok(training.read(s, date(d)).rows.every((row) => !row.level))
  }
})

test('consistency counts distinct Korean practice days in a rolling week with room for breaks', () => {
  const s = game.create()
  assert.ok(training.start(s, 0, midnight))
  assert.equal(training.rhythm(s, day).count, 0)
  assert.ok(training.claim(s, midnight + minute))
  training.maintain(s, 'journal', date(1) - 1)
  assert.equal(training.rhythm(s, day).count, 1)
  for (const i of [1, 3, 5, 6]) {
    training.maintain(s, 'video', date(i))
    training.maintain(s, 'strength', date(i))
  }
  assert.deepEqual(training.rhythm(s, day + 6), { count: 5, bonus: 2, discount: 20 })
  assert.deepEqual(training.rhythm(s, day + 7), { count: 4, bonus: 1, discount: 10 })
  assert.deepEqual(training.rhythm(s, day + 9), { count: 3, bonus: 1, discount: 10 })
  assert.deepEqual(training.rhythm(s, day + 10), { count: 2, bonus: 0, discount: 0 })
  assert.deepEqual(training.rhythm(s, day + 13), { count: 0, bonus: 0, discount: 0 })
  for (const id of [0, 1, 2]) {
    assert.equal(training.bonus(s, id, false, day + 6).birdie, 2)
    assert.equal(training.bonus(s, id, true, day + 6).birdie, 3)
    assert.equal(training.bonus(s, id, true, day + 7).birdie, 1)
  }
  const fresh = invite.card(game.create(), day + 6)
  assert.equal(invite.card(s, day + 6).odds[0][0], fresh.odds[0][0] + 2)
})

test('discounts lock at start and never shorten the first lesson or a refresher', () => {
  const s = game.create()
  learn(s, [1, 1])
  training.maintain(s, 'journal', date(2))
  training.maintain(s, 'journal', date(3))
  assert.equal(training.read(s, date(3)).rows[1].duration, 13.5 * minute)
  training.maintain(s, 'journal', date(4))
  training.maintain(s, 'journal', date(5))
  assert.equal(training.read(s, date(5)).rows[3].duration, minute)
  assert.equal(training.read(s, date(5)).rows[1].duration, 12 * minute)
  const start = date(7) - minute
  assert.ok(training.start(s, 1, start))
  const end = start + 12 * minute
  assert.equal(training.read(s, date(7)).jobs[0].end, end)
  assert.equal(training.claim(s, end - 1), false)
  assert.equal(training.claim(s, end).level, 2)
  assert.equal(training.read(s, end).rows[1].duration, 48 * minute)
  assert.ok(training.start(s, 0, date(8)))
  assert.equal(training.read(s, date(8)).jobs[0].end, date(8) + minute)
  assert.equal(training.claim(s, date(8) + minute).restore, true)
  assert.equal(training.rhythm(s, day + 8).count, 6)
})

test('the right hole, strategy and date determine both tournament and invitation bonuses', () => {
  const s = game.create()
  learn(s, [2, 1, 2, 3, 1])
  const fresh = game.create()
  for (const id of [0, 1, 2]) {
    for (const bold of [false, true]) {
      const extra = id + 1 + (bold ? 2 : 0)
      assert.deepEqual(training.bonus(s, id, bold, day), { birdie: extra, bogey: 1 })
      const [b, p, v] = game.holeOdds(fresh, id, bold, 50, day)
      assert.deepEqual(game.holeOdds(s, id, bold, 50, day), [b + extra, p + 1 - extra, v - 1])
    }
  }
  const { current, odds } = invite.card(s, day)
  for (const [pick, difficulty] of current.difficulty.entries()) {
    assert.deepEqual(odds[pick], game.holeOdds(s, current.id, pick, difficulty, day))
    const roll = (odds[pick][0] - 0.5) / 100
    assert.equal(invite.play(structuredClone(s), day, pick, date(0) + 7200000, () => roll).score, -1)
  }
  assert.deepEqual(invite.card(s, day + 14).odds, invite.card(fresh, day + 14).odds)
})

test('a saved tournament keeps the form from tee time across a Korean midnight', () => {
  const s = game.create()
  learn(s, [0, 0, 1])
  s.week = 4
  s.phase = 'summary'
  game.proceed(s, date(7) - 1)
  const round = JSON.parse(JSON.stringify(s))
  assert.equal(round.roundDay, day + 6)
  const [birdie] = game.odds(round, false)
  assert.equal(game.holeOdds(round, game.holeId(round), false, 50, day + 7)[0], birdie - 1)
  game.play(round, false, () => (birdie - 0.5) / 100)
  assert.deepEqual(round.round, [-1])
  game.play(round, true, () => 0)
  game.play(round, true, () => 0)
  game.proceed(round, date(7))
  assert.equal(round.phase, 'plan')
  assert.equal(round.roundDay, undefined)
})

test('max training with mastery and personality cannot overflow any outcome probability', () => {
  const s = game.create({ personality: 0 })
  const now = learn(s, [5, 5, 5, 5, 5])
  assert.equal(training.read(s, now).available, false)
  assert.ok(training.read(s, date(7)).available)
  for (const personality of [0, 1, 2]) {
    s.player.personality = personality
    for (const value of [0, 50, 85, 100]) {
      s.stats.fill(value)
      s.energy = value
      for (const bold of [false, true]) {
        const odds = game.holeOdds(s, 1, bold, 50, training.day(now))
        assert.ok(odds.every((n) => Number.isInteger(n) && n >= 0))
        assert.equal(odds.reduce((a, b) => a + b), 100)
      }
    }
  }
})

test('daily practice on its own counts once and cannot create levels or restore form', () => {
  const s = game.create()
  assert.equal(training.practice(s, -1), false)
  assert.equal(training.practice({ ...s, phase: 'round' }, midnight), false)
  assert.equal(training.practice(s, midnight), true)
  learn(s, [2])
  for (let i = 1; i < 17; i++) {
    assert.ok(training.practice(s, date(i)))
    assert.equal(training.practice(s, date(i + 1) - 1), false)
  }
  assert.equal(s.journey.training.days.length, 7)
  assert.equal(training.rhythm(s, day + 16).count, 7)
  const { active, level } = training.read(s, date(16)).rows[0]
  assert.equal(active, 0)
  assert.equal(level, 2)
})

test('one timer per skill, with simultaneous and out-of-order results and independent claims', () => {
  const s = game.create()
  const now = learn(s, [1])
  assert.ok(training.start(s, 0, now))
  for (const index of [4, 1, 3, 2]) {
    assert.ok(training.start(s, index, now))
    assert.equal(training.start(s, index, now), false)
  }
  const running = training.read(s, now)
  assert.equal(running.available, false)
  assert.equal(running.startCount, 0)
  assert.equal(running.readyCount, 0)
  const saved = JSON.parse(JSON.stringify(s))
  const end = now + minute
  const ready = training.read(saved, end)
  assert.equal(ready.available, true)
  assert.equal(ready.readyCount, 4)
  assert.deepEqual(ready.jobs.map(j => j.index), [1, 2, 3, 4, 0])
  assert.equal(training.start(saved, 1, end), false)
  for (const n of [0, 100, NaN, null, '2', undefined]) assert.equal(training.claim(saved, end, n), false)
  assert.deepEqual(saved, s)
  assert.deepEqual(training.claim(saved, end, 3), { index: 3, level: 1, restore: false })
  assert.equal(training.claim(saved, end, 3), false)
  const after = training.read(saved, end)
  assert.equal(after.readyCount, 3)
  assert.equal(after.startCount, 1)
  assert.equal(after.rows[0].job.end, now + 15 * minute)
  assert.ok(training.start(saved, 3, end))
  assert.equal(training.read(saved, end).rows[3].job.end, now + 16 * minute)
  assert.ok(training.claim(saved, now + 15 * minute, 0))
  assert.deepEqual(training.rhythm(saved, day), { count: 1, bonus: 0, discount: 0 })
})

test('a clock set back cannot start a session that ends earlier or fill earlier practice days', () => {
  const s = game.create()
  const now = learn(s, [4])
  const hour = 3600000
  // Set the phone eight hours back, then forward again: no early result.
  const back = now - 8 * hour
  const before = structuredClone(s)
  const late = training.read(s, back)
  assert.equal(late.behind, true)
  // It starts again by itself ten minutes before the latest record.
  assert.equal(late.resume, now - 10 * minute)
  assert.equal(training.read(s, late.resume - 1).behind, true)
  assert.equal(training.read(s, late.resume).behind, false)
  assert.equal(training.read(s, now).resume, 0)
  assert.equal(late.startCount, 0)
  assert.equal(late.rows[0].canStart, false)
  assert.equal(training.start(s, 0, back), false)
  assert.equal(training.practice(s, back), false)
  assert.equal(training.maintain(s, 'balance', back), -1)
  assert.deepEqual(s, before)
  assert.ok(training.start(s, 0, now))
  assert.equal(training.read(s, now).jobs[0].end, now + durations[4])
  assert.equal(training.claim(s, now + durations[4] - 1), false)
  // A small network time correction still starts from the latest time.
  const copy = structuredClone(before)
  const drift = now - 5 * minute
  assert.equal(training.read(copy, drift).behind, false)
  assert.ok(training.start(copy, 1, drift))
  assert.equal(training.read(copy, drift).jobs[0].end, now + durations[0])
  // Earlier days of the rolling week cannot be filled in afterwards.
  const week = game.create()
  assert.ok(training.practice(week, date(6)))
  for (let i = 0; i < 6; i++) assert.equal(training.practice(week, date(i)), false)
  assert.equal(training.rhythm(week, day + 6).count, 1)
})

test('a confirmed check-in also marks the latest time, and finished sessions can still be claimed', () => {
  const s = game.create()
  assert.ok(game.life.set(s, 0, { slots: ['balance', 'video', 'family'] }))
  assert.ok(game.life.confirm(s, date(0) + 6 * 3600000))
  const confirmed = s.checkin.confirmedAt
  assert.equal(training.read(s, confirmed - 11 * minute).behind, true)
  assert.equal(training.start(s, 0, confirmed - 11 * minute), false)
  assert.equal(training.read(s, confirmed - 9 * minute).behind, false)
  assert.ok(training.start(s, 0, confirmed))
  assert.ok(training.start(s, 1, confirmed + minute))
  // A forward jump is not detectable here. It is remembered as the latest time.
  const ahead = confirmed + 3600000
  assert.deepEqual(training.claim(s, ahead, 0), { index: 0, level: 1, restore: false })
  assert.equal(s.journey.training.seen, ahead)
  // Back at the real time, a new session waits but a finished one is claimable.
  const real = confirmed + 5 * minute
  const back = training.read(s, real)
  assert.deepEqual([back.behind, back.startCount, back.readyCount, back.available], [true, 0, 1, true])
  assert.equal(training.start(s, 2, real), false)
  assert.deepEqual(training.claim(s, real, 1), { index: 1, level: 1, restore: false })
  assert.equal(s.journey.training.seen, ahead)
  assert.equal(training.read(s, real).available, false)
  assert.ok(training.start(s, 2, ahead))
  assert.equal(training.read(s, ahead).jobs[0].end, ahead + durations[0])
})

test('saves without a recorded time behave as before and accept their first session', () => {
  const s = game.create()
  delete s.checkin
  assert.equal(training.read(s, 0).behind, false)
  assert.ok(training.start(s, 0, 0))
  assert.equal(s.journey.training.seen, 0)
  const legacy = JSON.parse(JSON.stringify(s))
  delete legacy.journey.training.seen
  assert.equal(training.read(legacy, 0).behind, false)
  assert.ok(training.claim(legacy, minute))
  assert.equal(legacy.journey.training.seen, minute)
})

test('a v21 timer is preserved on a new start, maintenance and a season change', () => {
  const s = game.create({ name: '진' })
  learn(s, [2, 1])
  const now = date(8)
  const legacy = { index: 0, start: now, end: now + minute, restore: true }
  delete s.journey.training.jobs
  s.journey.training.job = { ...legacy }
  const before = structuredClone(s)
  assert.equal(training.read(s, now).rows[0].job.end, legacy.end)
  assert.equal(training.start(s, 0, now), false)
  assert.deepEqual(s, before)
  const claimed = structuredClone(s)
  assert.equal(training.claim(claimed, legacy.end, 0).restore, true)
  assert.equal(training.read(claimed, legacy.end).jobs.length, 0)
  assert.ok(training.start(s, 3, now + 5000))
  assert.equal(s.journey.training.job, undefined)
  assert.deepEqual(s.journey.training.jobs[0], legacy)
  assert.equal(training.maintain(s, 'balance', now), -1)
  assert.equal(training.maintain(s, 'strength', now), 1)
  const next = journey.nextYear({ ...s, phase: 'end' })
  assert.equal(training.claim(next, legacy.end, 3), false)
  assert.deepEqual(training.claim(next, legacy.end, 0), { index: 0, level: 2, restore: true })
  assert.deepEqual(training.read(next, legacy.end).jobs.map(j => j.index), [3])
  assert.equal(training.read(s, legacy.end).jobs.length, 2)
})
