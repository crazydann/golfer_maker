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
test('Nickname listings do not simulate a level or score, but can be searched, invited and share a round', () => {
  const basic = { uid:'basic', nickname:'별빛골퍼', accepts:true, basic:true, updatedAt:60, ghost:null }
  const closed = { ...basic, uid:'closed', nickname:'아침햇살', accepts:false, updatedAt:70, ghost:{} }
  const roster = Object.freeze([basic, veteran, closed, newPlayer, sameScore, me])
  const ids = (mode = 'all', sort = 'skill', query = '') =>
    select(roster, me, mode, sort, query).map(p => p.uid)
  assert.deepEqual(ids(), ['twin','new','tour','closed','basic'])
  assert.deepEqual(ids('all', 'recent'), ['closed','basic','tour','twin','new'])
  assert.deepEqual(ids('all', 'skill', '별빛'), ['basic'])
  assert.deepEqual(ids('quick'), ['twin','tour','basic'])
  assert.deepEqual(ids('ghost'), ['tour','closed'])
  assert.deepEqual(select([basic, closed], me, 'quick', 'skill', ''), [basic])
})
