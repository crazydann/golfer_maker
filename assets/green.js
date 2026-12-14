'use strict'

// Small software-rendered sprites. Only the dimple normals change during a roll.
const Green = (() => {
  const clamp = (n) => Math.max(0, Math.min(1, n))
  const ease = (n) => clamp(n) ** 2 * (3 - 2 * clamp(n))
  function surface(w, h) {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    return canvas.getContext('2d', { willReadFrequently: true })
  }

  // Subdivide the twenty faces of an icosahedron, sharing edge and pole dimples.
  function dimples() {
    const points = new Map()
    function ring(i, side) {
      const a = i * Math.PI / 5 + 0.22
      return [2 * Math.cos(a), 2 * Math.sin(a), side]
    }
    function face(a, b, c) {
      for (let i = 0; i <= 6; i++) {
        for (let j = 0; j <= 6 - i; j++) {
          const [x, y, z] = a.map((v, k) => i * v + j * b[k] + (6 - i - j) * c[k])
          const length = Math.hypot(x, y, z)
          const key = [x, y, z].map((v) => Math.round(v * 1000)).join()
          points.set(key, [x / length, y / length, z / length, 1.015 / length])
        }
      }
    }
    for (let i = 0; i < 10; i++) {
      const side = i % 2 ? -1 : 1
      const a = ring(i, side)
      const b = ring(i + 2, side)
      face(a, b, [0, 0, side * Math.sqrt(5)])
      face(a, b, ring(i + 1, -side))
    }
    return Array.from(points.values())
  }

  function makeBall() {
    const size = 144
    const half = size / 2
    const ctx = surface(size, size)
    const image = ctx.createImageData(size, size)
    const pixels = image.data
    const depth = new Float32Array(size * size)
    const pattern = dimples()

    // Fixed world light. The cover reflects cool open sky above and the warmer
    // grass below. A low sun grazes the left shoulder from behind the ball.
    function shoulder(n) {
      return n < 225 ? n : 255 - 900 / (n - 195)
    }
    function shade(index, x, y, z, cavity) {
      const sun = Math.max(0, -0.75 * x - 0.42 * y - 0.51 * z)
      const shine = Math.max(0, -0.755 * x - 0.423 * y + 0.50 * z) ** 64
      const sky = Math.max(0, -0.16 * x - 0.66 * y + 0.733 * z) ** 22
      const direct = 148 * (Math.sqrt(sun + 0.014) - 0.118) + 49 * shine
      const down = Math.max(0, y)
      const reflection = 26 * sky + (1 - z) ** 2 * (9 - 19 * y)
      const ambient = 142 - 43 * y - 39 * down * down - x * 18 - 12 * cavity + reflection
      const i = index * 4
      pixels[i] = shoulder(ambient + direct)
      pixels[i + 1] = shoulder(ambient + 7 + direct * 0.87)
      pixels[i + 2] = shoulder(ambient + 10 - y * 24 - down * 10 + direct * 0.77)
    }
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const x = (i + 0.5) / half - 1
        const y = (j + 0.5) / half - 1
        const z2 = 1 - x * x - y * y
        if (z2 <= 0) continue
        const index = j * size + i
        const z = Math.sqrt(z2)
        depth[index] = z
        pixels[index * 4 + 3] = 255 * clamp(half * z2 / 2 + 0.5)
        shade(index, x, y, z, 0)
      }
    }
    const cover = pixels.slice()
    let last
    return (spin) => {
      if (last === spin) return ctx.canvas
      last = spin
      const sin = Math.sin(spin + 0.13)
      const cos = Math.cos(spin + 0.13)
      pixels.set(cover)
      for (const [cx, a, b, radius] of pattern) {
        const cy = a * cos - b * sin
        const cz = a * sin + b * cos
        if (cz < -radius) continue
        const left = Math.max(0, Math.floor((cx + 1 - radius) * half))
        const top = Math.max(0, Math.floor((cy + 1 - radius) * half))
        const right = Math.min(size, (cx + 1 + radius) * half)
        const bottom = Math.min(size, (cy + 1 + radius) * half)
        for (let j = top; j < bottom; j++) {
          const y = (j + 0.5) / half - 1
          for (let i = left; i < right; i++) {
            const index = j * size + i
            const z = depth[index]
            if (!z) continue
            const x = (i + 0.5) / half - 1
            const dot = cx * x + cy * y + cz * z
            const d2 = 2 * (1 - dot) / (radius * radius)
            if (d2 >= 1) continue
            // Parabolic hollow with a rolled lip. Bend the surface normal
            // towards the dimple axis, then renormalize before lighting.
            const slope = 0.25 * ease((1 - d2) * 5.5) / radius
            const norm = 1 / Math.sqrt(1 + slope * slope * (1 - dot * dot))
            const u = (1 - slope * dot) * norm
            const v = slope * norm
            shade(index, u * x + v * cx, u * y + v * cy, u * z + v * cz, 1 - d2)
          }
        }
      }
      ctx.putImageData(image, 0, 0)
      return ctx.canvas
    }
  }

  // Fixed grain keeps the grass still and leaves gameplay randomness untouched.
  function texture(w, h, color) {
    const ctx = surface(w, h)
    const image = ctx.createImageData(w, h)
    let seed = 194
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0
        const rgba = color((i + 0.5) / w, (j + 0.5) / h, seed / 2147483648)
        image.data.set(rgba, (j * w + i) * 4)
      }
    }
    ctx.putImageData(image, 0, 0)
    return ctx.canvas
  }

  function shadowColor(u, v, grain) {
    const x = u * 6.5 - 1.25
    const y = v * 2.6
    const contact = 0.95 * Math.exp(-1.9 * (x - 0.21) ** 2 - 16 * (y - 0.94) ** 2)
    const edge = ((x - 2.13) / 2.2) ** 2 + ((y - 0.9 - 0.2 * x) / 0.46) ** 2
    const blur = 0.31 + 0.18 * x
    const shade = (0.82 - 0.057 * x) * ease((1 - edge + grain * 0.12) / blur + 0.5)
    const alpha = contact + shade * (1 - contact)
    return [5, 11, 8, 255 * alpha]
  }

  function cupColor(u, v, grain) {
    const x = (u - 0.5) * 2.4
    const y = (v - 0.5) * 3
    const edge = Math.sqrt(x * x + y * y)
    const rim = edge + grain * 0.036 + 0.023 * Math.sin(x * 127)
    // Dark, freshly cut turf below the back lip. The near lip hides the
    // bottom of the recessed liner and picks up a fine warm edge.
    const depth = y + Math.sqrt(Math.max(0, 1 - x * x))
    const slice = 27 + 24 * ease(1 - depth) + 32 * x ** 4 + grain * 8
    const wall = y - 0.78 + Math.sqrt(Math.max(0, 0.93 - x * x)) + grain * 0.013
    const lining = ease(12 * wall + 0.5) * ease(50 * (0.97 - Math.abs(x)))
    const glint = 28 * Math.exp(-140 * (wall - 0.07) ** 2)
    const side = Math.exp(-98 * (Math.abs(x) - 0.87) ** 2)
    const porcelain = 35 + glint + (x < 0 ? 83 : 207) * (x ** 6 + 0.65 * side) + grain * 4
    const top = ease((rim - 0.89) * 7)
    const light = top * (20 + 81 * Math.max(0, x) ** 4 + 57 * Math.max(0, y) ** 4)
    const r = slice * (1 - lining) + porcelain * lining + light
    const g = (slice + 5) * (1 - lining) + (porcelain - 2 - x * 9) * lining + light
    const b = slice * 0.52 * (1 - lining) + (porcelain - 12 - x * 10) * lining + light * 0.61
    return [r, g, b, 255 * ease((1.13 - rim) / 0.21)]
  }

  let render, cast, hole
  function ball(ctx, x, y, r, spin = 0, shadow = 1) {
    if (!(r > 0)) return
    render ??= makeBall()
    ctx.save()
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'medium'
    if (shadow > 0) {
      cast ??= texture(208, 84, shadowColor)
      const alpha = ctx.globalAlpha
      ctx.globalAlpha *= clamp(shadow)
      ctx.drawImage(cast, x - 1.25 * r, y, 6.5 * r, 2.6 * r)
      ctx.globalAlpha = alpha
    }
    ctx.drawImage(render(spin), x - r, y - r, r * 2, r * 2)
    ctx.restore()
  }

  function cup(ctx, x, y, rx, ry) {
    if (!(rx > 0 && ry > 0)) return
    hole ??= texture(216, 64, cupColor)
    ctx.save()
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'medium'
    ctx.drawImage(hole, x - 1.2 * rx, y - 1.5 * ry, 2.4 * rx, 3 * ry)
    ctx.restore()
  }

  return { ball, cup }
})()
