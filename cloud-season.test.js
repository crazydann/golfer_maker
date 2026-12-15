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
