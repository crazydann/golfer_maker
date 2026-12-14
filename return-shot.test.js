'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const game = require('./engine.js')
const retake = require('./assets/return-shot.js')

const reload = (s) => JSON.parse(JSON.stringify(s))
const scenes = [
  { i: 0, min: -18, max: 18, neutral: 0, corrected: -12 },
  { i: 1, min: 125, max: 155, neutral: 140, corrected: 150 },
  { i: 2, min: 12, max: 32, neutral: 24, corrected: 17 },
]

test('all three scenes can be solved on day one, regardless of golfer build', () => {
  for (const age of [18, 45, 80]) {
    for (const body of [0, 1, 2]) {
      const s = game.create({ age, body })
      const before = reload(s)
      assert.equal(retake.summary(s), null)
      assert.equal(retake.archive(s), undefined)
      for (const { i, neutral, corrected } of scenes) {
        assert.equal(retake.select(s, i), true)
        assert.equal(retake.summary(s).attempts, 0)
        assert.equal(retake.summary(s).stat, i)
        assert.equal(retake.summary(s).won, false)
        retake.play(s, i, neutral)
        assert.equal(retake.summary(s).won, false)
        retake.play(s, i, corrected)
        assert.equal(retake.summary(s).won, true)
        assert.equal(retake.summary(s).cleared, i + 1)
        assert.equal(retake.summary(s).attempts, 2)
      }
      assert.equal(retake.summary(s).totalAttempts, 6)
      const { returnShot, ...season } = s
      assert.deepEqual(season, before)
    }
  }
})

test('confirmed training reduces the same error for the relevant shot, never just for time spent away', () => {
  for (const { i, neutral } of scenes) {
    const s = game.create()
    retake.select(s, i)
    const first = retake.play(s, i, neutral)
    const t = reload(s)
    t.stats[(i + 1) % 3] += 30
    assert.deepEqual(retake.play(t, i, neutral), first)
    for (let n = 0; n < 15 && s.stats[i] === first.skill; n++) {
      assert.ok(game.life.confirm(s, s.checkin?.readyAt ?? Date.UTC(2026, 11, 14)))
    }
    assert.ok(s.stats[i] > first.skill)
    assert.match(retake.summary(s).tip, /같은 조건/)
    const retry = reload(s)
    const improved = retake.play(retry, i, neutral)
    assert.ok(Math.abs(improved.error) < Math.abs(first.error))
    assert.deepEqual(retry.returnShot.book[i].first, first)
    assert.deepEqual(retry.returnShot.book[i].last, improved)
  }
})

test('revisits retain bests and first shots in bounded memory, with an independent archive', () => {
  const s = game.create()
  for (const { i, corrected } of scenes) {
    retake.select(s, i)
    retake.play(s, i, corrected)
  }
  const archive = retake.archive(s)
  const before = reload(s)
  for (let n = 0; n < 1000; n++) {
    const { i, neutral } = scenes[n % 3]
    retake.select(s, i)
    retake.play(s, i, neutral)
    assert.equal(retake.summary(s).cleared, 3)
    assert.equal(retake.summary(s).won, true)
  }
  assert.deepEqual(archive, before.returnShot)
  assert.equal(retake.summary(s).totalAttempts, 1003)
  assert.ok(JSON.stringify(s.returnShot).length < 1024)
  for (const { i } of scenes) {
    assert.equal(s.returnShot.book[i].best, archive.book[i].best)
    assert.deepEqual(s.returnShot.book[i].first, archive.book[i].first)
  }
})

test('no selection, stale settings, invalid inputs and non-plan phases cannot alter a season', () => {
  const s = game.create()
  const fresh = reload(s)
  for (const i of [3, -1, '1', 0.2, null, '__proto__']) assert.equal(retake.select(s, i), false)
  assert.equal(retake.play(s, 0, 0), false)
  assert.deepEqual(s, fresh)
  for (const { i, min, max, neutral } of scenes) {
    retake.select(s, i)
    const before = reload(s)
    assert.equal(retake.play(s, (i + 1) % 3, 15), false)
    for (const input of [min - 1, max + 1, neutral + 0.1, String(neutral), null, NaN, Infinity]) {
      assert.equal(retake.play(s, i, input), false)
    }
    assert.deepEqual(s, before)
    for (const phase of ['round', 'summary', 'choice', 'podium', 'end']) {
      const resumed = { ...reload(s), phase }
      assert.equal(retake.select(resumed, 1), false)
      assert.equal(retake.play(resumed, i, neutral), false)
      assert.deepEqual(resumed, { ...before, phase })
    }
  }
})

test('only a played lesson earns a point, on a miss too, once per game week', () => {
  const start = Date.UTC(2026, 11, 14)
  for (const { i, neutral } of scenes) {
    const s = game.create()
    retake.select(s, i)
    const original = reload(s)
    assert.equal(retake.play(s, i, neutral, true), false)
    assert.deepEqual(s, original)
    game.life.confirm(s, start)
    game.answerLesson(s, game.life.koreaDay(start), 0, start)
    assert.equal(retake.canCoach(s), true)
    const before = reload(s)
    assert.equal(retake.play(s, i, -999, true), false)
    assert.deepEqual(s, before)
    const shot = retake.play(s, i, neutral, true)
    assert.equal(shot.skill, before.stats[i])
    assert.deepEqual(
      s.stats,
      before.stats.map((v, k) => v + Number(i === k)),
    )
    assert.equal(retake.canCoach(s), false)
    const t = reload(s)
    assert.equal(retake.play(t, i, neutral, true), false)
    assert.deepEqual(t, s)
    const retry = retake.play(t, i, neutral)
    assert.equal(retry.skill, shot.skill + 1)
    assert.ok(Math.abs(retry.error) < Math.abs(shot.error))
    for (const key of ['energy', 'money', 'life', 'checkin']) assert.deepEqual(t[key], before[key])
    assert.deepEqual(t.stats, s.stats)
    const next = start + 86400000
    game.answerLesson(t, game.life.koreaDay(next), 1, next)
    assert.equal(retake.canCoach(t), false)
    while (t.phase === 'plan') assert.ok(game.life.confirm(t, t.checkin.readyAt))
    assert.equal(t.weeks[0].coaching, i)
    assert.deepEqual(
      t.weeks[0].gains,
      t.stats.map((v, k) => v - original.stats[k]),
    )
    game.proceed(t)
    assert.equal(t.week, 2)
    assert.equal(retake.canCoach(t), true)
  }
})

test('coaching respects the stat cap, an already used lesson and free play', () => {
  const s = game.create()
  s.stats[0] = 100
  s.lesson = { day: 1, pick: 1, visits: 1, prize: 60 }
  retake.select(s, 0)
  assert.equal(retake.play(s, 0, 0, true), false)
  assert.equal(s.stats[0], 100)
  retake.select(s, 1)
  s.stats[1] = 99
  const prior = reload(s)
  assert.ok(retake.play(s, 1, 150))
  assert.equal(retake.canCoach(s), true)
  assert.deepEqual(s.stats, prior.stats)
  assert.ok(retake.play(s, 1, 150, true))
  assert.equal(s.stats[1], 100)
  s.week++
  assert.equal(retake.canCoach(s), false)
  s.lesson = { ...prior.lesson, day: 10 }
  s.stats[2] = 100
  assert.equal(retake.canCoach(s), false)
  s.stats[2] = 99
  s.phase = 'summary'
  assert.equal(retake.canCoach(s), false)
})
