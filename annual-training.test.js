'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const game = require('./engine.js')
const training = require('./assets/training.js')
const journey = require('./assets/journey.js')
const cloud = require('./assets/cloud-season.js')
const friendly = require('./assets/friendly.js')
const daily = require('./assets/daily-actions.js')

const hour = 3600000
const midnight = n => Date.parse('2026-12-16T00:00:00+09:00') + (n - 1) * 24 * hour
const morning = n => midnight(n) + 8 * hour
const date = n => training.day(midnight(n))

// One morning visit. Rotate activities so all five skills stay in form.
// Confirm pending sessions first, as a returning player would do on the home screen.
function playYear(weekly) {
  const s = game.create({ name: '하늘' })
  const starts = []
  let visits = 0
  for (let d = 1; d <= 365; d++) {
    if (weekly === 4 && [1, 3, 5].includes((d - 1) % 7)) continue
    const now = morning(d)
    for (const job of training.read(s, now).jobs) {
      assert.ok(job.ready && !job.restore)
      assert.ok(training.claim(s, now, job.index))
    }
    assert.ok(training.practice(s, now, ['near', 'lesson', 'putt'][visits++ % 3]))
    if (training.read(s, now).styleReady) assert.ok(training.selectStyle(s, 0, now))
    const { rows, year } = training.read(s, now)
    assert.deepEqual(year, { elapsed: d, practice: visits, field: visits })
    for (const [index, row] of rows.entries()) {
      if (!row.canStart) continue
      assert.ok(training.start(s, index, now))
      if (index === 2) starts[row.level + 1] = d
    }
  }
  return { s, starts }
}

for (const weekly of [4, 7]) {
  test(`${weekly} visits a week reach the final training on day 365 and require an explicit claim`, () => {
    const { s, starts } = playYear(weekly)
    const anchors = [6, 10, 15, 20, 25, 30, 35, 40, 45, 50]
    assert.deepEqual(anchors.map(level => starts[level]), weekly === 4
      ? [10, 17, 35, 66, 101, 140, 185, 241, 301, 365]
      : [6, 14, 35, 65, 100, 140, 185, 240, 300, 365])
    const { rows, year, style } = training.read(s, morning(365))
    assert.equal(year.practice, weekly === 4 ? 209 : 365)
    assert.equal(style.rank, 4)
    assert.equal(s.journey.training.days.length, weekly)
    for (const row of rows) {
      assert.equal(row.level, 49)
      const discount = (weekly === 4 ? 10 : 20) + (row.focused ? 10 : 0)
      assert.equal(row.job.end - row.job.start, 24 * hour * (100 - discount) / 100)
    }
    assert.equal(training.claim(s, rows[2].job.end - 1, 2), false)
    const next = morning(weekly === 4 ? 367 : 366)
    const before = structuredClone(s)
    const waiting = training.read(s, next)
    assert.equal(waiting.readyCount, 5)
    assert.ok(waiting.rows.every(row => row.level === 49 && !row.canStart))
    assert.deepEqual(s, before)
    for (const { index } of waiting.jobs) {
      assert.deepEqual(training.claim(s, next, index), { index, level: 50, restore: false })
      assert.equal(training.claim(s, next, index), false)
      assert.equal(training.start(s, index, next), false)
    }
    const mastered = training.read(s, next)
    assert.equal(mastered.available, false)
    assert.equal(mastered.style.rank, weekly === 4 ? 4 : 5)
    assert.ok(mastered.rows.every(row => row.power === 9 && !row.goal))
  })
}

test('365 elapsed dates, 200 practice dates and 64 field dates are independent gates', () => {
  const s = game.create()
  for (let n = 1; n <= 199; n++) {
    const day = 1 + Math.round(362 * (n - 1) / 198)
    assert.ok(training.practice(s, morning(day), n <= 63 ? 'near' : undefined))
  }
  s.journey.training.skills[2] = { level: 49, day: date(363) }
  const early = structuredClone(s)
  const needsPractice = structuredClone(s)
  const unlock = midnight(365)
  assert.ok(training.practice(early, unlock - 1, 'near'))
  assert.deepEqual(training.read(early, unlock - 1).year, { elapsed: 364, practice: 200, field: 64 })
  assert.equal(training.start(early, 2, unlock - 1), false)
  assert.ok(training.start(early, 2, unlock))

  assert.ok(training.practice(needsPractice, morning(363), 'near'))
  assert.deepEqual(training.read(needsPractice, unlock).year, { elapsed: 365, practice: 199, field: 64 })
  assert.equal(training.start(needsPractice, 2, unlock), false)
  assert.ok(training.practice(needsPractice, unlock))
  assert.ok(training.start(needsPractice, 2, unlock))

  assert.ok(training.practice(s, unlock))
  assert.deepEqual(training.read(s, unlock).year, { elapsed: 365, practice: 200, field: 63 })
  assert.equal(training.start(s, 2, unlock), false)
  assert.ok(training.practice(s, unlock, 'putt'))
  assert.ok(training.start(s, 2, unlock))
})

test('field activities can follow a schedule slot without farming dates or backdating style selection', () => {
  const s = game.create()
  const now = midnight(2) + 60000
  assert.ok(game.life.set(s, 0, { slots: ['balance', 'video', 'family'] }))
  assert.ok(game.life.confirm(s, now))
  s.journey.training.skills[2] = { level: 5, day: date(2) }
  for (const source of ['near', 'putt', 'shot', 'lesson', 'hole']) {
    assert.ok(training.practice(s, now, source))
    assert.equal(training.practice(s, now, source), false)
  }
  const { year, options, styleReady } = training.read(s, now)
  assert.deepEqual(year, { elapsed: 1, practice: 1, field: 1 })
  assert.ok(options.every(t => t.count === 1))
  assert.ok(styleReady)
  const before = structuredClone(s)
  for (const invalid of [NaN, now - hour, midnight(2) - 1]) {
    assert.equal(training.practice(s, invalid, 'near'), false)
    assert.equal(training.selectStyle(s, 0, invalid), false)
  }
  assert.equal(training.practice(s, morning(3), 'unknown'), false)
  assert.deepEqual(s, before)
  assert.ok(training.selectStyle(s, 0, now))
  assert.equal(training.selectStyle(s, 1, morning(2)), false)
  assert.ok(training.selectStyle(s, 1, midnight(3)))
})

test('a new style lights up its own path while every promotion is still locked', () => {
  const s = game.create()
  const now = morning(1)
  assert.ok(training.practice(s, now, 'near'))
  for (let i = 0; i < 5; i++) s.journey.training.skills[i] = { level: 5, day: date(1) }
  const pending = daily.read(s, now)
  assert.ok(pending.routes.training && pending.routes.growth && !pending.routes.trainStart)
  assert.ok(daily.active(s, pending, { do: 'trainStyles' }))
  assert.ok(daily.active(s, pending, { do: 'trainStylePick', n: '0' }))
  assert.equal(daily.active(s, pending, { do: 'trainStylePick', n: '1' }), false)
  assert.equal(daily.active(s, pending, { do: 'skillPick', n: '0' }), false)
  assert.ok(training.selectStyle(s, 0, now))
  assert.equal(daily.read(s, now).routes.training, false)
  assert.ok(training.practice(s, morning(2), 'near'))
  assert.equal(daily.read(s, morning(2)).routes.training, false)
  assert.ok(daily.read(s, midnight(3)).routes.trainStart)
})

test('legacy dates, style and a discounted promotion survive cloud restore and season rollover', () => {
  const s = game.create({ name: '하늘' })
  const now = morning(3)
  s.journey = { training: { skills: { 2: { level: 5, day: date(3) } }, days: [date(1), date(3)] } }
  const before = structuredClone(s)
  assert.deepEqual(training.read(s, now).year, { elapsed: 3, practice: 2, field: 0 })
  assert.equal(training.start(s, 2, now), false)
  assert.deepEqual(s, before)
  assert.ok(training.practice(s, now, 'near'))
  assert.ok(training.selectStyle(s, 0, now))
  assert.ok(training.start(s, 2, now))
  const end = now + 9 * hour * 0.9
  const data = cloud.pack(JSON.stringify({ game: s }), [], 'player')
  const restored = cloud.parse(data, 'player').game
  const next = journey.nextYear({ ...restored, phase: 'end' })
  assert.deepEqual(next.journey.training, s.journey.training)
  assert.equal(training.read(next, now).rows[2].job.end, end)
  assert.equal(training.claim(next, end, 2).level, 6)
  assert.ok(training.practice(next, morning(11), 'near'))
  assert.deepEqual(training.read(next, morning(11)).year, { elapsed: 11, practice: 3, field: 2 })
  assert.deepEqual(next.journey.training.days, [date(11)])
  assert.equal(training.read(s, end).rows[2].level, 5)
})

test('elite bonuses stack within match caps and lost form can recover at level 50', () => {
  const s = game.create()
  for (let n = 1; n <= 100; n++) assert.ok(training.practice(s, morning(n), 'near'))
  for (let i = 0; i < 5; i++) s.journey.training.skills[i] = { level: 50, day: date(100) }
  assert.ok(training.selectStyle(s, 0, morning(100)))
  assert.deepEqual(training.bonus(s, 1, true, date(100)), { birdie: 25, bogey: 9 })
  assert.deepEqual(training.bonus(s, 1, false, date(100)), { birdie: 16, bogey: 9 })
  assert.deepEqual(training.bonus(s, 0, true, date(100)), { birdie: 20, bogey: 9 })
  s.stats.fill(100)
  s.energy = 100
  assert.deepEqual(game.holeOdds(s, 1, true, 50, date(100)), [97, 3, 0])
  const seat = friendly.start(s, 42, 1, morning(100))
  for (const i of [0, 1, 2]) assert.deepEqual(friendly.odds(seat, i), seat.chances[i])

  const later = morning(114)
  const row = training.read(s, later).rows[2]
  assert.deepEqual([row.level, row.active, row.power, row.duration], [50, 48, 7, 60000])
  assert.ok(training.start(s, 2, later))
  assert.ok(training.practice(s, later, 'near'))
  const current = training.read(s, later).rows
  assert.deepEqual(current.map(r => r.lost), [0, 2, 2, 2, 2])
  assert.deepEqual(training.claim(s, later + 60000, 2), { index: 2, level: 50, restore: true })
  assert.equal(training.read(s, later + 60000).rows[2].power, 9)
  assert.equal(training.start(s, 2, later + 60000), false)
})
