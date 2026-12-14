'use strict'

// Lengths in centimetres, pivoted between the ears. +Z looks out of the face.
function swingHead(s, p, style) {
  const { skin, hair, tier, trim } = style
  const female = style.gender === 'female'
  const silver = tier === 3
  const hairLight = silver ? '#cdd2ce' : '#37404c'
  const brow = silver ? '#59554d' : '#282124'
  const lip = female ? '#ad4341' : '#9b503a'
  const w = (female ? 0.945 : 1) + 0.017 * (style.body - 1)
  const jaw = female ? 0.82 : tier === 0 ? 0.955 : 1

  // A continuous cheek, nose, eye socket and underjaw, with closer-spaced
  // sections around the eyes. Each row describes half of a horizontal contour.
  // prettier-ignore
  const rows = [
    //  y, width at temple, depth from midline to temple
    [-10.9, 5.1, [7.85,7.72,7.5,6.1,4.3,2.6,1.3]],
    [-10.1, 5.68, [9.48,9.44,9.28,8.63,6.96,4.6,2.68]],
    [-8.9, 5.86, [9.7,9.65,9.48,8.92,7.56,5.54,2.95]],
    [-7.62, 5.96, [9.45,9.41,9.29,8.84,7.7,6.09,3.03]],
    [-6.42, 6.03, [10.04,9.98,9.81,9,7.88,6.38,3.53]],
    [-4.4, 6.34, [10.4,10.32,9.93,9.06,8.1,6.54,3.51]],
    [-3.34, 6.59, [10.7,10.44,9.92,9.09,8.19,6.66,3.5]],
    [-2.94, 6.71, [12.1,11.69,10.58,9.07,8.23,6.72,3.55]],
    [-2.19, 6.83, [12.62,12.04,10.15,9.21,8.23,6.83,3.61]],
    [-0.6, 7.03, [11.8,10.56,9.58,9.38,8.82,7.4,3.71]],
    [0.88, 7.02, [10.64,9.64,9.13,9.01,8.31,6.89,3.72]],
    [2.47, 7.06, [10.49,10.32,10.05,9.81,9.08,7.29,3.73]],
    [4.75, 7.42, [10.23,10.2,10.01,9.77,8.93,7.56,4.03]],
    [7.53, 7.37, [9.81,9.8,9.59,9.3,8.5,7.21,3.73]],
    [9.22, 4.9, [6.4,6.38,6.3,6.1,5.85,5.34,3.62]],
  ]
  const face = rows.map(([y, width, depths]) => {
    const under = Math.max(0, (-y - 4.4) / 6.5)
    const lift = 5.3 * under ** 1.45
    const r = w * width * (1 + (jaw - 1) * under)
    const points = depths.map((z, i) => [
      r * [0, 0.119, 0.239, 0.449, 0.679, 0.878, 1][i],
      y + lift * [0, 0.003, 0.021, 0.11, 0.33, 0.52, 0.71][i] + (female ? 0.64 * under : 0),
      female && z > 11.8 ? z - 0.34 : z,
    ])
    points.push([r, y + lift, -0.64], [r * 0.72, y + lift, -4.6], [0, y + lift, -7.2])
    return [
      ...points,
      ...points
        .slice(1, -1)
        .reverse()
        .map(([x, a, b]) => [-x, a, b]),
    ]
  })
  // The lower edge of the visor shadow follows the cheekbones.
  const shade = face[10].map((pt, i) => {
    const t = [0.81, 0.65, 0.56, 0.4, 0.55, 0.77, 0.94, 1, 1, 1][Math.min(i, 18 - i)]
    return pt.map((n, j) => face[9][i][j] * (1 - t) + n * t)
  })
  s.patch(skin, [...face.slice(0, 10), shade], true)
  s.patch('#e39c6d', [shade, ...face.slice(10)], true)
  // Close the underside of the jaw where it meets the neck.
  s.patch('#c8885e', [face[0].slice(0, 10), [face[0][0], ...face[0].slice(9).reverse()]])

  for (const side of [-1, 1]) {
    const X = side * w
    const mirror = (points) => points.map(([x, y, z]) => [x * X, y, z])
    const line = (color, points, size, n = 4) => s.tube(color, mirror(points), size, n)
    const oval = (color, pt, r, n = 8, m = 4) => s.ball(color, mirror([pt])[0], r, n, m)
    // Eyes shaded under the brim. Short, tapered strokes hold up at phone size.
    const inner = [1.61, 0.74, 9.34],
      outer = [4.96, 1.23, 8.56]
    const high = [3.29, female ? 1.71 : 1.47, 9.61],
      low = [3.29, female ? 0.49 : 0.59, 9.34]
    s.patch('#fff5e4', [mirror([inner, low, outer]), mirror([inner, high, outer])])
    oval('#332a28', [3.13, 1.08, 9.5], female ? [0.68, 0.65, 0.18] : [0.598, 0.53, 0.2])
    line(
      '#2a1e21',
      [inner, [2.6, female ? 1.56 : 1.37, 9.64], high, outer, [5.5, 1.43, 7.99]],
      [0.05, 0.16, 0.18, 0.15, 0.01],
    )
    line(
      brow,
      [
        [1.12, female ? 2.55 : 2.34, 10.25],
        [2.55, female ? 2.87 : 2.73, 10.07],
        [4.15, 2.92, 9.55],
        [5.67, 2.57, 8],
      ],
      female ? [0.14, 0.32, 0.25, 0.02] : [0.22, 0.42, 0.34, 0.03],
    )
    if (silver) {
      line(
        '#bb7551',
        [
          [4.75, 1.19, 8.54],
          [5.74, 1.49, 7.59],
        ],
        [0.083, 0.04],
      )
      line(
        '#d68c66',
        [
          [4.88, 0.95, 8.46],
          [5.85, 0.6, 7.58],
        ],
        [0.091, 0.03],
      )
      line(
        '#d68c66',
        [
          [1.72, -3.55, 10],
          [2.44, -4.38, 9.77],
          [2.77, -5.57, 9.46],
        ],
        [0.043, 0.062, 0.01],
      )
    }
    line(
      '#773e2f',
      [
        [0.57, -3.13, 11.45],
        [1.07, -3.01, 11.57],
        [1.56, -3.05, 10.86],
      ],
      [0.07, 0.16, 0.02],
    )
    const corner = [2.44, -5.67 + (silver ? 0.3 : female ? 0.15 : 0), 9.49]
    line(
      lip,
      [[0, -5.47, 10.33], [0.62, -5.42, 10.37], [1.39, -5.58, 10.09], corner],
      [0.25, 0.32, 0.22, 0.08],
    )
    line(
      female ? '#da6e62' : '#d37e5f',
      [[0, -5.99, 10.31], [1.32, -5.95, 10.1], corner],
      [0.29, 0.235, 0.04],
    )
    line('#632c26', [[0, -5.73, 10.61], [1.3, -5.73, 10.35], corner], [0.075, 0.13, 0.055])

    oval(skin, [7, -0.23, 0.14], [1.51, 2.86, 1.59], 10, 6)
    oval('#b55e43', [8.2, -0.12, 0.17], [0.4, 1.72, 0.97])
    line(
      '#ef9f6e',
      [
        [8, -1.35, 0.65],
        [8.66, -0.68, 0.43],
        [8.57, 0.35, -0.31],
        [8.31, 1, 0],
      ],
      [0.05, 0.36, 0.3, 0.04],
    )
    // Short sideburns and a side-swept lock break the line of the cap.
    line(
      hair,
      [
        [4.8, 3.77, 8.91],
        [6.47, 2.64, 6.03],
        [7, 1.45, 3.22],
        [7.11, -1.05, 2.28],
      ],
      [0.36, 0.95, 0.84, 0.13],
      6,
    )
    line(
      hair,
      [
        [0.59, 4.66, 10.05],
        [2.87, 4.21, 9.73],
        [4.9, 3.73, 8.79],
        [6.56, 2.89, 6.82],
      ],
      [0.55, 0.98, 0.56, 0.02],
    )
    line(
      hairLight,
      [
        [4.2, 3.95, 9.03],
        [6.9, 3.31, 6.93],
        [7.81, 2.41, 1.87],
      ],
      [0.06, 0.19, 0.045],
    )
    if (female) {
      line(
        hair,
        [
          [5.66, 3.25, 7.7],
          [6.78, 1.17, 5.08],
          [7.22, -0.75, 3.15],
          [7, -2.83, 3.37],
        ],
        [0.46, 0.31, 0.15, 0.02],
      )
      line(
        hairLight,
        [
          [6.41, -1.65, -6.57],
          [5.88, -2.82, -7.79],
          [4.15, -3.54, -9.2],
          [1.05, -2.81, -10.37],
        ],
        [0.046, 0.22, 0.16, 0.012],
      )
    } else {
      line(
        hair,
        [
          [7.58, 1.12, -2.46],
          [6.61, -2.71, -4.24],
          [5.34, -6.48, -5.35],
        ],
        [0.35, 1, 0.03],
      )
      line(
        hair,
        [
          [2.28, -2.23, -10.01],
          [3.3, -4.1, -8.36],
          [3.24, -7.53, -7.8],
        ],
        [0.21, 0.83, 0.03],
      )
      line(
        hairLight,
        [
          [7.59, 0.82, -3.31],
          [6.81, -0.93, -5.37],
          [5.24, -2.57, -7.96],
        ],
        [0.05, 0.19, 0.027],
      )
    }
  }

  if (female) {
    s.tube(
      hair,
      [
        [0.75, 4.5, 10.12],
        [-1.12, 4.23, 10.11],
        [-3.64, 3.7, 9.86],
        [-5.82, 2.04, 8.17],
        [-6.32, 0.32, 7.5],
      ],
      [0.46, 0.83, 0.55, 0.26, 0.02],
      5,
    )
  }

  // Curved hairline dips behind the ear. Cap, hair and face overlap at the temples.
  s.loft(
    hair,
    [
      [-5.05, 5.78, 6.72, 0, -0.74],
      [-3.85, 6.62, 8.65, 0, -0.31],
      [0.36, 7.76, 10.31, 0, 0.14],
      [1.24, 7.97, 10.55, 0, 0.14],
      [4.89, 8.34, 10.45, 0, 0.44],
      [6.58, 7.8, 9.83, 0, 0.46],
    ],
    20,
    ([x, y, z], a, i) => {
      const c = Math.cos(a)
      const edge = -7.42 + 11.78 * Math.min(1, Math.max(0, (c + 0.82) / 1.47))
      const heights = [
        edge,
        edge + 1.1,
        Math.max(-3.19, edge + 1.35),
        Math.max(y, edge + 1.7),
        Math.max(y, edge + 2),
        y,
      ]
      return [x, heights[i], z]
    },
  )

  // Six-panel cream twill cap. The visor slopes to the sides and has a
  // muted underside, kept separate from the white piping on the leading edge.
  const cream = '#fff9ec'
  const panels = [
    [2.81, 8.7, 11.05, 0, 0.28],
    [3.15, 8.84, 11.24, 0, 0.29],
    [6.45, 8.66, 10.81, 0, 0.38],
    [9.42, 7.62, 9.69, 0, 0.36],
    [11.73, 5.81, 7.24, 0, 0.21],
    [13.35, 3.4, 3.91, 0, 0],
    [13.8, 0.7, 0.7],
  ]
  const tilt = (y, z) => y + z * 0.213
  s.loft(cream, panels, 24, ([x, y, z]) => [x, tilt(y, z), z])
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3
    const seam = panels.map(([y, xr, zr, , cz = 0]) => {
      const x = (xr + 0.014) * Math.sin(a)
      const z = (zr + 0.014) * Math.cos(a) + cz
      return [x, tilt(y, z), z]
    })
    s.tube('#d8d4c6', seam, 0.055, 3)
  }
  s.ball(cream, [0, 13.9, 0], [0.92, 0.48, 0.92], 8, 4)
  // The adjustment strap spans the opening above the nape.
  const back = (x, y, offset = 0) => {
    const a = Math.abs(x)
    const curve = 0.163 * a + 0.367 * Math.max(0, a - 2.24)
    return [x, y, -11.2 + curve + 0.155 * y - offset]
  }
  const arch = [0, 0.43, 0.8, 1].map((f) =>
    Array.from({ length: 11 }, (_, i) => {
      const t = i / 5 - 1
      return back(4.21 * t, 1.9 + f * 2.83 * Math.sqrt(1 - t * t))
    }),
  )
  s.patch(hair, arch)
  const strap = [1, 2.21].map((y) =>
    Array.from({ length: 11 }, (_, i) => back((i - 5) * 0.91, y, 0.12)),
  )
  s.patch('#ece6d8', strap)
  s.tube('#a8a795', [back(2.73, 0.97, 0.28), back(2.73, 2.21, 0.28)], 0.36, 5)
  const visor = (offset) =>
    [0, 0.33, 0.74, 1].map((t) =>
      Array.from({ length: 17 }, (_, i) => {
        const x = i / 8 - 1
        const z = 3.51 + Math.sqrt(1 - 0.97 * x * x) * 7.13 + t * 8.55 * Math.sqrt(1 - x * x)
        return [
          x * (7.33 + t * (1.34 - x * x * 0.95)),
          5.43 - 1.19 * x * x - t * (0.38 + 0.68 * x * x) + offset,
          z,
        ]
      }),
    )
  const top = visor(0),
    bottom = visor(-0.33)
  s.patch(cream, top)
  s.patch('#9ea9a2', bottom)
  s.patch(cream, [bottom[3], top[3]])

  if (female) {
    // The tail trails the head through impact, curling back as the swing settles.
    // Each link keeps its length. Tilt changes the gravity component, with
    // the ends swinging farther than the hair close to the band.
    const path = [
      [0, 0, -7.71],
      [0, -1.37, -10.28],
      [0, -1.62, -12.72],
    ]
    const gravity = -p.gaze[2][1]
    const finish = p.gaze[2][0] ** 2
    const rotation = -0.315 * p.turn - 0.29 * p.wind + 0.35 * finish
    const links = [
      // span, angle from vertical, tilt response, lateral response
      [3.53, -1.11, 0.17, 0.33],
      [2.96, -0.65, 0.22, 0.62],
      [3.48, -0.22, 0.36, 0.75],
      [4.88, 0.12, 0.28, 0.85],
      [5.63, 0.05, 0.27, 1.08],
      [4.17, -0.21, 0.4, 1.3],
      [4.33, -0.61, 0.51, 1.47],
    ]
    for (const [span, tilt, g, w] of links) {
      const [x, y, z] = path[path.length - 1]
      const pitch = tilt + gravity * g + (0.7 - 0.46 * w) * finish
      const roll = rotation * w
      const down = span * Math.cos(pitch)
      path.push([x + down * Math.sin(roll), y - down * Math.cos(roll), z + span * Math.sin(pitch)])
    }
    // Round the silhouette around each guide without adding extra physics links.
    function strand(color, guide, sizes, n) {
      const points = [guide[0]],
        radii = [sizes[0]]
      for (let i = 1; i < guide.length; i++) {
        for (const t of [0.25, 0.75]) {
          points.push(guide[i].map((v, j) => guide[i - 1][j] * (1 - t) + v * t))
          radii.push(sizes[i - 1] * (1 - t) + sizes[i] * t)
        }
      }
      points.push(guide.at(-1))
      radii.push(sizes.at(-1))
      s.tube(color, points, radii, n)
    }
    strand(hair, path, [3, 2.35, 2.78, 3.67, 3.77, 3.46, 3.11, 2.69, 1.82, 0.03], 8)
    s.tube(
      trim,
      [
        [0, -1, -9.75],
        [0, -1.6, -11.51],
      ],
      [2.72, 2.74],
      8,
    )
    for (const side of [-1, 1]) {
      const ribbon = path
        .slice(2)
        .map(([x, y, z], i) => [
          x + side * [2, 3.1, 3.2, 3.31, 3.18, 2.74, 2.78, 3.1][i],
          y - (1.42 * i) / 6,
          z - (i - 1) * 0.58,
        ])
      strand(hair, ribbon, [0.22, 1.22, 1.21, 0.98, 0.91, 1.2, 0.76, 0.025], 5)
      strand(
        hairLight,
        ribbon.map(([x, y, z], i) => [
          x + side * [0.04, 1.14, 1.08, 0.9, 0.81, 1.08, 0.61, 0.025][i],
          y,
          z - 0.27,
        ]),
        [0.06, 0.26, 0.33, 0.31, 0.21, 0.14, 0.11, 0.02],
        3,
      )
    }
  }
}
