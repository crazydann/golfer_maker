'use strict'

// Tailor the same kit as the 24 portraits to a moving skeleton. All pieces,
// including the shaft and both hands, are in one depth-tested scene.
function swingPlayer(player, stats) {
  const { Model, add, sub, mul, cross, unit, mix, along, rotate } = SwingMesh
  const s = new Model()
  const ivory = '#fffaf0',
    navy = '#293550',
    ink = '#17213b',
    green = '#06533f'
  const female = player.gender === 'female',
    tier = Golf.ageTier(player.age)
  const [shirt, trim, pants, seam, belt] = [
    ['#d3e4c9', ivory, navy, ink, ink],
    [ivory, green, navy, ink, ink],
    ['#094735', '#fff1cd', '#faf0d8', '#cbb995', '#283236'],
  ][player.body]
  const skin = female ? '#ffc698' : '#fcbb84'
  const style = {
    ...player,
    skin,
    trim,
    tier,
    hair: ['#171d25', '#141b23', '#232428', '#bfc1b8'][tier],
  }
  const size = player.body - 1
  const build = 1 + size * 0.105 - (female ? 0.11 : 0)
  // Only training gains change the silhouette. The starting build already
  // includes the player's age and body type. Keep all joint anchors fixed.
  const start = stats && Golf.create(player).stats
  const gain = (i) =>
    Number.isFinite(stats?.[i])
      ? Math.max(0, Math.min(1, (stats[i] - start[i]) / (100 - start[i])))
      : 0
  const strength = gain(0)
  const endurance = gain(3)
  const shoulderWidth = build * (1 + 0.055 * strength)
  const sleeveWidth = build * (1 + 0.08 * strength)
  const world = (p, axes, q) => add(p, rotate(axes, q))
  function frame(axis, guide) {
    const y = unit(axis),
      x = unit(cross(y, guide))
    return [x, y, cross(x, y)]
  }
  function leg({ side, base, shoe, ankle, knee, socket }, p) {
    s.at(base, shoe, () => swingShoe(s, side, style))
    // Centre each cross section along the leg. Redirect the cloth gradually
    // around the knee, with tailored creases that travel with the joint.
    const shape = 1 + size * 0.058 - (female ? 0.045 : 0)
    const upper = unit(sub(socket, knee)),
      lower = unit(sub(knee, ankle))
    const guide = unit(add(shoe[2], p.hip[2]))
    const rings = [
      [1.9, 6.2, 6.5],
      [3.4, 6.3, 6.5],
      [5.1, 6, 6.4],
      [7.3, 6.4, 6.6],
      [11, 6.1, 6.4],
      [23, 7 + 0.4 * endurance, 7.3 + 0.6 * endurance],
      [33, 7.3 + 0.55 * endurance, 7.5 + 0.8 * endurance],
      [38, 7.2 + 0.16 * endurance, 7.3 + 0.3 * endurance],
      [41, 7.6, 7.5],
      [44, 7.4, 7.7],
      [48, 7.9, 8.3],
      [52, 7.9 + 0.2 * endurance, 8.4 + 0.3 * endurance],
      [63, 8.8 + 0.5 * endurance, 9.7 + 0.8 * endurance],
      [75, 9.7 + 0.3 * endurance, 11.1 + 0.4 * endurance],
      [85, 9.9, 11.8],
      [91, 9.6, 11.5],
    ].map(([d, r, h], j) => {
      const f = d / 44
      const center = d < 44 ? mix(ankle, knee, f) : mix(knee, socket, (d - 44) / 43)
      const axes = frame(mix(lower, upper, SwingMotion.smooth((d - 33) / 20)), guide)
      return Array.from({ length: 16 }, (_, i) => {
        const a = (i * Math.PI) / 8
        const tuck = j === 2 || j === 7 || j === 9 || j === 11 ? 1.25 * Math.sin(a * 2 + j) : 0
        return world(center, axes, [
          shape * (r + 0.23 * Math.cos(4 * a) + tuck * 0.27) * Math.sin(a),
          tuck,
          shape * (h * Math.cos(a) + tuck * 0.31),
        ])
      })
    })
    s.patch(pants, rings, true, true)
    s.tube(
      seam,
      rings.slice(0, 14).map((row) => row[side === 1 ? 4 : 12]),
      0.105,
      4,
    )
  }
  function waist({ pelvis, hip }) {
    const w = 18.5 + size * 0.9,
      h = 13.5 + size * 0.6
    s.at(pelvis, hip, () => {
      s.loft(
        pants,
        [
          [-10, 11, 8, 0, -0.3],
          [-7, w - 1, h - 0.4, 0, -0.4],
          [-3, w + 0.4, h + 0.4, 0, -0.5],
          [2, w, h],
          [8, w - 1, h - 1],
          [11, w - 1, h - 1],
        ],
        22,
      )
      s.loft(
        belt,
        [
          [7, w - 0.58, h - 0.7],
          [7.3, w - 0.37, h - 0.48],
          [11, w - 0.37, h - 0.48],
          [11.25, w - 0.8, h - 0.69],
        ],
        30,
      )
      const rim = (a, y, d = 0) => [(w - 0.28 + d) * Math.sin(a), y, (h - 0.4 + d) * Math.cos(a)]
      for (const i of [-2.46, -1.28, -0.54, 0.54, 1.28, 2.46, Math.PI]) {
        s.patch(
          pants,
          [6.6, 11.48].map((y) => [i - 0.061, i + 0.061].map((a) => rim(a, y, 0.31))),
        )
      }
      for (const side of [-1, 1]) {
        const slot = [0.68, 0.95, 1.19, 1.43].map((a, i) => rim(side * a, 6.7 - 3.1 * i, 0.8))
        s.tube(seam, slot, 0.31)
        const pocket = [1.94, 2.25, 2.58, 2.93].map((a) => rim(side * a, 2.45, 0.83))
        s.tube(seam, pocket, 0.49)
        s.ball('#c7bd94', pocket[2], [0.42, 0.42, 0.48], 6, 3)
      }
      const buckle = [
        [-3, 7.5, h],
        [3, 7.5, h],
        [3, 11, h],
        [-3, 11, h],
        [-3, 7.5, h],
      ]
      s.tube('#efdaa6', buckle, 0.4)
      s.tube(
        '#ebdab0',
        [
          [0, 9.2, h],
          [3, 9.2, h],
        ],
        0.23,
      )
    })
  }
  function torso(p) {
    const { pelvis, hip, chest, shoulders, head, gaze } = p
    const neck = along(head, gaze[1], -3.2)
    s.tube(
      skin,
      [along(chest, shoulders[1], -4), mix(chest, neck, 0.57), neck],
      [7.6, 5.75 * build, 5.45 * build],
      16,
    )
    const w = 18.3 + size * 1.15,
      h = 13.3 + size * 0.91
    const taper = female ? 2.85 : 1.2
    // Progress from belt to rib cage. Interpolate *oriented* sections so
    // wrinkles follow the separation of the shoulders from the hips.
    const rows = [
      [0.205, w - 1, h - 1],
      [0.253, w + 0.2, h + 0.05],
      [0.3, w + 0.8, h + 0.63],
      [0.351, w - 0.68, h - 0.65],
      [0.395, w - 0.33, h - 0.55],
      [0.48, w - taper, h - 1.1],
      [0.58, w + 0.25 - taper, h - 0.55],
      [0.68, 19.8 * build + 0.5 * strength, h + 0.56],
      [0.8, 21.3 * shoulderWidth, h + 1.4],
      [0.919, 22 * shoulderWidth, h + 0.8],
      [0.99, 21 * shoulderWidth, h - 0.3],
      [1.056, 17.3 * shoulderWidth, 10.1],
      [1.119, 8.2, 7.8],
    ]
    const rings = rows.map(([d, r, f], j) => {
      const a = SwingMotion.smooth((d - 0.21) / 0.72)
      const axes = frame(mix(hip[1], shoulders[1], a), mix(hip[2], shoulders[2], a))
      const c = mix(along(pelvis, hip[1], d * 50), mix(pelvis, chest, d), a)
      return Array.from({ length: 28 }, (_, i) => {
        const v = (i * Math.PI) / 14
        const fold = j === 3 || j === 6 || j === 9 ? Math.sin(3 * v + j * 0.47 + p.turn) * 1.15 : 0
        const gather =
          fold +
          (j > 0 && j < 7
            ? Math.sin(6 * v + j * 0.67) * 0.64 + Math.cos(3 * v - j * 0.69) * 0.36
            : 0)
        const slant =
          Math.sin(v * 2 + 0.6 * j + p.turn) * 1.65 * Math.sin((Math.PI * (d - 0.2)) / 0.86)
        const bust = female
          ? Math.max(0, 1 - Math.abs(d - 0.795) * 6) * 2.9 * Math.max(0, Math.cos(v))
          : 0
        return world(c, axes, [
          (r + gather) * Math.sin(v),
          slant,
          (f + gather * 0.88) * Math.cos(v) + bust,
        ])
      })
    })
    s.patch(shirt, rings, true, true)
    s.at(chest, shoulders, () => {
      const rim = player.body === 1 ? trim : shirt
      s.loft(
        rim,
        [
          [3, 8.7, 8],
          [6, 8.35, 7.6],
          [9, 7.25, 7.15],
        ],
        18,
      )
      for (const side of [1, -1]) {
        const at = (arr) => arr.map(([x, y, z]) => [x * side, y, z])
        s.patch(rim, [
          at([
            [0.4, 7.5, 8],
            [6, 8, 5.7],
            [8, 8, -1.3],
            [5, 8, -5],
          ]),
          at([
            [2.9, 2, 13.4],
            [8.5, 3, 10.9],
            [10.6, 5.5, -1.4],
            [6, 6, -6.8],
          ]),
        ])
        if (player.body === 2)
          s.tube(
            trim,
            at([
              [2.9, 2, 13.4],
              [8.5, 3, 11.1],
              [10.6, 5.5, -1.4],
            ]),
            0.42,
          )
      }
    })
    s.at(head, gaze, () => swingHead(s, p, style))
  }
  function arm({ side, shoulder, elbow, hand }, p) {
    const up = unit(sub(elbow, shoulder)),
      low = unit(sub(hand, elbow))
    const thickness = build * (female ? 0.94 : 1)
    const u = (d) => along(elbow, up, d)
    const l = (d) => along(elbow, low, d)
    const wrist = along(hand, low, -5.6)
    // A single tapered surface over elbow, forearm and wrist.
    s.tube(
      skin,
      [u(-21), u(-18), u(-12), u(-6), u(-3), elbow, l(3.8), l(8), l(14), l(22), wrist, hand],
      [
        6.4 + 0.45 * strength,
        6.2 + 0.65 * strength,
        5.91 + 0.75 * strength,
        4.88 + 0.35 * strength,
        4.43,
        4.32,
        4.66 + 0.45 * strength,
        4.93 + 0.75 * strength,
        4.45 + 0.54 * strength,
        3.61 + 0.16 * strength,
        2.98,
        2.83,
      ].map((r) => r * thickness),
      14,
    )
    s.ball(
      skin,
      elbow,
      [4.42, 4.42, 4.42].map((r) => r * thickness),
      10,
      6,
    )
    const sleeve = along(shoulder, up, 19)
    const shoulderBase = along(p.chest, p.shoulders[0], side * 15.8)
    s.tube(
      shirt,
      [
        along(shoulderBase, up, -3.8),
        shoulderBase,
        mix(shoulder, sleeve, 0.2),
        mix(shoulder, sleeve, 0.55),
        along(sleeve, up, -4),
        sleeve,
      ],
      [4.7, 7.7, 8.43, 8.3, 7.56, 7.64].map((r) => r * sleeveWidth),
      16,
    )
    s.tube(
      player.body === 1 ? shirt : trim,
      [along(sleeve, up, -1.6), sleeve, along(sleeve, up, 0.3)],
      [7.73 * sleeveWidth, 7.76 * sleeveWidth, 7.53 * sleeveWidth],
      16,
    )
    if (side === 1) {
      s.tube(ivory, [along(wrist, low, -3), wrist, hand], [3.58, 3.64, 4.01], 12)
      s.tube('#ced9d2', [along(wrist, low, -2.6), along(wrist, low, -2.1)], 3.67, 10)
    }
    // Stack two closed hands along one grip. Fingers wrap the rubber instead
    // of switching which side of the club they are on during release.
    const axis = p.club.shaft
    const color = side === 1 ? ivory : skin
    const axes = frame(axis, along(mul(p.club.face, side), p.club.edge, -0.3))
    s.at(hand, axes, () => {
      s.ball(color, [0.25, 0, 0.3], [4.1, 4.76, 3.48], 12, 7)
      for (let i = 0; i < 4; i++) {
        const y = (i - 1.5) * 1.87
        s.tube(
          color,
          [
            [-2.7, y, 1.8],
            [-3.1, y, 0],
            [-2.63, y, -1.91],
            [-0.24, y, -2.5],
            [1.69, y - 0.24, -1.55],
          ],
          [1.05, 1.14, 1.12, 1.06, 0.74],
          6,
        )
      }
      s.tube(
        color,
        [
          [2.64, -1, 1.2],
          [3.27, 1.29, -0.85],
          [2.6, 3.85, -1.85],
        ],
        [1.6, 1.4, 1.17],
        7,
      )
    })
  }
  function iron({ grip, shaft, face, hosel, edge }) {
    const at = (d) => along(grip, shaft, d)
    s.tube('#1a2432', [at(-14.5), at(-12), at(12), at(13)], [1.83, 1.66, 1.38, 1.1], 10)
    s.tube('#ead19d', [at(11.1), at(11.8)], 1.43)
    s.tube('#8495a7', [at(12), at(86)], [0.89, 0.62], 8)
    s.tube('#fafbff', [along(at(13), face, -0.91), along(at(85), face, -0.65)], 0.22, 5)
    s.tube('#152235', [at(81.9), at(84.9)], 0.87)
    s.tube('#d0d6d9', [at(84.9), hosel, along(hosel, edge, 1)], [0.91, 1.17, 1.62], 9)
    const up = cross(edge, face)
    s.at(hosel, [face, up, edge], () => {
      const blade = [
        [0, 1.15],
        [2, 1.71],
        [7.4, 2.44],
        [9.4, 2.58],
        [10.1, 1.83],
      ].map(([z, h]) => [
        [1.63, -1.67, z],
        [0.31, h, z],
        [-0.74, h, z],
        [-1.47, -1.16, z],
        [-1, -1.73, z],
      ])
      s.patch('#c3ced4', blade, true, true)
      s.patch('#384556', [
        [
          [-1.57, -1.12, 1.45],
          [-1.57, -1.12, 9.6],
        ],
        [
          [-1.11, 0.6, 1.55],
          [-1.11, 1.12, 9.6],
        ],
      ])
      s.tube(
        '#fffaf1',
        [
          [1.72, -1.59, 0.1],
          [1.72, -1.59, 9.9],
        ],
        0.23,
        5,
      )
    })
  }
  return (pose) => {
    s.reset()
    for (const foot of pose.legs) leg(foot, pose)
    waist(pose)
    torso(pose)
    for (const a of pose.arms) arm(a, pose)
    iron(pose.club)
    return s
  }
}
