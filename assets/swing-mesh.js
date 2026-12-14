'use strict'

// Centimetres, right handed. +X points to the pin, +Y up, +Z from the shoes to the ball.
const SwingMesh = (() => {
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
  const mul = (a, t) => [a[0] * t, a[1] * t, a[2] * t]
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const unit = (a) => mul(a, 1 / (Math.sqrt(dot(a, a)) || 1))
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ]
  const along = (a, b, t) => add(a, mul(b, t))
  const mix = (a, b, t) => along(a, sub(b, a), t)
  const X = [1, 0, 0],
    Y = [0, 1, 0],
    Z = [0, 0, 1]
  const basis = (x = X, y = Y, z = Z) => [x, y, z]
  const rotate = ([x, y, z], a) => [
    x[0] * a[0] + y[0] * a[1] + z[0] * a[2],
    x[1] * a[0] + y[1] * a[1] + z[1] * a[2],
    x[2] * a[0] + y[2] * a[1] + z[2] * a[2],
  ]
  const rad = Math.PI / 180
  function rotation(yaw = 0, bow = 0, tilt = 0) {
    const c = Math.cos(yaw * rad),
      s = Math.sin(yaw * rad)
    const t = Math.cos(bow * rad),
      b = Math.sin(bow * rad)
    const u = Math.cos(tilt * rad),
      v = Math.sin(tilt * rad)
    // Twist around the inclined spine.
    return [
      [c * u - s * b * v, c * v + s * b * u, -s * t],
      [-v * t, u * t, b],
      [s * u + c * b * v, s * v - c * b * u, c * t],
    ]
  }
  const palette = new Map()
  function color(hex) {
    if (!palette.has(hex)) {
      const v = parseInt(hex.slice(1), 16)
      palette.set(hex, [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255])
    }
    return palette.get(hex)
  }

  // Connected rings provide a continuous normal over each tailored surface.
  // Vertices are interleaved so the entire figure can be drawn in one call.
  class Model {
    constructor(capacity = 16000) {
      this.vertices = new Float32Array(capacity * 9)
      this.indices = new Uint16Array(capacity * 6)
      this.reset()
    }
    reset() {
      this.count = this.length = 0
      this.axes = basis()
      this.origin = [0, 0, 0]
    }
    at(origin, axes, fn) {
      const prev = this.axes,
        pos = this.origin
      this.axes = axes.map((v) => rotate(prev, v))
      this.origin = add(pos, rotate(prev, origin))
      fn()
      this.axes = prev
      this.origin = pos
    }
    patch(hex, grid, wrap = false, caps = false) {
      const [r, g, b] = color(hex)
      const [x, y, z] = this.axes,
        o = this.origin
      const dst = this.vertices,
        idx = this.indices
      const h = grid.length,
        w = grid[0].length,
        base = this.count
      let k = base * 9,
        l = this.length
      for (let j = 0; j < h; j++) {
        const ring = grid[j],
          above = grid[Math.min(j + 1, h - 1)],
          below = grid[Math.max(0, j - 1)]
        for (let i = 0; i < w; i++) {
          const a = ring[i],
            p = ring[i === 0 ? (wrap ? w - 1 : 0) : i - 1],
            q = ring[i === w - 1 ? (wrap ? 0 : w - 1) : i + 1]
          const dx = q[0] - p[0],
            dy = q[1] - p[1],
            dz = q[2] - p[2]
          const ex = above[i][0] - below[i][0],
            ey = above[i][1] - below[i][1],
            ez = above[i][2] - below[i][2]
          const nx = dy * ez - dz * ey,
            ny = dz * ex - dx * ez,
            nz = dx * ey - dy * ex
          const f = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
          for (let u = 0; u < 3; u++) {
            dst[k + u] = o[u] + x[u] * a[0] + y[u] * a[1] + z[u] * a[2]
            dst[k + 3 + u] = (x[u] * nx + y[u] * ny + z[u] * nz) * f
          }
          dst[k + 6] = r
          dst[k + 7] = g
          dst[k + 8] = b
          k += 9
          if (j && (i || wrap)) {
            const v = base + j * w + i,
              u = i ? v - 1 : v + w - 1
            idx[l++] = u - w
            idx[l++] = v - w
            idx[l++] = v
            idx[l++] = v
            idx[l++] = u
            idx[l++] = u - w
          }
        }
      }
      this.count += h * w
      if (caps) {
        const top = this.count - w
        for (let i = 1; i < w - 1; i++) {
          idx[l++] = base
          idx[l++] = base + i + 1
          idx[l++] = base + i
          idx[l++] = top
          idx[l++] = top + i
          idx[l++] = top + i + 1
        }
      }
      this.length = l
    }
    loft(hex, rows, n = 16, detail) {
      const grid = rows.map(([y, rx, rz, x = 0, z = 0], row) => {
        const ring = []
        for (let i = 0; i < n; i++) {
          const a = (i * 2 * Math.PI) / n,
            q = [x + Math.sin(a) * rx, y, z + Math.cos(a) * rz]
          ring.push(detail ? detail(q, a, row) : q)
        }
        return ring
      })
      this.patch(hex, grid, true, true)
    }
    ball(hex, [x, y, z], [rx, ry, rz], n = 10, rings = 6) {
      const rows = []
      for (let i = 0; i <= rings; i++) {
        const a = (i / rings - 0.5) * 3.1
        rows.push([y + ry * Math.sin(a), rx * Math.cos(a), rz * Math.cos(a), x, z])
      }
      this.loft(hex, rows, n)
    }
    tube(hex, points, radii, n = 6) {
      let x
      const grid = points.map((center, j) => {
        const y = unit(sub(points[Math.min(points.length - 1, j + 1)], points[Math.max(0, j - 1)]))
        const z = unit(cross(x || (Math.abs(y[0]) < 0.92 ? X : Z), y))
        x = cross(y, z)
        const r = typeof radii === 'number' ? radii : radii[j],
          ring = []
        for (let i = 0; i < n; i++) {
          const a = (i * 2 * Math.PI) / n
          ring.push(along(along(center, x, r * Math.sin(a)), z, r * Math.cos(a)))
        }
        return ring
      })
      this.patch(hex, grid, true, true)
    }
  }
  return { Model, add, sub, mul, dot, unit, cross, along, mix, rotation, rotate, rad, X, Y, Z }
})()
