'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const link = require('./assets/friendly-link.js')
const host = {
  id: 0x9f2333c9, name: '강하준', gender: 'male', look: 2, body: 1, level: 7,
  scores: [-1, 1, 0], picks: [1, 0, 0], focus: 1,
}
const savedCode = 'AQGfIzPJZgc-Ceqwle2VmOykgG2V'
const published = 'https://crazydann.github.io/golfer_maker/'

test('a v1 link contains only public scorecard fields and remains readable after updates', () => {
  const privateSeat = { ...host, age: 55, stats: [60, 65, 74, 50], chances: [[90, 8, 2]], roomId: host.id }
  assert.equal(link.encode([privateSeat]), savedCode)
  assert.deepEqual(link.decode(savedCode), [host])
  assert.equal(privateSeat.age, 55)
})

test('all four six-letter Korean names fit in 144 characters in host-first order', () => {
  const players = [0xffffffff, 1, 3, 2].map((id, index) => ({
    ...host, id, name: '가나다라마바', gender: index % 2 ? 'female' : 'male',
    look: index, body: index % 3, level: index % 2 ? 1 : 12, focus: index - 1,
  }))
  const code = link.encode(players)
  assert.match(code, /^[A-Za-z0-9_-]{144}$/)
  assert.deepEqual(link.parse(published + '#friends=' + code), players)
})

test('each of the 216 combinations of stroke results and choices round-trips', () => {
  for (let value = 0; value < 216; value++) {
    const holes = [1, 6, 36].map((n) => Math.floor(value / n) % 6)
    const seat = {
      ...host, name: 'J K 27', scores: holes.map((n) => Math.floor(n / 2) - 1),
      picks: holes.map((n) => n % 2),
    }
    assert.deepEqual(link.decode(link.encode([seat])), [seat])
  }
})

test('only complete, distinct and valid scorecards can be shared', () => {
  const partial = { ...host, scores: [-1, 0], picks: [1, 0] }
  assert.equal(link.validSeat(partial, true), true)
  assert.equal(link.validSeat(partial), false)
  assert.equal(link.validSeat({ ...partial, focus: 2 }, true), false)
  assert.equal(link.validSeat({ ...partial, picks: [1] }, true), false)
  for (const players of [
    null, {}, [], [null], [host, host], [partial], Array.from({ length: 5 }, (_, i) => ({ ...host, id: i + 1 })),
  ]) assert.equal(link.encode(players), null)
  const invalid = {
    id: [0, -1, 2 ** 32, '1', NaN, 2.5],
    name: ['', ' a', 'a ', 'abcdefg', 'a\n', '<img>', '🌲', '"', 4, '<svg/onload=alert(1)>'],
    gender: ['m', null], body: [-1, 3], look: [4, 1.5], level: [0, 13, false],
    scores: [[-2, 0, 1], new Array(3), [1, 1, 1, 1]],
    picks: [[1, true, 1], [1, 2, 1], '010'], focus: [3, -2, null],
  }
  for (const [key, values] of Object.entries(invalid))
    for (const value of values) assert.equal(link.encode([{ ...host, [key]: value }]), null, key)
})

test('parse accepts the pasted code, fragment or game URL only', () => {
  const fragment = '#friends=' + savedCode
  for (const text of [savedCode, fragment, published + fragment, '  ' + published + fragment + '\n'])
    assert.deepEqual(link.parse(text), [host])
  for (const text of [
    null, undefined, {}, 7, '', 'x'.repeat(5000), '#friends=', '#friend=' + savedCode,
    'https://example.com/' + fragment, 'javascript:' + fragment, 'https://crazydann.github.io/' + fragment,
    published + '?another=game' + fragment, fragment + '&other=1', fragment + fragment,
  ]) assert.equal(link.parse(text), null)
  const old = globalThis.location
  try {
    globalThis.location = new URL('http://127.0.0.1:8000/game/')
    assert.deepEqual(link.parse('http://127.0.0.1:8000/game/' + fragment), [host])
    assert.equal(link.parse('http://127.0.0.1:8001/game/' + fragment), null)
  } finally {
    if (old === undefined) delete globalThis.location
    else globalThis.location = old
  }
})

test('a changed or truncated link and malformed payloads with valid CRCs fail closed', () => {
  for (let i = 0; i < savedCode.length; i++) {
    assert.equal(link.decode(savedCode.slice(0, i)), null)
    const other = savedCode[i] === 'A' ? 'B' : 'A'
    assert.equal(link.decode(savedCode.slice(0, i) + other + savedCode.slice(i + 1)), null)
  }
  // Independent fixtures generated with CRC-16/CCITT-FALSE.
  for (const code of [
    'CQGfIzPJZgc-Ceqwle2VmOykgP2r', // unsupported version 9
    'AQGfIzPJZgc-BDxhLz7Jwg', // HTML name
    'AQGfIzPJZgc-Af616w', // invalid UTF-8
    'AQKfIzPJZgc-Ceqwle2VmOykgJ8jM8lmBz4J6rCV7ZWY7KSAynQ', // duplicate ID
    'AQGfIzPJZgfYCeqwle2VmOykgPtk', // out-of-range outcome
    'AQGfIzPJ5wc-Ceqwle2VmOykgJ1W', // reserved flag bit
    'AQGfIzPJZgc-Ceqwle2VmOykgAAoCw', // trailing byte
    'AQGfIzPJZgc-Ceqwle2VmOyktjs', // incomplete name
    'AQEAAAAAZgc-Ceqwle2VmOykgAQL', // zero ID
    'AQGfIzPJZg0-Ceqwle2VmOykgHDX', // invalid level
  ]) assert.equal(link.decode(code), null, code)
})
