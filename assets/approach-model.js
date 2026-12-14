'use strict'

// Metres from the ball. +x is right of the flag, +y is up and +z is downrange.
const ApproachModel = (() => {
  const signature = (typeof module === 'undefined' ? Golf : require('../engine.js')).signature
  const tenth = (n) => Math.round(n * 10) / 10
  const carryAt = 0.78
  // Nominal 7-iron launch angle, horizontal drag over the flight, mean lift
  // as a fraction of weight and run on a level green. A higher spinning fade
  // stays aloft longer and checks sooner than the penetrating stinger.
  const shapes = {
    draw: { angle: 20, drag: 0.84, lift: 0.27, run: 5.6 },
    fade: { angle: 23, drag: 0.95, lift: 0.31, run: 2.2 },
    stinger: { angle: 13.5, drag: 0.5, lift: 0.22, run: 11 },
  }

  function clubs(state, distance) {
    const power = state?.stats?.[0]
    if (!Number.isFinite(power) || !Number.isFinite(distance) || distance <= 0) return []
    const gap = Math.round(8 + 0.04 * power)
    // A stronger golfer can use a more lofted club to cover the same yardage.
    // The middle choice always plays the stock distance for today's pin.
    const seven = 135 + (power - 45) * 0.3
    const stock = Math.max(5, Math.min(9, Math.round(7 + (seven - distance) / gap)))
    return [-1, 0, 1].map((offset) => {
      const number = stock + offset
      const name = number === 10 ? '피칭 웨지' : number + '번 아이언'
      const depth = -gap * offset || 0
      return { name, number, depth, length: distance + depth }
    })
  }

  const valid = (state) =>
    Array.isArray(state?.stats) &&
    state.stats.length === 4 &&
    state.stats.every((n) => Number.isFinite(n) && n >= 0 && n <= 100)

  function play(state, id, aim, now, clubIndex = 1) {
    if (!valid(state) || ![0, 1, 2].includes(clubIndex)) return null
    const base = signature.attempt(state, id, aim, now)
    if (!base) return null
    const club = clubs(state, base.distance)[clubIndex]
    const miss = tenth(Math.hypot(base.error, club.depth))
    return trajectory(
      { ...base, id, clubIndex, depth: club.depth, miss, holed: miss === 0 },
      club,
      shapes[id],
    )
  }

  // Daily near-pin scoring uses signed *distance* error. A ball within 10 cm
  // drops in, retaining the original miss for the recorded result.
  function near(state, distance, error) {
    if (
      !valid(state) ||
      !Number.isFinite(distance) ||
      !Number.isFinite(error) ||
      distance <= 0 ||
      distance + error <= 0
    )
      return null
    const miss = Math.abs(error)
    return trajectory(
      {
        id: 'near',
        day: null,
        distance,
        wind: 0,
        drift: 0,
        bend: 0,
        aim: 0,
        error: 0,
        clubIndex: 1,
        depth: error,
        miss,
        holed: miss <= 0.1,
      },
      clubs(state, distance)[1],
      shapes.draw,
    )
  }

  function trajectory(base, { name, number }, shape) {
    const length = base.distance + (base.holed ? 0 : base.depth)
    const loft = number - 7
    const run = tenth((shape.run * length * (1 - 0.085 * loft)) / 135)
    const carry = length - run

    // Match the initial tangent of the shot book's quadratic guide. Its
    // curvature ends at first contact; the run follows the landing tangent.
    // Normalising that piecewise curve preserves the exact signature score.
    const line = base.aim - 2 * base.bend
    const ratio = carry / length
    function lateral(z) {
      const q = z / length
      const curve = q < ratio ? (q * q) / (ratio * (2 - ratio)) : 1 + (2 * (q - 1)) / (2 - ratio)
      return line * q + (base.error - line) * curve
    }

    // Solve for launch speed rather than scaling a canned trajectory. With
    // linear drag the initial forward speed times air time is carry*k/(1-e^-k).
    // Average lift reduces gravity and gives a parabolic vertical component.
    const launch = shape.angle + loft * (base.id === 'stinger' ? 0.75 : 1.25)
    const angle = (launch * Math.PI) / 180
    const k = shape.drag
    const range = carry / (1 - Math.exp(-k))
    const horizontal = k * range * Math.hypot(1, line / length)
    const height = (horizontal * Math.tan(angle)) / 4
    const flight = Math.sqrt((8 * height) / (9.81 * (1 - shape.lift)))
    const speed = horizontal / (flight * Math.cos(angle))

    function point(t) {
      if (t <= 0) return { x: 0, y: 0, z: 0 }
      if (t >= 1) return { x: base.error, y: 0, z: length }
      if (t < carryAt) {
        const u = t / carryAt
        const z = range * (1 - Math.exp(-k * u))
        return { x: lateral(z), y: 4 * height * u * (1 - u), z }
      }
      // Two small rebounds during a uniformly decelerating run.
      const u = (t - carryAt) / (1 - carryAt)
      const z = carry + run * u * (2 - u)
      const hop = u < 0.32 ? u / 0.32 : Math.min(1, (u - 0.32) / 0.16)
      const y = (u < 0.32 ? 0.24 : 0.06) * 4 * hop * (1 - hop)
      return { x: lateral(z), y, z }
    }
    return {
      ...base,
      club: name,
      carry,
      run,
      speed,
      launch,
      height,
      flight,
      carryAt,
      point,
    }
  }
  return { clubs, play, near }
})()
if (typeof module !== 'undefined') module.exports = ApproachModel
