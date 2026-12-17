'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const game = require('./engine.js')
const journey = require('./assets/journey.js')
const club = require('./assets/club.js')
const retake = require('./assets/return-shot.js')

const morning = Date.UTC(2026, 11, 14, 0) // 09:00 KST
const reload = (s) => JSON.parse(JSON.stringify(s))
const done = (s, id) => journey.list(s, id, retake.summary(s)).map((v) => v.done)
const confirm = (s) => assert.ok(game.life.confirm(s, s.checkin?.readyAt ?? morning))
const player = { name: '서하', gender: 'female', age: 54, body: 2, personality: 1 }

test('interests only change the featured path, including after a legacy save or a missed retry', () => {
  const s = game.create()
  const target = club.target(s, morning)
  club.hit(s, target.day, target.center, morning)
  assert.equal(journey.interest(s), undefined)
  assert.deepEqual(done(s, 'record'), [true, false, false])
  retake.select(s, 0)
  retake.play(s, 0, 0) // slide right of the fairway
  retake.select(s, 1)
  assert.deepEqual(done(s, 'return'), [true, false, false])
  retake.play(s, 1, 150)
  const before = reload(s)
  for (const path of journey.paths) {
    assert.equal(journey.choose(s, path.id), true)
    assert.equal(journey.interest(s).id, path.id)
    assert.deepEqual(done(s, 'record'), [true, false, false])
    assert.deepEqual(done(s, 'return'), [true, true, false])
  }
  assert.equal(journey.choose(s, 'auto'), true)
  assert.equal(journey.interest(s), undefined)
  const { journey: preferences, ...rest } = s
  assert.equal(preferences.focus, 'auto')
  assert.deepEqual(rest, before)
})

test('travel opens on completed game days, never on previews, partial days or double-counted Sundays', () => {
  let s = game.create(player)
  game.preview(s)
  for (let slot = 0; slot <= 21; slot++) {
    assert.equal(journey.days(s), Math.floor(slot / 3))
    assert.equal(journey.unlocked(s, 0), true)
    assert.equal(journey.unlocked(s, 1), slot >= 3)
    assert.equal(journey.unlocked(s, 2), slot >= 21)
    if (slot < 21) {
      confirm(s)
      s = reload(s)
    }
  }
  assert.equal(s.phase, 'summary')
  assert.equal(journey.tee(s, 2, true), null)
  game.proceed(s)
  assert.equal(journey.days(s), 7)
  assert.ok(journey.tee(s, 2, true))
})

test('invalid choices, closed courses, invalid aim and non-plan phases cannot write a save', () => {
  const s = game.create(player)
  const before = reload(s)
  for (const id of ['', '__proto__', 0, null]) assert.equal(journey.choose(s, id), false)
  for (const i of [-1, 0.1, '0', null, 1, 2, 3]) {
    assert.equal(journey.tee(s, i, true), null)
    assert.equal(journey.play(s, i, true, 0.5), false)
  }
  for (const pos of [NaN, -1, 1.01, Infinity, null, '0']) {
    assert.equal(journey.play(s, 0, false, pos), false)
  }
  assert.deepEqual(s, before)
  assert.equal(journey.nextYear(s), null)
  for (const phase of ['summary', 'choice', 'round', 'podium', 'end']) {
    const copy = { ...before, phase }
    assert.equal(journey.choose(copy, 'team'), false)
    assert.equal(journey.play(copy, 0, true, 0.5), false)
    assert.deepEqual(copy, { ...s, phase })
  }
  assert.equal(journey.nextYear({ ...game.create(), phase: 'end' }), null)
})

test('solo and partner keep distinct bests, one visit and no rewards or scheduling side effects', () => {
  let s = game.create(player)
  for (let i = 0; i < 21; i++) confirm(s)
  game.proceed(s)
  const { day, center } = club.target(s, morning)
  club.hit(s, day, center, morning)
  const before = reload(s)
  for (const i of [0, 1, 2]) {
    assert.equal(journey.next(s, true), i)
    assert.equal(journey.next(s, false), i)
    const tee = journey.tee(s, i, true)
    const c = journey.courses[i]
    assert.equal(tee.limit + c.friend, c.goal)
    assert.equal(journey.tee(s, i, false).limit, 3)
    const pos = (metres) => tee.center + (metres * tee.width) / 6
    assert.equal(journey.play(s, i, true, pos(tee.limit + 0.1)).won, false)
    assert.equal(journey.cleared(s, i, true), false)
    assert.equal(journey.cleared(s, i, false), true)
    assert.equal(journey.play(s, i, false, pos(-3)).firstWin, true)
    assert.equal(journey.cleared(s, i, true), false)
    assert.equal(journey.play(s, i, true, pos(-tee.limit)).firstWin, true)
    s = reload(s)
    const improved = journey.play(s, i, true, pos(0))
    assert.equal(improved.old, tee.limit)
    assert.equal(improved.firstWin, false)
    assert.equal(improved.best, 0)
    const missed = journey.play(s, i, false, pos(3.1))
    assert.equal(missed.won, false)
    assert.equal(missed.best, 3)
    const card = journey.card(s, i)
    assert.equal(card.best, 0)
    assert.equal(card.team, 0)
    assert.equal(card.solo, 3)
    assert.equal(card.tries, 5)
    assert.equal(card.week, 2)
    assert.equal(card.age, player.age)
  }
  for (const duo of [true, false]) assert.equal(journey.next(s, duo), -1)
  const { cards, ...unchanged } = s.journey
  assert.equal(Object.keys(cards).length, 3)
  assert.deepEqual({ ...s, journey: unchanged }, before)
})

test('the studio labels forecasts, ignores putting-only growth and holds both conditions constant', () => {
  const s = game.create(player)
  const stats = s.stats.slice()
  s.stats[2] += 5
  const demo = journey.comparison(s)
  assert.ok(demo.after.forecast)
  assert.equal(journey.improved(s), false)
  assert.deepEqual(demo.before.stats, s.stats)
  assert.deepEqual(done(s, 'swing'), [false, false, false])
  s.stats[1]++
  s.energy = 16
  s.life = { focus: 20, fatigue: 90 }
  const previous = reload(s)
  const { before, after } = journey.comparison(s)
  assert.equal(journey.improved(s), true)
  assert.ok(!after.forecast)
  assert.deepEqual(before.stats, stats)
  assert.deepEqual(after.stats, s.stats)
  assert.equal(after.energy, before.energy)
  assert.deepEqual(after.life, before.life)
  assert.deepEqual(done(s, 'swing'), [true, false, false])
  after.stats[1] = 0
  before.stats[0] = 0
  assert.deepEqual(s, previous)
  s.stats = [55, 55, 35, 38]
  assert.deepEqual(done(s, 'swing'), [true, true, false])
  s.stats = [70, 70, 35, 70]
  assert.deepEqual(done(s, 'swing'), [true, true, true])
})

function finish(s, win) {
  for (let step = 0; step < 300 && s.phase !== 'end'; step++) {
    // Make the daily claims on the very last Sunday, just before its final check-in.
    if (
      s.phase === 'plan' &&
      s.week === 12 &&
      game.life.today(s) === 6 &&
      game.life.cursor(s) === 2
    ) {
      const now = s.checkin.readyAt
      const { day, center } = club.target(s, now)
      assert.equal(club.hit(s, day, center, now).prize, 100)
      assert.ok(game.answerLesson(s, day, 0, now))
      assert.ok(recordDraw(s, now))
    }
    if (s.phase === 'plan') confirm(s)
    else if (s.phase === 'choice') game.choose(s, 1)
    else if (s.phase === 'round') game.play(s, s.round.length ? 0 : 2, () => (win ? 0 : 0.999))
    else game.proceed(s)
  }
  assert.equal(s.phase, 'end')
  assert.equal(s.signature.rounds.length, 3)
}

function recordDraw(s, now) {
  const { day, bend, drift } = game.signature.target(s, 'draw', now)
  return game.signature.record(s, 'draw', Math.round(-bend - drift), day, now)
}

test('two year changes retain a golfer’s history, count training once, and preserve KST lockouts', () => {
  const first = game.create({ ...player, age: 79 })
  const initial = first.stats.slice()
  journey.choose(first, 'trip')
  journey.play(first, 0, true, journey.tee(first, 0, true).center)
  retake.select(first, 1)
  retake.play(first, 1, 150)
  game.buy(first, 1)
  game.awardPractice(first, true)
  confirm(first)
  const { day, center } = club.target(first, morning)
  club.hit(first, day, center, morning)
  game.answerLesson(first, day, 0, morning)
  assert.ok(club.collect(first))
  assert.ok(recordDraw(first, morning))
  game.signature.rename(first, 'draw', '오름의 바람')
  finish(first, true)
  first.clubJobs = { day: { date: '2026-12-17', earned: 30, spent: 2 }, tickets: 1, levels: [11, 2, 3] }
  const second = journey.nextYear(first)
  assert.deepEqual(club.owned(second), [0, 1, 2, 3, 4, 5])
  assert.ok(club.equip(second, 4))
  assert.ok(recordDraw(second, second.checkin.readyAt))
  finish(second, false)
  const third = journey.nextYear(reload(second))
  const sessions = (s) =>
    s.weeks
      .flatMap((w) => w.days)
      .flatMap((row) => row.slots)
      .filter((id) => id === 0 || id === 'strength').length
  assert.equal(game.signature.profile(second).sessions, sessions(first) + sessions(second))
  assert.equal(club.worn(third), 4)
  for (const [year, previous, current] of [
    [2, first, second],
    [3, second, third],
  ]) {
    const before = structuredClone(previous)
    const fresh = journey.nextYear(previous)
    assert.equal(journey.season(current), year)
    assert.equal(journey.days(fresh), (year - 1) * 84)
    assert.equal(current.player.age, 80)
    assert.deepEqual(fresh.stats, previous.stats)
    assert.deepEqual(fresh.clubJobs, first.clubJobs)
    assert.notEqual(fresh.clubJobs.day, previous.clubJobs.day)
    assert.deepEqual(fresh.owned, previous.owned)
    assert.equal(fresh.money, previous.money)
    assert.deepEqual(fresh.results, [])
    assert.deepEqual(fresh.signature.rounds, [])
    assert.notEqual(fresh.signature.last, previous.signature.last)
    assert.deepEqual(game.signature.profile(fresh), game.signature.profile(previous))
    assert.equal(game.signature.profile(fresh).title, '오름의 바람')
    assert.equal(journey.interest(fresh).id, 'trip')
    assert.deepEqual(journey.card(fresh, 0), journey.card(first, 0))
    assert.deepEqual(done(fresh, 'return'), [true, true, false])
    assert.deepEqual(done(fresh, 'record'), [true, true, true])
    assert.deepEqual(club.owned(fresh), club.owned(first))
    assert.equal(club.collect(fresh), 0)
    assert.deepEqual(fresh.checkin, previous.checkin)
    assert.equal(game.life.confirm(fresh, fresh.checkin.readyAt - 1), false)
    const now = fresh.checkin.confirmedAt
    const tee = club.target(fresh, now)
    assert.equal(game.answerLesson(fresh, tee.day, 0, now), false)
    assert.equal(club.hit(fresh, tee.day, tee.center, now).prize, 0)
    assert.equal(recordDraw(fresh, now), false)
    const midnight = (tee.day + 1) * 86_400_000 - 9 * 3_600_000
    assert.ok(game.answerLesson(fresh, tee.day + 1, 0, midnight))
    assert.equal(
      club.hit(fresh, tee.day + 1, club.target(fresh, midnight).center, midnight).prize,
      100,
    )
    assert.ok(recordDraw(fresh, midnight))
    assert.equal(game.life.confirm(fresh, midnight), false)
    const pair = journey.comparison(fresh)
    assert.deepEqual(pair.before.stats, initial)
    assert.equal(pair.before.player.age, 79)
    assert.equal(pair.after.player.age, 80)
    assert.notEqual(pair.before.player, fresh.journey.first.player)
    confirm(fresh)
    journey.play(fresh, 0, true, 0)
    assert.equal(journey.card(fresh, 0).age, 79)
    retake.select(fresh, 0)
    assert.deepEqual(previous, before)
  }
})

test('best shots capture the golfer, original club conditions, green and impact only when earned', () => {
  const s = game.create(player)
  const t = club.target(s, morning)
  const fire = (value) => journey.remember(s, t, club.hit(s, t.day, value, morning))
  fire(t.center)
  const first = reload(s.journey.pin)
  assert.equal(first.hole, t.hole)
  assert.equal(first.near.error, 0)
  assert.equal(first.near.distance, t.distance)
  assert.equal(first.player.name, player.name)
  assert.equal(first.energy, s.energy)
  const tee = journey.tee(s, 0, true)
  journey.play(s, 0, true, tee.center)
  const trip = reload(s.journey.cards[0].clip)
  assert.deepEqual(trip.near.pin, journey.courses[0].pin)
  assert.equal(trip.near.partner, journey.courses[0].friend)
  assert.equal(trip.near.limit, tee.limit)
  s.stats[0] = 99
  s.player.age = 77
  s.energy = 3
  fire(0)
  journey.play(s, 0, false, 0)
  assert.deepEqual(reload(s.journey.pin), first)
  assert.deepEqual(reload(s.journey.cards[0].clip), trip)
})

test('chosen misses replay the original swing after reload, records and a change of season', () => {
  const s = game.create(player)
  confirm(s)
  const t = club.target(s, morning)
  const fire = (position) => {
    const receipt = club.hit(s, t.day, position, morning)
    journey.remember(s, t, receipt)
    return journey.snapshot(s, t, receipt)
  }
  fire(t.center)
  const miss = fire(0)
  assert.ok(miss.near.error < -3)
  assert.equal(miss.weekday, game.life.today(s))
  assert.equal(miss.season, 1)
  const before = reload(s)
  assert.equal(journey.addFavorite(s, miss), true)
  miss.player.age = 70
  miss.stats[0]++
  const saved = journey.favorites(s)[0]
  assert.notEqual(saved.player.age, miss.player.age)
  assert.deepEqual(saved.stats, before.stats)
  assert.equal(s.journey.pin.near.error, 0)
  assert.deepEqual(reload(s), { ...before, journey: { ...before.journey, favorites: [saved] } })
  const tee = journey.tee(s, 0, true)
  const team = journey.snapshot(s, tee, journey.play(s, 0, true, 1), true)
  assert.ok(team.near.error > team.near.limit)
  assert.equal(team.near.partner, journey.courses[0].friend)
  assert.equal(journey.addFavorite(s, team), true)
  journey.play(s, 0, false, tee.center)
  assert.equal(journey.card(s, 0).best, 0)
  assert.deepEqual(journey.favorites(reload(s)), [team, saved])
  s.phase = 'end'
  const next = journey.nextYear(reload(s))
  next.stats[0]++
  assert.deepEqual(journey.favorites(next), [team, saved])
  assert.equal(journey.removeFavorite(s, 0), false)
  assert.equal(journey.removeFavorite(next, 0), true)
  assert.deepEqual(journey.favorites(next), [saved])
  assert.deepEqual(journey.favorites(s), [team, saved])
  assert.deepEqual(next.journey.cards, s.journey.cards)
})

test('personal album deduplicates retries and never evicts a shot without an explicit removal', () => {
  const s = game.create()
  const initial = reload(s)
  assert.deepEqual(journey.favorites(s), [])
  assert.equal(journey.addFavorite(s, null), false)
  assert.equal(journey.snapshot(s, club.target(s, morning), false), null)
  assert.equal(journey.removeFavorite(s, 0), false)
  assert.deepEqual(s, initial)
  const tee = journey.tee(s, 0, false)
  const play = (aim) => journey.snapshot(s, tee, journey.play(s, 0, false, aim), true)
  for (let i = 0; i < journey.favoriteLimit; i++) {
    const aim = i / 10
    assert.equal(journey.addFavorite(s, play(aim)), true)
    const retry = play(aim)
    assert.equal(journey.addFavorite(s, retry), false)
    assert.equal(journey.favoriteIndex(reload(s), retry), 0)
  }
  const shot = play(1)
  const full = reload(s)
  assert.equal(journey.addFavorite(s, shot), false)
  for (const index of [-1, 5, 0.1, '1', NaN]) assert.equal(journey.removeFavorite(s, index), false)
  assert.deepEqual(reload(s), full)
  assert.equal(journey.removeFavorite(s, 1), true)
  assert.equal(journey.addFavorite(s, shot), true)
  const kept = journey.favorites(full)
  assert.deepEqual(journey.favorites(s), [shot, kept[0], ...kept.slice(2)])
  assert.deepEqual(s.journey.cards, full.journey.cards)
})

test('birthdays preserve the selected or legacy portrait without rewriting the old season', () => {
  for (const age of [24, 34, 54, 80]) {
    for (const look of [0, 1, 2, 3, undefined]) {
      const s = game.create({ ...player, age, look })
      s.phase = 'end'
      const original = reload(s)
      const next = journey.nextYear(s)
      assert.equal(next.player.age, Math.min(80, age + 1))
      assert.equal(next.player.look, look ?? game.ageTier(age))
      assert.deepEqual(next.stats, s.stats)
      assert.deepEqual(s, original)
    }
  }
})
