'use strict'

// x is right of the tee-to-cup line, z is down that line. All lengths in
// metres except aim and drift, which are measured in cup diameters.
const PuttModel = (() => {
  const cup = 0.108
  const ball = 0.0427
  const greens = [
    [3.5, 1, 0.5],
    [4, -1, 0],
    [2.5, 0, -0.5],
    [5, -1, 0.5],
    [4.5, 1, -0.5],
    [3, 0, 0.5],
    [5.5, -1, -0.5],
    [4, 1, 0],
    [3.5, -1, 0.5],
    [5, 1, -0.5],
    [2.5, -1, 0],
    [4.5, 1, 0.5],
  ]
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
  const smooth = (t) => t * t * (3 - 2 * t)

  function green(week, distanceOverride) {
    const index = Number.isInteger(week) && week > 0 ? (week - 1) % greens.length : 0
    const [normal, side, rise] = greens[index]
    // Short approaches see less of the sidehill. Snap the read to the same
    // increments as the controls, including a flat, straight tap-in at 10 cm.
    const distance = Number.isFinite(distanceOverride)
      ? clamp(Math.round(distanceOverride * 10) / 10, 0.1, 15)
      : normal
    const ratio = Math.min(1, distance / normal)
    const drift = (side * Math.round(2 * ratio)) / 2 || 0
    const grade = (Math.sign(rise) * Math.round(Math.abs(rise) * 10 * ratio)) / 10 || 0
    return { distance, drift, grade }
  }

  // The iron and the weekly drill use tenths. Preserve a missed putt to the
  // displayed centimetre, anchoring the 10 cm ruler at the ball's new lie.
  function continuation(week, miss) {
    const distance = clamp(Math.round(miss * 100), 4, 1500) / 100
    return { ...green(week, distance), distance }
  }
  function ruler(distance) {
    const cm = Math.round(distance * 100)
    const steps = Math.min(15, Math.floor((cm - 4) / 10))
    return { lo: (cm - steps * 10) / 100, hi: (cm + 150) / 100 }
  }

  function play({ distance, drift, grade }, aim = 0, power = distance, stat = 42) {
    if (
      ![distance, drift, grade, aim, power, stat].every(Number.isFinite) ||
      distance < 0.04 ||
      distance + grade <= 0
    )
      throw new RangeError('Invalid putting surface or stroke')
    // The player can always hit the intended line. Touch cushions a small
    // misread, without widening the physical cup or introducing a random roll.
    const touch = clamp(stat, 0, 100) / 100
    const line = clamp(aim, -2, 2)
    const correction = 0.25 * touch * clamp(line + drift, -1, 1)
    const slope = ((line - correction) * cup) / distance
    const required = distance + grade
    const delta = Math.max(0.04, power) - required
    const pace = required + delta * (1 - (0.2 * touch) / (1 + delta * delta))

    // Constant rolling resistance. A flat-green roll of 'required' metres
    // should just reach this cup on the correct line. Project steep diagonal
    // aims back onto z; otherwise a short putt aimed wide gains free distance.
    const drag = (0.64 * required) / distance
    const reference = Math.hypot(1, (drift * cup) / distance)
    const travel = (pace / required) * distance * (reference / Math.hypot(1, slope))
    const stopTime = Math.sqrt((2 * travel) / drag)
    const side = (drift * cup) / distance

    // Small-slope solution with friction opposing the velocity vector.
    // At fraction q of total run the cross-slope term is q+(1-q)log(1-q).
    // It starts tangent to the aimed line, bends late, and breaks less at
    // the hole if the ball was struck firmly enough to roll on past it.
    function lineAt(z) {
      const left = Math.max(0, 1 - z / travel)
      return slope * z + side * (z + (left ? travel * left * Math.log(left) : 0))
    }
    const lateralAtCup = lineAt(Math.min(distance, travel))
    const short = Math.max(0, distance - travel)
    const cupSpeed = Math.sqrt(2 * drag * Math.max(0, travel - distance))
    const rim = (cup - ball) / 2
    // Estimate whether the ball has time to fall one radius while crossing
    // the opening. Glancing shots spend less time over the cup.
    const skipSpeed = (cup - ball) / Math.sqrt(ball / 9.81)
    const capture = 0.046 * Math.sqrt(Math.max(0, 1 - (cupSpeed / skipSpeed) ** 2))
    const holed = short <= rim && Math.hypot(lateralAtCup, short) < capture
    const lipOut =
      !holed &&
      short < rim &&
      Math.abs(lateralAtCup) >= ball / 2 &&
      Math.abs(lateralAtCup) < (cup + ball) / 2

    function surface(z) {
      let x = lineAt(z)
      if (lipOut) {
        // The outside edge redirects a grazing ball and takes some energy
        // out of the roll. A much faster dead-centre skip keeps its line.
        const along = z - distance
        const contact = smooth(clamp(1 + along / Math.min(cup, distance), 0, 1))
        // Fast, almost centred skips barely graze the side. Ease into
        // contact so one tick of skill cannot jump the ball sideways.
        const offset = Math.abs(lateralAtCup)
        const graze = smooth(clamp((offset - ball / 2) / (ball / 2), 0, 1))
        const deflection = ((cup + ball) / 2 - offset) * graze
        x += Math.sign(lateralAtCup) * contact * deflection
        z -= Math.max(0, along) * deflection * 6
      }
      return { x, z, drop: 0 }
    }
    const end = holed ? { x: 0, z: distance, drop: 1 } : surface(travel)
    const lateral = end.x
    const depth = end.z - distance
    const miss = Math.hypot(depth, lateral)

    // Compress playback uniformly, retaining real velocities for capture.
    // A sunk ball starts to fall at the near lip, with a short blend to
    // centre. Misses roll all the way to rest on the putting surface.
    const entry = holed ? distance - rim : travel
    const entryFraction = 1 - Math.sqrt(Math.max(0, 1 - entry / travel))
    const rolling = Math.max(0.38, 0.67 * stopTime * entryFraction)
    const duration = rolling + (holed ? 0.18 : 0)
    const dropAt = holed ? rolling / duration : null
    // Match the incoming velocity at the lip, limiting the Hermite tangent
    // so the sinking ball does not overshoot the centre then reverse.
    const speedAtLip = (2 * travel * entryFraction * (1 - entryFraction)) / rolling
    const tangent = Math.min(3, (speedAtLip * (duration - rolling)) / rim)
    function point(t) {
      if (t <= 0) return { x: 0, z: 0, drop: 0 }
      if (t >= 1) return { ...end }
      const seconds = t * duration
      if (holed && seconds >= rolling) {
        const fall = (seconds - rolling) / (duration - rolling)
        const pull = smooth(fall)
        const rollIn = pull + tangent * fall * (1 - fall) ** 2
        return { x: lineAt(entry) * (1 - pull), z: entry + rim * rollIn, drop: fall * fall }
      }
      const u = (entryFraction * seconds) / rolling
      return surface(travel * u * (2 - u))
    }
    return { holed, lateral, depth, miss, duration, point, lipOut, cupSpeed, lateralAtCup, dropAt }
  }

  return { green, continuation, ruler, play, cup, ball }
})()
if (typeof module !== 'undefined') module.exports = PuttModel
