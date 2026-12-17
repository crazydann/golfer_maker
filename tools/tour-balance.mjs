// Matched simulations, never real user data. Pick the closest projected
// approach distance and compensate for drift in the same 2 m steps as the UI.
import Golf from '../engine.js'
import T from '../assets/tour-match.js'
import B from '../assets/tour-book.js'
import assert from 'node:assert/strict'

const count = 50
function round(player, day, seed, shape, strategy) {
  let r = T.create(player, seed, day, false, shape)
  for (let i = 0; i < T.length; i++) {
    const route = T.course(r, i).par === 3 ? 0 : strategy
    const choices = T.bag(r, i, route).map(club => {
      const setup = { route, club, shape, aim: 0 }
      const plan = T.plan(r, i, setup)
      setup.aim = 2 * Math.round(-plan.x / 2) || 0
      return { setup, distance: Math.abs(plan.y) }
    })
    choices.sort((a, b) => a.distance - b.distance)
    r = T.putt(T.hit(r, choices[0].setup), null)
  }
  assert.deepEqual(B.decode(B.encode(r)).holes, r.holes)
  return r
}

const results = []
function compare(level, day, shape) {
  const s = Golf.create()
  if (level === 'trained') {
    s.stats.fill(95)
    s.journey = { training: { skills: Array.from({ length: 5 }, () => ({ level: 50, day })) } }
  }
  let safe = 0, attack = 0, grossTies = 0, safeWins = 0, attackWins = 0
  for (let seed = 1; seed <= count; seed++) {
    const a = round(s, day, seed, shape, 0)
    const b = round(s, day, seed, shape, 1)
    safe += T.gross(a)
    attack += T.gross(b)
    if (T.gross(a) === T.gross(b)) grossTies++
    if (T.compare(a, b) < 0) safeWins++
    if (T.compare(a, b) > 0) attackWins++
  }
  results.push({ level, cup: T.season(day).name, shape: T.specialties[shape].name, count, safeMean: safe / count, attackMean: attack / count, grossTies,
    safeWins, attackWins, remainingTies: count - safeWins - attackWins })
}

for (const level of ['new', 'trained']) {
  for (const month of [0, 3, 6, 9]) {
    const day = Golf.life.koreaDay(Date.UTC(2026, month, 15))
    for (let shape = 0; shape < T.specialties.length; shape++) compare(level, day, shape)
  }
}
console.table(results)
for (const level of ['new', 'trained']) {
  const rows = results.filter(r => r.level === level)
  const sum = key => rows.reduce((total, row) => total + row[key], 0)
  console.log(level, Object.fromEntries(['count', 'safeWins', 'attackWins', 'grossTies', 'remainingTies']
    .map(key => [key, sum(key)])))
}
