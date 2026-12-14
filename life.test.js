const test = require('node:test')
const assert = require('node:assert/strict')
const g = require('./engine.js')
const { life } = g

const reload = (s) => JSON.parse(JSON.stringify(s))
const golfer = (age = 44) => g.create({ name: '김민재', age })

test('each day has independent slots and a partial edit keeps the other choices', () => {
  const s = golfer()
  const days = life.calendar(s)
  assert.equal(days.length, 7)
  assert.equal(new Set(days.map((d) => d.slots)).size, 7)
  assert.ok(days.every((d) => d.slots.length === 3))
  assert.ok(days.slice(0, 5).every((d) => [0, 1, 2].includes(d.training)))
  assert.ok(days.slice(5).every((d) => d.training === -1))
  const expected = reload(days)
  expected[3].sleep = 9
  life.set(s, 3, { sleep: 9 })
  assert.deepEqual(life.calendar(s), expected)
})

test('a midweek save protects completed days from direct edits and preset changes', () => {
  let s = golfer()
  life.set(s, 0, { slots: ['walk', 'work', 'family'], training: 2, sleep: 7 })
  assert.equal(life.step(s), true)
  s = reload(s)
  assert.equal(life.today(s), 1)
  const monday = reload(life.calendar(s)[0])
  const log = reload(s.life.log)
  assert.equal(log.length, 1)
  assert.equal(life.set(s, 0, { sleep: 9, training: 0 }), false)
  const revised = g.recommend(s, 2)
  assert.equal(revised[0], s.plan[0])
  assert.deepEqual(revised.slice(1, 3), [2, 2])
  life.preset(s, 'rest')
  assert.deepEqual(life.calendar(s)[0], monday)
  assert.deepEqual(s.life.log, log)
  assert.equal(g.train(s), true)
  assert.deepEqual(s.weeks[0].days[0], log[0])
  assert.equal(s.weeks[0].days.length, 7)
  assert.equal(s.phase, 'summary')
  const sunday = reload(s)
  assert.equal(life.step(s), false)
  assert.equal(g.train(s), false)
  assert.deepEqual(s, sunday)
  g.proceed(s)
  assert.equal(s.week, 2)
  assert.equal(life.today(s), 0)
  assert.deepEqual(s.weeks, sunday.weeks)
})

test('each preset gives the same week via preview, seven daily saves or a partial fast-forward', () => {
  for (const key of ['balanced', 'office', 'active', 'rest']) {
    const weekly = golfer()
    life.preset(weekly, key)
    let daily = reload(weekly)
    const forecast = g.preview(weekly)
    assert.deepEqual(weekly, daily)
    assert.equal(g.train(weekly), true, key)
    assert.deepEqual(weekly.stats, forecast.stats)
    assert.deepEqual(weekly.life, forecast.life)
    assert.equal(weekly.energy, forecast.energy)
    assert.equal(weekly.money, forecast.money)
    assert.deepEqual(weekly.weeks[0].gains, forecast.gains)
    for (let d = 0; d < 7; d++) {
      assert.equal(life.today(daily), d)
      const next = g.preview(daily, d)
      assert.equal(life.step(daily), true)
      assert.deepEqual(daily.stats, next.stats)
      assert.equal(daily.energy, next.energy)
      assert.equal(daily.money, next.money)
      daily = reload(daily)
      if (d === 2) {
        const partial = reload(daily)
        assert.equal(g.train(partial), true)
        assert.deepEqual(partial, weekly, key)
      }
    }
    assert.deepEqual(daily, weekly, key)
  }
})

test('invalid and misplaced activities cannot replace valid days', () => {
  const s = golfer()
  const before = reload(life.calendar(s))
  for (const patch of [
    { sleep: 5 },
    { sleep: 10 },
    { sleep: 7.5 },
    { training: 3 },
    { slots: ['walk'] },
    { slots: ['work', 'family', 'dinner'] },
    { slots: ['walk', 'unknown', 'family'] },
    { slots: ['walk', 'family', 'work'] },
  ]) {
    assert.equal(life.set(s, 0, patch), false)
    assert.deepEqual(life.calendar(s), before, JSON.stringify(patch))
  }
  for (const index of [-1, 7, 1.5]) life.set(s, index, { sleep: 9 })
  life.set(s, 6, { training: 0 })
  assert.deepEqual(life.calendar(s), before)
})

test('a malformed saved day falls back to a safe routine and missing workouts block play', () => {
  const s = golfer()
  const balanced = life.calendar(s)
  life.preset(s, 'rest')
  s.life.calendar[0].sleep = 14
  s.life.calendar[1].slots[0] = 'unknown'
  assert.deepEqual(life.calendar(s).slice(0, 2), balanced.slice(0, 2))
  assert.ok(Number.isFinite(g.preview(s).energy))
  s.plan[0] = 99
  assert.equal(g.preview(s).missing, 0)
  assert.equal(life.step(s), false)
})

test('a later workday cannot finance an earlier screen round and a failed week is atomic', () => {
  const s = golfer()
  s.money = 0
  life.set(s, 0, { slots: ['walk', 'family', 'family'], training: 2 })
  life.set(s, 1, { slots: ['walk', 'screen', 'family'], training: 2 })
  life.set(s, 2, { slots: ['walk', 'work', 'family'], training: 2 })
  const before = reload(s)
  assert.ok(g.preview(s, 0).stats)
  assert.deepEqual(g.preview(s), { short: 1, slot: 1 })
  assert.equal(g.train(s), false)
  assert.deepEqual(s, before)
  assert.equal(life.step(s), true)
  const monday = reload(s)
  assert.equal(life.step(s), false)
  assert.deepEqual(s, monday)
})

test('a saved season without a calendar continues with existing progress intact', () => {
  const s = golfer()
  delete s.life
  s.week = 2
  s.money = 400
  s.owned = [0]
  s.practice = { 1: { holed: true, prize: 200 } }
  s.weeks = [{ plan: [0, 1, 2, 3, 4], gains: [4, 3, 3, 3], before: 80, energy: 70 }]
  const old = reload(s)
  assert.equal(life.today(s), 0)
  assert.equal(life.calendar(s).length, 7)
  const firstDay = g.preview(s, 0)
  assert.equal(life.step(s), true)
  assert.equal(s.money, firstDay.money)
  assert.deepEqual(s.stats, firstDay.stats)
  for (const field of ['week', 'weeks', 'player', 'owned', 'practice']) {
    assert.deepEqual(s[field], old[field])
  }
})

test('on special Sundays the reserved slot survives edits and still opens the right phase', () => {
  for (const [week, phase] of [
    [2, 'choice'],
    [4, 'round'],
  ]) {
    const s = golfer()
    s.week = week
    life.preset(s, 'office')
    assert.equal(life.set(s, 6, { slots: ['walk', 'family', 'dinner'] }), false)
    assert.equal(g.train(s), true)
    assert.equal(s.weeks[0].days[6].slots[2], 'reserved')
    assert.equal(s.phase, 'summary')
    g.proceed(s)
    assert.equal(s.phase, phase)
    const frozen = reload(s)
    assert.equal(life.step(s), false)
    assert.equal(g.train(s), false)
    assert.deepEqual(s, frozen)
  }
})

test('a workout fails before a later rest can restore energy', () => {
  const s = golfer()
  s.energy = 80
  s.plan = [0, 0, 0, 0, 4]
  for (let day = 0; day < 5; day++) {
    life.set(s, day, { slots: ['strength', 'work', 'family'], training: 2, sleep: 6 })
  }
  const before = reload(s)
  assert.deepEqual(g.preview(s), { tired: 3, slot: 0 })
  assert.equal(g.train(s), false)
  assert.deepEqual(s, before)
})

test('work pays once, a social dinner raises focus and limits only the next sleep to six hours', () => {
  const s = golfer()
  for (let d = 0; d < 3; d++) {
    life.set(s, d, { slots: ['walk', 'work', 'family'], training: 0, sleep: 9 })
  }
  const family = g.preview(s, 2)
  life.set(s, 0, { slots: ['walk', 'work', 'dinner'] })
  const dinner = g.preview(s, 2)
  assert.equal(dinner.money, s.money + 150)
  assert.ok(dinner.life.log[0].focus > family.life.log[0].focus)
  assert.deepEqual(
    dinner.life.log.map((row) => row.sleep),
    [9, 6, 9],
  )
  assert.ok(dinner.energy < family.energy)
})

test('video study survives a putting day but gives only one bonus on the next iron or driver', () => {
  const s = golfer()
  s.plan = [2, 2, 1, 0, 4]
  life.set(s, 0, { slots: ['meal', 'video', 'video'], training: 0 })
  for (let d = 1; d < 4; d++) life.set(s, d, { slots: ['meal', 'work', 'family'], training: 0 })
  assert.ok(g.preview(s, 1).life.video)
  const result = g.preview(s, 3)
  assert.equal(result.life.log[0].net, -120)
  assert.equal(result.life.log[2].gains[1], 4)
  assert.equal(result.life.log[3].gains[0], 3)
  assert.equal(result.life.video, false)
})

test('only the first two screen rounds reward the weaker skill, but every round costs money', () => {
  const s = golfer(22)
  s.plan.fill(4)
  for (let d = 0; d < 2; d++) life.set(s, d, { slots: ['meal', 'screen', 'screen'], training: 0 })
  const p = g.preview(s, 1)
  assert.deepEqual(p.gains, [0, 0, 2, 0])
  assert.equal(p.money, s.money - 320)
  assert.equal(life.progress(p.life.log).screen, 4)
})

test('weekly goals count distinct strength days and grant bonuses once, including senior balance', () => {
  for (const age of [44, 65]) {
    const s = golfer(age)
    s.plan.fill(4)
    for (let d = 0; d < 5; d++) life.set(s, d, { slots: ['watch', 'balance', 'family'], training: 2 })
    for (const d of [5, 6]) life.set(s, d, { slots: ['strength', 'family', 'strength'] })
    const saturday = g.preview(s, 5)
    assert.equal(life.progress(saturday.life.log).strength, 1)
    assert.equal(saturday.gains[3], 1)
    const sunday = g.preview(s)
    assert.deepEqual(life.progress(sunday.life.log), {
      minutes: 200,
      strength: 2,
      balance: 5,
      screen: 0,
    })
    assert.deepEqual(sunday.gains, [0, age >= 65 ? 2 : 1, 0, 2])
  }
})

test('balance work protects older golfers from extra fatigue on consecutive heavy days', () => {
  function fatigue(age, morning) {
    const s = golfer(age)
    s.plan[1] = 0
    for (let d = 0; d < 2; d++) {
      life.set(s, d, { slots: [morning, 'work', 'family'], training: 2, sleep: 7 })
    }
    return g.preview(s, 1).life.fatigue
  }
  assert.ok(fatigue(65, 'walk') > fatigue(30, 'walk'))
  assert.equal(fatigue(65, 'balance'), fatigue(30, 'balance'))
})

test('high focus rewards two sessions per week and affects tournament odds alongside fatigue', () => {
  const s = golfer()
  s.week = 4
  s.plan.fill(2)
  for (let d = 0; d < 5; d++) life.set(s, d, { slots: ['balance', 'family', 'journal'], training: 2 })
  assert.equal(g.train(s), true)
  assert.equal(s.weeks[0].days.filter((row) => row.immersed).length, 2)
  assert.equal(s.weeks[0].gains[2], 5 * 3 + 2)
  g.proceed(s)
  assert.equal(s.phase, 'round')
  const base = g.odds({ ...s, life: undefined }, false)[0]
  for (const [focus, fatigue, bonus] of [
    [39, 34, -2],
    [40, 34, 0],
    [79, 35, -2],
    [80, 34, 2],
    [80, 59, 0],
    [80, 60, -2],
  ]) {
    const condition = { ...s.life, focus, fatigue }
    assert.equal(g.odds({ ...s, life: condition }, false)[0], base + bonus)
  }
})

test('two full weeks build independent habits, a missed target breaks only that streak', () => {
  const s = golfer(66)
  life.preset(s, 'active')
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(life.streaks(s), { minutes: i, strength: i, balance: i })
    assert.ok(g.train(s))
    g.proceed(s)
    if (s.phase === 'choice') g.choose(s, 1)
  }
  assert.deepEqual(life.streaks(s), { minutes: 2, strength: 2, balance: 2 })
  life.preset(s, 'rest')
  s.plan[0] = 0
  life.set(s, 0, { slots: ['watch', 'balance', 'family'] })
  const before = reload(s)
  delete before.weeks[0].days // historical seasons with no day log grant no streak
  const withHabits = g.preview(reload(s), 0)
  const without = g.preview(before, 0)
  assert.equal(withHabits.energy, without.energy + 2)
  assert.equal(withHabits.life.focus, without.life.focus + 2)
  assert.equal(withHabits.life.fatigue, without.life.fatigue - 2)
  assert.ok(life.step(s))
  assert.deepEqual(s.life, withHabits.life)
  assert.ok(g.train(s))
  g.proceed(s)
  assert.deepEqual(life.streaks(s), { minutes: 0, strength: 0, balance: 3 })
})

test('daily rescheduling respects past workouts and a heavy Sunday affects Monday', () => {
  const s = golfer(62)
  assert.ok(life.step(s))
  const plan = g.recommend(s)
  assert.deepEqual([...plan].sort(), [0, 1, 2, 3, 4])
  assert.equal(plan[0], 0)
  life.set(s, 6, { slots: ['meal', 'family', 'strength'] })
  g.train(s)
  g.proceed(s)
  s.plan[0] = 0
  assert.ok(g.preview(s, 0).life.log[0].notes.includes('연속 강훈련 · 피로 +4'))
})

test('age bands affect the sleep guide and fatigue with no gender dependence', () => {
  for (const [age, guide, strain] of [
    [39, '7시간 이상', 0],
    [40, '7시간 이상', 1],
    [55, '7시간 이상', 2],
    [61, '7~9시간', 2],
    [65, '7~8시간', 3],
    [80, '7~8시간', 3],
  ]) {
    const s = golfer(age)
    assert.equal(life.sleepGuide(s), guide)
    assert.equal(life.strain(s), strain)
    assert.equal(life.sleepEffect(s, 9).focus, age >= 65 ? 0 : 2)
    const male = g.create({ ...s.player, gender: 'male' })
    assert.deepEqual(g.preview(s), g.preview(male))
  }
})
