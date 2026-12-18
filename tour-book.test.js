'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const Golf = require('./engine.js')
const T = require('./assets/tour-match.js')
const B = require('./assets/tour-book.js')

const day = Golf.life.koreaDay(Date.UTC(2026, 11, 30))
const guest = B.storageKey()
const page = new URL('http://localhost:8040/golfer_maker/')
const s = Golf.create()
const start = (seed, d = day) => T.create(s, seed ?? T.dailySeed(d), d, seed == null, 2)
function shoot(r) {
  const i = r.holes.length
  const route = Number(T.course(r, i).par > 3)
  return T.hit(r, { route, club: T.bag(r, i, route)[1], shape: i % 3, aim: 2 - i })
}
function finish(r) {
  while (!T.done(r)) {
    if (!r.holes.length || r.holes.at(-1).strokes) r = shoot(r)
    const power = r.holes.at(-1).green.distance
    r = T.putt(r, r.holes.length % 2 || !power ? null : { aim: -0.5, power })
  }
  return r
}
function shelf() {
  const data = new Map()
  return { getItem: k => data.get(k) ?? null, setItem: (k, val) => data.set(k, val) }
}

test('Anonymous 18-hole cards fit in a messenger link and replay the same strokes on both clients', () => {
  for (const seed of [0xffffffff, 1, null]) {
    const personal = finish(start(seed))
    const encoded = B.encode(personal)
    const url = B.base(page) + encoded
    assert.ok(url.length < 1024)
    assert.equal(B.fragment('  ' + url + ' ', page), encoded)
    assert.equal(B.fragment('https://crazydann.github.io/golfer_maker/index.html' + encoded, page), encoded)
    assert.equal(B.fragment('https://unrelated.example/' + encoded, page), null)
    assert.equal(B.fragment(B.base(page) + '?utm=x' + encoded, page), null)
    const card = B.decode(encoded)
    assert.ok(card)
    assert.ok(!('player' in card))
    assert.deepEqual(card, T.card(personal))
    assert.equal(T.compare(personal, card), 0)
    assert.equal(B.encode({ ...card, name: 'secret', uid: 'secret' }), encoded)
    for (const bad of [encoded + '!', encoded.slice(0, -1), encoded.replace('1.', '2.'),
      encoded.replace('1.', '1.Z'), '#tour=1.' + 'A'.repeat(4000) + '.1']) assert.equal(B.decode(bad), null)
  }
  assert.throws(() => B.encode(start(2)))
})

test('Round shelf protects account changes, partial shots, stale tabs and storage failures', () => {
  const storage = shelf()
  const key = B.storageKey('one', 'one')
  assert.notEqual(key, guest)
  assert.throws(() => B.storageKey('one', 'two'))
  assert.throws(() => B.storageKey(undefined, 'one'))
  assert.throws(() => B.storageKey('one', null))
  const fresh = B.read(storage, key)
  const partial = shoot(start(39))
  const next = B.save(storage, key, fresh, partial, null, day)
  assert.throws(() => B.save(storage, key, fresh, start(42), null, day))
  assert.throws(() => B.save(storage, guest, next, partial, null, day))
  assert.equal(storage.getItem(guest), null)
  const restored = B.read(storage, key)
  assert.deepEqual(restored.rows[0].round, partial)
  const done = finish(partial)
  assert.throws(() => B.save(storage, key, restored, done, T.card(finish(start(43))), day))
  const full = { ...storage, setItem: () => { throw Error('quota') } }
  assert.throws(() => B.save(full, key, restored, done, null, day))
  assert.deepEqual(B.read(storage, key), restored)
  storage.setItem(key, JSON.stringify([[done, '#tour=bad']]))
  assert.throws(() => B.read(storage, key))
})

test('Today stays playable with a full practice queue and cannot be rolled again by a reply or eviction', () => {
  const storage = shelf()
  let snap = B.read(storage, guest)
  const save = (round, other = null) => { snap = B.save(storage, guest, snap, round, other, day) }
  const today = finish(start(null))
  const yesterday = start(null, day - 1)
  assert.equal(B.allowed([], yesterday, day), false)
  assert.equal(B.allowed([], start(36, day + 1), day), false)
  for (let i = 1; i <= B.maxOpen; i++) save(start(i))
  assert.throws(() => save(start(998)))
  save(today)
  assert.throws(() => save(start(null)))
  save(finish(start(1)))
  for (let i = 0; i < B.maxFinished; i++) save(finish(start(100 + i)))
  assert.equal(snap.rows.filter(r => !B.open(r)).length, B.maxFinished)
  const first = snap.rows[0]
  assert.equal(B.find(snap.rows, today).round, today)
  save(today, T.card(today))
  assert.equal(snap.rows[0], first)
  const original = B.find(B.read(storage, guest).rows, today)
  assert.deepEqual(original.round, today)
  assert.deepEqual(original.other, T.card(today))
  assert.equal(B.allowed(snap.rows, original.other, day + 1), true)
})

test('Unfinished daily rounds can be continued after a date change and survive practice activity', () => {
  const storage = shelf()
  let snap = B.read(storage, guest)
  const first = shoot(start(null))
  snap = B.save(storage, guest, snap, first, null, day)
  for (let i = 1; i <= B.maxOpen; ++i) {
    const later = start(null, day + i)
    snap = B.save(storage, guest, snap, later, null, day + i)
    assert.ok(B.find(snap.rows, later))
  }
  assert.equal(snap.rows.length, B.maxOpen)
  assert.equal(B.find(snap.rows, first), undefined)
  const carried = snap.rows.at(-1).round
  const completed = finish(carried)
  snap = B.save(storage, guest, snap, completed, null, day + B.maxOpen)
  assert.deepEqual(B.find(snap.rows, carried).round, completed)
})

test('A v52 shot resumed before the first putt and a common-player replay keep their exact links', () => {
  // Frozen from v52, before short approaches gained partial swings. The
  // 96 m driver route is long by 41.70 m under those original rules.
  const legacy = {
    seed: 143, day: 20110, daily: false, specialty: 0,
    player: { power: 100, control: 100, nerve: 100, touch: 100, ranks: [0, 0, 0] },
    holes: [{
      setup: { club: 9, shape: 0, aim: 0, route: 1 }, par: 4,
      lead: { shots: [235], lie: 'fairway', strokes: 1 },
      result: { x: 5.1, y: 41.7, startX: 4.95, startY: 36.98, curve: -0.92, lie: 'rough',
        miss: 42.01, carry: 132.98, run: 4.72 },
      before: 3, green: { distance: 2.92, drift: -0.5, grade: -0.3 },
    }],
  }
  const storage = shelf()
  storage.setItem(guest, JSON.stringify([[legacy, null]]))
  const snap = B.read(storage, guest)
  const old = snap.rows[0].round
  assert.deepEqual(old, legacy)
  assert.equal(T.valid({ ...old, rules: 2, style: null }), false)
  function complete(r) {
    while (!T.done(r)) {
      const i = r.holes.length
      const route = Number(T.routes(r, i).length > 0)
      r = T.putt(T.hit(r, { club: T.bag(r, i, route)[1], shape: i % 3, aim: 0, route }), null)
    }
    return r
  }
  const original = complete(T.putt(old, null))
  const daily = complete(T.create(null, T.dailySeed(old.day), old.day, true, 0))
  for (const [r, hash] of [
    [original, '2e79affa02d2a35ac137e4cdc070266b2c31c6e8e97e90c178ebdabb5d6d6e26'],
    [daily, '8b9d7917efd65fa1afc670cadd95f951cf7769e2c8e9493c5c100442d65b4478'],
  ]) {
    const link = B.encode(r)
    assert.equal(createHash('sha256').update(link).digest('hex'), hash)
    assert.deepEqual(B.decode(link).holes, r.holes)
  }
  const golfer = Golf.create()
  golfer.stats.fill(100)
  const fresh = complete(T.create(golfer, old.seed, old.day, false, 0))
  assert.notDeepEqual(fresh.holes[0], original.holes[0])
  assert.match(B.encode(fresh), /^#tour=1\.[A-Za-z0-9_-]{780}\.[a-z0-9]{1,7}$/)
  const challenger = B.decode(B.encode(fresh))
  assert.deepEqual(challenger.holes, fresh.holes)
  B.save(storage, guest, snap, original, challenger, old.day)
  assert.deepEqual(B.read(storage, guest).rows, [{ round: original, other: challenger }])
})
