const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const Golf = require('./engine.js')

// Exercise the actual browser scripts without a graphics driver.
const context = vm.createContext({ Golf })
for (const part of ['mesh', 'motion', 'head', 'shoes', 'player']) {
  const filename = require.resolve('./assets/swing-' + part + '.js')
  vm.runInContext(fs.readFileSync(filename, 'utf8'), context, { filename })
}
const {
  SwingMesh: M,
  SwingMotion: motion,
  swingPlayer,
} = vm.runInContext('({SwingMesh, SwingMotion, swingPlayer})', context)
const distance = (a, b) => Math.hypot(...M.sub(a, b))

test('one rigid iron and a joined grip through impact, including reverse scrubbing', () => {
  const contact = motion.at(motion.impact)
  const { ball } = motion
  assert.ok(distance(ball, contact.club.sweet) < 3.6)
  assert.ok(motion.iron(-0.005).sweet[0] < ball[0] && motion.iron(0.005).sweet[0] > ball[0])
  const speed = distance(motion.iron(-0.001).sweet, motion.iron(0.001).sweet) / 0.2
  assert.ok(speed > 30 && speed < 45, 'iron speed in m/s')
  let previous = motion.at(0)
  for (let i = 1; i <= 4 * 240; i++) {
    const p = motion.at(i / 240)
    const { grip, hosel, shaft, sweet } = p.club
    assert.ok(Math.abs(distance(grip, hosel) - 88) < 1e-6)
    assert.ok(distance(previous.club.sweet, sweet) < 18)
    for (const [j, arm] of p.arms.entries()) {
      assert.ok(distance(arm.hand, M.along(grip, shaft, -4 * arm.side)) < 1e-6)
      assert.ok(distance(arm.elbow, previous.arms[j].elbow) < 4)
      assert.ok(distance(arm.elbow, p.head) > 14)
    }
    previous = p
  }
  assert.deepEqual(motion.at(motion.impact), contact)
})

test('the pelvis leads the downswing, both shoes remain grounded, and weight finishes on the lead leg', () => {
  const top = motion.at(motion.top),
    impact = motion.at(motion.impact),
    finish = motion.at(motion.finish)
  assert.ok(top.turn < -Math.PI / 2)
  assert.ok(impact.hip[2][0] > impact.shoulders[2][0])
  assert.ok(finish.pelvis[0] > impact.pelvis[0] && finish.legs[1].base[1] > 16)
  for (let i = 0; i <= 360; i++) {
    const { legs } = motion.at(i / 120)
    assert.deepEqual(legs[0].base, top.legs[0].base)
    for (const { shoe, base } of legs) {
      const contact = base[1] + Math.min(shoe[2][1] * 15.15, shoe[2][1] * 20 + shoe[1][1] * 2.35)
      assert.ok(Math.abs(contact) < 1e-5)
    }
  }
})

test('all 24 golfer variants produce complete, finite meshes at each replay stop', () => {
  for (const age of [22, 30, 45, 64])
    for (const gender of ['male', 'female'])
      for (const body of [0, 1, 2]) {
        const player = Object.freeze(Golf.normalizePlayer({ gender, age, body }))
        const trained = motion.form(player, { stats: [92, 86, 74, 95] })
        const build = swingPlayer(player, trained.stats)
        for (const t of [0, motion.top, motion.impact, motion.finish]) {
          const { vertices, indices, count, length } = build(motion.at(t, trained))
          assert.ok(
            count > 0 && count * 9 <= vertices.length && length > 0 && length <= indices.length,
          )
          assert.equal(length % 3, 0)
          assert.ok(vertices.subarray(0, count * 9).every(Number.isFinite))
          assert.ok(indices.subarray(0, length).every((i) => i < count))
        }
      }
})

const Swing = vm.runInContext(
  fs.readFileSync(require.resolve('./assets/swing.js'), 'utf8') + '\n;Swing',
  context,
)
const golfer = Golf.normalizePlayer({ age: 45, gender: 'male' })
const form = (stats, condition = {}, player = golfer) =>
  motion.form(player, { stats, ...condition })
const speed = (profile) =>
  distance(motion.iron(-0.001, profile).sweet, motion.iron(0.001, profile).sweet) / 0.2

test('power, accuracy and endurance affect different phases of the same swing', () => {
  const stats = [45, 46, 46, 38]
  const base = form(stats)
  const power = form([95, 46, 46, 38])
  const control = form([45, 98, 46, 38])
  const endurance = form([45, 46, 46, 95])
  assert.ok(speed(power) > speed(base) * 1.15)
  assert.ok(motion.at(motion.top, power).turn < motion.at(motion.top, base).turn)
  assert.ok(motion.at(motion.top, control).head[0] > motion.at(motion.top, base).head[0])
  assert.ok(
    motion.at(motion.finish, endurance).club.grip[1] > motion.at(motion.finish, base).club.grip[1],
  )
  const spent = form(stats, { energy: 0, life: { fatigue: 100, focus: 0 } })
  assert.ok(speed(spent) < speed(base) && spent.drift > base.drift && spent.tired > base.tired)
  // Putting has its own stroke. Replay data stays stable when a season advances.
  assert.deepEqual(motion.at(1.4, base), motion.at(1.4, form([45, 46, 100, 38])))
  stats[0] = 100
  assert.equal(base.stats[0], 45)
})

test('age, build and personality personalize stance and address with equal mechanics across genders', () => {
  const stats = Golf.create(golfer).stats
  const profile = (changes) => form(stats, {}, { ...golfer, ...changes })
  const stance = (changes) => motion.at(0, profile(changes)).legs[0].base[0]
  assert.ok(stance({ body: 0 }) < stance({ body: 2 }))
  assert.notEqual(stance({ age: 18 }), stance({ age: 80 }))
  const ready = [0, 1, 2].map((personality) => motion.at(0.19, profile({ personality })))
  assert.ok(ready[0].pelvis[0] > ready[1].pelvis[0])
  assert.ok(ready[1].gaze[2][0] > ready[2].gaze[2][0])
  assert.ok(ready[2].club.grip[0] < ready[0].club.grip[0])
  assert.deepEqual(profile({ gender: 'female' }), profile({ gender: 'male' }))
})

test('even extreme profiles keep contact, club length, clearance and joint continuity', () => {
  for (const age of [18, 80])
    for (const value of [0, 100]) {
      const f = form(
        [value, 100 - value, 0, value],
        { energy: value, life: { fatigue: 100 - value, focus: value } },
        { ...golfer, age, body: age === 18 ? 0 : 2, personality: value ? 0 : 2 },
      )
      assert.deepEqual(motion.at(motion.impact, f).club, motion.iron(0))
      assert.ok(
        motion.iron(-0.005, f).sweet[0] < motion.ball[0] &&
          motion.iron(0.005, f).sweet[0] > motion.ball[0],
      )
      let last = motion.at(0, f)
      for (let i = 1; i <= Swing.duration * 240; i++) {
        const p = motion.at(i / 240, f)
        const { grip, hosel, shaft } = p.club
        assert.ok(Math.abs(distance(grip, hosel) - 88) < 1e-6)
        for (const [j, arm] of p.arms.entries())
          assert.ok(distance(arm.elbow, last.arms[j].elbow) < 4)
        for (const point of [p.head, p.chest]) {
          const along = Math.max(0, Math.min(88, M.dot(M.sub(point, grip), shaft)))
          assert.ok(distance(point, M.along(grip, shaft, along)) > 12)
        }
        last = p
      }
    }
})

test('training changes carry and curve but cannot reroll a tournament or move a near-pin result', () => {
  const start = form([45, 46, 46, 38])
  const strong = form([95, 46, 46, 38])
  const trained = form([95, 98, 46, 95])
  for (const hole of [0, 1, 2]) {
    const practice = Swing.shot(hole, start, {})
    assert.ok(Swing.shot(hole, strong, {}).endX > practice.endX)
    assert.ok(Math.abs(Swing.shot(hole, trained, {}).bend) < Math.abs(practice.bend))
    for (const options of [
      { score: -1 },
      { score: 0 },
      { score: 1, aggressive: false },
      ...[-12, 0, 3, 8, 10].map((error) => ({ near: { distance: 120, error } })),
    ]) {
      const first = Swing.shot(hole, start, options)
      const second = Swing.shot(hole, trained, options)
      assert.notEqual(first.loft, second.loft)
      assert.equal(first.endX, second.endX)
      assert.equal(first.endY, second.endY)
      if (options.near?.error === 0) assert.ok(second.target.sunk && second.endX === second.cupX)
    }
  }
})

test('signature shots keep their direction and run even at the extremes of accuracy', () => {
  for (const accuracy of [0, 100]) {
    const profile = form([60, accuracy, 45, 40], { life: { focus: 0 } })
    for (const hole of [0, 1, 2]) {
      const hit = (shape) => Swing.shot(hole, profile, { shape })
      const draw = hit('draw'),
        fade = hit('fade'),
        punch = hit('stinger')
      assert.ok(draw.bend > 0 && fade.bend < 0)
      assert.ok(Math.abs(punch.bend) < Math.min(draw.bend, -fade.bend))
      assert.ok(fade.loft > draw.loft && draw.loft > punch.loft)
      assert.ok(fade.arc.carry > draw.arc.carry && draw.arc.carry > punch.arc.carry)
      assert.ok(fade.arc.run < draw.arc.run && draw.arc.run < punch.arc.run)
      assert.deepEqual(hit('unknown'), hit())
    }
  }
})

test('all signature trajectories preserve tournament, practice and near-pin endpoints', () => {
  const base = form([45, 46, 46, 38])
  const trained = form([95, 98, 46, 95])
  for (const hole of [0, 1, 2]) {
    for (const options of [
      {},
      { score: -1 },
      { score: 0 },
      { score: 1, aggressive: false },
      ...[-8, 0, 3].map((error) => ({ near: { distance: 120, error } })),
    ]) {
      const normal = Swing.shot(hole, base, options)
      for (const shape of ['draw', 'fade', 'stinger']) {
        const shot = Swing.shot(hole, base, { ...options, shape })
        const improved = Swing.shot(hole, trained, { ...options, shape })
        assert.ok(shot.loft < improved.loft && shot.pace < improved.pace)
        assert.notEqual(shot.bend, improved.bend)
        assert.equal(shot.endX, normal.endX)
        assert.equal(shot.endY, normal.endY)
        assert.deepEqual(shot.target, normal.target)
      }
    }
  }
})

test('apparent age changes the rendered golfer while the actual age drives the swing', () => {
  const stats = Golf.create(golfer).stats
  const pose = motion.at(motion.top, form(stats))
  const render = (look) => {
    const player = { ...golfer, look }
    assert.deepEqual(motion.at(motion.top, form(stats, {}, player)), pose)
    const { vertices, count } = swingPlayer(player, stats)(pose)
    return vertices.subarray(0, count * 9)
  }
  assert.deepEqual(render(2), render(undefined))
  assert.notDeepEqual(render(0), render(3))
})

test('the ball clears the skyline, peaks once and stays in frame on every course', () => {
  for (const hole of [0, 1, 2]) {
    for (const value of [0, 45, 100]) {
      const player = form([value, value, 45, value])
      for (const opts of [
        {},
        { score: -1 },
        { score: 0 },
        { score: 1, aggressive: false },
        { near: { pin: [715, 350], distance: 120, error: 0 } },
      ]) {
        const peaks = ['fade', undefined, 'draw', 'stinger'].map((shape) => {
          const shot = Swing.shot(hole, player, { ...opts, shape })
          const points = Array.from({ length: 101 }, (_, i) =>
            Swing.flight(shot, (shot.arc.carry * i) / 100),
          )
          const peak = points.reduce((a, b) => (a.y < b.y ? a : b))
          const at = points.indexOf(peak)
          assert.ok(at > 45 && at < 70)
          assert.ok(peak.y > 58 && peak.y < (shape === 'stinger' ? 270 : 190))
          for (let i = 1; i < points.length; i++) {
            const a = points[i - 1], b = points[i]
            assert.ok(b.x > a.x && b.r < a.r)
            assert.ok(i <= at ? b.y < a.y : b.y > a.y)
          }
          return peak.y
        })
        assert.deepEqual(peaks, [...peaks].sort((a, b) => a - b))
      }
    }
  }
})

test('contact, shrinking hops and roll end exactly at the scored position, even after seeking', () => {
  const player = form([45, 46, 46, 38])
  for (const shape of [undefined, 'fade', 'draw', 'stinger']) {
    const shot = Swing.shot(0, player, { shape, near: { distance: 120, error: 0 } })
    const from = Swing.flight(shot, 0)
    assert.deepEqual([from.x, from.y], [shot.startX, shot.startY])
    const carry = shot.arc.carry
    const run = Swing.landing - Swing.impact - carry
    const roll = (u) => Swing.flight(shot, carry + run * u)
    const height = (p) => p.ground - p.y
    const stop = roll(1)
    assert.deepEqual([stop.x, stop.y], [shot.endX, shot.endY])
    assert.deepEqual(Swing.flight(shot, Swing.duration - Swing.impact), stop)
    assert.equal(height(roll(0)), 0)
    assert.ok(height(roll(0.21)) > height(roll(0.525)) && height(roll(0.525)) > 0)
    assert.equal(height(roll(0.8)), 0)
    assert.ok(roll(0.5).x - roll(0).x > stop.x - roll(0.5).x)
    assert.deepEqual(Swing.flight(shot, -1), from)
  }
})
