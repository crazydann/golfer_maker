'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { model: M } = require('./assets/field-duel.js')
const Golf = require('./engine.js')
const day = Golf.life.koreaDay(Date.UTC(2026, 11, 30))
const setup = (p, h, shape = 0, aim = 0) => ({ club: M.bag(p, h)[1], shape, aim })

test('The real flight and shot forecast agree for the same weather and selected strategy', () => {
  const p = M.standard
  for (let id = 0; id < 3; id++) {
    const h = M.course(id)
    const target = M.plan(p, h, setup(p, h, id))
    const f = M.forecast(p, h, target)
    const count = { green: 0, sand: 0, water: 0, rough: 0 }
    const trials = 20000
    for (let seed = 0; seed < trials; seed++) {
      const shot = M.play(h, target, seed)
      count[shot.lie]++
      const offset = { green: 0, rough: 30000, sand: 40000, water: 50000 }[shot.lie]
      assert.equal(shot.score, offset + Math.min(9999, Math.round(shot.miss * 100)))
      assert.ok(Number.isInteger(shot.score) && shot.score >= 0 && shot.score <= 65535)
    }
    for (const [lie, n] of Object.entries(count))
      assert.ok(Math.abs(n / trials - f[lie]) < 0.025, JSON.stringify({ lie, n, f }))
    assert.ok(f.strokes > 2 && f.strokes < 6)
  }
})

test('The pin, water, and bunkers are at the plotted coordinates. Carry can clear a hazard', () => {
  const h = M.course(1)
  const hit = (x, y, roll) => M.land(h, { x, y, distance:h.distance + y, roll, curve:0, sigmaX:1, sigmaY:1 }, 0, 0)
  assert.equal(hit(0, 0, 1).score, 0)
  assert.equal(hit(0, 2.1, 2).score, 210)
  assert.equal(hit(30, 0, 1).lie, 'rough')
  assert.equal(hit(h.sand[0][0], h.sand[0][1], 1).lie, 'sand')
  assert.equal(hit(0, 0, 11).lie, 'water')
  assert.equal(hit(0, 0, 11).run, 0)
  assert.equal(hit(0, 1, 2).lie, 'green')
  const bunker = hit(-16, 18, 15)
  assert.equal(bunker.lie, 'sand')
  assert.ok(bunker.run > 0 && bunker.run < 15)
})

test('Growth narrows the ellipse and signatures improve only the chosen shot shape', () => {
  const golfer = Golf.create()
  const advanced = structuredClone(golfer)
  advanced.stats = [95, 95, 95, 95]
  advanced.journey = { training: { skills: Array.from({ length: 5 }, () => ({level: 35, day})) } }
  advanced.signature = { book: { draw: { count: 10, sessions: 12 } } }
  const p = M.profile(golfer, day), q = M.profile(advanced, day)
  assert.deepEqual(q.ranks, [4, 0, 0])
  const h = M.course(0)
  const early = M.plan(p, h, setup(p,h))
  const late = M.plan(q, h, setup(q,h))
  const fade = M.plan(q, h, setup(q,h,1))
  const idle = M.plan(M.profile(advanced,day + 15), h, setup(q,h))
  assert.ok(late.sigmaX < early.sigmaX && late.sigmaY < early.sigmaY && late.tail < early.tail)
  assert.ok(late.sigmaX < fade.sigmaX && late.sigmaX < idle.sigmaX)
  assert.deepEqual(golfer, Golf.create())
})

test('All daily players get the same error for the same choice and can change their strategy', () => {
  const p = M.standard
  const h = M.course(day), s = setup(p,h)
  const rng = day ^ 0x397146f5
  const a = M.plan(p,h,s)
  const b = M.plan(p,h,{ ...s, shape:1 })
  const c = M.plan(p,h,{ ...s, shape:2 })
  const d = M.plan(p,h,{ ...s, aim:6 })
  const e = M.plan(p,h,{ ...s, club:s.club + 1 })
  assert.ok(b.x > a.x && c.roll > a.roll && e.y < a.y)
  assert.equal(d.x - a.x, 6)
  assert.deepEqual(M.play(h,a,rng), M.play(M.course(day),M.plan(p,h,s),rng))
  assert.notDeepEqual(M.play(h,a,rng), M.play(h,d,rng))
  assert.notDeepEqual(M.forecast(p,h,a), M.forecast(p,h,b))
})

test('Club stats keep one comparison snapshot and do not copy player or private season data', () => {
  const player = M.profile(Golf.create(),day)
  const record = { clubs: [] }
  M.recordClub(record, { club:7 }, { lie:'green', score:90 }, day, player)
  M.recordClub(record, { club:7 }, { lie:'rough', score:31800 }, day + 3, M.standard)
  assert.equal(record.snapshot.day, day)
  assert.deepEqual(record.clubs[7], { count:2, green:1, total:1890 })
  assert.deepEqual(Object.keys(record.snapshot.player).sort(), ['control','nerve','power','ranks','touch'])
  assert.ok(M.valid(JSON.parse(JSON.stringify(record))))
  for (const bad of [null, [], { clubs: 'x' }, { clubs: [], daily: { day, score: 50111, lie:'green' } },
    { clubs: [], snapshot: { day, player: { ...player, ranks: ['4',1,2] } } }]) assert.ok(!M.valid(bad))
})
