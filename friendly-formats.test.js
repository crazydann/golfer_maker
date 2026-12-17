'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const game = require('./engine.js')
const friendly = require('./assets/friendly.js')
const book = require('./assets/friendly-book.js')
const link = require('./assets/friendly-link.js')
const online = require('./assets/online-book.js')
const now = Date.UTC(2026, 11, 17)
const pro = { ...game.create({name:'바닷길친구들', personality:0}), stats:[95,96,97,98] }
const novice = game.create({name:'마지막홀버디', personality:1})
const play = rooms => [0, 1, 0].reduce((all, pick, i) =>
  book.play(all, all[0].id, i, pick, i === 2, now), rooms)

test('each new rule set survives reload, two-way sharing, merges and different skill levels', () => {
  for (const format of [2,3,4,5]) {
    const a = play(book.create([], pro, 1234, now, format, format > 2 ? 0 : undefined))
    assert.ok(book.valid(JSON.parse(JSON.stringify(a))))
    const cards = book.players(a[0])
    assert.equal(link.format(cards[0]),format)
    assert.equal(cards[0].chances, undefined)
    const joined = book.join([], novice, cards, 2345, now, format > 2 ? 103 : undefined)
    const b = play(joined)
    const merged = book.merge(a, book.players(b[0]), now)
    assert.ok(book.valid(merged))
    assert.deepEqual(book.players(merged[0]),book.players(b[0]))
    if (format === 4) {
      assert.deepEqual(a[0].me.chances,b[0].me.chances)
      assert.deepEqual(a[0].me.scores,b[0].me.scores)
      assert.equal(friendly.rank(book.players(b[0]))[0].seat.id, 1234)
    } else assert.notDeepEqual(a[0].me.chances,b[0].me.chances)
    if (format === 5) {
      assert.ok(a[0].me.allowance < b[0].me.allowance)
      merged[0].me.allowance++
      assert.equal(book.valid(merged),false)
    }
  }
})

test('handicap uses the projected best line with one focus, then the pin resolves exact net ties', () => {
  const pair = [[25,65,10],[20,55,25]]
  assert.equal(friendly.handicap([pair,pair,pair]), -1)
  const pro = {id:2,scores:[-1,0,0],playoff:39980,allowance:0}
  const guest = {id:3,scores:[0,0,0],playoff:543,allowance:2}
  const places = a => friendly.rank([pro,a]).map(row => [row.seat.id,row.place])
  assert.deepEqual(places(guest), [[3,1],[2,2]])
  assert.deepEqual(places({...guest,playoff:39980}),[[2,1],[3,1]])
  assert.deepEqual(places({...guest,allowance:1}),[[2,1],[3,2]])
})

test('planned cards cannot remove the pin shot, mix formats or substitute a different course rule', () => {
  const a = play(book.create([],pro,1234,now,4,59999))
  const cards = book.players(a[0])
  assert.equal(book.join([],novice,cards,2,now),null)
  for (const bad of [-1,10000,29999,60000,0.1,null]) assert.equal(book.create([],pro,1,now,3,bad),null)
  for (const entry of [{standard:undefined},{allowance:0},{rules:1}])
    assert.equal(link.encode([...cards,{...cards[0],id:4,...entry}]),null)
  const four = [1,2,3,4].map(id => ({...cards[0],id,standard:undefined,allowance:0}))
  const code = link.encode(four)
  assert.ok(code.length <= 160)
  assert.equal(link.decode(code).length,4)
  assert.equal(link.decode(code.slice(1)),null)
})

test('old and new online hosts and guests agree without extending the published schema', () => {
  const id = '1234abcd'.repeat(4)
  for (const course of [123, online.courseFor(id)]) {
    const host = online.begin([],pro,id,'host',course,now)
    const doc = { version:1, course, host:'host', players:host.players }
    assert.ok(online.verify(doc))
    const fragment = online.fragment(id,course)
    assert.equal(online.token(fragment),id)
    assert.equal(fragment.startsWith('#match=v2-'),course !== 123)
    const guest = online.begin([],novice,id,'guest',course,now,doc)
    assert.equal(host.me.rules, course === 123 ? undefined : 2)
    assert.equal(guest.me.rules, host.me.rules)
    assert.equal('rules' in guest.players.guest,false)
    const changed = {...host, me:{...host.me,rules:course === 123 ? 2 : undefined}}
    assert.equal(online.put([host],changed,now),null)
  }
})
