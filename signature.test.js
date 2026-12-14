const test = require('node:test')
const assert = require('node:assert/strict')
const g = require('./engine.js')
const sig = g.signature

const midnight = Date.UTC(2026, 11, 14, 15) // Dec 15, 00:00 KST
const day = 86_400_000
const reload = (s) => JSON.parse(JSON.stringify(s))

function aimAtPin(s, id, now) {
  const { bend, drift } = sig.target(s, id, now)
  return Math.round(-bend - drift)
}

function record(s, id, now = midnight) {
  return sig.record(s, id, aimAtPin(s, id, now), g.life.koreaDay(now), now)
}

test('wind and shot shape give a repeatable, reachable target at either end of the stat range', () => {
  for (const skill of [0, 100]) {
    const s = g.create()
    s.stats.fill(skill)
    const before = reload(s)
    const draw = sig.target(s, 'draw', midnight)
    const fade = sig.target(s, 'fade', midnight)
    const stinger = sig.target(s, 'stinger', midnight)
    assert.ok(draw.bend < 0 && fade.bend > 0 && stinger.bend === 0)
    assert.ok(Math.abs(stinger.drift) < Math.abs(draw.drift))
    for (const { id } of sig.types) {
      for (let n = 0; n < 70; n++) {
        const now = midnight + day * n
        const target = sig.target(s, id, now)
        assert.equal(target.day, g.life.koreaDay(now))
        assert.deepEqual(sig.target(s, id, now + day - 1), target)
        const aim = aimAtPin(s, id, now)
        assert.ok(Math.abs(aim) <= 22)
        const result = sig.attempt(s, id, aim, now)
        assert.ok(Math.abs(result.error) <= 0.5)
        assert.equal(result.day, target.day)
        assert.deepEqual(sig.attempt(s, id, aim, now), result)
      }
    }
    assert.deepEqual(s, before)
  }
})

test('only shots within three metres qualify, and invalid or stale attempts never change a save', () => {
  const s = g.create()
  const today = g.life.koreaDay(midnight)
  const aim = aimAtPin(s, 'draw', midnight)
  for (const invalid of [-23, 23, 0.1, '0', NaN, Infinity, null])
    assert.equal(sig.record(s, 'draw', invalid, today, midnight), false)
  for (const invalid of [-1, NaN, Infinity, null])
    assert.equal(sig.record(s, 'draw', aim, today, invalid), false)
  for (const id of ['unknown', '__proto__', null])
    assert.equal(sig.record(s, id, aim, today, midnight), false)
  assert.equal(sig.record(s, 'draw', aim, today - 1, midnight), false)
  assert.equal(sig.record(s, 'draw', aim, today + 1, midnight), false)
  assert.deepEqual(s, g.create())
  // A complete distance / crosswind cycle includes shots on both sides of the cutoff.
  const boundaries = new Set()
  for (let n = 0; n < 70; n++) {
    const now = midnight + n * day
    const aim = aimAtPin(s, 'stinger', now)
    for (const i of [aim - 3, aim + 3]) {
      const { error } = sig.attempt(s, 'stinger', i, now)
      const copy = reload(s)
      boundaries.add(Math.abs(error))
      assert.equal(Boolean(sig.record(copy, 'stinger', i, today + n, now)), Math.abs(error) <= 3)
      if (Math.abs(error) > 3) assert.deepEqual(copy, s)
    }
  }
  assert.ok(boundaries.has(3) && boundaries.has(3.1))
})

test('one shot per KST day across all shapes, with free replays and no effect on daily scheduling', () => {
  let s = g.create({ age: 52, body: 1 })
  assert.ok(g.life.confirm(s, midnight - 1))
  const before = reload(s)
  assert.ok(record(s, 'draw', midnight - 1))
  s = reload(s)
  const saved = reload(s)
  assert.equal(record(s, 'fade', midnight - 1), false)
  assert.ok(sig.attempt(s, 'draw', 0, midnight - 1))
  assert.deepEqual(s, saved)
  assert.equal(sig.equip(s, 'fade'), false)
  assert.ok(record(s, 'fade', midnight))
  assert.equal(record(s, 'stinger', midnight - 1), false)
  assert.equal(sig.profile(s, 'draw').count, 1)
  assert.equal(sig.profile(s, 'fade').count, 1)
  assert.equal(sig.profile(s, 'stinger').count, 0)
  assert.ok(sig.equip(s, 'draw'))
  assert.equal(s.signature.active, 'draw')
  assert.deepEqual(s, { ...before, signature: s.signature })
})

test('a nickname belongs to one earned shot and cannot be changed during a tournament', () => {
  const s = g.create()
  assert.equal(sig.rename(s, 'draw', '한라산'), false)
  assert.ok(record(s, 'draw'))
  assert.ok(sig.rename(s, 'draw', '  한라산 7번  '))
  const before = reload(s)
  for (const value of ['<b>샷</b>', '12345678901', null])
    assert.equal(sig.rename(s, 'draw', value), false)
  assert.deepEqual(s, before)
  assert.ok(record(s, 'fade', midnight + day))
  s.phase = 'round'
  assert.equal(sig.rename(s, 'draw', '산들바람'), false)
  assert.equal(sig.equip(s, 'draw'), false)
  const grad = reload({ signature: sig.archive(s) })
  assert.equal(sig.profile(grad).id, 'fade')
  assert.equal(sig.profile(grad, 'draw').title, '한라산 7번')
})

test('confirmed partial training counts immediately, previews and a duplicated weekly log do not', () => {
  const s = g.create()
  assert.ok(record(s, 'draw', midnight - 1))
  assert.ok(record(s, 'draw'))
  assert.ok(g.life.set(s, 0, { slots: ['strength', 'family', 'family'] }))
  const progress = () => {
    const { sessions, level } = sig.profile(s, 'draw')
    return [sessions, level]
  }
  g.preview(s)
  g.recommend(s)
  assert.deepEqual(progress(), [0, 1])
  assert.ok(g.life.confirm(s, midnight))
  assert.deepEqual(progress(), [1, 1])
  assert.ok(g.life.confirm(s, s.checkin.readyAt))
  assert.deepEqual(progress(), [1, 1])
  for (let i = 2; i < 21; i++) {
    assert.ok(g.life.confirm(s, s.checkin.readyAt))
    assert.deepEqual(progress(), [2, 2])
  }
  assert.equal(s.phase, 'summary')
  assert.equal(sig.profile(s, 'fade').sessions, 3)
  assert.equal(sig.profile(s, 'stinger').sessions, 1)
  g.proceed(s)
  assert.deepEqual(progress(), [2, 2])
})

test('mastery needs both daily practice and training, then survives graduation without weekly logs', () => {
  const s = g.create()
  assert.equal(sig.profile(s, 'draw').level, 0)
  for (let week = 0; week < 2; week++) {
    s.plan = [0, 0, 0, 4, 4]
    for (let d = 0; d < 3; d++) g.life.set(s, d, { slots: ['strength', 'family', 'family'] })
    assert.ok(g.train(s))
    g.proceed(s)
  }
  g.choose(s, 0)
  assert.equal(sig.profile(s, 'draw').level, 0)
  let best = Infinity
  for (let n = 1; n <= 10; n++) {
    const now = midnight + n * day
    const aim = aimAtPin(s, 'draw', now)
    best = Math.min(best, Math.abs(sig.attempt(s, 'draw', aim, now).error))
    assert.ok(record(s, 'draw', now))
    assert.equal(sig.profile(s, 'draw').best, best)
    assert.equal(sig.profile(s, 'draw').level, n === 10 ? 4 : n >= 5 ? 3 : n >= 2 ? 2 : 1)
  }
  const grad = reload({ signature: sig.archive(s) })
  for (const key of ['level', 'count', 'sessions', 'best'])
    assert.equal(sig.profile(grad, 'draw')[key], sig.profile(s, 'draw')[key])
})

test('a signature has valid tournament odds at every skill level, on and off its specialty hole', () => {
  for (const { id } of sig.types) {
    const s = g.create({ personality: 0 })
    assert.ok(record(s, id))
    s.phase = 'round'
    for (const week of [4, 8, 12]) {
      s.week = week
      for (let skill = 0; skill <= 100; skill++) {
        s.player.personality = skill % 3
        s.stats.fill(skill)
        s.energy = skill
        const odds = g.odds(s, 2)
        assert.ok(odds.every((n) => Number.isInteger(n) && n >= 0))
        assert.ok(odds[1] >= 3)
        assert.equal(odds[0] + odds[1] + odds[2], 100)
      }
    }
  }
})

test('one signature per tournament, even across reloads, and a fresh opportunity next tournament', () => {
  let s = { ...g.create(), week: 4 }
  const unused = { ...s, phase: 'round' }
  assert.equal(g.odds(unused, 2), null)
  g.play(unused, 2, () => assert.fail('unavailable shot consumed randomness'))
  assert.deepEqual(unused.round, [])
  assert.ok(record(s, 'fade'))
  s.phase = 'round'
  assert.equal(record(s, 'draw', midnight + day), false)
  assert.equal(sig.equip(s, 'draw'), false)
  g.play(s, false, () => 0.5)
  const hole = g.holeId(s)
  const [birdie] = g.odds(s, 2)
  assert.ok(birdie > g.odds(s, false)[0])
  g.play(s, 2, () => (birdie - 0.5) / 100)
  s = reload(s)
  const used = sig.used(s)
  assert.equal(used.id, 'fade')
  assert.equal(used.week, 4)
  assert.equal(used.hole, hole)
  assert.equal(used.score, -1)
  assert.equal(used.level, 1)
  assert.equal(used.index, 1)
  assert.equal(g.odds(s, 2), null)
  const saved = reload(s)
  g.play(s, 2, () => assert.fail('duplicate shot consumed randomness'))
  assert.deepEqual(s, saved)
  g.play(s, true, () => 0)
  assert.equal(s.results[0].holes[1], used.score)
  assert.equal(s.phase, 'podium')
  assert.deepEqual(sig.archive(s).rounds, [used])
  g.proceed(s)
  s.week = 8
  s.phase = 'round'
  assert.ok(g.odds(s, 2))
})
