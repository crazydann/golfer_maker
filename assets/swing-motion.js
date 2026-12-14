'use strict'

// Original, hand-keyed right-handed iron swing. The three tracks share a clock,
// not an easing function: the pelvis changes direction before the hands, and
// the shaft is still loading as the lead arm starts down.
const SwingMotion = (() => {
  const { sub, mul, along, cross, dot, unit, mix, rad, rotation, rotate } = SwingMesh
  const top = 1.36,
    impact = 1.65,
    finish = 2.36
  const shaftLength = 88
  const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))

  // Time relative to contact / grip centre (cm) / shaft direction / club toe.
  // Keep the club rigid by interpolating directions, never the head position.
  // Extra keys within the release keep the low point just past the ball.
  // prettier-ignore
  const club = [
    [-1.65, 4.3,78.6,33.7,  -.092,-.86,.498,  0,0,1],
    [-1.49, 4.9,79,33.8,     -.13,-.85,.51,   0,.06,1],
    [-1.34, 4.3,78.6,33.7,  -.092,-.86,.498,  0,0,1],
    [-1.19,   2,78,34.5,     -.23,-.82,.52,   -.1,.1,1],
    [-1.03, -14,78,38,       -.67,-.61,.42,   -.32,.33,.9],
    [-.89,  -35,84,40,       -.99,-.13,.12,   -.26,.77,.64],
    [-.76,  -53,99,36,       -.92,.35,-.18,   0,.92,.45],
    [-.62,  -64,126,28,      -.47,.79,-.4,    .47,.84,.23],
    [-.49,  -61,152,19,       .23,.86,-.46,   .87,.39,.35],
    [-.39,  -51,168,12,       .74,.57,-.36,   .93,-.12,.41],
    [-.31,  -44,173,8,        .952,.23,-.21,  .74,-.52,.48],
    [-.27,  -43,172.4,7,      .962,.17,-.22,  .73,-.52,.5],
    [-.215, -45,165,7,        .89,.31,-.35,   .85,-.37,.42],
    [-.166, -50,147,10,       .72,.53,-.45,   .98,0,.26],
    [-.123, -52,124,17,       .31,.74,-.60,   .93,.58,.16],
    [-.09,  -44,104,26,      -.28,.75,-.59,  .36,.93,.18],
    [-.067, -33,90,32,       -.77,.48,-.417, -.26,.91,.34],
    [-.049, -22,82.7,35,     -.986,.12,-.11, -.54,.69,.5],
    [-.032, -9,78.7,36.3,    -.934,-.31,.177,-.55,.48,.72],
    [-.016, 3.7,77.4,35.7,   -.657,-.66,.358,-.33,.16,.94],
    [-.008, 9.7,77.5,35,     -.44,-.782,.435,-.17,.045,1],
    [0,    15.5,78.1,34,     -.198,-.858,.474,0,0,1],
    [.008, 21,79.1,32.6,      .064,-.858,.51, .2,.025,1],
    [.018, 27.4,81,31,        .362,-.777,.52, .37,.11,.89],
    [.033, 36.6,84.6,28.5,    .724,-.545,.421,.65,.30,.73],
    [.055, 48,91.5,24,        .96,-.195,.19,  .68,.62,.38],
    [.08,  57.5,102,18.5,     .98,.155,-.02,  .35,.96,.08],
    [.117, 65,124,10,         .70,.66,-.26,   -.4,.81,-.18],
    [.161, 63,149,1,          .176,.93,-.327, -.92,.48,-.08],
    [.205, 52,168,-7,        -.35,.91,-.21,   -.94,-.13,.1],
    [.26,  34,181,-13,       -.79,.61,.065,   -.84,-.51,.16],
    [.33,  18,186,-19,       -.88,.20,.43,  -.53,-.8,.1],
    [.415,  9,181,-19,       -.79,-.21,.58, -.22,-.96,.11],
    [.52,   6,175,-16,       -.34,-.43,.84,   .2,-.95,.17],
    [.61,   8,172,-13,       -.18,-.41,.90,  .31,-.94,.07],
    [.71,   9,172,-14,       -.225,-.36,.905,  .26,-.96,.08],
    [1.1,  11,170,-15,       -.24,-.34,.91,   .2,-.96,.13],
    [1.65, 12,169,-15,       -.245,-.33,.91,   .2,-.96,.14],
    [2.7,  12,168,-14,       -.245,-.33,.91,   .2,-.96,.14],
  ]
  // Pelvis x/y/z and yaw, shoulder centre x/y/z and yaw, trailing heel,
  // head rotation (yaw/pitch). Eyes stay on the strike until after release.
  // prettier-ignore
  const body=[
    [-1.65,0,95,-6,0,   0,140,21,1,    0,  0,38],
    [-1.5,.5,95.5,-6,1, .5,140.5,21,2,0,  2,37],
    [-1.33,0,95,-6,0,   0,140,21,1,    0,  0,38],
    [-1.1,-1,95,-6,-4,-1,140,21,-7,    0, -2,38],
    [-.89,-3,95,-7,-13,-2,140,21,-25,  0, -5,38],
    [-.66,-4,96,-7,-29,-4,140,21,-55,  0,-10,37],
    [-.47,-3,96,-7,-42,-5,141,21,-82,  0,-13,36],
    [-.34,-1,95,-7,-45,-5,140,21,-94,  0,-14,35],
    [-.29,1,94,-7,-42,-4,139,21,-95,   0,-13,35],
    [-.215,4,92,-8,-28,-1,137,21,-85,  0,-10,36],
    [-.14,6,91,-9,-3,  2,136,21,-60,   1, -6,37],
    [-.07,7,92,-9,23,  3,137,20,-27,   4, -2,38],
    [0,9,94,-8,42,     2,139,19,14,   13,  3,38],
    [.05,10,95,-7,54,  1,140,19,37,   23,  8,38],
    [.12,12,96,-5,69,  0,141,19,79,   38, 23,36],
    [.2,14,96,-2,84,   2,142,18,115,  54, 48,29],
    [.31,17,97,1,95,   6,145,16,132,  66, 72,12],
    [.47,19,98,3,100,  11,148,12,141, 72, 88,-1],
    [.61,20,98,4,100,  13,149,10,143, 74, 94,-6],
    [.71,20,98,4,99,   13,149,10,141, 74, 94,-6],
    [1.3,20,98,4,97,   14,148.6,10,138,72,92,-5],
    [2.7,20,98,4,96,   14,148,11,136, 71, 91,-3],
  ]

  // Nonuniform Hermite interpolation. Sample at any time, including backwards
  // when scrubbing. The same tangent on both sides avoids a stop at each key.
  function sample(track, t) {
    let i = 1
    while (i < track.length - 1 && track[i][0] < t) i++
    const a = track[i - 1],
      b = track[i],
      p = track[i - 2] || a,
      q = track[i + 1] || b
    const dt = b[0] - a[0],
      u = Math.min(1, Math.max(0, (t - a[0]) / dt)),
      v = smooth(u)
    const l = (u * (1 - u) * (1 - u) * dt) / (b[0] - p[0])
    const r = (u * u * (1 - u) * dt) / (q[0] - a[0])
    return a.map((val, k) => val + (b[k] - val) * v + l * (b[k] - p[k]) - r * (q[k] - val))
  }

  // Most of the visible adaptation happens in the range between starting
  // stats and the second mastery level. Preserve smaller changes at both
  // ends, with no abrupt change of pose when the golfer levels up.
  const trained = (value) => 0.2 * value + 0.8 * smooth((value - 0.26) / 0.58)

  // Take a snapshot once per shot. In particular, a second replay or a seek
  // must not sample the live season or draw another random tournament result.
  function form(player, season) {
    const stats = season.stats.slice()
    const [power, accuracy, , endurance] = stats.map((n) => n / 100)
    const { fatigue = 10, focus = 60 } = season.life || {}
    const strain =
      ((1 - 0.65 * endurance) * (0.55 * fatigue + 0.45 * (100 - (season.energy ?? 80)))) / 100
    const build = player.body - 1
    const mobility = (player.age - 35) / 60
    // Smaller arcs leave the club more upright at the top. Build and age
    // affect posture but don't confer a second bonus to the shot outcome.
    const compact = 0.8 * (1 - trained(power)) + 0.11 * strain + 0.1 * mobility + 0.05 * build
    const drift = (1 - trained(accuracy)) * (1.25 - focus / 200)
    const tired = 0.9 * (1 - trained(endurance)) + 0.22 * strain
    const speed = 0.69 + 0.28 * power + 0.19 * trained(power) - 0.08 * strain
    const rhythm = [-0.044, 0.054, 0.014][player.personality] - mobility * 0.025
    return {
      stats,
      build,
      mobility,
      compact,
      drift,
      tired,
      speed,
      rhythm,
      personality: player.personality,
    }
  }

  // Warp the cadence locally rather than speeding up the entire clip. Each
  // curve returns to zero at the review stops. The derivative at contact is
  // the speed multiplier, shared by the body, club and shutter trail.
  function clock(t, f) {
    if (!f) return t
    const load = smooth((t + 1.4) / 0.55) * (1 - smooth((t + 0.85) / 0.56))
    const release = 1 - smooth(Math.abs(t) / 0.24)
    return t + f.rhythm * load + (f.speed - 1) * t * release
  }
  const address = (t) => smooth((t + impact) / 0.19) * (1 - smooth((t + 1.46) / 0.23))
  const coil = (t) => smooth((t + 0.69) / 0.39) * (1 - smooth((t + 0.29) / 0.25))
  const hold = (t) => smooth((t - 0.06) / 0.55) + 0.2 * smooth((t - 0.8) / 0.95)

  function iron(t, f) {
    const k = sample(club, clock(t, f))
    const grip = k.slice(1, 4)
    let shaft = unit(k.slice(4, 7)),
      blade = k.slice(7)
    if (f) {
      const arc = coil(t) * f.compact
      const wander = f.drift * (smooth((t + 1.25) / 0.54) - smooth((t + 0.72) / 0.58))
      const settle = f.tired * hold(t)
      const waggle = address(t) * [1, 0, -1][f.personality]
      grip[0] += 3.2 * waggle - 7 * arc - 10 * settle
      grip[1] -= 26 * arc + 15 * settle - 1.6 * Math.abs(waggle)
      grip[2] += 10 * arc + 6 * wander - 4 * settle
      // Rotate the grip and blade together. All changes vanish at the strike,
      // so the sweet spot always passes through the same ball.
      const axis = rotation(-25 * settle, -6 * wander, 55 * arc - 4 * settle - 2 * waggle)
      shaft = rotate(axis, shaft)
      blade = rotate(axis, blade)
    }
    const face = unit(cross(blade, shaft)),
      toe = cross(shaft, face)
    const hosel = along(grip, shaft, shaftLength)
    // The blade lies at a 61 degree angle to the shaft.
    const edge = along(mul(toe, 0.875), shaft, 0.485)
    const sweet = along(hosel, edge, 5.1)
    return { grip, shaft, face, edge, hosel, sweet }
  }

  // Use a bend pole to position a joint on the circle perpendicular to its
  // end points. Smooth the transition to full extension to avoid elbow pops.
  function joint(start, end, pole, length, fraction = 0.5) {
    const arm = sub(end, start),
      axis = unit(arm)
    const bend = unit(sub(pole, mul(axis, dot(axis, pole))))
    const slack = (length * length - dot(arm, arm)) * 0.25
    const offset = Math.sqrt(0.5 * (slack + Math.sqrt(slack * slack + 1800)))
    return along(mix(start, end, fraction), bend, offset)
  }
  const contact = iron(0)
  const ball = along(contact.sweet, contact.face, 3.35)
  ball[1] = 3.1
  function at(time, f) {
    const t = time - impact
    const phase = clock(t, f)
    let [, px, py, pz, hips, sx, sy, sz, turn, heel, look, bow] = sample(body, phase)
    if (f) {
      const ready = address(t)
      const arc = f.compact * coil(t)
      const sway = f.drift * (smooth((t + 1.16) / 0.73) - smooth((t + 0.43) / 0.42))
      // The more the upper body sways, the later the pelvis can clear.
      // Pivot over the trail foot, then let the heel release through impact.
      const late =
        Math.min(1, f.drift) * smooth((t + 0.27) / 0.225) * (1 - smooth((t - 0.02) / 0.285))
      const brace = f.tired * smooth(t / 0.32)
      const settle = f.tired * hold(t)
      // A forward press, a look down the line, or a light wrist waggle.
      if (f.personality === 0) {
        px += 2.1 * ready
        sy -= 1.55 * ready
      } else if (f.personality === 1) {
        look += 33 * ready
        bow -= 19 * ready
      } else {
        sx -= 1.8 * ready
        turn -= 5 * ready
      }
      hips += 13 * arc - 22 * late - 17 * brace
      turn += 34 * arc - 8 * late * (1 - smooth(t / 0.1)) - 19 * settle
      sx -= 5.2 * sway + 8.5 * settle
      px -= 2.1 * sway + 5 * late + 5.8 * brace
      // A late pivot loses some of the hip hinge at contact. Rehearsal
      // lets the lead hip turn back, leaving room for the hands to clear.
      pz += 7 * late
      sy += 1.8 * late - 5.5 * settle
      sz -= 1.5 * late
      py -= 2.5 * brace
      heel *= (1 - 0.62 * late) * (1 - 0.46 * brace)
      bow += 6.5 * settle
    }
    const pelvis = [px, py, pz],
      chest = [sx, sy, sz]
    const hip = rotation(hips, 10 - 9 * smooth(t / 0.45), hips * 0.07)
    const spine = unit(sub(chest, pelvis))
    const right = rotation(turn)[0],
      front = unit(cross(right, spine))
    const shoulders = [cross(spine, front), spine, front]
    const rise = smooth((t - 0.04) / 0.5)
    const head = [sx * 0.52 + rise * 11, sy + 17 + rise * 4, sz + 13 - rise * 8]
    const gaze = rotation(
      look,
      bow,
      3 - 6 * smooth((t + 1.2) / 0.85) + 6 * smooth((t + 0.23) / 0.26),
    )
    const club = iron(t, f)
    const wind = smooth((t + 0.15) / 0.38) * (1 - smooth((t - 0.24) / 0.55))
    // Feet are in contact with the ground at all times. Rotate the trailing
    // shoe over the forefoot and then the toe as weight moves to the lead leg.
    const legs = [],
      arms = []
    for (const side of [1, -1]) {
      const left = side === 1
      const stance = f ? 3.1 * f.build + 1.4 * f.mobility : 0
      const yaw = rotation(left ? 21 + 7 * (f?.mobility ?? 0) : -5 + heel * 0.31)
      const roll = left ? 0 : heel
      const shoe = rotation(0, roll).map((axis) => rotate(yaw, axis))
      const toe = 15.15 + 4.85 * smooth(roll / 35)
      const base = left ? [23.5 + stance, 0, 0] : sub([-24.5 - stance, 0, toe], mul(shoe[2], toe))
      base[1] = Math.max(
        15.15 * Math.sin(roll * rad),
        20 * Math.sin(roll * rad) - 2.35 * Math.cos(roll * rad),
      )
      const ankle = along(base, shoe[1], 8.8)
      const socket = along(pelvis, hip[0], side * 9)
      const across = smooth((t + 0.12) / 0.5)
      const pole = left
        ? [0.22 + hips / 90, 0, 1 - 1.6 * across]
        : [hips / 150 + 0.04 + across * 0.75, 0, 1]
      const knee = joint(socket, ankle, pole, 90.8, 0.494)
      legs.push({ side, base, shoe, socket, knee, ankle })
      const hand = along(club.grip, club.shaft, -side * 4)
      // Scapular protraction lets the reaching shoulder follow the arm
      // around the rib cage instead of stretching the humerus.
      const socketTop = along(chest, shoulders[0], side * 18.8)
      const reach = sub(hand, socketTop)
      const delta = Math.hypot(...reach) - 67
      const shoulder = along(socketTop, unit(reach), 0.5 * (delta + Math.sqrt(delta * delta + 3)))
      const fold = smooth((t + 0.95) / 0.5) * (1 - smooth((t + 0.2) / 0.2))
      const follow = smooth((t + 0.01) / 0.26)
      const elbowPole = left
        ? mix([0.9, -0.42, -0.9], [0.6, -0.88, -1.45], follow)
        : mix([-0.74, -0.53, -1.25], [-0.25, -1.45, -1.3], fold)
      if (!left) {
        elbowPole[0] += 2.34 * follow
        elbowPole[1] += 0.21 * follow
        elbowPole[2] += 1.43 * follow
      }
      const length = left ? 65.5 + 1.6 * fold : 67.8
      const elbow = joint(shoulder, hand, elbowPole, length, 0.47)
      arms.push({ side, shoulder, elbow, hand })
    }
    return {
      time,
      pelvis,
      hip,
      chest,
      shoulders,
      head,
      gaze,
      legs,
      arms,
      club,
      wind,
      turn: turn * rad,
    }
  }
  // Read the exact review poses and central-difference clubhead speed.
  // Coordinates are in cm. The two samples span 0.0001 s, hence 0.01.
  function measure(f) {
    const { hip } = at(impact, f)
    const { shoe } = at(finish, f).legs[1]
    return {
      turn: -at(top, f).turn / rad,
      open: Math.atan2(-hip[0][2], hip[2][2]) / rad,
      heel: Math.asin(-shoe[2][1]) / rad,
      speed: Math.hypot(...sub(iron(0.00005, f).sweet, iron(-0.00005, f).sweet)) / 0.01,
    }
  }
  return { at, iron, top, impact, finish, ball, smooth, form, measure }
})()
