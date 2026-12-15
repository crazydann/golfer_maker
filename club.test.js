const test = require('node:test')
const assert = require('node:assert/strict')
const g = require('./engine.js')
const C = require('./assets/club.js')
const J = require('./assets/journey.js')
const lessons = require('./assets/range-lessons.js')

const midnight = Date.UTC(2026, 11, 14, 15) // Dec 15, 00:00 KST
const day = g.life.koreaDay(midnight)
const reload = (s) => JSON.parse(JSON.stringify(s))

function shot(s, meters, now = midnight) {
  const t = C.target(s, now)
  const receipt = C.hit(s, t.day, t.center + (meters * t.width) / 6, now)
  assert.ok(receipt)
  assert.equal(receipt.error, meters)
  return receipt
}

test('the Korean daily target is stable, widens with accuracy and maps both edges to three meters', () => {
  const s = g.create()
  const t = C.target(s, midnight)
  assert.equal(t.day, day)
  assert.equal(C.target(s, midnight - 1).day, day - 1)
  assert.deepEqual(C.target(s, midnight + 86_399_999), t)
  assert.ok(t.distance > 0 && t.hole != null)
  assert.ok(t.width > 0 && t.center - t.width / 2 >= 0 && t.center + t.width / 2 <= 1)
  assert.deepEqual(s, g.create())
  for (const meters of [-3, 0, 3]) shot(reload(s), meters)
  for (const position of [0, 0.21719, 0.87913, 1]) {
    const { error } = C.hit(reload(s), day, position, midnight)
    assert.ok(Math.abs(error) <= 30)
    assert.equal(error, Number(error.toFixed(1)))
  }
  s.stats[1] = 100
  assert.ok(C.target(s, midnight).width > t.width)
})

test('fine aim moves 10 cm at a time at every daily and travel tee, including the team goals', () => {
  const s = g.create()
  s.weeks = [{}] // unlock all three travel courses
  for (const accuracy of [0, 37, 100]) {
    s.stats[1] = accuracy
    const tees = [
      ...Array.from({ length: 7 }, (_, i) => C.target(s, midnight + i * 86_400_000)),
      ...J.courses.flatMap((_, i) => [J.tee(s, i, false), J.tee(s, i, true)]),
    ]
    for (const tee of tees) {
      assert.equal(C.aimAt(tee, -100), 0)
      assert.equal(C.aimAt(tee, 100), 1000)
      const min = Math.round(C.errorAt(tee, 0) * 10)
      const max = Math.round(C.errorAt(tee, 1) * 10)
      for (let n = min; n <= max; n++) {
        const value = C.aimAt(tee, n / 10)
        assert.ok(Number.isInteger(value))
        assert.equal(C.errorAt(tee, value / 1000), n / 10)
      }
    }
  }
})

test('a retry restores signed distance, distinguishes the daily best and suggests only unearned rewards', () => {
  let s = g.create()
  shot(s, 0, midnight - 1)
  shot(s, -8.2)
  assert.deepEqual(C.nextReward(s.near.best), { goal: 8, prize: 20 })
  s = reload(s)
  assert.equal(s.near.last, -8.2)
  assert.equal(s.near.record, 0)
  for (const goal of [8, 3, 1, 0.1]) {
    const next = C.nextReward(s.near.best)
    assert.equal(next.goal, goal)
    assert.equal(shot(s, goal).prize, next.prize)
  }
  shot(s, -3)
  assert.equal(s.near.last, -3)
  assert.equal(s.near.best, 0.1)
  assert.equal(C.nextReward(s.near.best), null)
  delete s.near.last // saves made before manual retries
  assert.equal(shot(s, 1).prize, 0)
  assert.equal(s.near.last, 1)
})

test('each distance threshold pays only the improvement, without advancing a scheduled activity', () => {
  const s = g.create()
  s.stats[1] = 20
  assert.ok(g.life.confirm(s, midnight))
  const before = reload(s)
  const direction = C.target(s, midnight).center < 0.5 ? 1 : -1
  for (const [meters, tier] of [
    [8.1, 20],
    [8, 40],
    [3.1, 40],
    [3, 60],
    [1.1, 60],
    [1, 80],
    [0.2, 80],
    [0.1, 100],
  ]) {
    const paid = s.money - before.money
    const result = shot(s, meters * direction)
    assert.equal(result.prize, tier - paid)
    assert.equal(result.best, meters)
    assert.equal(s.money, before.money + tier)
  }
  assert.equal(shot(s, 0).prize, 0)
  assert.equal(shot(s, -3).best, 0)
  assert.deepEqual(s, { ...before, money: before.money + 100, near: s.near })
})

test('a new KST day resets the daily prize, preserves a zero-distance record and blocks rollback', () => {
  let s = g.create()
  assert.equal(shot(s, 0, midnight - 1).prize, 100)
  s = reload(s)
  assert.equal(shot(s, 0, midnight - 1).prize, 0)
  assert.equal(shot(s, -3).prize, 60)
  assert.equal(s.near.day, day)
  assert.equal(s.near.best, 3)
  assert.equal(s.near.record, 0)
  const before = reload(s)
  assert.equal(C.hit(s, day - 1, 0.5, midnight - 1), false)
  assert.deepEqual(s, before)
})

test('malformed positions, stale targets and non-planning phases cannot start a challenge', () => {
  const s = g.create()
  const before = reload(s)
  for (const pos of [-0.01, 1.01, NaN, Infinity, '0.5', null]) {
    assert.equal(C.hit(s, day, pos, midnight), false)
  }
  for (const other of [day - 1, day + 1]) assert.equal(C.hit(s, other, 0.5, midnight), false)
  assert.deepEqual(s, before)
  for (const phase of ['summary', 'choice', 'round', 'podium', 'end']) {
    const locked = { ...s, phase }
    assert.equal(C.hit(locked, day, 0.5, midnight), false)
    assert.deepEqual(locked, { ...before, phase })
  }
})

test('markers unlock from existing results, live birdies, holed practice and personal records', () => {
  const s = g.create()
  assert.deepEqual(C.owned(s), [])
  assert.equal(C.worn(s), null)
  for (const id of [-1, 0, 1, 2, 3, 4, 5, 6, 0.5]) assert.equal(C.equip(s, id), false)
  shot(s, 4)
  assert.deepEqual(C.owned(s), [0])
  assert.equal(C.equip(s, 0), true)
  assert.equal(C.worn(reload(s)), 0)
  assert.equal(C.equip(s, 1), false)
  assert.equal(C.worn(s), 0)
  shot(s, -3)
  assert.deepEqual(C.owned(s), [0, 1])
  g.awardPractice(s, false)
  assert.ok(!C.owned(s).includes(3))
  s.week = 2
  g.awardPractice(s, true)
  assert.ok(C.owned(s).includes(3))

  const old = g.create()
  old.results.push({ rank: 3, holes: [0, 1, -1] })
  assert.deepEqual(C.owned(reload(old)), [2])
  old.results.push({ rank: 1, holes: [0, 0, 0] })
  assert.deepEqual(C.owned(reload(old)), [2, 4])
  s.week = 4
  s.phase = 'round'
  g.play(s, false, () => 0)
  assert.ok(C.owned(s).includes(2))
  assert.ok(!C.owned(s).includes(4))
  g.play(s, false, () => 0)
  g.play(s, false, () => 0)
  g.proceed(s)
  assert.equal(C.equip(s, 4), true)
  assert.equal(C.worn(reload(s)), 4)
})

test('the nine-hole marker stays unique through more completions and a new season', () => {
  const s = g.create({ name: '도윤' })
  s.journey = { invite: { completed: 0 } }
  assert.equal(C.equip(s, 6), false)
  s.journey.invite.completed++
  assert.deepEqual(C.owned(s), [6])
  assert.equal(C.equip(s, 6), true)
  s.journey.invite.completed++
  s.phase = 'end'
  const next = J.nextYear(reload(s))
  assert.deepEqual(C.owned(next), [6])
  assert.equal(C.worn(next), 6)
  assert.equal(C.equip(next, C.markers.length), false)
})

test('all six task orders unlock the maple marker and pay a single explicit collection bonus', () => {
  const tasks = {
    n: (s) => shot(s, 0),
    c: (s) => g.life.confirm(s, midnight),
    l: (s) => g.answerLesson(s, day, lessons[day % lessons.length].answer, midnight),
  }
  for (const order of ['ncl', 'nlc', 'cnl', 'cln', 'lnc', 'lcn']) {
    let s = g.create()
    const initial = s.money
    for (const [i, key] of [...order].entries()) {
      assert.ok(tasks[key](s))
      const complete = i === 2
      assert.equal(C.owned(s).includes(5), complete, order)
      if (complete) assert.equal(s.money, initial + 100 + 60)
      assert.equal(C.collect(s), complete ? 100 : 0)
      s = reload(s)
      assert.equal(C.collect(s), 0)
    }
    assert.equal(s.money, initial + 100 + 60 + 100)
    assert.equal(C.equip(s, 5), true)
    assert.equal(C.worn(reload(s)), 5)
  }
})
