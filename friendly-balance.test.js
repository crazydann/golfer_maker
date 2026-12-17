'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const game = require('./engine.js')
const friendly = require('./assets/friendly.js')
const invite = require('./assets/invite.js')
const styles = require('./assets/play-styles.js')

const day = game.life.koreaDay(Date.parse('2026-12-17T10:00:00+09:00'))
const variants = [0, 1, 2].map(i => Array.from({ length: 6 }, (_, n) => invite.hole(n, i)))
const holes = variants.flat()
const expected = ([birdie, , bogey]) => bogey - birdie
const lines = (s, hole) => hole.difficulty.map((difficulty, pick) =>
  game.friendlyOdds(s, hole.id, pick, difficulty, day))

function golfer(skill, level, personality = 2, style = -1) {
  const state = game.create({ age: 45, body: 1, personality })
  if (skill === undefined) return state
  state.stats.fill(skill)
  state.energy = 90
  const log = {
    skills: Object.fromEntries([0, 1, 2, 3, 4].map(i => [i, { level, day }])),
    days: [day - 4, day - 3, day - 2, day - 1, day],
  }
  if (style >= 0) {
    const { source } = styles.list(log, day)[style]
    log.field = { tracks: { [source]: { count: 100, last: day } } }
    assert.ok(styles.select(log, style, day))
  }
  state.journey = { training: log }
  return state
}

test('new rules leave both routes viable and reserve every point of focus at the extremes', () => {
  for (const level of [5, 10, 20, 35, 50]) {
    for (const type of [0, 1, 2]) {
      for (const style of [-1, 0, 1, 2, 3, 4]) {
        for (const skill of [0, 75, 90, 100]) {
          const state = golfer(skill, level, type, style)
          state.energy = skill
          state.life = skill ? { focus: 85, fatigue: 0 } : { focus: 0, fatigue: 90 }
          const preferences = new Set()
          for (const hole of holes) {
            const chances = lines(state, hole)
            preferences.add(Math.sign(expected(chances[0]) - expected(chances[1])))
            const boosted = friendly.odds({ rules: 2, chances: [chances] }, 0, true)
            chances.forEach(([birdie, par, bogey], i) => {
              assert.ok(birdie >= 2 && birdie <= 45 && bogey >= 6 && par >= 5)
              assert.deepEqual(boosted[i], [birdie + 4, par - 2, bogey - 2])
            })
          }
          assert.ok(preferences.has(-1) && preferences.has(1))
        }
      }
    }
  }
})

test('late training and all five styles still improve their intended shots', () => {
  const veteran = golfer(90, 35)
  const expert = golfer(90, 50)
  const snapshot = structuredClone(expert)
  const styled = [0, 1, 2, 3, 4].map(i => golfer(90, 50, 2, i))
  for (const hole of holes) {
    const previous = lines(veteran, hole)
    const current = lines(expert, hole)
    current.forEach((line, i) => assert.ok(expected(line) < expected(previous[i])))
    styled.forEach((s, i) => {
      lines(s, hole).forEach((line, pick) => {
        const eligible = i < 3 ? hole.id === [1, 2, 0][i] : pick === (i === 3 ? 1 : 0)
        if (eligible) assert.ok(expected(line) < expected(current[pick]))
        else assert.deepEqual(line, current[pick])
      })
    })
  }
  assert.deepEqual(expert, snapshot)
})

// Convolve the three independent hole distributions, putting a birdie at
// index zero. Index 0 of the final array therefore means three birdies.
function distribution(state, course, tactical) {
  const seat = { rules: 2, chances: course.map(hole => lines(state, hole)) }
  return course.reduce((prior, _, i) => {
    const [safe, attack] = friendly.odds(seat, i, i === 2)
    const chosen = tactical && expected(safe) <= expected(attack) ? safe : attack
    const total = Array(prior.length + 2).fill(0)
    prior.forEach((prob, n) => chosen.forEach((pct, j) => { total[n + j] += prob * pct / 100 }))
    return total
  }, [1])
}

test('equal-weight par 4/5/3 courses reward reading the hole and leave upset chances', () => {
  const high = golfer(90, 35)
  const rookie = golfer()
  const wins = (a, b) => a.reduce((sum, p, i) =>
    sum + p * b.slice(i + 1).reduce((total, q) => total + q, 0), 0)
  let ties = 0, upsets = 0, edge = 0, count = 0
  for (const a of variants[0]) for (const b of variants[1]) for (const c of variants[2]) {
    const course = [a, b, c]
    const attack = distribution(high, course, false)
    const tactical = distribution(high, course, true)
    ties += attack.reduce((sum, p) => sum + p * p, 0)
    upsets += wins(distribution(rookie, course, false), attack)
    edge += wins(tactical, attack) - wins(attack, tactical)
    count++
  }
  assert.equal(count, 216)
  assert.ok(ties / count > 0.17 && ties / count < 0.27)
  assert.ok(upsets / count > 0.15 && upsets / count < 0.25)
  assert.ok(edge / count > 0.08)
})
