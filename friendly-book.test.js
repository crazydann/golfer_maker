'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const game = require('./engine.js')
const book = require('./assets/friendly-book.js')
const link = require('./assets/friendly-link.js')
const time = Date.parse('2026-12-20T09:00:00+09:00')
const reload = (data) => JSON.parse(JSON.stringify(data))
const golfer = game.create({ name: '서아', gender: 'female', age: 48, personality: 2, look: 1 })
const host = 420
const finish = (rooms) => {
  for (let i = rooms[0].me.scores.length; i < 3; i++)
    rooms = book.play(rooms, host, i, i % 2, i === 1, time + i + 1)
  return rooms
}
const completed = finish(book.create([], golfer, host, time))
const invite = book.players(completed[0])
const reply = (guest) => book.players(finish(book.join([], golfer, invite, guest, time))[0])

test('a card can resume from local data, without changing the season or consuming two holes on a double tap', () => {
  const s = reload(golfer)
  const start = book.create([], s, host, time)
  assert.equal(book.valid(start), true)
  assert.deepEqual(book.players(start[0]), [])
  const first = book.play(start, host, 0, 0, true, time + 1)
  assert.equal(first[0].me.focus, 0)
  assert.deepEqual(start[0].me.scores, [])
  assert.deepEqual(s, golfer)
  assert.equal(book.play(first, host, 0, 1, false, time + 2), null)
  assert.equal(book.play(first, host, 1, 1, true, time + 2), null)
  assert.equal(book.play(first, host, 2, 1, false, time + 2), null)
  assert.equal(book.play(first, host + 1, 1, 1, false, time + 2), null)
  const next = book.play(reload(first), host, 1, 1, false, time + 2)
  const final = finish(next)
  assert.equal(book.valid(reload(final)), true)
  assert.equal(book.play(final, host, 3, 1, false, time + 4), null)
  assert.deepEqual(book.players(final[0]), link.decode(link.encode([final[0].me])))
  const shared = book.players(final[0])[0]
  for (const key of ['age', 'stats', 'energy', 'life', 'chances', 'personality'])
    assert.equal(shared[key], undefined)
})

test('three separate replies converge to a single stable leaderboard on all four devices', () => {
  const guests = [150, 9, 801]
  const cards = guests.map(reply)
  let result = reload(completed)
  for (const card of cards) {
    const before = reload(result)
    const review = book.review(result, card)
    assert.equal(review.status, 'merge')
    assert.deepEqual(review.additions, [card[1]])
    const next = book.merge(result, card, time + 4)
    assert.deepEqual(result, before)
    assert.deepEqual(next[0].me, before[0].me)
    result = next
  }
  const final = book.players(result[0])
  assert.deepEqual(final.map((p) => p.id), [host, 9, 150, 801])
  assert.equal(book.valid(result), true)
  assert.equal(book.review(result, invite).status, 'same')
  assert.equal(book.merge(result, invite, time + 5), null)
  for (const id of guests) {
    const initial = finish(book.join([], golfer, invite, id, time))
    const synced = book.merge(initial, final, time + 5)
    assert.deepEqual(book.players(synced[0]), final)
    assert.equal(book.review(synced, final).status, 'same')
    assert.equal(book.merge(synced, final, time + 6), null)
  }
  assert.equal(book.review([], final).status, 'full')
  assert.equal(book.join([], golfer, final, 83, time), null)
  assert.equal(book.review(result, reply(83)).status, 'full')
  assert.equal(book.merge(result, reply(83), time + 6), null)
})

test('a partial guest can import another player but cannot be replaced, overbooked or made to finish by a link', () => {
  assert.equal(book.review([], invite).status, 'join')
  const partial = book.join([], golfer, invite, 9, time)
  const original = reload(partial)
  assert.deepEqual(book.players(partial[0]), invite)
  assert.equal(book.review(partial, invite).status, 'same')
  assert.equal(book.join(partial, golfer, invite, 10, time), null)
  assert.equal(book.join([], golfer, invite, host, time), null)
  assert.equal(book.review(partial, reply(9)).status, 'conflict')
  assert.equal(book.merge(partial, reply(9), time), null)
  const full = [...reply(12), reply(13)[1], reply(14)[1]]
  assert.equal(book.review(partial, full).status, 'full')
  assert.equal(book.merge(partial, full, time), null)
  const merged = book.merge(partial, full.slice(0, 3), time + 1)
  assert.deepEqual(merged[0].me, partial[0].me)
  assert.equal(book.valid(merged), true)
  assert.deepEqual(book.players(finish(merged)[0]).map((p) => p.id), [host, 9, 12, 13])
  assert.deepEqual(partial, original)
})

test('conflicting or malformed links never replace known scores or import partial batches', () => {
  const result = book.merge(completed, reply(900), time + 1)
  const known = reply(900)[1]
  const changed = { ...known, name: '테스트' }
  for (const input of [
    null, [], [...reply(110), changed], [invite[0], known, known],
    [{ ...invite[0], focus: 0 }, known], [invite[0], { ...known, scores: known.scores.map((n) => n ? 0 : 1) }],
    [invite[0], { ...known, picks: [0, 0, 0] }], [{ ...known, name: '<img>' }],
  ]) {
    assert.equal(book.review(result, input).status, 'conflict')
    assert.equal(book.merge(result, input, time + 2), null)
  }
  assert.deepEqual(book.players(result[0]), reply(900))
})

test('a full history keeps every room and allows progress and late results', () => {
  let history = completed
  for (let id = 1; id < book.limit; id++) history = book.create(history, golfer, id, time + 5)
  assert.equal(history.length, 12)
  assert.equal(book.create(history, golfer, 18, time + 6), null)
  assert.equal(book.join(history, golfer, [{ ...invite[0], id: 888 }], 72, time + 6), null)
  assert.equal(book.create(completed, golfer, host, time + 6), null)
  const synced = book.merge(history, reply(455), time + 7)
  assert.equal(synced[0].id, host)
  const next = book.play(synced, 4, 0, 1, false, time + 8)
  assert.equal(next[0].id, 4)
  assert.equal(next[0].updated, time + 8)
  assert.equal(next.length, history.length)
  assert.equal(book.valid(next), true)
})

test('invalid saved seats, scores, host order, frozen odds and timestamps are rejected before rendering', () => {
  const guests = book.join([], golfer, reply(11), 22, time)
  assert.equal(book.valid([]), true)
  for (const bad of [null, {}, [null], [...guests, ...guests], Array(13).fill(completed[0])])
    assert.equal(book.valid(bad), false)
  for (const damage of [
    (r) => { r.updated = 'today' },
    (r) => { r.me.id = host },
    (r) => { r.me.age = null },
    (r) => { r.me.name = '<b>' },
    (r) => { r.me.stats[2] = -5 },
    (r) => { r.me.roomId = 1 },
    (r) => { r.me.chances[2][1] = [30, 70, 1] },
    (r) => { r.others[0].name = '<b>' },
    (r) => { r.others.reverse() },
    (r) => { r.others[1] = r.others[0] },
    (r) => { r.others[1].scores.pop() },
  ]) {
    const bad = reload(guests)
    damage(bad[0])
    assert.equal(book.valid(bad), false)
  }
  const missingId = book.create([], golfer, host, time)
  delete missingId[0].id
  delete missingId[0].me.roomId
  assert.equal(book.valid(missingId), false)
  const tampered = reload(completed)
  tampered[0].me.scores[0] = tampered[0].me.scores[0] ? 0 : 1
  assert.equal(book.valid(tampered), false)
  assert.equal(book.create([], golfer, 12, -1), null)
  assert.equal(book.merge(completed, reply(4), NaN), null)
})
