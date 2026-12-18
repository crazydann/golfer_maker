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

test('My contacts include only my own seats and preserve the latest game without merging names', () => {
  const { contacts, combine } = require('./assets/directory.js')
  const games = [
    { uid:'mine', players:{mine:{name:'나'},guest:{name:'가을'},friend:{name:'새벽'}}, updated:4, token:'last' },
    { uid:'mine', players:{mine:{name:'나'},guest:{name:'가을예전'}}, updated:2, token:'earlier' },
    { uid:'else', players:{else:{name:'아이'},other:{name:'모름'}}, updated:5 },
    { uid:'mine', players:{excluded:{name:'미참가'}}, updated:7 },
  ]
  const history = [
    { uid:'friend', nickname:'옛날친구', origin:'round', updatedAt:55, room:'first' },
    { uid:'tour', nickname:'가을', origin:'weekly', updatedAt:54 },
    { uid:'another', nickname:'가을', origin:'weekly', updatedAt:22 },
    { uid:'mine', nickname:'본인', origin:'weekly', updatedAt:30 },
  ]
  const people = contacts('mine', games, history, [{ uid:'friend', nickname:'내친구', origin:'friend' }])
  const rows = combine([veteran], people)
  assert.equal(rows.length, 4)
  assert.deepEqual(rows[0], veteran)
  assert.deepEqual(rows[1], {uid:'guest', nickname:'가을', origin:'short', updatedAt:4, room:'last', basic:true})
  assert.equal(rows[2].nickname,'내친구')
  assert.equal(rows[2].updatedAt,55)
  assert.equal(rows[3].uid, 'another')
  assert.deepEqual(select(rows, me, 'all', 'recent', '가을').map(p => p.uid), ['another','guest'])
})
