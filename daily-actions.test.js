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
  assert.deepEqual(pending.items, ['toSlot', 'near', 'invite', 'training', 'lesson', 'signature', 'putt'])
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
  assert.ok(training.start(s, 1, noon - 1))
  assert.deepEqual(read(s, noon - 1).items, [])
  assert.deepEqual(read(s, noon).items, ['toSlot'])
  assert.deepEqual(read(s, midnight - 1).items, ['training', 'toSlot'])
  assert.deepEqual(read(s, midnight).items, ['training', 'toSlot', 'near', 'invite', 'lesson', 'signature'])
  const record = read({ ...s, journey: { focus: 'record' } }, midnight)
  assert.equal(record.routes.journey, true)
  assert.equal(record.routes.markers, false)
  assert.equal(record.routes.weekTab, false)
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
