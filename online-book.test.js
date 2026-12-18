'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const game = require('./engine.js')
const book = require('./assets/online-book.js')

const now = Date.parse('2026-12-18T10:00:00+09:00')
const course = 0xffffffff
const key = '0123456789abcdef0123456789abcdef'
const state = game.create({ name: '김골프', age: 53, gender: 'female', personality: 2, look: 1 })
const host = book.begin([], state, key, 'host', course, now)
const room = (entry, players = entry.players) => ({
  version: 1, host: 'host', course: entry.course, players, createdAt: { seconds: now / 1000 },
})
const publish = (entry, send = entry) =>
  room(entry, { ...entry.players, [entry.uid]: book.project(send.me) })
const join = (entry, uid) => book.begin([], state, entry.token, uid, entry.course, now, room(entry))
const finish = entry => [0, 1, 2].reduce((prev, i) => book.play(prev, i, i % 2, i === 1), entry)

test('a seat merge is idempotent and never evicts, overwrites or accepts a foreign golfer', () => {
  const full = Object.freeze(Array.from({ length: book.limit }, (_, i) =>
    Object.freeze({ ...host, token: i.toString(16).padStart(32, '0') })))
  const next = book.mergeSeats('host', full.slice(0, 1), full)
  assert.deepEqual(next, full)
  assert.deepEqual(book.mergeSeats('host', next, full), full)
  assert.throws(() => book.mergeSeats('host', full, [host]), /conflict/)
  assert.throws(() => book.mergeSeats('host', [host], [finish(host)]), /conflict/)
  assert.throws(() => book.mergeSeats('host', [host], [join(host, 'visitor')]), /identity/)
  assert.throws(() => book.mergeSeats('visitor', [host], []), /identity/)
})

test('online invitations use an exact secret fragment and never accept unrelated URLs', () => {
  const fragment = '#match=' + key
  const site = 'https://crazydann.github.io/golfer_maker/'
  for (const text of [key, fragment, site + fragment, '  ' + site + 'index.html' + fragment + '\n'])
    assert.equal(book.token(text), key)
  for (const text of [
    key.slice(1), key.toUpperCase(), key + '1', site + '?match=' + key, null, {}, '',
    '#friends=' + key, site + fragment + '&x=1', site + fragment + fragment,
    'https://example.org/' + fragment, ' '.repeat(512) + fragment,
  ]) assert.equal(book.token(text), null)
})

test('only public fields are shareable and guest IDs follow actual join order', () => {
  const original = structuredClone(state)
  const saved = structuredClone(host)
  assert.deepEqual(book.project(host.me), {
    name: '김골프', gender: 'female', id: 1, look: 1, body: state.player.body,
    level: 1, scores: [], picks: [], focus: -1,
  })
  const b = join(host, 'anna')
  const c = join(b, 'guest-3')
  const d = join(c, '123')
  assert.ok(book.full(d))
  assert.deepEqual(book.seats(d).map(p => p.id), [1, 2, 3, 4])
  assert.equal(join(d, 'fifth'), null)
  assert.equal(join(b, 'anna'), null)
  assert.equal(book.begin([], state, key, 'guest', 8, now, room(host)), null)
  assert.equal(book.begin([host], state, key, 'guest', course, now, room(host)), null)
  assert.equal(book.begin([], { ...state, phase: 'round' }, key, 'guest', course, now), null)
  const projected = book.seats(b)
  projected[0].picks.push(0)
  b.players.host.name = '다른이'
  assert.deepEqual(host, saved)
  assert.deepEqual(state, original)
})

test('an interrupted sync never discards offline actions or takes a second focus', () => {
  const guest = join(host, 'guest')
  const first = book.play(guest, 0, 1)
  const second = book.play(first, 1, 0, true)
  assert.equal(book.play(first, 0, 1), null)
  assert.equal(book.play(second, 2, 1, true), null)
  assert.equal(second.players.guest.scores.length, 0)
  assert.ok(book.dirty(second) && book.pending(second))
  assert.equal(book.seats(second)[1].scores.length, 2)
  const stored = JSON.parse(JSON.stringify(book.put([], second, now + 5)))[0]
  const update = publish(stored, first)
  update.players.host = book.project(book.play(host, 0, 0).me)
  const synced = book.sync(stored, update)
  assert.deepEqual(synced.me, second.me)
  assert.equal(synced.players.host.scores.length, 1)
  assert.equal(synced.players.guest.scores.length, 1)
  assert.ok(book.dirty(synced))
  const done = book.play(synced, 2, 1)
  const result = book.sync(done, publish(done))
  assert.equal(book.dirty(result), false)
  assert.equal(book.pending(result), false)
  assert.equal(book.play(result, 3, 1), null)
  assert.equal(book.sync(result, update), null)
  assert.deepEqual(book.sync(result, publish(result)), result)
  assert.deepEqual(result.players.guest, book.project(done.me))
  assert.equal(result.updated, now + 5)
})

test('recover shots from a later tab by replaying the original odds and rejecting conflicts', () => {
  const entry = book.play(host, 0, 0)
  const next = finish(host)
  const latest = publish(next)
  const saved = structuredClone(entry)
  assert.deepEqual(book.sync(entry, latest).me, next.me)
  assert.deepEqual(entry, saved)
  for (const mutate of [
    d => { d.course-- },
    d => { d.players.host.name = '수정' },
    d => { d.players.host.picks[0] = 1 },
    d => { d.players.host.focus = 0 },
    d => { d.players.host.scores[2] = d.players.host.scores[2] ? 0 : 1 },
  ]) {
    const changed = structuredClone(latest)
    mutate(changed)
    assert.equal(book.sync(entry, changed), null)
  }
  const live = book.sync(host, room(join(host, 'guest')))
  const guest = join(host, 'guest')
  const first = book.sync(live, publish(book.play(guest, 0, 1, true)))
  assert.equal(book.sync(first, publish(book.play(guest, 0, 1, false))), null)
  assert.equal(book.sync(first, room(host)), null)
})

test('malformed docs, extra player data and unsafe account keys fail before rendering', () => {
  const guest = join(host, 'guest')
  assert.ok(book.verify(room(guest)))
  for (const uid of ['__proto__', 'constructor', 'prototype', 'toString', '__meta__', 'golf.er', '', ' ']) {
    assert.equal(book.begin([], state, key, uid, course, now), null)
    assert.equal(book.verify(room(host, { ...host.players, [uid]: guest.players.guest })), false)
  }
  for (const invalid of [null, { players: [] }, {}, false, NaN]) assert.equal(book.verify(invalid), false)
  for (const mutate of [
    d => { d.players.guest.id = 3 },
    d => { d.players.guest.id = 1 },
    d => { d.players.host.age = 20 },
    d => { d.players.host.name = '<b>' },
    d => { d.players.host.focus = 0 },
    d => { d.players.host.picks = [1] },
    d => { d.players.host = null },
    d => { d.players = [] },
    d => { d.course = 0 },
    d => { d.version = 2 },
    d => { d.host = 'guest' },
    d => { d.roomId = 42 },
  ]) {
    const doc = structuredClone(room(guest))
    mutate(doc)
    assert.equal(book.verify(doc), false)
    assert.equal(book.sync(guest, doc), null)
    assert.equal(book.begin([], state, key, 'other', course, now, doc), null)
  }
})

test('the local book rejects invalid saves, stale writes and an extra match at capacity', () => {
  const first = book.play(host, 0, 1)
  const saved = book.put([host], first, now + 1)
  assert.equal(book.put(saved, host, now + 2), null)
  assert.equal(book.put(saved, { ...first, me: { ...first.me, age: 51 } }, now), null)
  assert.equal(book.put(saved, { ...first, uid: 'other' }, now), null)
  assert.equal(book.put(saved, first, -1), null)
  for (const invalid of [null, {}, [null], [host, host], [{ ...first, me: null }]])
    assert.equal(book.valid(invalid), false)
  const tampered = structuredClone(saved)
  tampered[0].me.scores[0] = tampered[0].me.scores[0] ? 0 : 1
  assert.equal(book.valid(tampered), false)
  let history = saved
  for (let n = 1; n < book.limit; n++) {
    const token = String(n).padStart(32, '0')
    history = book.put(history, book.begin(history, state, token, 'host', n, now), now + n)
  }
  assert.equal(history.length, 12)
  const extra = 'f'.repeat(32)
  assert.equal(book.begin(history, state, extra, 'host', 42, now), null)
  assert.equal(book.put(history, { ...host, token: extra }, now), null)
  const updated = book.put(history, book.play(first, 1, 1), now + 100)
  assert.equal(updated[0].token, key)
  assert.equal(updated.length, 12)
})

test('opponent totals count published pairs, separate namesakes and ignore other signed-in golfers', () => {
  const table = (n, score) => {
    const own = finish({ ...host, token: String(n).padStart(32, '0') })
    const other = { ...book.project(own.me), id: 2, scores: [score, score, score] }
    const twin = { ...book.project(own.me), id: 3 }
    const waiting = { ...book.project(host.me), id: 4 }
    const data = publish(own)
    Object.assign(data.players, { partner: other, twin, waiting })
    return book.sync(own, data)
  }
  const history = [table(1, -1), table(2, 1), table(3, 0)]
  const mine = history[0].me.scores.reduce((sum, score) => sum + score, 0)
  const totals = [-3, 3, 0]
  assert.deepEqual(book.opponents(history, 'host'), [
    { uid: 'partner', name: '김골프', wins: totals.filter(n => n > mine).length,
      ties: totals.filter(n => n === mine).length, losses: totals.filter(n => n < mine).length },
    { uid: 'twin', name: '김골프', wins: 0, ties: 3, losses: 0 },
  ])
  assert.deepEqual(book.opponents(history, 'partner'), [])
  const played = finish(host)
  const guest = finish(join(book.sync(played, publish(played)), 'guest'))
  assert.deepEqual(book.opponents([guest], 'guest'), [])
  assert.equal(book.opponents([book.sync(guest, publish(guest))], 'guest').length, 1)
})

test('my finish, an outstanding invitation, and a confirmed match have separate states', () => {
  const status = (entry, pending = 0) => book.progress(entry, { pending }).status
  assert.equal(status(host), 'inviting')
  assert.equal(status(host, 1), 'waiting')
  assert.equal(book.progress(host, { pending: 1 }).group, 'waiting')
  assert.ok(book.pending(host), 'the host can still play while waiting for acceptance')
  assert.equal(book.progress(host, {}, true).status, 'waiting')
  const local = finish(host)
  assert.equal(status(local), 'syncing')
  assert.equal(book.progress(local).group, 'waiting')
  const solo = book.sync(local, publish(local))
  assert.equal(status(solo), 'inviting')
  assert.equal(book.progress(solo).group, 'waiting')
  const other = join(solo, 'second')
  assert.equal(status(other), 'playing')
  assert.equal(status(book.sync(solo, room(other))), 'waiting')
  const second = finish(other)
  assert.equal(status(second), 'syncing')
  const pair = book.sync(solo, publish(second))
  assert.equal(status(pair), 'finished')
  assert.equal(status(pair, 1), 'finished')
  assert.equal(book.progress(solo, { checking: 1 }).status, 'waiting')
  assert.equal(book.progress(solo, { error: 1 }).status, 'waiting')
  const third = join(pair, 'third')
  assert.equal(status(book.sync(pair, room(third))), 'waiting')
  const trio = book.sync(pair, publish(finish(third)))
  assert.equal(status(trio), 'finished')
  const four = book.sync(trio, publish(finish(join(trio, 'fourth'))))
  assert.equal(status(four, 1), 'finished')
  assert.equal(book.progress(four).done, 4)
})

test('room previews contain only course and count, and a pending seat cannot be played until confirmed', () => {
  assert.equal(book.validPreview({ course, count: 1 }), true)
  for (const fields of [{ count: 0 }, { count: 5 }, { course: 0 }, { players: {} }, { host: 'private' }])
    assert.equal(book.validPreview({ course, count: 1, ...fields }), false)
  const draft = book.draft([], state, key, 'guest', course, now, 1)
  assert.equal(book.validDraft([], draft), true)
  assert.equal(book.validDraft([host], draft), false)
  assert.equal(book.valid([draft]), false)
  assert.equal(draft.players, undefined)
  assert.equal(book.play(draft, 0, 1), null)
  assert.equal(book.draft([], state, key, 'guest', course, now, 4), null)
  assert.equal(book.confirm(draft, room(host)), null)
  const next = join(host, 'guest')
  const doc = { ...room(next), closed: false }
  const accepted = book.confirm(draft, doc)
  assert.deepEqual(accepted.players, next.players)
  assert.equal(accepted.inviteUntil, now + 7 * 86400000)
  assert.equal(book.confirm(draft, { ...doc, course: 1 }), null)
  assert.equal(book.confirm({ ...draft, me: { ...draft.me, name: '다른이' } }, doc), null)
  const closed = book.sync(accepted, { ...doc, closed: true })
  assert.equal(book.inviteOpen(closed), false)
  assert.equal(book.inviteOpen({ ...accepted, inviteUntil: Date.now() }), false)
  assert.equal(book.play(closed, 0, 1).me.scores.length, 1)
  assert.equal(book.inviteOpen(book.sync(host, room(host))), false)
})
