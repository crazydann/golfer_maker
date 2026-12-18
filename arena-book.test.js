'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const Golf = require('./engine.js')
const T = require('./assets/tour-match.js')
const B = require('./assets/tour-book.js')
const A = require('./assets/arena-book.js')

const now = Date.UTC(2026, 11, 17)
const duel = {
  id: 'ab'.repeat(16), host: 'me', to: 'you', names: { me: '가', you: '나' },
  createdAt: now, players: ['me', 'you'], done: [], status: 'playing', cards: {},
}
const week = A.monday(now)
const weekly = { ...duel, week, id: A.weekId(week), to: '' }
function play(room, aim = 0) {
  const { seed, day } = A.course(room)
  let r = T.create(Golf.create(), seed, day, false, 0)
  for (let i = 0; i < 18; i++) {
    r = T.putt(T.hit(r, { club: T.bag(r, i)[1], shape: 0, aim }), null)
  }
  return r
}
const packed = (room, aim) => B.encode(T.card(play(room, aim)))
const wallet = { money: 10, holds: {} }
const finish = (room, a = 0, b = 0) => ({ ...room, done: room.players, cards: { me: packed(room,a), you: packed(room,b) } })

test('An invitation, a public seat and an accepted pairing have distinct actions', () => {
  const room = { ...duel, status: 'invited', players: ['me'] }
  assert.equal(A.row(room, 'me', now).status, 'waiting')
  assert.equal(A.row(room, 'you', now).status, 'invited')
  assert.equal(A.row({ ...room, to: '', status: 'open' }, 'you', now).status, 'open')
  assert.equal(A.row(duel, 'me', now).status, 'play')
  const partial = play(duel)
  assert.equal(A.row(duel, 'me', now, partial).status, 'unsent')
  const sent = { ...duel, done: ['me'], cards: { me: packed(duel) } }
  assert.equal(A.row(sent, 'me', now).status, 'submitted')
  assert.equal(A.row(sent, 'you', now).other, null)
  assert.equal(A.row(sent, 'me', now + 48 * 3600000).status, 'expired')
})

test('A hold, the completed score and the submitted fixture are all required for a payout', () => {
  const a = A.reserve(wallet, duel.id)
  assert.equal(a.money, 7)
  assert.equal(A.reserve(a, duel.id), null)
  assert.equal(A.reserve(a, weekly.id), null)
  assert.equal(A.reserve(a, '__proto__'), null)
  const playing = A.reconcile(a, [A.row(duel,'me',now)])
  assert.equal(A.reconcile(playing, []).money, 7)
  const done = finish(duel,0,18)
  const me = A.row(done,'me',now)
  const you = A.row(done,'you',now)
  assert.notEqual(me.result, you.result)
  assert.equal(me.reward + you.reward, 6)
  assert.equal(me.other, you.mine)
  const result = A.reconcile(playing,[me])
  assert.equal(result.money, 7 + me.reward)
  assert.equal(A.reconcile(result,[me]).changes.length, 0)
  assert.equal(A.reconcile(wallet,[me]).money, 10)
  const tie = A.row(finish(duel),'me',now)
  assert.equal(tie.result, 'tie')
  assert.equal(A.reconcile(a,[tie]).money, 10)
  const wrong = A.row({ ...done, cards: { ...done.cards, me: packed(weekly) } },'me',now)
  assert.equal(wrong.status, 'invalid')
  assert.equal(A.reconcile(a,[wrong]).money, 10)
  assert.deepEqual(A.record([tie,wrong,me,you]), { wins: 1, ties: 1, losses: 1 })
  assert.deepEqual(A.record([tie,wrong,me,you], 'new'), { wins: 0, ties: 0, losses: 0 })
})

test('An empty list is not a rejection while another tab is paying a fee', () => {
  const held = A.reserve(wallet, weekly.id, now)
  // A read whose clock is slightly behind must not make the paying tab stale.
  const early = A.reconcile(held, [], { checkedAt: now - 10 })
  assert.equal(early.holds[weekly.id], held.holds[weekly.id])
  const reading = A.reconcile(held, [], { checkedAt: now + 120000 })
  assert.equal(reading.money, 0)
  assert.equal(reading.holds[weekly.id].pending, true)
  assert.deepEqual(reading.changes, [])
  const joined = A.row(weekly, 'me', now)
  const accepted = A.reconcile(reading, [joined], { checkedAt: now + 120001, rejected: weekly.id })
  assert.equal(accepted.money, 0)
  assert.equal(accepted.holds[weekly.id].pending, false)
  assert.equal(A.reconcile(accepted, [], { checkedAt: now + 3600000 }).money, 0)
  const rejected = A.reconcile(held, [], { checkedAt: now, rejected: weekly.id })
  assert.equal(rejected.money, 10)
  assert.deepEqual(A.reconcile(rejected, [], { checkedAt: now, rejected: weekly.id }).changes, [])
})

test('Interrupted and legacy holds require a fresh server read after the grace period', () => {
  const legacy = { money: 0, holds: { [weekly.id]: { pending: true } } }
  const started = A.reconcile(legacy, [], { checkedAt: now })
  assert.equal(started.holds[weekly.id].startedAt, now)
  assert.equal(A.reconcile(started, []).money, 0)
  assert.equal(A.reconcile(started, [], { checkedAt: now + 299999 }).money, 0)
  const refunded = A.reconcile(started, [], { checkedAt: now + 300000 })
  assert.equal(refunded.money, 10)
  assert.deepEqual(refunded.holds, {})
  assert.equal(A.reconcile(refunded, [], { checkedAt: now + 300001 }).changes.length, 0)
})

test('Cancellation, decline and timeout release only a reserved entry', () => {
  const held = A.reserve(wallet,duel.id)
  for (const status of ['cancelled','declined','playing']) {
    const rows = [A.row({ ...duel, status },'me', A.ends(duel))]
    const x = A.reconcile(held,rows)
    assert.equal(x.money, wallet.money)
    assert.equal(x.changes[0].type, 'refund')
    assert.deepEqual(A.reconcile(x,rows).changes, [])
    assert.equal(A.record(rows).losses,0)
  }
})

test('Weekly deadline is KST Monday 00:00. Only complete validated cards are ranked, with split ties', () => {
  const end = Date.UTC(2026,11,20,15)
  assert.equal(A.deadline(week),end)
  assert.equal(A.monday(end-1),week)
  assert.equal(A.monday(end),week+7)
  const room = finish(weekly)
  const waiting = A.row(room,'me',end-1)
  assert.equal(waiting.status,'submitted')
  assert.deepEqual(waiting.leaders,[])
  const me = A.row(room,'me',end)
  assert.equal(me.rank,1)
  assert.equal(me.reward,40)
  const held = A.reserve(wallet,weekly.id)
  assert.equal(A.reconcile(held,[me]).money,40)
  assert.equal(A.reconcile(held,[A.row(weekly,'me',end)]).money,10)
  const people = Array.from({length:20}, (_, i) => ({score:70 + i}))
  const all = A.standings(people)
  assert.deepEqual(all.map(s => s.reward),[50,30,20,...Array(7).fill(10),...Array(10).fill(3)])
  people[10].score = people[9].score
  assert.deepEqual(A.standings(people).slice(9,11).map(s => [s.rank,s.reward]),[[10,6],[10,6]])
  assert.equal(A.row({...room,players:people},'outside',now).status,'full')
})

test('Friend summary reports game skills and regulation rounds without names or raw shot records', () => {
  const r = play(duel)
  const values = [60,70,80,90]
  assert.deepEqual(A.stats(values,[]), { power:60,accuracy:70,putting:80,stamina:90,rounds:0,average:0,gir:0,putts:0 })
  const data = A.stats(values,[{...r,daily:true}, ...Array(23).fill(r)])
  assert.equal(data.rounds,10)
  assert.equal(data.average,T.gross(r))
  assert.equal(data.gir,Math.round(100 * r.holes.filter(h=>h.before<=h.par-2).length / 18))
  assert.equal(data.putts,Math.round(100 * r.holes.reduce((n,h)=>n+h.putts,0)/18))
})

test('Only repeated misses after public pairing delay another public signup', () => {
  const late = { kind:'public', joined:true, players:2, sent:false, status:'expired', ends:now }
  const single = [late, {...late,kind:'friend'}, {...late,players:1}, {...late,sent:true},
    {...late,ends:now-8*86400000}, {...late,status:'cancelled'}, {...late,joined:false}]
  assert.equal(A.cooldown(single,now),0)
  assert.equal(A.cooldown([...single, late], now),30)
  assert.equal(A.cooldown([...single, late], now+30*60000),0)
  assert.equal(A.cooldown(Array(6).fill(late),now),120)
})

test('Weekly badges use completed scorecards, including the previous calendar week', () => {
  const r = finish(weekly)
  const badges = A.awards(r,'me')
  assert.ok(badges.includes('최소 퍼트'))
  assert.deepEqual(A.awards(r,'outsider'),[])
  const last = { ...weekly, week:week-7, id:A.weekId(week-7) }
  const previous = finish(last,18,18)
  const gain = T.gross(A.card(previous,'me')) - T.gross(A.card(r,'me'))
  assert.ok(gain > 0)
  assert.ok(A.awards(r,'me',previous).includes('지난주보다 '+gain+'타 단축'))
})
