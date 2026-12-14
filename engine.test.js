const test = require('node:test')
const assert = require('node:assert/strict')
const Golf = require('./engine.js')

test('weekly preview matches training, and each week resolves only once', () => {
  const s = Golf.create()
  const forecast = Golf.preview(s)
  assert.deepEqual(s, Golf.create())
  assert.deepEqual(forecast, { energy: 70, stats: [48, 53, 45, 41], gains: [3, 3, 3, 3] })
  assert.equal(Golf.train(s), true)
  assert.equal(s.phase, 'summary')
  assert.equal(Golf.train(s), false)
  assert.deepEqual(s.stats, forecast.stats)
  assert.equal(s.energy, forecast.energy)
  Golf.proceed(s)
  assert.equal(s.week, 2)
  assert.equal(s.energy, 85)
  assert.equal(s.weeks.length, 1)
  Golf.train(s)
  Golf.proceed(s)
  assert.equal(s.phase, 'choice')
  const putting = s.stats[2]
  Golf.choose(s, 1)
  Golf.choose(s, 1)
  assert.equal(s.stats[2], putting + 4)
  assert.equal(s.week, 3)
})

test('incomplete plans and workouts before a needed rest do not advance time', () => {
  const s = Golf.create()
  s.plan[0] = null
  assert.deepEqual(Golf.preview(s), { missing: 0 })
  assert.equal(Golf.train(s), false)
  s.energy = 10
  s.plan = [0, 4, 1, 2, 3]
  assert.deepEqual(Golf.preview(s), { tired: 0 })
  assert.equal(Golf.train(s), false)
  assert.equal(s.weeks.length, 0)
  s.plan = [4, 0, 1, 2, 3]
  assert.equal(Golf.preview(s).energy, 0)
  s.energy = 90
  assert.equal(Golf.preview(s).energy, 55)
})

test('recommended plans meet the energy target every week with and without juice', () => {
  for (const owned of [[], [4]]) {
    for (let week = 1; week <= 12; week++) {
      for (let energy = 0; energy <= 100; energy++) {
        const s = { ...Golf.create(), week, energy, owned }
        s.plan = Golf.recommend(s)
        assert.equal(s.plan.length, 5)
        const result = Golf.preview(s)
        assert.ok(
          result.energy >= (week % 4 === 0 ? 80 : 55) && result.energy <= 100,
          `week ${week}, energy ${energy}, owned [${owned}], plan [${s.plan}]`,
        )
      }
    }
  }
})

test('gear is paid for once, improves practice, and respects the stat cap', () => {
  const s = Golf.create()
  assert.ok(Golf.buy(s, 0))
  assert.equal(Golf.buy(s, 0), false)
  assert.equal(Golf.buy(s, 1), false)
  assert.equal(s.money, 300)
  assert.deepEqual(s.owned, [0])
  assert.deepEqual(Golf.preview(s).gains, [4, 3, 3, 3])
  s.stats[0] = 99
  assert.equal(Golf.preview(s).gains[0], 1)
  const refreshed = Golf.create()
  assert.ok(Golf.buy(refreshed, 4))
  assert.equal(Golf.preview(refreshed).energy, 80)
})

test('tournament tactics change odds and a tied score shares rank and prize', () => {
  const s = { ...Golf.create(), week: 4, phase: 'round' }
  const safe = Golf.odds(s, false)
  const bold = Golf.odds(s, true)
  assert.ok(bold[0] > safe[0] && bold[2] > safe[2])
  for (const odds of [safe, bold])
    assert.equal(
      odds.reduce((a, b) => a + b),
      100,
    )
  for (const roll of [0, 0.5, 0.999]) Golf.play(s, false, () => roll)
  assert.equal(s.phase, 'podium')
  assert.deepEqual(s.results[0].holes, [-1, 0, 1])
  assert.equal(s.results[0].rank, 2)
  assert.equal(s.results[0].prize, 840)
  Golf.play(s, true, () => 0)
  assert.equal(s.money, 2040)
})

test('a full season survives JSON save and resume between holes', () => {
  let s = Golf.create()
  for (let week = 1; week <= 12; week++) {
    assert.equal(s.week, week)
    assert.equal(Golf.train(s), true)
    Golf.proceed(s)
    if (s.phase === 'choice') Golf.choose(s, 0)
    if (week % 4 === 0) {
      for (let hole = 0; hole < 3; hole++) {
        s = JSON.parse(JSON.stringify(s))
        assert.equal(s.phase, 'round')
        assert.equal(s.round.length, hole)
        Golf.play(s, true, () => 0)
      }
      assert.equal(s.phase, 'podium')
      Golf.proceed(s)
    }
  }
  assert.equal(s.phase, 'end')
  assert.equal(s.weeks.length, 12)
  assert.deepEqual(
    s.results.map((r) => r.score),
    [-3, -3, -3],
  )
  assert.deepEqual(
    s.results.map((r) => r.prize),
    [1200, 2000, 3200],
  )
  assert.equal(Golf.ending(s)[0], '트리플 크라운')
})
