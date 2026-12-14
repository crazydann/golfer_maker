'use strict'

// Each clip is synthesised once and cached in memory. A contact excites a
// set of damped modes. Air, turf and felt are separate bands of moving noise.
const CourseAudio = (() => {
  let context, bus, waking
  let level = 0.65
  const clips = new Map()
  const active = new Set()
  const noop = () => {}
  // Independent of the random draws for the golfer's results.
  let seed = Date.now() | 1
  function scatter() {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    return seed / 2147483648
  }

  function render(name) {
    // Fixed source rate keeps the timbre consistent across output devices.
    const hz = 44100
    const driver = name === 'driver'
    const swing = driver || name === 'iron'
    const lead = swing ? 0.15 : 0
    const reward = name === 'confirm' || name === 'birdie'
    const seconds = swing ? 0.57 : reward ? 0.94 : name === 'putt' ? 0.74 : 0.56
    const dry = new Float32Array(Math.round(seconds * hz))
    const index = (t) => Math.round((lead + t) * hz)

    // Coefficients are frequency (Hz), time to decay by 1/e (ms), amplitude.
    // A second-order recurrence keeps synthesis out of the audio callback.
    function contact(time, force, modes) {
      const start = index(time)
      for (const [frequency, decay, weight] of modes) {
        const angle = (2 * Math.PI * frequency) / hz
        const r = Math.exp(-1000 / (hz * decay))
        const a = 2 * r * Math.cos(angle)
        const b = r * r
        const end = Math.min(dry.length, start + Math.ceil(0.008 * decay * hz))
        let sample = 0
        let previous = -force * weight * Math.sin(angle) / r
        for (let i = start; i < end; i++) {
          dry[i] += sample
          const next = a * sample - b * previous
          previous = sample
          sample = next
        }
      }
    }

    function brush(start, crest, end, amount, brightness) {
      const from = index(start)
      const top = index(crest)
      const to = index(end)
      let fast = 0, slow = 0
      for (let i = from; i < to; i++) {
        const x = (i - top) / (i < top ? top - from : to - top)
        const speed = (1 - x * x) ** 3
        fast += (scatter() - fast) * (0.06 + brightness * speed)
        slow += (fast - slow) * (0.014 + brightness * speed * 0.14)
        dry[i] += (fast - slow) * amount * speed
      }
    }

    let peak
    if (swing) {
      // The shaft accelerates into the ball. The iron cuts through the grass
      // just after contact. A hollow driver has a longer, split face resonance.
      brush(-lead, -0.016, 0.085, driver ? 0.4 : 0.3, 0.15)
      brush(0, 0.001, 0.015, driver ? 0.85 : 0.71, driver ? 0.7 : 0.57)
      contact(0, 1, [[297, 5, 0.38], [752, 3, 0.4], [1610, 4, 0.24], [4750, 3, 0.23]])
      if (driver) {
        contact(0.0005, 1, [[448, 11, 0.31], [989, 8, -0.24], [2118, 9, 0.17],
          [2981, 35, 0.21], [3028, 29, -0.14], [3630, 13, 0.11], [5340, 9, 0.1]])
        peak = 0.4
      } else {
        contact(0.0004, 1, [[584, 11, 0.45], [1184, 9, 0.34], [2267, 14, -0.16],
          [2675, 18, 0.11], [3960, 10, 0.09]])
        brush(0.002, 0.009, 0.091, 0.34, 0.26)
        brush(0.021, 0.048, 0.125, 0.28, 0.065)
        peak = 0.35
      }
    } else if (name === 'putt') {
      contact(0, 1, [[448, 7, 0.42], [917, 9, 0.5], [1553, 15, 0.19],
        [2743, 5, -0.2], [4057, 3, 0.13]])
      brush(0, 0.001, 0.011, 0.49, 0.79)
      brush(0.012, 0.046, 0.68, 0.13, 0.13)
      peak = 0.23
    } else if (name === 'cup') {
      // The lip brushes the ball. It hits the base, glances off one side and
      // settles against the lining. The cavity resonates more than the rim.
      brush(0, 0.014, 0.083, 0.33, 0.14)
      brush(0.058, 0.093, 0.179, 0.28, 0.12)
      contact(0.002, 1, [[428, 14, 0.2], [973, 12, -0.11], [1863, 9, 0.06]])
      contact(0.077, 1, [[236, 29, 0.53], [346, 17, 0.35], [659, 25, -0.24]])
      const liner = [[466, 18, 0.41], [758, 12, 0.26], [1329, 11, -0.2],
        [2082, 6, 0.13], [3685, 3, 0.07]]
      for (const [time, force] of [[0.076, 1], [0.103, 0.19], [0.148, 0.65],
        [0.19, 0.32], [0.203, 0.09], [0.234, 0.18]]) {
        contact(time, force, liner)
        brush(time, time + 0.001, time + 0.019, force * 0.48, 0.49)
      }
      brush(0.13, 0.18, 0.307, 0.15, 0.13)
      peak = 0.29
    } else {
      // One felted hammer. Slightly stretched partials of paired strings ring
      // together above the soundboard. A birdie lets the upper strings sing.
      const medal = name === 'birdie'
      brush(0, 0.009, 0.075, 0.23, 0.19)
      contact(0, 1, [[147, 46, 0.28], [293.7, 72, 0.34], [440.5, 63, -0.18],
        [589, 35, 0.13], [886, 27, 0.08], [1186, 17, -0.05], [2093, 8, 0.04]])
      contact(0.003, 1, [[294.4, 59, 0.14], [441.8, 46, 0.08], [732, 43, 0.055],
        [883, 21, 0.06], [1467, 14, -0.04]])
      if (medal) {
        contact(0.004, 1, [[493.9, 113, 0.21], [740.5, 87, -0.13], [991, 55, 0.055],
          [1489, 38, 0.028], [1978, 16, 0.018]])
      }
      for (let i = 0; i < index(0.008); i++) dry[i] *= i / index(0.008)
      peak = medal ? 0.19 : 0.14
    }

    // Restrained early reflections. Keep the transient centred, darken the
    // room return and taper both boundaries before scaling for peak headroom.
    const buffer = context.createBuffer(2, dry.length, hz)
    const left = buffer.getChannelData(0)
    const right = buffer.getChannelData(1)
    let floor = 0, body = 0, tail = 0
    const reflection = (i) => i < 0 ? 0 : dry[i]
    for (let i = 0; i < dry.length; i++) {
      floor += (dry[i] - floor) * 0.011
      body += (dry[i] - floor - body) * 0.58
      tail += (body - tail) * 0.35
      dry[i] = tail
      left[i] = (body + 0.1 * reflection(i - 533) -
        0.046 * reflection(i - 1529) + 0.027 * reflection(i - 2756))
      right[i] = (body + 0.09 * reflection(i - 609) -
        0.05 * reflection(i - 1403) + 0.03 * reflection(i - 3141))
    }
    if (reward) {
      // Four unequal delays exchange their returns so the tail diffuses
      // instead of repeating a single echo. Only these two cues use the room.
      const a = new Float32Array(997), b = new Float32Array(1223)
      const c = new Float32Array(1489), d = new Float32Array(1697)
      for (let i = 0; i < dry.length; i++) {
        const u = a[i % a.length], v = b[i % b.length]
        const w = c[i % c.length], x = d[i % d.length]
        const mix = dry[i] + 0.31 * (u + v + w + x)
        a[i % a.length] = mix - 0.62 * u
        b[i % b.length] = mix - 0.62 * v
        c[i % c.length] = mix - 0.62 * w
        d[i % d.length] = mix - 0.62 * x
        left[i] += 0.14 * (u + w)
        right[i] += 0.14 * (v - x)
      }
    }
    let max = 0
    for (let i = 0; i < dry.length; i++) {
      const fade = Math.min(1, i / 12, (dry.length - 1 - i) / 640)
      left[i] *= fade
      right[i] *= fade
      max = Math.max(max, Math.abs(left[i]), Math.abs(right[i]))
    }
    for (const channel of [left, right])
      for (let i = 0; i < channel.length; i++) channel[i] *= peak / max
    return { buffer, lead }
  }

  // Call only directly inside a user gesture. No context, permission prompt or
  // queued autoplay is needed to load the game.
  function unlock() {
    if (!level) return
    try {
      if (!context || context.state === 'closed') {
        const Audio = window.AudioContext || window.webkitAudioContext
        if (!Audio) return
        context = new Audio({ latencyHint: 'interactive' })
        bus = context.createGain()
        bus.gain.value = level
        bus.connect(context.destination)
      }
      if (context.state !== 'running') {
        waking = context.resume().catch(noop)
      }
    } catch {
      // A device may block playback or be interrupted during a call.
    }
  }

  function stop() {
    for (const cancel of active) cancel()
  }

  function setLevel(value) {
    if (!Number.isFinite(value)) return
    level = Math.max(0, Math.min(1, value))
    if (!level) stop()
    if (bus) bus.gain.setTargetAtTime(level, context.currentTime, 0.004)
  }

  function play(name, delay = 0) {
    if (!level || !context || context.state === 'closed') return noop
    const requested = performance.now()
    let source, volume, when
    function cancel() {
      if (!active.delete(cancel) || !source) return
      const now = context.currentTime
      if (context.state !== 'running' || when >= now) return source.stop(now)
      volume.gain.setTargetAtTime(0, now, 0.0015)
      source.stop(now + 0.012)
    }
    function start() {
      if (!active.has(cancel) || context.state !== 'running' || performance.now() - requested > 200) {
        active.delete(cancel)
        return
      }
      try {
        if (!clips.has(name)) clips.set(name, render(name))
        const { buffer, lead } = clips.get(name)
        const rate = 1 + 0.018 * scatter()
        const remaining = Math.max(0, delay - (performance.now() - requested) / 1000)
        when = context.currentTime + Math.max(0, remaining - lead / rate)
        const skip = Math.max(0, lead - remaining * rate)
        source = context.createBufferSource()
        source.buffer = buffer
        source.playbackRate.value = rate
        volume = context.createGain()
        volume.gain.value = 0.96 + 0.04 * scatter()
        if (skip) {
          // A late animation frame may have missed the beginning of the rush.
          const target = volume.gain.value
          volume.gain.setValueAtTime(0, when)
          volume.gain.setTargetAtTime(target, when, Math.min(0.001, remaining / 6 + 0.00005))
        }
        source.connect(volume)
        volume.connect(bus)
        source.onended = () => {
          active.delete(cancel)
          volume.disconnect()
        }
        source.start(when, skip)
      } catch {
        active.delete(cancel)
      }
    }
    if (active.size >= 2) active.values().next().value()
    active.add(cancel)
    if (context.state === 'running') start()
    else if (waking) waking.then(start)
    else active.delete(cancel)
    return cancel
  }

  function impact(leadSeconds = 0, type = 'iron') {
    const name = type === 'driver' ? type : type === 'putt' || type === 'putter' ? 'putt' : 'iron'
    return play(name, Number.isFinite(leadSeconds) ? leadSeconds : 0)
  }
  function cue(name) {
    if (name === 'preview') return play('confirm')
    if (['confirm', 'birdie', 'cup', 'putt'].includes(name)) return play(name)
    return noop
  }
  return { unlock, stop, setLevel, impact, cue }
})()
