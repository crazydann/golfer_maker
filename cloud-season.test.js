'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const golf = require('./engine.js')
const book = require('./assets/online-book.js')
const cloud = require('./assets/cloud-season.js')
const game = golf.create({ name: '유진', age: 47, gender: 'female', personality: 2, look: 1 })
const local = JSON.stringify({ game, sound: false, graduates: [], session: 'browser-only' })
const seat = uid => book.begin([], game, '0123456789abcdef0123456789abcdef', uid, 5, 1777788777777)

test('a member backup keeps a resumable golfer and only that member’s private online seats', () => {
  const entry = book.play(seat('ash'), 0, 1, true)
  const packed = cloud.pack(local, [seat('oak'), entry], 'ash')
  assert.deepEqual(cloud.parse(packed, 'ash'), { game, graduates: [], rooms: [entry] })
  assert.throws(() => cloud.parse(packed, 'oak'))
  assert.equal(packed.includes('browser-only'), false)
  assert.equal(packed.includes('"sound"'), false)
  assert.equal(cloud.pack(null, [], 'ash'), null)
})

test('a stale, foreign or missing revision never silently replaces either existing season', () => {
  const cloudCopy = { data: 'old', rev: 2 }
  const base = { uid: 'ash', rev: 2 }
  assert.equal(cloud.decision('old', cloudCopy, null, 'ash'), 'same')
  assert.equal(cloud.decision(null, cloudCopy, null, 'ash'), 'restore')
  assert.equal(cloud.decision(null, null, null, 'ash'), 'empty')
  assert.equal(cloud.decision('guest', null, null, 'ash'), 'upload')
  assert.equal(cloud.decision('guest', cloudCopy, null, 'ash'), 'choose')
  assert.equal(cloud.decision('new', cloudCopy, base, 'ash'), 'upload')
  assert.equal(cloud.decision('new', cloudCopy, base, 'oak'), 'choose')
  assert.equal(cloud.decision('new', null, base, 'ash'), 'choose')
  assert.equal(cloud.decision('new', { ...cloudCopy, rev: 3 }, base, 'ash'), 'choose')
})

test('a damaged or incompatible cloud copy is rejected before local replacement', () => {
  const backup = JSON.parse(cloud.pack(local, [], 'ash'))
  for (const bad of [
    { version: 3 }, { rooms: [null] }, { graduates: 'none' },
    { game: { ...game, phase: 'bogus' } }, { game: { ...game, stats: [1, 2] } },
    { game: { ...game, week: 16 } }, { game: { ...game, message: '<div>' } },
    { game: { ...game, constructor: 'unexpected' } },
  ]) assert.throws(() => cloud.parse(JSON.stringify({ ...backup, ...bad }), 'ash'))
})

const keys = { season: 'season-ash', book: 'online-ash', revision: 'revision-ash' }
const prior = {
  season: local, book: JSON.stringify([seat('ash')]), revision: JSON.stringify({ uid: 'ash', rev: 1 }),
}
const replacement = {
  season: JSON.stringify({ game: { ...game, week: 2 }, graduates: [] }), book: '[]',
  revision: JSON.stringify({ uid: 'ash', rev: 2 }),
}
const initial = () => new Map(Object.entries(keys).map(([field, key]) => [key, prior[field]]))
const storage = (store, before = () => {}) => ({
  getItem: key => store.get(key) ?? null,
  setItem(key, value) { before(key); store.set(key, value) },
  removeItem(key) { before(key); store.delete(key) },
})
function assertSet(store, expected) {
  for (const [field, key] of Object.entries(keys)) assert.equal(store.get(key), expected[field])
  assert.equal(store.has(cloud.journal('ash')), false)
}

test('restoring a first season preserves private seats already moved to this owner', () => {
  const store = initial()
  store.delete(keys.season)
  const restore = rooms => cloud.replace(storage(store), 'ash', keys,
    { ...replacement, book: JSON.stringify(rooms) })
  assert.throws(() => restore([seat('oak')]), /identity/)
  assert.throws(() => restore([book.play(seat('ash'), 0, 1, true)]), /conflict/)
  assert.equal(store.get(keys.book), prior.book)
  assert.equal(store.has(cloud.journal('ash')), false)
  const second = book.begin([], game, '123456789abcdef0123456789abcdef0', 'ash', 5, 1777788777777)
  restore([second])
  assert.deepEqual(JSON.parse(store.get(keys.book)), [second, seat('ash')])
  assert.equal(store.get(keys.season), replacement.season)
})

test('a failed restore at any write leaves the entire old golfer, online book and revision retriable', () => {
  for (let failure = 1; failure <= 6; failure++) {
    const store = initial()
    store.set('gm-previous-ash', 'earlier backup')
    let writes = 0
    const disk = storage(store, () => { if (++writes === failure) throw Error('quota') })
    assert.throws(() => cloud.replace(disk, 'ash', keys, replacement), /quota/)
    assertSet(store, prior)
    if (failure < 6) assert.equal(store.get('gm-previous-ash'), 'earlier backup')
    cloud.replace(disk, 'ash', keys, replacement)
    assertSet(store, replacement)
    const backup = JSON.parse(store.get('gm-previous-ash'))
    assert.equal(backup.previous, prior.season)
    assert.deepEqual(backup.rooms, [seat('ash')])
  }
})

test('a cold start at every restore boundary recovers only this member, including an interrupted rollback', () => {
  const store = initial(), cuts = []
  cloud.replace(storage(store, () => cuts.push(new Map(store))), 'ash', keys, replacement)
  assert.equal(cuts.length, 6)
  for (const cut of cuts) {
    const disk = storage(cut)
    assert.equal(cloud.recover(disk, 'oak', keys), false)
    if (cut.get(keys.book) === '[]') {
      const full = storage(cut, key => { if (key === keys.book) throw Error('full') })
      assert.throws(() => cloud.recover(full, 'ash', keys), /full/)
      assert.ok(cut.has(cloud.journal('ash')))
    }
    cloud.recover(disk, 'ash', keys)
    assertSet(cut, prior)
    assert.equal(cloud.recover(disk, 'ash', keys), false)
  }
  assertSet(store, replacement)
})

test('restore without an existing local season rolls back to absent keys, never to a foreign journal', () => {
  const store = new Map([[keys.revision, prior.revision]])
  const full = storage(store, key => { if (key === keys.revision) throw Error('quota') })
  assert.throws(() => cloud.replace(full, 'ash', keys, replacement), /quota/)
  assert.deepEqual([...store], [[keys.revision, prior.revision]])
  store.set(cloud.journal('ash'), JSON.stringify({ uid: 'oak', ...prior }))
  assert.throws(() => cloud.recover(storage(store), 'ash', keys), /identity/)
  assert.equal(store.has(keys.season), false)
  assert.equal(store.has(keys.book), false)
})
