const test = require('node:test')
const assert = require('node:assert/strict')
const Golf = require('./engine.js')

test('weekly preview matches training, and each week resolves only once', () => {
  const s = Golf.create()
  const forecast = Golf.preview(s)
  assert.deepEqual(s, Golf.create())
  const { life, ...totals } = forecast
  assert.deepEqual(totals, { energy: 91, money: 1350, stats: [48, 53, 45, 41], gains: [3, 3, 3, 3] })
  assert.deepEqual(
    life.log.map((d) => d.slots[1]),
    ['work', 'work', 'family', 'work', 'chores', 'family', 'family'],
  )
  assert.deepEqual(
    life.log.map((d) => d.energy),
    [70, 59, 55, 41, 78, 82, 91],
  )
  assert.equal(Golf.train(s), true)
  assert.equal(s.phase, 'summary')
  assert.equal(Golf.train(s), false)
  assert.deepEqual(s.stats, forecast.stats)
  assert.equal(s.energy, forecast.energy)
  assert.equal(s.money, forecast.money)
  Golf.proceed(s)
  assert.equal(s.week, 2)
  assert.equal(s.energy, 100)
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
  assert.deepEqual(Golf.preview(s), { missing: 0, slot: 2 })
  assert.equal(Golf.train(s), false)
  s.energy = 2
  s.plan = [0, 4, 1, 2, 3]
  assert.deepEqual(Golf.preview(s), { tired: 0, slot: 2 })
  assert.equal(Golf.train(s), false)
  assert.equal(s.weeks.length, 0)
  s.plan = [4, 0, 1, 2, 3]
  assert.equal(Golf.preview(s, 4).energy, 0)
  assert.equal(Golf.preview(s).energy, 13)
  s.energy = 90
  assert.equal(Golf.preview(s, 0).energy, 100)
  assert.equal(Golf.preview(s).energy, 64)
})

test('recommended plans prioritize the chosen skill while still meeting weekly energy targets', () => {
  for (const owned of [[], [4]]) {
    for (let week = 1; week <= 12; week++) {
      for (let energy = 0; energy <= 100; energy++) {
        const s = { ...Golf.create(), week, energy, owned }
        const target = week % 4 === 0 ? 80 : 55
        for (const focus of [null, 0, 1, 2, 3]) {
          const plan = Golf.recommend(s, focus)
          assert.equal(plan.length, 5)
          assert.ok(plan.includes(4))
          const result = Golf.preview({ ...s, plan })
          assert.ok(
            result.energy >= target && result.energy <= 100,
            `week ${week}, energy ${energy}, owned [${owned}], plan [${plan}]`,
          )
          if (focus !== null) {
            assert.equal(plan.filter((i) => i === focus).length, 2)
          }
        }
      }
    }
  }
})

test('focused training fills spare slots with weaker skills and resets next week', () => {
  const s = Golf.create()
  const focused = Golf.recommend(s, 0)
  assert.deepEqual(focused, [0, 0, 3, 2, 4])
  assert.deepEqual(s, Golf.create())
  s.plan = focused
  Golf.train(s)
  Golf.proceed(s)
  assert.deepEqual(s.plan, Golf.recommend(s))
  assert.equal(new Set(s.plan).size, 5)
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
  const baseEnergy = Golf.preview(refreshed, 4).energy
  assert.ok(Golf.buy(refreshed, 4))
  assert.equal(Golf.preview(refreshed, 4).energy, baseEnergy + 10)
  assert.equal(Golf.preview(refreshed).energy, 100)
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

test('custom golfers have safe six-character names, bounded ages and valid choices', () => {
  const defaults = { name: '한여름', gender: 'female', age: 22, personality: 0, body: 1 }
  assert.deepEqual(Golf.normalizePlayer(), defaults)
  assert.deepEqual(Golf.create({}).player, defaults)
  assert.deepEqual(
    Golf.normalizePlayer({ name: '<> /!', age: '', gender: 'other', personality: -1, body: 3 }),
    defaults,
  )
  assert.equal(Golf.normalizePlayer({ name: '  김 A2선수님  ' }).name, '김 A2선수')
  assert.equal(Golf.normalizePlayer({ name: '<b>한&빛</b>' }).name, 'b한빛b')
  assert.equal(Golf.normalizePlayer({ age: 17 }).age, 18)
  assert.equal(Golf.normalizePlayer({ age: '62' }).age, 62)
  assert.equal(Golf.normalizePlayer({ age: 99 }).age, 80)
  assert.equal(Golf.normalizePlayer({ age: 27.5 }).age, 27)
  assert.equal(Golf.normalizePlayer({ age: NaN }).age, 22)
})

test('age and body redistribute the same 175 points, independently of gender', () => {
  assert.deepEqual([18, 24, 25, 34, 35, 54, 55, 80].map(Golf.ageTier), [0, 0, 1, 1, 2, 2, 3, 3])
  const combinations = new Set()
  for (const age of [18, 25, 35, 55, 60, 80]) {
    const balanced = Golf.create({ age, body: 1 })
    for (const body of [0, 1, 2]) {
      const golfer = Golf.create({ age, body, gender: 'male' })
      const peer = Golf.create({ age, body, gender: 'female' })
      assert.deepEqual(golfer.stats, peer.stats)
      assert.deepEqual(Golf.odds(golfer, true), Golf.odds(peer, true))
      assert.equal(Golf.level(golfer), 1)
      assert.equal(
        golfer.stats.reduce((a, b) => a + b),
        175,
      )
      assert.equal(golfer.stats[0], balanced.stats[0] + 5 * (body - 1))
      combinations.add(golfer.stats.join())
    }
  }
  assert.equal(combinations.size, 9)
  assert.deepEqual(Golf.create({ age: 18 }).stats, [45, 50, 38, 42])
  assert.deepEqual(Golf.create({ age: 25 }).stats, [45, 54, 42, 34])
  assert.deepEqual(Golf.create({ age: 35 }).stats, [45, 46, 46, 38])
  assert.deepEqual(Golf.create({ age: 60 }).stats, [45, 46, 46, 38])
})

test('specialties raise birdie odds on the matching hole and endurance lowers bogeys everywhere', () => {
  assert.deepEqual([0, 54, 55, 69, 70, 84, 85, 100].map(Golf.mastery), [0, 0, 1, 1, 2, 2, 3, 3])
  const s = Golf.create()
  for (let hole = 0; hole < 3; hole++) {
    s.round = Array(hole).fill(0)
    const skill = Golf.holeId(s)
    for (const [rank, value] of [40, 55, 70, 85].entries()) {
      // Holding endurance + energy constant isolates the effect of the endurance rank.
      s.energy = 100 - value
      s.stats = [50, 50, 50, value]
      assert.deepEqual(Golf.odds(s, false), [25, 63 + rank, 12 - rank])
      s.stats[(skill + 1) % 3] = 100
      assert.deepEqual(Golf.odds(s, false), [25, 63 + rank, 12 - rank])
      s.stats[skill] = value
      const edge = Math.round(value * 0.7 + 15 - 50)
      assert.equal(Golf.odds(s, false)[0], 25 + edge + 2 * rank)
    }
  }
})

test('putting practice credits only one prize per planning week, including old saves', () => {
  let s = Golf.create()
  assert.equal(s.practice, undefined)
  const first = Golf.awardPractice(s, false)
  assert.equal(first, s.practice[1])
  assert.deepEqual(first, { holed: false, prize: 100 })
  assert.deepEqual(s, { ...Golf.create(), money: 1300, practice: { 1: first } })
  s = JSON.parse(JSON.stringify(s))
  assert.equal(Golf.awardPractice(s, true), false)
  assert.equal(s.money, 1300)
  Golf.train(s)
  Golf.proceed(s)
  assert.equal(s.money, 1450) // Monday, Tuesday and Thursday each paid 50 G.
  assert.deepEqual(Golf.awardPractice(s, true), { holed: true, prize: 200 })
  assert.deepEqual(s.practice[1], first)
  assert.equal(s.money, 1650)
  for (const phase of ['summary', 'choice', 'round', 'podium', 'end']) {
    const restricted = { ...Golf.create(), phase }
    assert.equal(Golf.awardPractice(restricted, true), false)
    assert.deepEqual(restricted, { ...Golf.create(), phase })
  }
})

test('shot bonuses affect only the chosen tactic and keep odds valid across all skill levels', () => {
  const legacy = Golf.create()
  const bold = Golf.create({ personality: 0 })
  const calm = Golf.create({ personality: 1 })
  for (const week of [4, 8, 12]) {
    for (let skill = 0; skill <= 100; skill++) {
      for (const s of [legacy, bold, calm]) {
        s.week = week
        s.stats.fill(skill)
        s.energy = skill
      }
      const [b, p, g] = Golf.odds(legacy, true)
      const [safeB, safeP, safeG] = Golf.odds(legacy, false)
      const saved = Math.min(safeG, 5)
      assert.ok(p >= 5 && b >= 0 && g >= 0 && b + p + g === 100)
      assert.ok(safeP >= 0 && safeB >= 0 && safeG >= 0 && safeB + safeP + safeG === 100)
      assert.deepEqual(Golf.odds(bold, true), [b + 5, p - 5, g])
      assert.deepEqual(Golf.odds(bold, false), [safeB, safeP, safeG])
      assert.deepEqual(Golf.odds(calm, false), [safeB, safeP + saved, safeG - saved])
      assert.deepEqual(Golf.odds(calm, true), [b, p, g])
    }
  }
})

test('saved positive golfers recover 20 once per week, capped at 100', () => {
  const player = { name: '박태양', age: 31, gender: 'male', body: 2, personality: 2 }
  const s = JSON.parse(JSON.stringify(Golf.create(player)))
  assert.deepEqual(s.player, player)
  assert.equal(Golf.recovery(s), 20)
  assert.equal(Golf.recovery(Golf.create()), 15)
  assert.equal(Golf.recovery(Golf.create({ personality: 0 })), 15)
  assert.equal(Golf.recovery(Golf.create({ personality: 1 })), 15)
  s.energy = 59 // Leave room under the energy cap to observe all 20 points of recovery.
  Golf.train(s)
  assert.equal(s.energy, 70)
  Golf.proceed(s)
  assert.equal(s.energy, 90)
  s.plan.fill(4)
  Golf.train(s)
  Golf.proceed(s)
  Golf.choose(s, 1)
  assert.equal(s.energy, 100)
  assert.deepEqual(s.player, player)
})

test('apparent age is cosmetic, including the first slider stop and older saves', () => {
  for (const age of [18, 30, 54, 80]) {
    const original = Golf.create({ age })
    for (const look of [0, 1, 2, 3]) {
      const { player, stats } = Golf.create({ age, look })
      assert.equal(player.look, look)
      assert.equal(Golf.lookOf(player), look)
      assert.deepEqual(stats, original.stats)
    }
    for (const look of [undefined, null, -1, 0.5, '1', 4]) {
      const profile = Golf.normalizePlayer({ age, look })
      assert.deepEqual(profile, original.player)
      assert.equal(Golf.lookOf(profile), Golf.ageTier(age))
    }
  }
})
