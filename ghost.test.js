'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const Golf = require('./engine.js')
const T = require('./assets/tour-match.js')
const Ghost = require('./assets/ghost.js')
const { read, settle, eligible } = Ghost.model

const day = Golf.life.koreaDay(Date.UTC(2026, 11, 17))
const card = { day, seed: 391, daily: false, scores: Array(18).fill(5) }
const golfer = Golf.create()
const start = target => T.create(golfer, target.seed, target.day, target.daily, 0, day + 40)
const strike = r => T.hit(r, { club: T.bag(r, r.holes.length)[1], aim: 0, shape: 0, route: 0 })
function play(target = card, end = 18) {
  let r = start(target)
  while (r.holes.length < end) r = T.putt(strike(r), null)
  return r
}
const full = play()
const mine = full.holes.map(h => h.strokes)
const tie = { ...card, scores: mine }
const win = { ...card, scores: Array(18).fill(7) }
const loss = { ...card, scores: Array(18).fill(3) }
const enter = (target, user = {}) => read({ ...user, active: { card: target, round: start(target) } })
const tally = b => [b.wins, b.ties, b.losses]

test('Only the public course and a copy of its 18 valid absolute scores cross into a season', () => {
  const original = { ...card, scores: card.scores.slice(), uid: 'opponent', nickname: '한강', player: full.player }
  const publicCard = Ghost.card(original)
  original.scores[0]++
  assert.deepEqual(publicCard, card)
  assert.deepEqual(enter(original).active.card, { ...card, scores: original.scores })
  assert.deepEqual(Ghost.card({ ...card, daily: true, seed: T.dailySeed(day) }),
    { ...card, daily: true, seed: T.dailySeed(day) })
  for (const patch of [{ day: 0 }, { day: 1e6 + 1 }, { seed: 0 }, { seed: 2 ** 32 },
    { daily: true }, { daily: 'false' }, { scores: mine.slice(1) }, { scores: [...mine, 5] },
    { scores: Array(18).fill(1) }, { scores: Array(18).fill(10) }, { scores: Array(18).fill(3.5) }]) {
    assert.equal(Ghost.card({ ...card, ...patch }), null)
  }
})

test('Progress survives season JSON transfer, including a mid-hole interruption, without revealing future scores', () => {
  const round = strike(play(card, 9))
  const book = read(JSON.parse(JSON.stringify({ active: { card, round } })))
  assert.deepEqual(book.active, { card, round })
  assert.deepEqual(T.course(round, 9), T.course(card, 9))
  const score = Ghost.pace(card, round, false)
  assert.match(score, /고스트 45타/)
  assert.match(score, /data-amp-block/)
  assert.doesNotMatch(score, /이번 홀/)
  assert.equal(Ghost.pace({ ...card, scores: card.scores.map((n, i) => i < 9 ? n : 4) }, round, false), score)
  assert.match(Ghost.pace(card, T.putt(round, null), true), /이번 홀.*고스트 5타/)
  assert.equal(settle(book, round, day), null)
  assert.equal(read({ active: { card: { ...card, seed: card.seed + 1 }, round } }).active, null)
  assert.equal(read({ active: { card, round: full } }).active, null)
  assert.equal(read({ active: { card, round: { ...round, holes: [{}] } } }).active, null)
})

test('Only a valid matching 18-hole Tour round settles a personal win, draw or loss', () => {
  for (const [target, result, reward, counts] of [
    [win, 'win', 4, [1, 0, 0]], [tie, 'tie', 2, [0, 1, 0]], [loss, 'loss', 1, [0, 0, 1]],
  ]) {
    const entry = enter(target)
    const closed = settle(entry, full, day)
    assert.deepEqual(closed.last, { card: target, scores: mine, reward, result })
    assert.deepEqual(tally(closed), counts)
    assert.equal(closed.active, null)
    assert.equal(settle(closed, full, day), null)
    assert.equal(settle(entry, { ...full, seed: card.seed + 1 }, day), null)
    assert.equal(settle(entry, { ...full, day: card.day + 1 }, day), null)
    assert.equal(settle(entry, { ...full, daily: true }, day), null)
    const edited = structuredClone(full)
    edited.holes[0].strokes++
    assert.equal(settle(entry, edited, day), null)
  }
})

test('A replay is still playable after another challenge but pays once per distinct card and KST finish date', () => {
  const first = settle(enter(win), full, day)
  const second = settle(enter(loss, first), full, day)
  assert.deepEqual(tally(second), [1, 0, 1])
  const again = settle(enter(win, JSON.parse(JSON.stringify(second))), full, day)
  assert.equal(again.last.reward, 0)
  assert.deepEqual(tally(again), tally(second))
  assert.deepEqual(again.claimed, second.claimed)
  assert.equal(eligible(again, tie, day - 1), false)
  assert.equal(eligible(again, win, day), false)
  assert.equal(eligible(again, win, day + 1), true)
  const tomorrow = settle(enter(win, again), full, day + 1)
  assert.equal(tomorrow.last.reward, 4)
  assert.deepEqual(tally(tomorrow), [2, 0, 1])
  assert.equal(tomorrow.claimed.length, 1)
})
