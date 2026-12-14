'use strict'

// Foot space, in cm. The origin stays on the turf directly under the ankle.
function swingShoe(s, side, style) {
  const leather = '#fffbf0'
  const saddle = style.body === 1 ? style.trim : '#1e493f'
  const rubber = '#152e2e'
  const gold = '#d5b977'

  // Heel to toe: length, lateral offset, half width, outsole, welt, crown,
  // sweep of the saddle towards the tongue. Mirror the last for the other foot.
  const last = [
    [-8, 0, 0.55, 0.85, 3.6, 3.6, 0],
    [-7.65, 0, 1.95, 0.55, 3.5, 8.6, 0.08],
    [-6.55, 0, 3.35, 0.45, 3.4, 9.85, 0.7],
    [-5, 0, 4.1, 0.4, 3.25, 10, 1.05],
    [-2, 0.1, 4.5, 0.4, 3.1, 8.9, 0.35],
    [0.6, 0.25, 4.5, 0.45, 3, 10.9, 3.45],
    [3.4, 0.55, 4.6, 1.1, 2.95, 9.3, 3.1],
    [6.6, 0.6, 4.95, 0.55, 2.65, 7.4, 3],
    [10, 0.45, 5.5, 0.4, 2.35, 6, 1.8],
    [13.4, 0.1, 5.55, 0.4, 2.1, 5.35, 1.15],
    [16.5, -0.4, 4.95, 0.7, 2.35, 5.2, 0.45],
    [18.5, -0.9, 3.55, 1.4, 3, 4.9, 0],
    [19.6, -1.15, 1.9, 2, 3.6, 4.45, -0.2],
    [20, -1.2, 0.65, 2.35, 4, 4, 0],
  ]
  const across = [1, 0.98, 0.8, 0.46, 0, -0.46, -0.8, -0.98, -1]
  const rise = [0, 0.43, 0.78, 0.944, 1, 0.944, 0.78, 0.43, 0]
  const upper = last.map(([z, x, w, , welt, top, sweep]) =>
    rise.map((f, i) => [side * x + across[i] * w * 0.96, welt + (top - welt) * f, z + sweep * f]),
  )
  s.patch(saddle, upper.slice(0, 2))
  s.patch(leather, upper.slice(1, 6))
  s.patch(saddle, upper.slice(5, 8))
  s.patch(leather, upper.slice(7))
  s.loft(
    '#f7f6ed',
    [
      [6, 3.75, 4.4],
      [11, 3.8, 4],
      [15, 4, 4],
    ],
    10,
  )

  // Laces cross the raised tongue. Follow the crown all the way to the eyelets.
  for (const i of [5, 6]) {
    for (const t of [0.28, 0.79]) {
      const lace = [3, 4, 5].map((j) =>
        upper[i][j].map((v, k) => v + (upper[i + 1][j][k] - v) * (t + (j - 4) * 0.16)),
      )
      s.tube(leather, lace, 0.34, 5)
    }
  }

  // Two-part sole with a turned-up toe and a raised arch between the stud beds.
  const edge = (dir, level, scale = 1) =>
    last.map(([z, x, w, bottom, welt]) => [
      side * x + dir * w * scale,
      bottom + (welt - bottom) * level,
      z,
    ])
  const band = (level, scale) => [...edge(-1, level, scale), ...edge(1, level, scale).reverse()]
  const tread = band(0)
  const rim = band(0.38)
  s.patch(rubber, [tread, rim], true)
  s.patch('#e2e2d6', [rim, band(0.77), band(1, 0.96)], true)
  s.patch(rubber, [edge(1, 0), edge(-1, 0)])
  for (const [z, w] of [
    [-5, 2.3],
    [-0.8, 2.8],
    [9, 3],
    [14.4, 3],
  ]) {
    for (const x of [-w, w]) {
      s.loft(
        gold,
        [
          [0, 0.75, 0.75, x, z],
          [0.68, 1.25, 1.25, x, z],
        ],
        6,
      )
    }
  }
}
