const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const Golf = require('./engine.js')

const context = vm.createContext()
for (const part of ['mesh', 'motion']) {
  const filename = require.resolve('./assets/swing-' + part + '.js')
  vm.runInContext(fs.readFileSync(filename, 'utf8'), context, { filename })
}
const { m, mesh } = vm.runInContext('({m: SwingMotion, mesh: SwingMesh})', context)
const player = Golf.normalizePlayer({ age: 45, gender: 'male' })
const profile = (n) => m.form(player, { stats: [n, n, 45, n] })
const distance = (a, b) => Math.hypot(...mesh.sub(a, b))

test('one ordinary training session changes the corresponding studio measurement for every build', () => {
  for (const age of [18, 30, 45, 80])
    for (const body of [0, 1, 2]) {
      const golfer = Golf.normalizePlayer({ age, body })
      const season = Golf.create(golfer)
      const measure = (stats) => m.measure(m.form(golfer, { ...season, stats }))
      const first = measure(season.stats)
      for (const [i, metric] of [
        [0, 'turn'],
        [1, 'open'],
        [3, 'heel'],
      ]) {
        const stats = season.stats.slice()
        stats[i] += Golf.gain(season, i)
        assert.ok(measure(stats)[metric] > first[metric] + 0.7, metric)
      }
    }
})

test('growth changes the club path, hip clearance and weight transfer at successive review stops', () => {
  let last = profile(45)
  for (const next of [profile(55), profile(70)]) {
    const before = (time) => m.at(time, last)
    const after = (time) => m.at(time, next)
    assert.ok(after(m.top).club.grip[1] > before(m.top).club.grip[1] + 4)
    assert.ok(distance(after(m.top).club.sweet, before(m.top).club.sweet) > 10)
    assert.ok(after(m.impact).pelvis[0] > before(m.impact).pelvis[0])
    assert.ok(after(m.impact).pelvis[2] < before(m.impact).pelvis[2])
    assert.deepEqual(after(m.impact).club, before(m.impact).club)
    assert.ok(after(m.finish).pelvis[0] > before(m.finish).pelvis[0])
    assert.ok(after(m.finish).legs[1].base[1] > before(m.finish).legs[1].base[1])
    assert.ok(distance(after(m.finish).club.sweet, before(m.finish).club.sweet) > 8)
    last = next
  }
})

test('studio numbers follow the playback pose smoothly, including across mastery levels', () => {
  let prev
  for (let stat = 0; stat <= 100; stat++) {
    const f = profile(stat)
    const current = m.measure(f)
    const contact = m.at(m.impact, f)
    const heel = m.at(m.finish, f).legs[1].shoe
    assert.equal(current.turn, -m.at(m.top, f).turn / mesh.rad)
    assert.ok(Math.abs(current.heel - Math.acos(heel[1][1]) / mesh.rad) < 1e-8)
    const open = Math.atan2(-contact.hip[0][2], contact.hip[2][2]) / mesh.rad
    assert.ok(Math.abs(current.open - open) < 1e-8)
    const tip = (offset) => m.at(m.impact + offset, f).club.sweet
    assert.ok(Math.abs(current.speed - distance(tip(0.0001), tip(-0.0001)) / 0.02) < 0.025)
    if (prev) {
      for (const key of Object.keys(current)) {
        const delta = current[key] - prev[key]
        assert.ok(delta > 0 && delta < 1, key + ' at ' + stat)
      }
    }
    prev = current
  }
})
