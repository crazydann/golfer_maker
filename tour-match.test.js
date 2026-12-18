'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const Golf = require('./engine.js')
const F = require('./assets/field-duel.js').model
const styles = require('./assets/play-styles.js')
const T = require('./assets/tour-match.js')
const day = Golf.life.koreaDay(Date.UTC(2026, 11, 17))
const personal = (seed = 1, specialty = 1) => T.create(Golf.create(), seed, day, false, specialty)
const daily = (s, d = day) => T.create(s, T.dailySeed(d), d, true, 1)
const setup = (r, i = r.holes.length, route = 0) =>
  ({ club: T.bag(r, i, route)[1], shape: 1, aim: -2, route })
const first = (seed, route = 0) => {
  const r = personal(seed)
  return T.hit(r, setup(r, 0, route))
}
function round(r, end = T.length) {
  while (r.holes.length < end) {
    const i = r.holes.length
    const route = T.course(r, i).par === 3 ? 0 : i % 2
    const next = T.hit(r, { ...setup(r, i, route), shape: i % 3, aim: -12 + i })
    const { green } = next.holes[i]
    r = T.putt(next, green.distance && i % 2 ? { aim: 0.5, power: green.distance + 0.1 } : null)
  }
  return r
}

test('A regulation round has two par-36 nines and 18 distinct flag and hazard layouts', () => {
  const r = personal()
  const holes = Array.from({ length: T.length }, (_, i) => T.course(r, i))
  assert.equal(T.length, 18)
  assert.equal(T.par, 72)
  for (const nine of [holes.slice(0, 9), holes.slice(9)]) {
    assert.deepEqual([3, 4, 5].map(par => nine.filter(h => h.par === par).length), [2, 5, 2])
    assert.equal(nine.reduce((sum, h) => sum + h.par, 0), 36)
  }
  assert.equal(new Set(holes.map(h => JSON.stringify([h.green, h.sand, h.water]))).size, 18)
  for (const [i, h] of holes.entries()) {
    assert.equal(h.lead, h.par - 3)
    assert.equal(h.shots.reduce((sum, shot) => sum + shot, h.distance), h.length)
    const pin = F.land(h, { x: 0, y: 0, distance: h.distance, curve: 0, roll: 0,
      sigmaX: 1, sigmaY: 1 }, 0, 0)
    assert.equal(pin.lie, 'green')
    const routes = T.routes(r, i)
    if (h.par === 3) assert.deepEqual(routes, [])
    else {
      assert.ok(routes[1].risk > routes[0].risk)
      const bold = T.course(r, i, 1)
      assert.equal(bold.length, h.length)
      if (i === 7 || i === 17) {
        assert.equal(routes[1].name, '투온 도전')
        assert.equal(bold.shots.length, 1)
        assert.ok(bold.distance >= 160 && bold.distance <= 181)
      } else {
        assert.equal(bold.shots.length, h.shots.length)
        assert.ok(bold.distance < h.distance)
      }
      assert.equal(routes[1].distance, bold.distance)
      assert.equal(bold.shots.reduce((sum, shot) => sum + shot, bold.distance), h.length)
    }
  }
})

test('The Korean quarter changes actual wind, run and length only on the first day of the next cup', () => {
  const midnight = Date.UTC(2028, 2, 31, 15)
  const previous = Golf.life.koreaDay(midnight - 1)
  const d = Golf.life.koreaDay(midnight)
  assert.equal(T.season(previous).end, previous)
  assert.equal(T.season(d).start, d)
  const rounds = Array.from({ length: 4 }, (_, q) =>
    T.create(Golf.create(), 1, Date.UTC(2028, q * 3, 1) / 86400000, false, 1))
  const [winter, wet, long, head] = rounds.map(r => T.course(r, 0))
  assert.equal(Math.abs(winter.cross), Math.abs(wet.cross) + 2)
  assert.equal(head.tail, wet.tail - 3)
  assert.equal(long.length, wet.length + 7)
  const p = setup(rounds[1])
  const dry = T.plan(rounds[0], 0, p)
  const rain = T.plan(rounds[1], 0, p)
  assert.equal(rain.roll, dry.roll * 0.75)
  assert.ok(Math.abs((rain.distance - rain.roll) - (dry.distance - dry.roll)) < 1e-9)
  assert.equal(T.season(day).end + 1, Date.UTC(2027, 0, 1) / 86400000)
})

test('A specialty tightens its own dispersion or run. Growth and short-game touch stay frozen', () => {
  for (let shape = 0; shape < 3; shape++) {
    const r = personal(44, shape)
    const pick = { ...setup(r), shape }
    const normal = T.plan(personal(44, (shape + 1) % 3), 0, pick)
    const skilled = T.plan(r, 0, pick)
    if (shape === 0) assert.equal(skilled.sigmaX, normal.sigmaX * 0.8)
    if (shape === 1) assert.equal(skilled.sigmaY, normal.sigmaY * 0.8)
    if (shape === 2) assert.equal(skilled.roll, normal.roll - 4)
    assert.notDeepEqual(T.hit(r, pick), null)
  }
  const s = Golf.create()
  const r = T.create(s, 1, day, false, 1)
  s.stats.fill(98)
  s.signature = { book: { fade: { count: 12, sessions: 12 } } }
  const expert = T.create(s, 1, day, false, 1)
  assert.deepEqual(r, personal())
  assert.deepEqual(expert.player.ranks, [0, 4, 0])
  assert.ok(T.plan(expert, 0, setup(expert)).sigmaX < T.plan(r, 0, setup(r)).sigmaX)
  assert.ok(T.routes(expert, 0)[1].risk < T.routes(r, 0)[1].risk)
  assert.deepEqual(T.course(r, 0), T.course(expert, 0))
})

test('Routes trade a shorter approach for real trouble. The forecast includes every preceding stroke', () => {
  const safe = first(26).holes[0]
  const bold = first(26, 1).holes[0]
  assert.equal(safe.lead.lie, 'fairway')
  assert.equal(bold.lead.lie, 'rough')
  assert.equal(bold.lead.strokes, 2)
  assert.equal(first(2, 1).holes[0].lead.lie, 'water')
  assert.equal(first(2, 1).holes[0].lead.strokes, 3)
  assert.notDeepEqual(safe.result, bold.result)
  const r = personal(26)
  const forecast = T.forecast(r, 1, setup(r, 1, 1))
  assert.ok(forecast.strokes > 4 && forecast.strokes < 8)
  assert.ok(Math.abs(forecast.water + forecast.rough + forecast.sand + forecast.green - 1) < 1e-8)
  assert.notDeepEqual(forecast, T.forecast(r, 1, setup(r, 1)))
  assert.deepEqual(forecast, T.forecast(r, 1, setup(r, 1, 1)))
})

test('The long-iron route on a reachable par five can finish in three with a real eagle putt', () => {
  const r = round(personal(59), 7)
  const approach = T.hit(r, { club: 4, shape: 1, aim: -14, route: 1 })
  const h = approach.holes[7]
  assert.equal(h.par, 5)
  assert.equal(h.lead.strokes, 1)
  assert.equal(h.result.lie, 'green')
  assert.equal(h.before, 2)
  assert.equal(h.green.distance, 2.8)
  const result = T.putt(approach, null)
  assert.equal(result.holes[7].strokes, 3)
  assert.equal(T.roll(result, 7).holed, true)
  assert.equal(T.card(round(result)).holes[7].strokes, 3)
  assert.equal(T.hit(round(personal(59), 2), { club: 4, shape: 1, aim: -14, route: 1 }), null)
})

test('Recovery, chip-in and return putt count actual strokes, with one water penalty', () => {
  for (const [seed, lie, cost] of [[1, 'green', 1], [6, 'rough', 2], [7, 'water', 3], [11, 'sand', 2]]) {
    const a = first(seed)
    const h = a.holes[0]
    assert.equal(h.result.lie, lie)
    assert.equal(h.before, h.lead.strokes + cost)
    assert.equal(h.result.run, Math.round((h.result.y - h.result.startY) * 100) / 100)
    if (lie === 'green') assert.equal(h.green.distance, h.result.miss)
    const b = T.putt(a, null)
    assert.deepEqual(b, T.putt(JSON.parse(JSON.stringify(a)), null))
    assert.equal(b.holes[0].strokes, h.before + b.holes[0].putts)
    assert.equal(T.roll(b, 0).holed, b.holes[0].putts === 1)
  }
  const chip = first(1050)
  assert.equal(chip.holes[0].green.distance, 0)
  assert.equal(T.putt(chip, { aim: 0, power: 0.1 }), null)
  const result = T.putt(chip, null)
  assert.equal(result.holes[0].putts, 0)
  assert.equal(result.holes[0].strokes, result.holes[0].before)
  assert.equal(T.roll(result, 0), null)
})

test('A line and pace decision can hole the putt and cannot reroll the next tee shot', () => {
  const shot = first(11)
  const original = structuredClone(shot)
  const { distance, drift, grade } = shot.holes[0].green
  const read = T.putt(shot, { aim: -drift, power: distance + grade + 0.2 })
  const over = T.putt(shot, { aim: 2, power: distance + 1 })
  assert.equal(read.holes[0].putts, 1)
  assert.ok(over.holes[0].putts > 1)
  assert.equal(T.roll(read, 0).point(1).drop, 1)
  assert.equal(T.roll(over, 0).point(1).drop, 0)
  assert.deepEqual(T.hit(read, setup(read)).holes[1], T.hit(over, setup(over)).holes[1])
  assert.deepEqual(shot, original)
})

test('Only valid next actions advance an immutable round. Reloading at the turn reproduces the back nine', () => {
  const r = personal(0xffffffff)
  const a = T.hit(r, setup(r))
  assert.equal(T.putt(r, null), null)
  assert.equal(T.hit(a, setup(a)), null)
  assert.equal(T.putt(a, { aim: 1.1, power: a.holes[0].green.distance }), null)
  assert.equal(T.putt(a, { aim: 1, power: Infinity }), null)
  assert.equal(T.putt(a, { aim: 1, power: a.holes[0].green.distance + 1.51 }), null)
  assert.equal(T.putt(T.putt(a, null), null), null)
  for (const bad of [{ aim: 19 }, { shape: 3 }, { club: 0 }, { route: null }])
    assert.equal(T.hit(r, { ...setup(r), ...bad }), null)
  const par3 = round(r, 2)
  assert.equal(T.hit(par3, setup(par3, 2, 1)), null)
  const turn = round(r, 9)
  assert.equal(T.card(turn), null)
  assert.equal(T.done(turn), false)
  const resumed = round(JSON.parse(JSON.stringify(turn)))
  assert.deepEqual(resumed, round(r))
  assert.ok(T.valid(resumed) && T.done(resumed))
  assert.equal(T.hit(resumed, setup(r)), null)
  assert.equal(T.putt(resumed, null), null)
  assert.equal(T.valid(null), false)
  assert.equal(T.valid({ ...r, holes: [null] }), false)
  for (const mutate of [
    x => x.holes[0].strokes++,
    x => x.holes[1].result.x++,
    x => x.holes[2].execution = {},
    x => x.holes[4].lead.strokes++,
    x => x.player.ranks[1] = 8,
  ]) {
    const altered = structuredClone(turn)
    mutate(altered)
    assert.equal(T.valid(altered), false)
  }
})

test('Daily cards require the common seed and player. The only shared payload is 18 sets of choices', () => {
  const s = Golf.create()
  s.stats.fill(100)
  assert.deepEqual(daily(s), daily(null))
  assert.notEqual(T.dailySeed(day), T.dailySeed(day + 1))
  assert.equal(T.create(s, 1, day, true, 1), null)
  const a = round(daily(null))
  const b = round(daily(s))
  assert.deepEqual(a.holes, b.holes)
  assert.equal(T.compare(a, b), 0)
  const packed = T.pack(a)
  assert.ok(packed.every(row => row.length === 6))
  assert.deepEqual(T.unpack(a, packed).holes, a.holes)
  assert.equal(T.unpack({ ...a, day: day + 1 }, packed), null)
  a.player.power++
  assert.equal(T.valid(a), false)
  assert.deepEqual(daily(null).player, F.standard)
})

test('Personal cards expose only shots and decisions. Replays, gross and tie-breaking centimetres survive transport', () => {
  let previous
  for (let seed = 1; seed <= 24; seed++) {
    const r = round(personal(seed, seed % 3))
    const packed = T.pack(r)
    assert.ok(packed.every(row => row.length === 16))
    assert.ok(packed.flat().every(n => n === null || (Number.isInteger(n) && Math.abs(n) < 32768)))
    const card = T.unpack(r, JSON.parse(JSON.stringify(packed)))
    assert.deepEqual(Object.keys(card).sort(), ['daily', 'day', 'holes', 'seed', 'specialty'])
    assert.deepEqual(card, T.card(r))
    assert.deepEqual(card.holes, r.holes)
    assert.equal(T.compare(r, card), 0)
    if (previous) assert.equal(T.compare(r, previous), T.compare(card, T.card(previous)))
    previous = r
  }
  const card = T.card(previous)
  const rival = structuredClone(card)
  rival.holes[0].result.miss += 0.01
  assert.equal(T.compare(card, rival), -1)
  rival.holes[1].strokes--
  assert.ok(T.compare(card, rival) > 0)
  for (const mutate of [
    p => p.pop(), p => p[0].push(4), p => p[1][0] = '7', p => p[0][5] = 2,
    p => p[2][5] = 1, p => p[2][15] = 1, p => p[1][6] = 25001, p => p[3][12] = 3200,
    p => p[0][13] = 201, p => p[1][14] = -1, p => p[2][11] = -1,
  ]) {
    const altered = T.pack(card)
    mutate(altered)
    assert.equal(T.unpack(card, altered), null)
  }
})

test('A delayed challenger uses current training form on the host’s original season course', () => {
  const s = Golf.create()
  s.journey = { training: { skills: { 1: { level: 10, day } } } }
  const then = T.create(s, 27, day, false, 1)
  const joined = T.create(s, 27, day, false, 1, day + 21)
  assert.deepEqual(joined.player, F.profile(s, day + 21))
  assert.equal(then.player.power - joined.player.power, 2)
  assert.deepEqual(T.course(then, 7, 1), T.course(joined, 7, 1))
  assert.equal(T.create(s, 27, day, false, 1, day - 1), null)
})

test('All five styles follow the current par or selected route from forecast to putt', () => {
  const d = 21100, seed = 742854
  const s = Golf.create()
  const log = { skills: Array.from({ length: 5 }, () => ({ level: 50, day: d })) }
  s.journey = { training: log }
  for (let date = d - 100; date < d; date++)
    for (const source of ['near', 'putt', 'shot', 'lesson', 'hole']) styles.record(log, source, date)
  const neutral = T.create(s, seed, d, false, 0)
  for (let index = 0; index < 5; index++) {
    assert.ok(styles.select(log, index, d + index))
    const r = T.create(s, seed, d, false, 0, d + index)
    assert.deepEqual(r.style, { index, rank: 5 })
    assert.deepEqual(r.player, neutral.player)
    assert.deepEqual(daily(s, d), daily(null, d))
    // Par 4, par 5, par 3. A par 3 has no selectable tee route.
    for (const i of [0, 1, 2]) {
      const par = T.course(r, i).par
      for (const route of par === 3 ? [0] : [0, 1]) {
        const activated = [par === 4, par === 3, par === 5, route === 1, par !== 3 && route === 0][index]
        const expected = structuredClone(neutral)
        if (activated) expected.player[index === 3 ? 'nerve' : 'control'] += 5
        const pick = setup(r, i, route)
        assert.equal(Boolean(T.styleBonus(r, i, route)), activated)
        assert.deepEqual(T.forecast(r, i, pick), T.forecast(expected, i, pick))
        assert.deepEqual(T.routes(r, i)[route], T.routes(expected, i)[route])
        const play = start => T.putt(T.hit(round(start, i), pick), null).holes[i]
        assert.deepEqual(play(r), play(expected))
      }
    }
    const completed = round(r)
    assert.deepEqual(T.card(completed).holes, completed.holes)
    assert.ok(!('style' in T.card(completed)))
  }
  for (const patch of [
    { rules: 3 }, { style: { index: 5, rank: 1 } }, { style: { index: 0, rank: 6 } },
    { rules: undefined, style: { index: 0, rank: 2 } }, { style: { index: 0, rank: 2, name: 'x' } },
  ]) assert.equal(T.valid({ ...neutral, ...patch }), false)
  assert.equal(T.valid({ ...daily(null, d), rules: 2, style: null }), false)
})

test('The 96 m driver route is playable at every power, including the strongest golfer', () => {
  for (const [power, original] of [[45, 65.75], [75, 16.77], [100, 2.39]]) {
    const s = Golf.create()
    s.stats = [power, 100, 100, 100]
    const current = T.create(s, 143, 20110, false, 0)
    const { rules, style, ...legacy } = current
    const h = T.course(current, 0, 1)
    assert.equal(h.distance, 96)
    function best(r) {
      let green = 0, shortest = Infinity, pick
      for (const club of T.bag(r, 0, 1)) for (let shape = 0; shape < 3; shape++) {
        for (let aim = -18; aim <= 18; aim++) {
          const setup = { club, shape, aim, route: 1 }
          const plan = T.plan(r, 0, setup)
          shortest = Math.min(shortest, plan.distance)
          // Only the landing distribution matters in the 333-choice sweep.
          const stats = F.forecast(r.player, h, plan, () => 0)
          if (stats.green > green) { green = stats.green; pick = setup }
        }
      }
      assert.equal(T.forecast(r, 0, pick).green, green)
      return { green, shortest, swing: T.plan(r, 0, pick).swing }
    }
    const before = best(legacy), after = best(current)
    assert.equal(Math.round(before.green * 10000) / 100, original)
    assert.equal(before.swing, 100)
    assert.ok(before.shortest > h.distance && after.shortest < h.distance)
    assert.ok(after.swing < 100 && after.green > .85 && after.green < .97)
  }
})

test('In different seasons either driver or wood can be the better first-hole plan', () => {
  const winners = new Set()
  const s = Golf.create()
  s.stats.fill(100)
  for (const [seed, d] of [[143, 20110], [1, 20183], [26, 20285], [56, 20377]]) {
    const r = T.create(s, seed, d, false, 0)
    const costs = T.routes(r, 0).map((_, route) => {
      let cost = Infinity
      for (const club of T.bag(r, 0, route)) for (let shape = 0; shape < 3; shape++) {
        const pick = { club, route, shape, aim: 0 }
        pick.aim = Math.round(-T.plan(r, 0, pick).x)
        cost = Math.min(cost, T.forecast(r, 0, pick).strokes)
      }
      return cost
    })
    winners.add(costs.indexOf(Math.min(...costs)))
  }
  assert.equal(winners.size, 2)
})
