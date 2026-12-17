'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const T = require('./assets/tour-match.js')
const R = require('./assets/tour-review.js')
const { profile, turningPoint, lesson, path, totals } = R.model

// Controlled scores isolate attribution from random execution errors.
function allPars() {
  return { holes: Array.from({ length: T.length }, (_, i) => {
    const h = T.course({ day: 20820, seed: 33 }, i)
    return {
      par: h.par, strokes: h.par, before: h.par - 2, putts: 2,
      lead: { shots: h.shots, strokes: h.lead, lie: 'fairway' },
      setup: { shape: i % 3, route: 0 },
      result: { lie: 'green', x: 5, y: 0, miss: 5 },
      putt: null, green: { distance: 5 }, miss: 1.2,
    }
  }) }
}

test('review finds a late loss and separates tee, approach and putting costs', () => {
  const mine = allPars(), friend = allPars()
  mine.holes[1].strokes++
  mine.holes[1].putts++
  const last = mine.holes[17]
  last.strokes++
  last.before++
  last.lead.strokes++
  last.lead.lie = 'rough'
  assert.deepEqual(totals(friend), [18, 18, 36])
  assert.deepEqual(totals(mine), [19, 18, 37])
  assert.equal(turningPoint(mine, friend).index, 17)
  assert.match(R.tip(mine, friend), /18홀.*페어웨이.*뒤졌/)
  assert.equal(lesson(last, friend.holes[17]).skill, 4)
  last.lead.strokes--
  last.lead.lie = 'fairway'
  last.result.lie = 'sand'
  assert.deepEqual(totals(mine), [18, 19, 37])
  assert.match(R.tip(mine, friend), /그린 공략/)
  assert.equal(lesson(last, friend.holes[17]).skill, 2)
  last.before--
  last.result.lie = 'green'
  last.putts++
  assert.match(R.tip(friend, mine), /퍼트.*앞섰/)
  assert.equal(lesson(last, friend.holes[17]).skill, 3)
  assert.equal(lesson({ ...last, result: { lie: 'green', x: 0, y: -4 } }, null, true).skill, 1)
})

test('gross ties use the same centimetre total as the match, solo reviews compare with par', () => {
  const mine = allPars(), friend = allPars()
  assert.match(R.tip(mine, friend), /같아요/)
  mine.holes[4].result.miss = 6.12
  mine.holes[15].result.miss = 4.98
  const point = turningPoint(mine, friend)
  assert.equal(point.index, 4)
  assert.equal(point.distance, T.compare(mine, friend))
  assert.match(R.tip(mine, friend), /1.10m 더 멀었/)
  mine.holes[2].strokes++
  assert.equal(turningPoint(mine).index, 2)
  assert.match(R.tip(mine), /파3에서 4타/)
})

test('par-five coaching distinguishes a two-on advantage from a failed attempt', () => {
  const layup = allPars()
  const attack = allPars()
  const hole = attack.holes[7]
  hole.lead = { shots: [245], lie: 'fairway', strokes: 1 }
  hole.before--
  hole.strokes--
  assert.equal(lesson(layup.holes[7], hole).skill, 1)
  assert.equal(totals(attack)[0], 17)
  hole.result.lie = 'sand'
  hole.before++
  hole.strokes++
  assert.match(lesson(hole, layup.holes[7]).note, /레이업/)
})

test('only own completed cards inside the window count, with observed green rates guiding the next specialty', () => {
  const mine = allPars()
  assert.equal(R.suggest([]), null)
  assert.equal(R.tag([{ holes: mine.holes.slice(0, 17) }]), '')
  assert.equal(R.tag([mine]), '무결점 라운드')
  const sample = allPars()
  sample.holes[0].strokes++
  for (const h of sample.holes) {
    if (h.setup.shape !== 2) h.result.lie = 'rough'
  }
  const partial = allPars()
  delete partial.holes.at(-1).strokes
  const shelf = [partial, ...Array(20).fill(sample), mine]
  const raw = JSON.stringify(shelf)
  const stats = profile(shelf)
  assert.equal(stats.count, 20)
  assert.equal(stats.awards[0].earned, false)
  assert.equal(stats.routes, 280)
  assert.equal(stats.shots[2].hits, 120)
  assert.equal(R.suggest(shelf), 2)
  assert.equal(JSON.stringify(shelf), raw)
  sample.holes.forEach((h, i) => { h.setup.shape = i < 2 ? 2 : 0 })
  sample.holes.forEach((h, i) => { h.result.lie = i < 2 ? 'green' : 'rough' })
  assert.equal(R.suggest([sample]), null, 'two hits are still too few')
})

test('putting title requires actual manual one-putts from at least three metres', () => {
  const mine = allPars()
  mine.holes.forEach(h => { h.putts = 1; h.strokes-- })
  const award = () => profile([mine]).awards.find(a => a.name === '그린 리더')
  assert.equal(award().value, 0)
  for (const h of mine.holes.slice(0, 5)) h.putt = { aim: 0, power: 5 }
  mine.holes[4].green.distance = 2.99
  assert.equal(award().earned, false)
  mine.holes[4].green.distance = 3
  assert.equal(award().earned, true)
})

test('flight curves join the saved landing points and follow the run, including no-roll hazards', () => {
  const r = { startX: 2, startY: -2, x: 3, y: 8, curve: 1, carry: 120 }
  const d = path(r, 51)
  const [x, y, cx, cy, ex, ey] = d.slice(1).replace('Q', '').split(' ').map(Number)
  assert.ok(Number.isFinite(x) && Number.isFinite(y))
  assert.equal(ex, r.startX)
  assert.equal(ey, -r.startY)
  assert.ok(Math.abs((ex - cx) / (cy - ey) - 0.1) < 1e-8)
  assert.doesNotMatch(path({ ...r, y: -2, x: 2 }, 51), /NaN|Infinity/)
})
