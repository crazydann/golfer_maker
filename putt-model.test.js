'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { green, play, ball, cup } = require('./assets/putt-model.js')

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} ≠ ${b}`)

test('weekly reads preserve the original distances, break signs, grades and outcomes', () => {
  const weeks = [
    [3.5, 1, 0.5],
    [4, -1, 0],
    [2.5, 0, -0.5],
    [5, -1, 0.5],
    [4.5, 1, -0.5],
    [3, 0, 0.5],
    [5.5, -1, -0.5],
    [4, 1, 0],
    [3.5, -1, 0.5],
    [5, 1, -0.5],
    [2.5, -1, 0],
    [4.5, 1, 0.5],
  ]
  weeks.forEach(([distance, drift, grade], i) => {
    assert.deepEqual(green(i + 1), { distance, drift, grade })
    assert.deepEqual(green(i + 13), green(i + 1))
  })
  assert.ok(play(green(1), -1, 4, 46).holed)
  const right = play(green(1), 1, 4, 46)
  assert.ok(!right.holed && right.lateral > 0 && Math.abs(right.depth) < 0.01)
  assert.ok(play(green(2), 0, 4, 46).lateral < 0)
  assert.ok(!play(green(12), 0, 4.5, 100).holed)
})

test('all approach distances have a reachable half-cup / tenth-metre read, including tap-ins', () => {
  for (let week = 1; week <= 12; week++) {
    assert.deepEqual(green(week, 0.1), { distance: 0.1, drift: 0, grade: 0 })
    for (let tenth = 1; tenth <= 150; tenth++) {
      const g = green(week, tenth / 10)
      assert.equal(g.distance, tenth / 10)
      assert.ok(Math.abs(g.drift) <= 2 && Number.isInteger(2 * g.drift))
      const power = Math.round((g.distance + g.grade) * 10) / 10
      close(power, g.distance + g.grade)
      assert.ok(power >= 0.1)
      for (const skill of [0, 46, 100]) {
        const shot = play(g, -g.drift, power, skill)
        assert.ok(shot.holed && !shot.lipOut)
        assert.equal(shot.miss, 0)
        assert.ok(shot.duration > 0.4 && shot.duration < 5)
        assert.deepEqual(shot.point(1), { x: 0, z: g.distance, drop: 1 })
        const neutral = play(g, 0, g.distance, skill)
        assert.ok(neutral.miss <= Math.min(0.6, 0.35 * g.distance))
      }
    }
  }
})

test('the ball slows, turns back from the high side and drops only at the lip', () => {
  const g = green(1)
  const shot = play(g, -1, 4, 46)
  assert.ok(shot.point(0.35).x < -0.03)
  assert.ok(shot.point(0.8).x > shot.point(0.35).x)
  assert.ok(shot.point(0.2).z > 2 * (shot.point(0.8).z - shot.point(0.6).z))
  const rim = shot.point(shot.dropAt)
  close(rim.z, g.distance - (cup - ball) / 2)
  close(rim.drop, 0)
  close(shot.point((1 + shot.dropAt) / 2).drop, 0.25)
  const flat = { distance: 4, grade: 0, drift: 0 }
  assert.ok(play({ ...flat, grade: 0.5 }, 0, 4, 0).depth < 0)
  assert.ok(play({ ...flat, grade: -0.5 }, 0, 5, 0).depth > 0)
  const slow = play(green(8), 0, 4, 0)
  const fast = play(green(8), 0, 5.5, 0)
  assert.ok(fast.cupSpeed > slow.cupSpeed)
  assert.ok(fast.lateralAtCup > 0 && fast.lateralAtCup < slow.lateralAtCup)
  const mirror = play(green(2), 0, 5.5, 0)
  for (const t of [0.1, 0.5, 0.9, 1]) {
    close(fast.point(t).x, -mirror.point(t).x)
    close(fast.point(t).z, mirror.point(t).z)
  }
})

test('a lip-out deflects, higher putting skill softens a small error, excessive speed runs past', () => {
  const lip = play(green(1), -0.5, 4, 46)
  assert.ok(lip.lipOut && !lip.holed && lip.lateralAtCup < cup / 2)
  assert.ok(lip.lateral > cup / 2)
  assert.ok(play(green(1), -0.5, 4, 100).holed)
  assert.ok(!play(green(1), -1, 4.5, 0).holed)
  assert.ok(play(green(1), -1, 4.5, 100).holed)
  const fast = play({ distance: 4, drift: 0, grade: 0 }, 0, 5.5, 100)
  assert.ok(!fast.holed && !fast.lipOut && fast.depth > 1 && fast.cupSpeed > 1)
  assert.equal(fast.lateral, 0)
})

test('replays stay on the surface through every miss, with the final position matching feedback', () => {
  for (const d of [0.1, 0.5, 1.7, 4, 15]) {
    for (let week = 1; week <= 12; week++) {
      const g = green(week, d)
      for (let aim = -2; aim <= 2; aim += 0.5) {
        for (const delta of [-1, -0.3, 0, 0.5, 1]) {
          const shot = play(g, aim, Math.max(0.1, d + delta), 46)
          let last = shot.point(0)
          assert.deepEqual(last, { x: 0, z: 0, drop: 0 })
          for (let i = 1; i <= 60; i++) {
            const now = shot.point(i / 60)
            assert.ok(Number.isFinite(now.x) && Number.isFinite(now.z))
            assert.ok(now.z >= last.z && now.drop >= last.drop)
            if (!shot.holed) assert.equal(now.drop, 0)
            last = now
          }
          close(last.x, shot.lateral)
          close(last.z - d, shot.depth)
          close(Math.hypot(last.x, last.z - d), shot.miss)
          assert.equal(last.drop, Number(shot.holed))
        }
      }
    }
  }
})

test('a stroke snapshots its surface and supports clamped seeking in either direction', () => {
  const g = green(1)
  const shot = play(g, -1, 4, 46)
  const frame = shot.point(0.7)
  const finish = shot.point(1)
  g.distance = 0.5
  shot.point(1).z = 100
  assert.deepEqual(shot.point(-1), shot.point(0))
  assert.deepEqual(shot.point(1.2), finish)
  assert.deepEqual(shot.point(0.7), frame)
  assert.equal(green(8, 0).distance, 0.1)
  assert.equal(green(8, 16).distance, 15)
  assert.equal(green(8, 2.26).distance, 2.3)
  assert.throws(() => play(green(2), 1, NaN), RangeError)
  assert.throws(() => play({ distance: 0, drift: 0, grade: 0 }), RangeError)
})

test('follow-up putts keep the displayed centimetre, and the new ruler can reach the cup', () => {
  const { continuation, ruler } = require('./assets/putt-model.js')
  assert.equal(continuation(1, 0.1595).distance, 0.16)
  for (let cm = 4; cm <= 350; cm++) {
    for (let week = 1; week <= 12; week++) {
      const g = continuation(week, cm / 100)
      assert.equal(g.distance, cm / 100)
      const { lo, hi } = ruler(g.distance)
      const power = g.distance + g.grade
      assert.ok(lo >= 0.04 && power >= lo && power <= hi)
      close((power - lo) * 10, Math.round((power - lo) * 10))
      const shot = play(g, -g.drift, power, 0)
      assert.ok(shot.holed && Number.isFinite(shot.duration))
      assert.ok(Number.isFinite(shot.point(shot.dropAt).z))
    }
  }
})
