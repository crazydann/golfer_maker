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
        const build = swingPlayer(Object.freeze(Golf.normalizePlayer({ gender, age, body })))
        for (const t of [0, motion.top, motion.impact, motion.finish]) {
          const { vertices, indices, count, length } = build(motion.at(t))
          assert.ok(
            count > 0 && count * 9 <= vertices.length && length > 0 && length <= indices.length,
          )
          assert.equal(length % 3, 0)
          assert.ok(vertices.subarray(0, count * 9).every(Number.isFinite))
          assert.ok(indices.subarray(0, length).every((i) => i < count))
        }
      }
})
