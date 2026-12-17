'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const styles = require('./assets/play-styles.js')

const sources = ['near', 'putt', 'shot', 'lesson', 'hole']
const golfer = level => ({ skills: sources.map(() => ({ level })) })

test('a golfer can earn one day per activity and one day overall without filling missed dates', () => {
  const log = golfer(5)
  const before = structuredClone(log)
  assert.ok(styles.list(undefined, 0).every(style => !style.rank && !style.canSelect))
  assert.equal(styles.chosen(log), null)
  for (const source of ['__proto__', 'other', null, 0])
    assert.equal(styles.record(log, source, 0), false)
  for (const day of [-1, NaN, 1.1, '3', null])
    assert.equal(styles.record(log, 'hole', day), false)
  assert.deepEqual(log, before)
  for (const source of sources) {
    assert.equal(styles.record(log, source, 0), true)
    assert.equal(styles.record(log, source, 0), false)
  }
  assert.equal(log.field.count, 1)
  assert.ok(styles.record(log, 'shot', 10))
  assert.equal(styles.record(log, 'putt', 9), false)
  assert.equal(log.field.count, 2)
  assert.deepEqual(styles.list(log, 10).map(style => style.count), [1, 1, 2, 1, 1])
  assert.equal(styles.chosen(log), null)
  assert.deepEqual(styles.bonus(log, 0, true), { birdie: 0, bogey: 0 })
})

test('each rank requires both distinct activity days and the stronger of the two learned skills', () => {
  const log = { skills: { 0: { level: 2 }, 2: { level: 0 }, 4: { level: 50 } } }
  const targets = [[1, 5], [7, 10], [21, 20], [50, 35], [100, 50]]
  let day = 0
  for (const [rank, [days, level]] of targets.entries()) {
    const near = () => styles.list(log, day)[0]
    assert.deepEqual([near().nextDays, near().nextLevel], [days, level])
    log.skills[2].level = level
    while (day + 1 < days) styles.record(log, 'near', ++day)
    assert.equal(near().rank, rank)
    log.skills[2].level--
    assert.ok(styles.record(log, 'near', ++day))
    assert.equal(near().rank, rank)
    log.skills[2].level++
    assert.equal(near().rank, rank + 1)
    if (!rank) assert.ok(styles.select(log, 0, day))
    assert.equal(styles.chosen(log).rank, rank + 1)
    assert.equal(styles.bonus(log, 1, 0).birdie, rank + 1)
  }
  const max = styles.chosen(JSON.parse(JSON.stringify(log)))
  assert.deepEqual([max.rank, max.nextDays, max.nextLevel], [5, null, null])
})

test('selection is explicit, exclusive and limited to one change per Korean date across saves', () => {
  const log = golfer(5)
  assert.ok(styles.record(log, 'hole', 1))
  assert.ok(styles.record(log, 'near', 1))
  for (const index of [null, '0', -1, 5, 1, 1.5])
    assert.equal(styles.select(log, index, 1), false)
  assert.equal(styles.select(log, 0, 0), false)
  assert.ok(styles.select(log, 0, 1))
  assert.ok(styles.list(log, 1).every(style => !style.canSelect))
  const saved = JSON.parse(JSON.stringify(log))
  assert.equal(styles.select(saved, 4, 1), false)
  assert.equal(styles.select(saved, 0, 2), false)
  assert.deepEqual(saved, log)
  assert.ok(styles.list(saved, 2)[4].canSelect)
  assert.ok(styles.select(saved, 4, 2))
  assert.equal(styles.select(saved, 0, 1), false)
  assert.equal(styles.record(saved, 'lesson', 1), false)
  assert.equal(styles.chosen(saved).source, 'hole')
  assert.equal(styles.list(saved, 2).filter(style => style.selected).length, 1)
})

test('only the equipped style affects the matching holes and tactics, including numeric picks', () => {
  const log = golfer(50)
  for (let day = 1; day <= 100; day++)
    for (const source of sources) styles.record(log, source, day)
  for (const [index, source] of sources.entries()) {
    assert.ok(styles.select(log, index, 100 + index))
    const before = structuredClone(log)
    for (const hole of [0, 1, 2]) {
      for (const bold of [true, false, 1, 0]) {
        const gains = ['shot', 'near', 'putt'][hole] === source || (source === 'hole' && !bold)
        assert.deepEqual(styles.bonus(log, hole, bold), {
          birdie: gains ? 5 : 0,
          bogey: source === 'lesson' && bold ? 5 : 0,
        })
      }
    }
    assert.deepEqual(log, before)
  }
})
