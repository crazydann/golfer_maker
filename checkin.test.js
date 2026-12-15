const test = require('node:test')
const assert = require('node:assert/strict')
const g = require('./engine.js')
const L = g.life

const monday = Date.UTC(2026, 11, 14, 0)
const reload = (s) => JSON.parse(JSON.stringify(s))
const golfer = () => g.create({ age: 45 })

function confirm(s, now = s.checkin?.readyAt ?? monday) {
  const receipt = L.confirm(s, now)
  assert.ok(receipt)
  assert.ok(Number.isFinite(s.checkin.readyAt) && s.checkin.readyAt > now)
  return receipt
}

function blocked(s, now) {
  const before = reload(s)
  assert.equal(L.confirm(s, now), false)
  assert.deepEqual(s, before)
}

test('one confirmation consumes one activity, even after days away or a clock rollback', () => {
  const s = golfer()
  confirm(s, monday)
  assert.equal(L.today(s), 0)
  assert.equal(L.cursor(s), 1)
  assert.deepEqual(s.life.partial.slots, ['meal'])
  assert.equal(s.energy, 91) // Sleep and breakfast are applied exactly once.
  assert.equal(s.money, 1200)
  const morning = reload(s)
  assert.equal(L.step(s), false)
  assert.equal(g.train(s), false)
  assert.deepEqual(s, morning)
  blocked(s, monday - 1)
  blocked(s, monday)
  blocked(s, s.checkin.readyAt - 1)
  const late = s.checkin.readyAt + 7 * 86400000
  confirm(s, late)
  assert.equal(L.today(s), 0)
  assert.equal(L.cursor(s), 2)
  assert.deepEqual(s.life.partial.slots, ['meal', 'work'])
  assert.equal(s.energy, 85)
  assert.equal(s.money, 1250)
  blocked(s, late)
  confirm(s)
  assert.equal(L.today(s), 1)
  assert.equal(L.cursor(s), 0)
  assert.deepEqual(s.life.log[0].slots, ['meal', 'work', 0])
  assert.equal(s.energy, 70)
  assert.equal(s.money, 1250)
})

for (const key of ['balanced', 'office', 'active', 'rest']) {
  test(`${key}: all 21 independent confirmations match the weekly simulation across reloads`, () => {
    const weekly = golfer()
    assert.ok(L.preset(weekly, key))
    let s = reload(weekly)
    assert.equal(g.train(weekly), true)
    for (let n = 0; n < 21; n++) {
      const day = Math.floor(n / 3)
      const slot = n % 3
      assert.equal(L.today(s), day)
      assert.equal(L.cursor(s), slot)
      const before = reload(s)
      const forecast = L.preview(s, day, slot)
      assert.deepEqual(s, before)
      if (slot < 2) {
        assert.deepEqual(forecast.life.partial.slots, weekly.life.log[day].slots.slice(0, slot + 1))
      } else {
        assert.deepEqual(forecast.life.log[day], weekly.life.log[day])
      }
      const receipt = confirm(s)
      assert.deepEqual(receipt, s.checkin.result)
      assert.deepEqual(
        [receipt.d, receipt.k, receipt.id],
        [day, slot, weekly.life.log[day].slots[slot]],
      )
      assert.equal(receipt.net, s.money - before.money)
      assert.equal(receipt.energy, s.energy - before.energy)
      assert.deepEqual(
        receipt.gains,
        s.stats.map((v, i) => v - before.stats[i]),
      )
      for (const field of ['stats', 'energy', 'money', 'life']) {
        assert.deepEqual(s[field], forecast[field], `${field}, activity ${n}`)
      }
      s = reload(s)
      assert.equal(s.phase, n === 20 ? 'summary' : 'plan')
      assert.equal(s.weeks.length, n === 20 ? 1 : 0)
    }
    for (const field of ['stats', 'energy', 'money', 'life', 'weeks']) {
      assert.deepEqual(s[field], weekly[field], field)
    }
    blocked(s, s.checkin.readyAt)
  })
}

test('buying gear at noon affects only future training and does not replay morning rewards', () => {
  const s = golfer()
  confirm(s)
  assert.ok(g.buy(s, 0))
  const purchase = reload(s)
  blocked(s, s.checkin.readyAt - 1)
  const forecast = L.preview(s, 0, 2)
  assert.deepEqual(s, purchase)
  assert.deepEqual(forecast.life.log[0].gains, [4, 0, 0, 0])
  confirm(s)
  confirm(s)
  assert.equal(s.money, 350)
  assert.equal(s.life.log[0].net, 50)
  assert.equal(s.stats[0], 49)
  assert.deepEqual(s.life.log[0], forecast.life.log[0])
})

test('past sleep and activities lock while upcoming slots remain editable', () => {
  const s = golfer()
  confirm(s)
  assert.equal(L.start(s), 0)
  assert.equal(L.set(s, 0, { sleep: 9 }), false)
  assert.equal(L.set(s, 0, { slots: ['walk', 'work', 'family'] }), false)
  assert.equal(L.set(s, 0, { training: 0 }), false)
  assert.ok(L.set(s, 0, { slots: ['meal', 'video', 'family'] }))
  confirm(s)
  assert.equal(L.set(s, 0, { slots: ['meal', 'work', 'family'] }), false)
  assert.ok(L.preset(s, 'active'))
  const plan = L.calendar(s)[0]
  assert.deepEqual(plan.slots.slice(0, 2), ['meal', 'video'])
  assert.equal(plan.sleep, 7)
  confirm(s)
  assert.equal(s.money, 1140)
  assert.deepEqual(s.life.log[0].gains, [4, 0, 0, 0])
  assert.equal(L.set(s, 0, { sleep: 8 }), false)
})

test('a morning workout cannot be moved, upgraded retroactively or scheduled again by a preset', () => {
  const s = golfer()
  assert.ok(L.set(s, 0, { training: 0 }))
  confirm(s)
  assert.equal(L.start(s), 1)
  assert.deepEqual(s.life.partial.slots, [0])
  assert.equal(L.set(s, 0, { training: 2 }), false)
  assert.ok(g.buy(s, 0))
  assert.ok(L.preset(s, 'office'))
  assert.equal(L.calendar(s)[0].training, 0)
  s.plan = g.recommend(s, 2)
  assert.equal(s.plan[0], 0)
  confirm(s)
  confirm(s)
  assert.deepEqual(s.life.log[0].slots, [0, 'work', 'family'])
  assert.deepEqual(s.life.log[0].gains, [3, 0, 0, 0])
  assert.equal(s.stats[0], 48)
})

test('an unaffordable activity leaves the checkpoint intact for an immediate correction', () => {
  const s = golfer()
  s.money = 59
  assert.ok(L.set(s, 0, { slots: ['meal', 'video', 'family'] }))
  confirm(s)
  const due = s.checkin.readyAt
  assert.deepEqual(L.preview(s, 0, 1), { short: 0, slot: 1 })
  blocked(s, due)
  assert.ok(L.set(s, 0, { slots: ['meal', 'work', 'family'] }))
  confirm(s, due)
  assert.equal(s.money, 109)
  assert.deepEqual(s.life.partial.slots, ['meal', 'work'])
})

test('a weekly target pays on the qualifying morning, exactly once across save and reload', () => {
  let s = golfer()
  s.plan.fill(4)
  for (let day = 0; day < 3; day++) {
    assert.ok(L.set(s, day, { slots: ['balance', 'balance', 'family'] }))
  }
  for (let n = 0; n < 6; n++) confirm(s)
  const accuracy = s.stats[1]
  confirm(s)
  assert.equal(s.stats[1], accuracy + 1)
  assert.equal(s.life.partial.gains[1], 1)
  s = reload(s)
  confirm(s)
  confirm(s)
  assert.equal(s.stats[1], accuracy + 1)
  assert.equal(s.life.log[2].gains[1], 1)
})

test('reserved Sundays require confirmation and the timer survives event and tournament transitions', () => {
  for (const week of [2, 4]) {
    const s = golfer()
    s.week = week
    for (let n = 0; n < 20; n++) confirm(s)
    assert.equal(L.start(s), 5)
    assert.equal(L.today(s), 6)
    assert.equal(L.cursor(s), 2)
    assert.equal(s.phase, 'plan')
    blocked(s, s.checkin.readyAt - 1)
    confirm(s)
    const next = s.checkin.readyAt
    assert.equal(s.weeks.at(-1).days[6].slots[2], 'reserved')
    g.proceed(s)
    assert.equal(s.phase, week === 2 ? 'choice' : 'round')
    blocked(s, next)
    if (week === 2) g.choose(s, 0)
    else {
      for (let i = 0; i < 3; i++) g.play(s, false, () => 0.5)
      blocked(s, next)
      g.proceed(s)
    }
    assert.equal(s.week, week + 1)
    assert.equal(L.today(s), 0)
    assert.equal(L.cursor(s), 0)
    assert.equal(s.checkin.readyAt, next)
    blocked(s, next - 1)
    confirm(s, next)
    assert.equal(L.cursor(s), 1)
  }
})

test('Korean clock boundaries unlock exactly at the next opening, even around midnight', () => {
  const korea = (hour, minute = 0) => Date.UTC(2026, 11, 14, hour - 9, minute)
  for (const [hour, next] of [
    [6, 12],
    [12, 18],
    [18, 30],
  ]) {
    assert.equal(L.nextOpening(korea(hour) - 1), korea(hour))
    assert.equal(L.nextOpening(korea(hour)), korea(next))
  }
  assert.equal(L.nextOpening(korea(23, 45)), korea(30))
  assert.equal(L.nextOpening(korea(0)), korea(6))
  assert.equal(L.koreaDay(korea(0) - 1) + 1, L.koreaDay(korea(0)))
  const s = golfer()
  confirm(s, korea(11, 59))
  blocked(s, korea(12) - 1)
  assert.equal(g.train(s), false)
  assert.equal(L.step(s), false)
  confirm(s, korea(12))
  blocked(s, korea(18) - 1)
  confirm(s, korea(18))
  blocked(s, korea(30) - 1)
})

test('daily course choices are independent of activities, rotate at midnight, and never pay twice', () => {
  const lessons = require('./assets/range-lessons.js')
  const s = golfer()
  confirm(s, monday)
  const next = s.checkin.readyAt
  for (let i = 0; i < lessons.length; i++) {
    const now = monday + i * 86400000
    const day = L.koreaDay(now)
    const q = lessons[day % lessons.length]
    assert.equal(q.choices.length, 2)
    const correct = i % 2 === 0
    const pick = correct ? q.answer : 1 - q.answer
    const before = s.money
    const award = (correct ? 60 : 30) + ((i + 1) % 7 === 0 ? 200 : 0)
    assert.equal(g.answerLesson(s, day, 2, now), false)
    assert.equal(g.answerLesson(s, day - 1, pick, now), false)
    assert.deepEqual(g.answerLesson(s, day, pick, now), { day, pick, visits: i + 1, prize: award })
    assert.equal(s.money, before + award)
    assert.equal(g.answerLesson(s, day, pick, now), false)
    assert.equal(g.answerLesson(s, day - 1, pick, now - 86400000), false)
    assert.equal(s.money, before + award)
    assert.equal(s.checkin.readyAt, next)
  }
  assert.equal(L.cursor(s), 1)
  const afterBreak = monday + 50 * 86400000
  assert.equal(g.answerLesson(s, L.koreaDay(afterBreak), 0, afterBreak).visits, lessons.length + 1)
})

test('Korean dates cross year and leap-day boundaries without moving the training queue', () => {
  const s = golfer()
  const initial = reload(s)
  for (const [instant, today, tomorrow] of [
    ['2026-12-31T14:59:59.999Z', '12월 31일 목요일', '1월 1일 금요일'],
    ['2026-12-31T15:00:00Z', '1월 1일 금요일', '1월 2일 토요일'],
    ['2028-02-28T15:00:00Z', '2월 29일 화요일', '3월 1일 수요일'],
  ]) {
    const now = Date.parse(instant)
    assert.equal(L.dateInfo(L.planDay(s, 0, now)).label, today)
    assert.equal(L.dateInfo(L.planDay(s, 1, now)).label, tomorrow)
    assert.deepEqual(s, initial)
  }
})

test('training receipts keep their dates when future activities move after a break', () => {
  const s = golfer()
  for (let i = 0; i < 3; i++) confirm(s)
  const evening = s.checkin.confirmedAt
  const mondayDay = L.koreaDay(monday)
  const next = s.checkin.readyAt
  assert.equal(L.planDay(s, 0, evening), mondayDay)
  assert.equal(L.planDay(s, 1, evening), mondayDay + 1)
  assert.equal(L.planDay(s, 1, next), mondayDay + 1)
  const gap = next + 8 * 86400000
  const saved = reload(s)
  assert.equal(L.planDay(s, 1, gap), L.koreaDay(gap))
  assert.equal(L.planDay(s, 6, gap), L.koreaDay(gap) + 5)
  assert.equal(L.planDay(s, 0, gap), mondayDay)
  assert.deepEqual(s, saved)
  confirm(s, gap)
  confirm(s)
  confirm(s)
  const last = L.koreaDay(s.checkin.confirmedAt)
  assert.equal(L.completedOn(s, 1, 1), last)
  // Before v15 only the most recent check-in can be dated reliably.
  delete s.completedOn
  assert.equal(L.planDay(s, 0, gap), undefined)
  assert.equal(L.planDay(s, 1, gap), last)
  confirm(s)
  assert.equal(L.completedOn(reload(s), 1, 1), last)
})

test('week rollover retains each completion date and leaves daily rewards on real time', () => {
  const s = golfer()
  for (let i = 0; i < 21; i++) confirm(s)
  const now = s.checkin.confirmedAt
  const day = L.koreaDay(now)
  assert.equal(L.completedOn(s, 1, 6), day)
  g.proceed(s)
  assert.equal(L.planDay(s, 0, now), day + 1)
  assert.equal(L.dateInfo(day).iso, '2026-12-20')
  assert.ok(g.answerLesson(s, day, 0, now))
  assert.equal(g.answerLesson(s, day, 0, now), false)
  assert.ok(g.answerLesson(s, day + 1, 0, Date.parse('2026-12-20T15:00:00Z')))
  assert.equal(L.completedOn(s, 1, 6), day)
})

test('late evening and next morning can share a Korean date without skipping or replaying a slot', () => {
  const s = golfer()
  confirm(s)
  confirm(s)
  const late = Date.parse('2026-12-15T01:00+09:00')
  const next = Date.parse('2026-12-15T06:00+09:00')
  const day = L.koreaDay(late)
  assert.equal(confirm(s, late).k, 2)
  assert.equal(s.checkin.readyAt, next)
  blocked(s, next - 1)
  for (const now of [late, next]) {
    assert.equal(L.planDay(s, 0, now), day)
    assert.equal(L.planDay(s, 1, now), day)
    assert.equal(L.planDay(s, 2, now), day + 1)
  }

  // A pre-calendar save has only the latest receipt. Its date must survive
  // the first confirmation on the new activity day.
  delete s.completedOn
  const saved = reload(s)
  assert.equal(L.planDay(saved, 0, next), day)
  assert.equal(L.planDay(saved, 1, next), day)
  assert.deepEqual(saved, s)
  assert.equal(confirm(saved).k, 0)
  assert.equal(L.planDay(saved, 1, next), day)
  assert.equal(confirm(saved).k, 1)
  const evening = saved.checkin.readyAt
  assert.equal(L.planDay(saved, 1, evening), day)
  assert.equal(confirm(saved).k, 2)
  assert.equal(L.completedOn(saved, 1, 0), day)
  assert.equal(L.completedOn(saved, 1, 1), day)
  assert.equal(L.planDay(saved, 2, evening), day + 1)
})

test('a continuing golfer dates the new season from the carried check-in time', () => {
  const journey = require('./assets/journey.js')
  for (const late of [false, true]) {
    const s = golfer()
    s.week = 12
    for (let i = 0; i < 20; i++) confirm(s)
    const last = s.checkin.readyAt + (late ? 7 * 3600000 : 0)
    confirm(s, last)
    g.proceed(s, last)
    for (let i = 0; i < 3; i++) g.play(s, false, () => 0.5)
    g.proceed(s, last)
    const next = reload(journey.nextYear(s))
    const due = s.checkin.readyAt
    assert.equal(next.checkin.readyAt, due)
    assert.equal(L.planDay(next, 0, last), L.koreaDay(last) + Number(!late))
    assert.equal(L.planDay(next, 0, due), L.koreaDay(due))
    assert.equal(L.planDay(next, 0, due + 3 * 86400000), L.koreaDay(due) + 3)
    assert.equal(L.completedOn(next, 1, 0), undefined)
    blocked(next, due - 1)
    assert.equal(confirm(next).d, 0)
  }
})
