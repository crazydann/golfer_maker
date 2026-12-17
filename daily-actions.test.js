'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const game = require('./engine.js')
const { read, active } = require('./assets/daily-actions.js')
const L = game.life
const morning = Date.parse('2026-12-15T09:30+09:00')
const noon = Date.parse('2026-12-15T12:00+09:00')
const midnight = Date.parse('2026-12-16T00:00+09:00')
const day = L.koreaDay(morning)

test('count each playable opportunity once across menus, with no side effects', () => {
  const s = game.create()
  const original = structuredClone(s)
  const pending = read(s, morning)
  assert.deepEqual(pending.items, ['near', 'toSlot', 'invite', 'training', 'lesson', 'signature', 'putt'])
  const paths = [
    'home',
    'todayTasks',
    'schedule',
    'dayTab',
    'weekTab',
    'practice',
    'putt',
    'records',
    'markers',
    'shotBook',
    'invite',
    'invitePlay',
    'training',
    'trainStart',
    'growth',
  ]
  for (const key of paths) assert.equal(active(s, pending, { do: key }), true, key)
  assert.equal(active(s, pending, { do: 'shop' }), false)
  assert.equal(active(s, pending, { task: 'signature', taskDay: String(day - 1) }), false)
  assert.deepEqual(s, original)
  for (const phase of ['round', 'choice', 'end']) {
    assert.deepEqual(read({ ...s, phase }, morning).items, [])
  }
})

test('a quiz leads into coaching only while one of the three skills can still grow', () => {
  const s = game.create()
  assert.ok(game.answerLesson(s, day, 0, morning))
  const pending = read(s, morning)
  assert.equal(pending.items.includes('lesson'), false)
  assert.equal(pending.items.includes('coach'), true)
  assert.equal(pending.routes.lesson, true)
  assert.equal(pending.routes.answer, false)
  assert.equal(read({ ...s, stats: [100, 100, 100, 55] }, morning).routes.lesson, false)
  assert.equal(read({ ...s, coaching: { week: s.week } }, morning).routes.lesson, false)
  assert.equal(read(s, midnight).routes.coach, false)
  assert.equal(read(s, midnight).routes.answer, true)
})

test('time opens the next check-in separately from daily and weekly rewards', () => {
  const s = game.create()
  assert.ok(L.confirm(s, morning))
  s.practice = { [s.week]: { holed: false } }
  s.signature = { savedOn: day }
  s.near = { day }
  s.lesson = { day, coached: true }
  s.journey = { invite: { holes: [{ day }] } }
  const training = require('./assets/training.js')
  assert.ok(read(s, morning).routes.putt)
  assert.ok(training.practice(s, morning, 'putt'))
  assert.equal(read(s, morning).routes.putt, false)
  for (let i = 0; i < 5; i++) assert.ok(training.start(s, i, noon - 1))
  assert.deepEqual(read(s, noon - 1).items, [])
  assert.deepEqual(read(s, noon).items, ['toSlot'])
  assert.deepEqual(read(s, midnight - 1).items, ['training', 'toSlot'])
  assert.deepEqual(read(s, midnight).items, ['training', 'toSlot', 'near', 'invite', 'lesson', 'signature', 'putt'])
  const record = read({ ...s, journey: { focus: 'record' } }, midnight)
  assert.equal(record.routes.journey, true)
  assert.equal(record.routes.markers, false)
  assert.equal(record.routes.weekTab, true)
  assert.equal(record.routes.schedule, true)
  assert.equal(record.routes.records, true)
})

test('a missing workout points only to choices affordable with the remaining energy', () => {
  const s = game.create()
  assert.ok(L.confirm(s, morning))
  assert.ok(L.confirm(s, noon))
  s.energy = 0
  s.plan[0] = null
  const before = structuredClone(s)
  const pending = read(s, s.checkin.readyAt)
  assert.equal(pending.items[0], 'repairSlot')
  assert.equal(pending.routes.step, false)
  const marked = (action, n, day = '0') => active(s, pending, { do: action, n, day })
  assert.ok(marked('repairSlot', '2'))
  assert.ok(marked('lifeSlot', '2'))
  assert.ok(marked('edit', '0'))
  assert.ok(!marked('set', '0'))
  assert.ok(!marked('set', '4', '1'))
  assert.ok(marked('set', '4'))
  assert.deepEqual(s, before)
})

test('fixing an unaffordable life activity checks only the current time slot', () => {
  const s = game.create()
  assert.ok(L.confirm(s, morning))
  s.money = 0
  const slots = L.calendar(s)[0].slots
  slots[1] = 'screen'
  assert.ok(L.set(s, 0, { slots }))
  const before = structuredClone(s)
  const pending = read(s, noon)
  assert.equal(pending.items[0], 'repairSlot')
  const marked = (field, n = '1') => active(s, pending, { do: 'pickLife', n, day: '0', field })
  assert.ok(marked('work'))
  assert.ok(!marked('screen'))
  assert.ok(!marked('work', '2'))
  assert.deepEqual(s, before)
})

test('midnight marks a missing morning workout before the 6 AM check-in', () => {
  const s = game.create()
  assert.ok(L.confirm(s, morning))
  assert.ok(L.confirm(s, noon))
  assert.ok(L.confirm(s, s.checkin.readyAt))
  assert.ok(L.set(s, 1, { training: 0 }))
  s.plan[1] = null
  const repair = { do: 'repairSlot', day: '1', n: '0' }
  assert.equal(active(s, read(s, midnight - 1), repair), false)
  assert.equal(active(s, read(s, midnight), repair), true)
  s.plan[1] = 4
  assert.equal(active(s, read(s, midnight), repair), false)
  assert.equal(read(s, s.checkin.readyAt - 1).routes.step, false)
  assert.equal(read(s, s.checkin.readyAt).routes.step, true)
})

test('show one recovery opportunity on return, then other activities after practising', () => {
  const s = game.create()
  const training = require('./assets/training.js')
  s.journey = { training: { skills: { 0: { day: day - 14, level: 3 }, 1: { day: day - 9, level: 1 } } } }
  assert.equal(read(s, morning).primary, 'training')
  assert.ok(training.start(s, 0, morning))
  assert.equal(read(s, morning).primary, 'near')
  const ready = morning + 60000
  const pending = read(s, ready)
  assert.equal(pending.primary, 'training')
  assert.equal(pending.items[0], 'training')
  assert.equal(pending.items.filter((key) => key === 'training').length, 1)
  assert.ok(training.claim(s, ready))
  assert.equal(read(s, ready).primary, 'near')
  assert.equal(read(s, ready).session.rows[1].lost, 1)
  assert.ok(read(s, ready).items.includes('training'))
  assert.equal(read(s, midnight).primary, 'training')
})

test('the gap after daily basics respects a chosen interest', () => {
  const s = game.create()
  s.near = { day }
  s.lesson = { day }
  assert.equal(read(s, morning).primary, 'toSlot')
  s.checkin = { readyAt: noon, confirmedAt: morning }
  assert.equal(read(s, morning).primary, 'invite')
  s.journey = { focus: 'trip' }
  assert.equal(read(s, morning).primary, null)
  assert.ok(read(s, morning).items.includes('invite'))
  assert.equal(read(s, noon).primary, 'toSlot')
})

test('the last open skill keeps training visible, and each result can light up independently', () => {
  const s = game.create()
  const training = require('./assets/training.js')
  const dot = (now, key, n) => active(s, read(s, now), { do: key, n: String(n) })
  for (let i = 0; i < 5; i++) {
    const now = morning + i * 1000
    assert.ok(dot(now, 'skillPick', i))
    assert.ok(dot(now, 'trainStart', i))
    assert.ok(training.start(s, i, now))
    assert.equal(dot(now, 'skillPick', i), false)
    assert.equal(dot(now, 'trainClaim', i), false)
    assert.equal(dot(now, 'trainStart', i), false)
    const pending = read(s, now)
    assert.equal(pending.items.filter(k => k === 'training').length, i === 4 ? 0 : 1)
    for (const k of ['training', 'growth', 'trainStart']) assert.equal(pending.routes[k], i < 4)
    for (const k of ['putt', 'lesson', 'invite', 'near', 'signature', 'toSlot']) assert.ok(pending.routes[k])
  }
  const end = morning + 60000
  assert.ok(dot(end, 'trainClaim', 0))
  assert.equal(dot(end, 'trainStart', 0), false)
  assert.equal(dot(end, 'skillPick', 1), false)
  assert.ok(dot(end + 1000, 'skillPick', 1))
  assert.ok(training.claim(s, end + 1000, 1))
  assert.ok(dot(end + 1000, 'trainClaim', 0))
  assert.ok(dot(end + 1000, 'trainStart', 1))
  assert.equal(dot(end + 1000, 'trainClaim', 1), false)
  assert.equal(read(s, end + 1000).primary, 'training')
})
