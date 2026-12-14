const test = require('node:test')
const assert = require('node:assert/strict')
const g = require('./engine.js')
const model = require('./assets/approach-model.js')

const day = 86_400_000
const midnight = Date.UTC(2026, 11, 14, 15)
const types = g.signature.types.map((t) => t.id)
const close = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) < tolerance, `${a} ≠ ${b}`)

test('stock approaches preserve the signature result through a complete KST distance and wind cycle', () => {
  let holes = 0
  let recorded = 0
  for (const skill of [0, 45, 100]) {
    const s = g.create()
    s.stats.fill(skill)
    const original = structuredClone(s)
    for (let n = 0; n < 70; n++) {
      const now = midnight + n * day
      for (const id of types) {
        const { bend, drift } = g.signature.target(s, id, now)
        const aim = Math.round(-bend - drift)
        for (const offset of [-3, 0, 3]) {
          if (Math.abs(aim + offset) > 22) continue
          const base = g.signature.attempt(s, id, aim + offset, now)
          const shot = model.play(s, id, base.aim, now)
          for (const key of Object.keys(base)) assert.equal(shot[key], base[key])
          assert.equal(shot.depth, 0)
          assert.equal(shot.miss, Math.abs(base.error))
          assert.equal(shot.holed, shot.miss === 0)
          if (shot.holed) holes++
          const saved = g.signature.record(structuredClone(s), id, base.aim, base.day, now)
          assert.equal(saved, shot.miss <= 3)
          if (saved) recorded++
        }
      }
    }
    assert.deepEqual(s, original)
  }
  assert.ok(holes > 0 && recorded > holes)
})

test('daily near-pin shots use the original signed distance and 10 cm capture radius', () => {
  const s = g.create()
  for (const distance of [100, 105, 115, 120, 130, 135, 140]) {
    for (const error of [-25.6, -3.1, -0.2, -0.1, 0, 0.1, 0.2, 3.1, 23.6]) {
      const shot = model.near(s, distance, error)
      assert.equal(shot.depth, error)
      assert.equal(shot.miss, Math.abs(error))
      assert.equal(shot.holed, Math.abs(error) <= 0.1)
      const z = shot.holed ? distance : distance + error
      close(shot.carry + shot.run, z)
      assert.deepEqual(shot.point(1), { x: 0, y: 0, z })
      for (const t of [0.1, 0.4, 0.6, shot.carryAt, 0.9]) assert.equal(shot.point(t).x, 0)
    }
  }
  assert.equal(model.near(s, Infinity, 0), null)
  assert.equal(model.near(s, 125, NaN), null)
  assert.deepEqual(s, g.create())
})

test('club selection changes depth, launch and rollout without silently correcting lateral aim', () => {
  const s = g.create()
  const weak = model.clubs({ stats: [0] }, 135)
  const strong = model.clubs({ stats: [100] }, 135)
  assert.ok(strong[1].number > weak[1].number)
  for (const id of types) {
    const { distance, bend, drift } = g.signature.target(s, id, midnight)
    const choices = model.clubs(s, distance)
    const shots = choices.map((club, i) => {
      const shot = model.play(s, id, Math.round(-bend - drift), midnight, i)
      assert.equal(shot.club, club.name)
      assert.equal(shot.clubIndex, i)
      assert.equal(shot.depth, club.length - distance)
      assert.equal(shot.miss, Math.round(Math.hypot(shot.depth, shot.error) * 10) / 10)
      assert.equal(shot.miss <= 3, i === 1)
      close(shot.carry + shot.run, club.length)
      return shot
    })
    assert.equal(new Set(shots.map((s) => s.error)).size, 1)
    for (const i of [1, 2]) {
      const prev = shots[i - 1],
        next = shots[i]
      assert.ok(prev.depth > next.depth && prev.run > next.run)
      assert.ok(prev.launch < next.launch && prev.speed > next.speed)
    }
  }
})

test('the flight readout matches the sampled path, including a soft bounce and stop', () => {
  const s = g.create()
  for (const aim of [-22, 0, 22]) {
    for (const index of [0, 1, 2]) {
      const [draw, fade, low] = types.map((id) => model.play(s, id, aim, midnight, index))
      assert.ok(fade.height > draw.height && draw.height > low.height)
      assert.ok(fade.flight > draw.flight && draw.flight > low.flight)
      assert.ok(fade.run < draw.run && draw.run < low.run)
      for (const shot of [draw, fade, low]) {
        const { point, carryAt, flight, height, carry, launch, speed } = shot
        const dt = 1e-7
        const start = point((dt / flight) * carryAt)
        close(Math.hypot(start.x, start.y, start.z) / dt, speed, 1e-4)
        close((Math.atan2(start.y, Math.hypot(start.x, start.z)) * 180) / Math.PI, launch, 1e-4)
        assert.deepEqual(point(0), { x: 0, y: 0, z: 0 })
        assert.equal(point(carryAt / 2).y, height)
        assert.equal(point(carryAt).y, 0)
        assert.equal(point(carryAt).z, carry)
        assert.ok(point(carryAt + 0.03).y > 0)
        assert.deepEqual(point(1), { x: shot.error, y: 0, z: shot.distance + shot.depth })
        let last = point(0)
        for (let i = 1; i <= 240; i++) {
          const p = point(i / 240)
          assert.ok(Number.isFinite(p.x) && p.z > last.z && p.y >= 0 && p.y <= height)
          last = p
        }
        close(point(1 - dt).z, last.z)
      }
    }
  }
})

test('invalid choices cannot create an approach or alter the player', () => {
  const s = g.create()
  for (const club of [-1, 0.5, 3, null, '1', Infinity]) {
    assert.equal(model.play(s, 'draw', 0, midnight, club), null)
  }
  assert.equal(model.play(s, 'draw', 23, midnight), null)
  assert.equal(model.play(s, 'fade', 1, -1), null)
  assert.equal(model.play(s, 'unknown', 1, midnight), null)
  assert.equal(model.play(null, 'draw', 1, midnight), null)
  assert.deepEqual(s, g.create())
})
