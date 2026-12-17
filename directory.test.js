'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { select } = require('./assets/directory.js')
const me = { uid:'mine', nickname:'나', level:4, rounds:0, average:0, updatedAt:50 }
const newPlayer = { ...me, uid:'new', nickname:'새벽라운드', level:3, updatedAt:20, accepts:false }
const veteran = { ...me, uid:'tour', nickname:'푸른Club', level:9, rounds:8, average:75, updatedAt:40, ghost:{} }
const sameScore = { ...me, uid:'twin', nickname:'골퍼', level:5, rounds:6, average:80, updatedAt:30 }
const cards = Object.freeze([me, newPlayer, veteran, sameScore])
function list(user, mode = 'all', sort = 'skill', query = '') {
  return select(cards, user, mode, sort, query).map(p => p.uid)
}

test('Opening discovery lists every other published golfer without a query, including invite opt-outs', () => {
  assert.deepEqual(list(me), ['twin','new','tour'])
  assert.deepEqual(list(me, 'all', 'recent'), ['tour','twin','new'])
  assert.deepEqual(list({...me, rounds:4, average:75}), ['tour','twin','new'])
  assert.deepEqual(list({...me, rounds:4, average:80}), ['twin','tour','new'])
  assert.deepEqual(select([me], me, 'all', 'skill', ''), [])
})
test('Search matches nickname substrings, Korean canonical equivalents and mixed case, never account IDs', () => {
  assert.deepEqual(list(me, 'all', 'skill', '  벽라운 '.normalize('NFD')), ['new'])
  assert.deepEqual(list(me, 'all', 'skill', 'CLUB'), ['tour'])
  assert.deepEqual(list(me, 'all', 'skill', 'tour'), [])
  assert.deepEqual(list(me, 'all', 'skill', '   '), list(me))
})
test('Recommendations skip closed invitations. Only shared rounds appear in the ghost selector', () => {
  assert.deepEqual(list(me, 'quick'), ['twin','tour'])
  assert.deepEqual(list(me, 'ghost'), ['tour'])
  assert.deepEqual(list(veteran, 'ghost'), [])
})
