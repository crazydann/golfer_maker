'use strict'

// Keep the same skeleton and geometry when a WebGL context isn't available.
function swingCPU() {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  let image, depth
  let screen = new Float32Array(0)

  return ({ vertices, count, indices, length }, camera, width, height) => {
    if (!image || width !== canvas.width || height !== canvas.height) {
      canvas.width = width
      canvas.height = height
      image = ctx.createImageData(width, height)
      depth = new Float32Array(width * height)
    }
    const rgba = image.data
    rgba.fill(0)
    depth.fill(-Infinity)
    if (screen.length < count * 8) screen = new Float32Array(count * 8)
    const { right, up, eye, scale } = camera

    // Offset half a pixel so integer coordinates sample at pixel centres.
    // Orthographic projection lets us interpolate depth and lighting linearly.
    for (let i = 0, j = 0; i < count * 9; i += 9, j += 8) {
      const x = vertices[i],
        y = vertices[i + 1],
        z = vertices[i + 2]
      const nx = vertices[i + 3],
        ny = vertices[i + 4],
        nz = vertices[i + 5]
      screen[j] = camera.x - 0.5 + scale * (x * right[0] + y * right[1] + z * right[2])
      screen[j + 1] = camera.y - 0.5 - scale * (x * up[0] + y * up[1] + z * up[2])
      screen[j + 2] = x * eye[0] + y * eye[1] + z * eye[2]
      screen[j + 3] = nx * eye[0] + ny * eye[1] + nz * eye[2]
      screen[j + 4] = 0.12 * nx + 0.81 * ny + 0.57 * nz
      screen[j + 5] = vertices[i + 6] * 255
      screen[j + 6] = vertices[i + 7] * 255
      screen[j + 7] = vertices[i + 8] * 255
    }

    for (let i = 0; i < length; i += 3) {
      const a = indices[i] * 8,
        b = indices[i + 1] * 8,
        c = indices[i + 2] * 8
      const ax = screen[a],
        ay = screen[a + 1]
      const bx = screen[b],
        by = screen[b + 1]
      const cx = screen[c],
        cy = screen[c + 1]
      const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx)))
      const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy)))
      const x1 = Math.min(width - 1, Math.floor(Math.max(ax, bx, cx)))
      const y1 = Math.min(height - 1, Math.floor(Math.max(ay, by, cy)))
      if (x0 > x1 || y0 > y1) continue

      // Signed area handles both windings, including the inside of the cap brim.
      const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
      if (Math.abs(area) < 1e-7) continue
      const du = (cy - ay) / area,
        dv = (ay - by) / area
      for (let y = y0; y <= y1; y++) {
        let u = du * (x0 - ax) + ((ax - cx) * (y - ay)) / area
        let v = dv * (x0 - ax) + ((bx - ax) * (y - ay)) / area
        for (let x = x0; x <= x1; x++, u += du, v += dv) {
          const w = 1 - u - v
          if (u < -1e-7 || v < -1e-7 || w < -1e-7) continue
          const pixel = y * width + x
          const z = w * screen[a + 2] + u * screen[b + 2] + v * screen[c + 2]
          if (z <= depth[pixel]) continue
          depth[pixel] = z

          const facing = w * screen[a + 3] + u * screen[b + 3] + v * screen[c + 3]
          const sun = w * screen[a + 4] + u * screen[b + 4] + v * screen[c + 4]
          const light = facing < 0 ? -sun : sun
          const band = Math.min(1, Math.max(0, 0.6 + light * 6))
          const diffuse = Math.max(0, light)
          const rim = Math.max(0, 1 - 4 * Math.abs(facing)) ** 2 * (8 + 50 * diffuse)
          const r = w * screen[a + 5] + u * screen[b + 5] + v * screen[c + 5]
          const g = w * screen[a + 6] + u * screen[b + 6] + v * screen[c + 6]
          const b0 = w * screen[a + 7] + u * screen[b + 7] + v * screen[c + 7]
          const skin = r - b0 > 51 && band < 0.5
          rgba[4 * pixel] = r * ((skin ? 0.76 : 0.55) + 0.28 * band + 0.27 * diffuse) + rim
          rgba[4 * pixel + 1] = g * ((skin ? 0.62 : 0.68) + 0.2 * band + 0.16 * diffuse) + rim
          rgba[4 * pixel + 2] = b0 * ((skin ? 0.54 : 0.7) + 0.2 * band + 0.11 * diffuse) + rim
          rgba[4 * pixel + 3] = 255
        }
      }
    }
    ctx.putImageData(image, 0, 0)
    return canvas
  }
}
