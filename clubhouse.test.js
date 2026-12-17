'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { groups, season, round, cooperation, thisWeek } = require('./assets/clubhouse.js')

const kst = date => Date.parse(date + '+09:00')
const player = (id, scores) => ({ id, name: '버디', scores, picks: [0, 1, 0], focus: 0 })
const card = (date, a, b, swap = false) => ({
  uid: 'me', updated: kst(date), players: { me: player(swap ? 2 : 1, a), rival: player(swap ? 1 : 2, b) },
})
const par = [0, 0, 0]
const birdie = [-1, 0, 0]
const bogey = [0, 1, 0]

test('Club: require all confirmed scores and the same people regardless of seat order or name', () => {
  const first = card('2026-12-12T12:20', par, birdie)
  const second = card('2026-12-12T18:00', birdie, par, true)
  second.players.me.name = '새이름'
  const others = { ...first, players: { me: first.players.me, other: first.players.rival } }
  const book = [first, others, second, { ...first, players: { me: first.players.me } },
    { ...first, uid: 'rival' },
    { ...card('2026-12-13T10:00', [0], par), me: first.players.me },
    card('2026-12-13T10:00', par, [0, 1])]
  const before = structuredClone(book)
  const result = groups(book)
  assert.deepEqual(result.map(g => g.rounds.length), [2, 1, 1])
  assert.equal(result[0].rounds[0].entry, second)
  assert.deepEqual(book, before)
})

test('Club: split at Monday midnight in Korea, count the best score per week and the best three weeks', () => {
  const [group] = groups([
    card('2026-12-06T23:59', bogey, par),
    card('2026-12-07T00:00', birdie, par),
    card('2026-12-07T16:30', par, birdie),
    card('2026-12-14T00:00', par, par),
    card('2026-12-21T00:00', birdie, par, true),
  ])
  const s = season(group, kst('2026-12-27T23:59'))
  assert.deepEqual(s.weekly.map(r => [r.id, r.place]), [['me', 1], ['rival', 2]])
  assert.deepEqual(s.monthly.map(r => r.scores), [[-1, -1, 0], [-1, 0, 0]])
  assert.deepEqual(s.monthly.map(r => r.total), [-2, -1])
  assert.deepEqual(s.birdieLeaders.map(r => r.id), ['me'])
  assert.equal(s.birdies, 2)
  assert.deepEqual(season(group, kst('2026-12-28T00:00')).weekly, [])
})

test('Club: preserve ties in monthly honors and handle a week spanning a year change', () => {
  const [group] = groups([
    card('2026-12-31T23:59', par, par),
    card('2027-01-01T00:00', par, bogey),
  ])
  const s = season(group, kst('2027-01-01T01:00'))
  assert.deepEqual(s.monthly.map(r => r.place), [1, 2])
  assert.deepEqual(s.weekly.map(r => r.place), [1, 1])
  assert.equal(s.archive.length, 1)
  assert.equal(s.archive[0].champions.length, 2)
  assert.equal(s.medalists.length, 2)
  assert.deepEqual(s.birdieLeaders, [])
})

test('Club: four-player teams are fixed by seats, a skin carries until a unique low score', () => {
  const result = round({
    fourth: player(4, [1, 0, 1]), third: player(3, [0, -1, 0]),
    second: player(2, [-1, 1, 0]), first: player(1, [-1, 0, 0]),
  })
  assert.deepEqual(result.teams.map(t => t.team.map(p => p.id)), [[1, 3], [2, 4]])
  assert.deepEqual(result.teams.map(t => t.total), [-2, -1])
  assert.deepEqual(result.holes.map(h => h.winner?.id), [undefined, 3, undefined])
  assert.equal(result.flags.get(3), 2)
  assert.equal(result.carry, 1)
  assert.equal([...result.flags.values()].reduce((a, b) => a + b) + result.carry, 3)
})

test('Club: pairs and trios play one cooperative best ball, no award for an all-tied game', () => {
  const pair = { a: player(1, par), b: player(2, par) }
  assert.equal(round(pair).carry, 3)
  const result = round({ ...pair, c: player(3, [1, 1, -1]) })
  assert.equal(result.teams.length, 1)
  assert.deepEqual(result.teams[0].scores, [0, 0, -1])
  assert.equal(result.flags.get(3), 3)
  assert.equal(result.carry, 0)
})

test('Club: match play counts holes and the captain faces three players in seat order', () => {
  const a = {...player(1, [-1,1,0]), level:1}
  const b = {...player(2, [0,0,0]), level:4}
  const c = {...player(3, [-1,1,0]), level:4}
  const d = {...player(4, [0,0,-1]), level:3}
  assert.deepEqual(round({a,b}).duels.map(h => h.result),[1,-1,0])
  assert.deepEqual(round({a,b,c}).duels,[])
  const cup = round({d,b,c,a})
  assert.equal(cup.captain.id,2)
  assert.deepEqual(cup.duels.map(h => h.opponent.id), [1,3,4])
  assert.deepEqual(cup.duels.map(h => h.result), [-1,1,-1])
})

test('Club: quarterly cups use up to six best weeks and reset at Korean midnight', () => {
  const entries = ['10-01','10-12','10-20','11-01','11-23','12-04','12-13']
    .map((day, i) => card('2026-' + day + 'T13:00', i ? birdie : bogey, par))
  const [group] = groups(entries)
  const dec = season(group, kst('2026-12-31T23:59'))
  assert.equal(dec.quarter,4)
  assert.equal(dec.cup[0].total,-6)
  assert.deepEqual(season(group, kst('2027-01-01T00:00')).cup,[])
})

test('Club co-op: pooled points need a contribution from every confirmed player', () => {
  const date = '2026-12-14T18:00'
  const misses = [1, 1, 1]
  const rounds = [
    card(date, par, misses), card(date, birdie, misses, true), card(date, par, misses),
    // Local shots awaiting acknowledgement and a different roster cannot contribute.
    { ...card(date, par, [0]), me: player(1, par) },
    { ...card(date, [0, 0], par), me: player(1, par) },
    { ...card(date, par, par), players: { me: player(1, par), outsider: player(2, par) } },
  ]
  const original = structuredClone(rounds)
  const now = kst(date)
  const result = cooperation(groups(rounds)[0], now)
  assert.equal(result.current.goal, 8)
  assert.equal(result.current.total, 9)
  assert.equal(result.current.achieved, false)
  assert.equal(result.completed.length, 0)
  assert.deepEqual(rounds, original)
  const finish = card('2026-12-20T23:59', misses, [0, 1, 1], true)
  const [group] = groups([finish, ...rounds])
  const final = cooperation(group, finish.updated)
  assert.equal(final.current.achieved, true)
  assert.equal(final.completed.length, 1)
  assert.equal(final.honor.weeks, 1)
  assert.deepEqual(final.current.contributions, [{ id: 'rival', points: 1 }, { id: 'me', points: 9 }])
  const monday = cooperation(group, kst('2026-12-21T00:00'))
  assert.equal(monday.current.total, 0)
  assert.equal(monday.current.name, final.next.name)
  assert.equal(monday.honor.weeks, 1)
})

test('Club co-op: only shared saves, mixed plans and successful focus count on their weeks', () => {
  const shared = card('2026-12-01T12:00', [0, 1, 0], [1, -1, 0])
  shared.players.third = player(3, [0, 1, 0])
  // Only one player saved the second, all three saved the third. Each gets at most one per hole.
  const result = cooperation(groups([shared])[0], shared.updated).current
  assert.equal(result.goal, 9)
  assert.deepEqual(result.contributions.map(c => c.points), [2, 1, 2])
  const focus = card('2026-12-08T12:00', birdie, [1, -1, 0])
  focus.players.third = player(3, par)
  focus.players.third.focus = -1
  focus.players.fourth = player(4, par)
  const focused = cooperation(groups([focus])[0], focus.updated).current
  assert.equal(focused.goal, 4)
  assert.deepEqual(focused.contributions.map(c => c.points), [1, 0, 0, 1])
  const mix = card('2026-12-21T00:00', par, par)
  mix.players.me.picks = [1, 1, 1]
  assert.equal(cooperation(groups([mix])[0], mix.updated).current.achieved, false)
  mix.players.me.picks[1] = 0
  assert.equal(cooperation(groups([mix])[0], mix.updated).current.achieved, true)
})

test('Club co-op: one medal per successful week, across years, missed weeks and archive changes', () => {
  const dates = ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-14',
    '2026-12-21', '2026-12-21', '2026-12-28', '2027-01-18']
  const rounds = dates.map(day => card(day + 'T18:00', par, par))
  const [group] = groups(rounds)
  assert.equal(new Set(rounds.map(e => thisWeek(e.updated).name)).size, 4)
  const end = cooperation(group, kst('2027-01-04T00:00'))
  assert.equal(end.completed.length, 5)
  assert.equal(end.honor.weeks, 4)
  assert.equal(end.nextHonor.weeks, 6)
  const now = rounds.at(-1).updated
  assert.equal(cooperation(group, now).honor.weeks, 6)
  const afterRemoval = groups(rounds.slice(1))[0]
  assert.equal(cooperation(afterRemoval, now).completed.length, 5)
  assert.equal(cooperation(afterRemoval, now).honor.weeks, 4)
})
