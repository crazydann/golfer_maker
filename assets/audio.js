'use strict'

// Original sounds rendered by tools/sound. All playback shares one mobile audio session.
const CourseAudio = (() => {
  const cues = ['driver', 'iron', 'putt', 'cup', 'grass', 'sand', 'water', 'wood', 'start', 'confirm', 'birdie', 'reward']
  const scores = ['clubhouse', 'practice', 'fairway', 'match', 'green', 'podium']
  const clips = new Map(), loading = new Map(), active = new Map()
  const retiring = new Set()
  const noop = () => {}
  let context, bus, music, duck, waking, track, desired
  // All six Birdie Club arrangements share the same 24 bars at 126 BPM.
  let pausedAt = 0
  let level = 0.65, musicLevel = 0.18
  // Independent of the random draws for the golfer's results.
  let seed = Date.now() | 1
  function scatter() {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    return seed / 2147483648
  }

  function gain(destination, value) {
    const node = context.createGain()
    node.gain.value = value
    node.connect(destination)
    return node
  }

  function load(name) {
    if (clips.has(name)) return Promise.resolve(clips.get(name))
    if (loading.has(name)) return loading.get(name)
    const loop = scores.includes(name)
    const request = window.fetch(`./assets/sound/${name}.${loop ? 'mp3' : 'wav'}`)
      .then(async response => {
        if (!response.ok) return
        const bytes = await response.arrayBuffer()
        if (loop && desired !== name) return
        const buffer = await context.decodeAudioData(bytes)
        // A loop can occupy 20 MB of PCM. Keep only the two most recent scores.
        if (loop) {
          if (desired !== name) return
          const cached = [...clips.keys()].filter(key => scores.includes(key))
          if (cached.length >= 2) clips.delete(cached.find(key => key !== track?.name))
        }
        clips.set(name, buffer)
        return buffer
      })
      .catch(noop) // Missing audio must never prevent play. Retry on the next request.
      .finally(() => loading.delete(name))
    loading.set(name, request)
    return request
  }

  function preload() {
    if (context && level) return Promise.all(cues.map(load))
  }

  function unlock() {
    if (!level && !musicLevel) return
    try {
      if (!context || context.state === 'closed') {
        const Audio = window.AudioContext || window.webkitAudioContext
        if (!Audio) return
        context = new Audio({ latencyHint: 'interactive' })
        bus = gain(context.destination, level)
        music = gain(context.destination, musicLevel)
        duck = gain(music, 1)
        track = null
        retiring.clear()
        preload()
      }
      if (context.state !== 'running') waking = context.resume().catch(noop)
    } catch {
      // Playback may be unavailable or interrupted during a call.
    }
  }

  function fadeOut(seconds) {
    if (!track) return
    const { source, envelope, origin } = track
    const now = context.currentTime
    pausedAt = (now - origin) % source.buffer.duration
    envelope.gain.setTargetAtTime(0, now, seconds / 6)
    source.stop(now + seconds)
    retiring.add(track)
    track = null
  }

  function stopMusic() {
    desired = null
    // A page can be hidden halfway through a crossfade.
    for (const tail of retiring) {
      tail.envelope.gain.setTargetAtTime(0, context.currentTime, 0.005)
      tail.source.stop(context.currentTime + 0.04)
    }
    fadeOut(0.04)
  }

  async function scene(name) {
    desired = scores.includes(name) ? name : null
    if (!desired || !musicLevel) return fadeOut(0.45)
    if (!context || context.state === 'closed' || track?.name === name) return
    try {
      const buffer = await load(name)
      if (context.state !== 'running') await waking
      if (!buffer || context.state !== 'running' || desired !== name || !musicLevel || track?.name === name) return
      const source = context.createBufferSource()
      source.buffer = buffer
      source.loop = true
      const envelope = gain(duck, 0)
      source.connect(envelope)
      const now = context.currentTime
      // Sample the playhead after decoding so a slow fetch cannot shift the beat.
      const offset = (track ? now - track.origin : pausedAt) % buffer.duration
      source.start(now, offset)
      fadeOut(0.9)
      envelope.gain.setTargetAtTime(1, now, 0.15)
      const next = { name, source, envelope, origin: now - offset }
      source.onended = () => {
        retiring.delete(next)
        envelope.disconnect()
      }
      track = next
    } catch {
      // Keep the current music if the new scene cannot start.
    }
  }

  function cancelEffects() {
    for (const cancel of active.values()) cancel()
    if (duck) {
      duck.gain.cancelScheduledValues(context.currentTime)
      duck.gain.setTargetAtTime(1, context.currentTime, 0.06)
    }
  }
  function stop() {
    cancelEffects()
    stopMusic()
  }

  function setMusic(value) {
    if (!Number.isFinite(value)) return
    musicLevel = Math.max(0, Math.min(1, value))
    if (!musicLevel) stopMusic()
    if (music) music.gain.setTargetAtTime(musicLevel, context.currentTime, 0.024)
  }

  function setLevel(value) {
    if (!Number.isFinite(value)) return
    const wasMuted = !level
    level = Math.max(0, Math.min(1, value))
    if (!level) cancelEffects()
    else if (wasMuted) preload()
    if (bus) bus.gain.setTargetAtTime(level, context.currentTime, 0.004)
  }

  function play(name, delay = 0) {
    if (!level || !context || context.state === 'closed') return noop
    const requested = performance.now()
    let source, volume, when
    const remove = () => active.get(name) === cancel && active.delete(name)
    function cancel() {
      if (!remove() || !source) return
      const now = context.currentTime
      if (context.state !== 'running' || when >= now) return source.stop(now)
      volume.gain.setTargetAtTime(0, now, 0.0015)
      source.stop(now + 0.012)
    }
    function start(buffer) {
      const elapsed = (performance.now() - requested) / 1000
      if (!buffer || active.get(name) !== cancel || context.state !== 'running' || elapsed > 0.35) return remove()
      try {
        const lead = name === 'driver' || name === 'iron' ? 0.15 : 0
        const rate = ['wood', 'start', 'confirm', 'birdie', 'reward'].includes(name) ? 1 : 1 + 0.012 * scatter()
        const remaining = Math.max(0, delay - elapsed)
        const now = context.currentTime
        when = now + Math.max(0, remaining - lead / rate)
        const skip = Math.max(0, lead - remaining * rate)
        source = context.createBufferSource()
        source.buffer = buffer
        source.playbackRate.value = rate
        volume = gain(bus, 1)
        if (skip) {
          // A late animation frame may have missed the beginning of the rush.
          volume.gain.setValueAtTime(0, when)
          volume.gain.setTargetAtTime(1, when, Math.min(0.001, remaining / 6 + 0.00005))
        }
        if (name !== 'wood') {
          duck.gain.cancelScheduledValues(now)
          duck.gain.setTargetAtTime(0.36, now, 0.025)
          duck.gain.setTargetAtTime(1, now + remaining + buffer.duration * 0.55, 0.25)
        }
        source.connect(volume)
        source.onended = () => {
          remove()
          volume.disconnect()
        }
        source.start(when, skip)
      } catch {
        remove()
      }
    }
    active.get(name)?.()
    if (active.size >= 2) active.values().next().value()
    active.set(name, cancel)
    if (context.state === 'running' && clips.has(name)) start(clips.get(name))
    else Promise.all([load(name), waking]).then(([buffer]) => start(buffer))
    return cancel
  }

  function impact(leadSeconds = 0, type = 'iron') {
    const name = type === 'driver' ? type : type === 'putt' || type === 'putter' ? 'putt' : 'iron'
    return play(name, Number.isFinite(leadSeconds) ? leadSeconds : 0)
  }
  // Very short detent on the effects bus. It never ducks the music or stops
  // a club sound, even when the player sweeps quickly across the ruler.
  function tick() {
    if (!level || context?.state !== 'running') return
    try {
      const t = context.currentTime
      const note = context.createOscillator()
      const envelope = gain(bus, 0)
      note.frequency.setValueAtTime(1250, t)
      note.frequency.exponentialRampToValueAtTime(680, t + 0.021)
      envelope.gain.linearRampToValueAtTime(0.054, t + 0.0015)
      envelope.gain.exponentialRampToValueAtTime(0.0001, t + 0.029)
      note.connect(envelope)
      note.onended = () => envelope.disconnect()
      note.start(t)
      note.stop(t + 0.03)
    } catch { /* Feedback is optional when the audio session is interrupted. */ }
  }
  function cue(name) {
    if (name === 'birdie-drop') {
      const cup = play('cup')
      const chime = play('birdie', 0.395)
      return () => { cup(); chime() }
    }
    if (name === 'preview') return play('confirm')
    return cues.includes(name) ? play(name) : noop
  }
  return { unlock, stop, setLevel, setMusic, scene, preload, impact, cue, tick }
})()
