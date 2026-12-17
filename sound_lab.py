"""Render the real Web Audio graph in Chromium. Pass --wav PATH for the stereo audition."""

import base64
import wave
from argparse import ArgumentParser
from math import log10
from pathlib import Path
from shutil import which

from playwright.sync_api import sync_playwright

CLIPS = ("driver", "iron", "putt", "cup", "grass", "sand", "water", "wood", "start", "confirm", "birdie", "reward")
MUSIC = ("clubhouse", "practice", "fairway", "match", "green", "podium")
TESTS = ("tick", "silent-tick", "birdie-drop", "preview", "late", "overlap", "burst", "muted", "cancel", "stop", "blocked", "pending")
MIXER = """
window.makeGraph = (output, name) => {
  const sources = [], tracks = []
  let wake
  class AudioContext {
    constructor() {
      if (name === 'blocked') throw new Error('Audio is unavailable')
      this.state = name === 'pending' ? 'suspended' : 'running'
      this.destination = output.destination
    }
    get currentTime() { return output.currentTime }
    get sampleRate() { return output.sampleRate }
    decodeAudioData(...args) { return output.decodeAudioData(...args) }
    createBufferSource() {
      const source = output.createBufferSource()
      const start = source.start.bind(source)
      source.start = (...args) => {
        source.started = args
        return start(...args)
      }
      sources.push(source)
      return source
    }
    createGain() { return output.createGain() }
    createOscillator() { return output.createOscillator() }
    resume() {
      return new Promise(resolve => {
        wake = () => { this.state = 'running'; resolve() }
      })
    }
  }

  // Freeze wall time for the simulated frame. Audio time advances in real samples.
  const fetch = (url, options) => {
    const path = new URL(url, location.href).pathname
    if (path.endsWith('.mp3')) tracks.push(path.split('/').pop())
    return window.fetch(url, options)
  }
  const audio = soundUnderTest({ AudioContext, fetch }, { now: () => 0 }, { now: () => 4729 })
  return { audio, sources, tracks, wake: () => wake?.() }
}
"""

RENDER = """
async ([name, rate, exportPcm]) => {
  const output = new OfflineAudioContext(2, 3 * rate, rate)
  const { audio, wake, tracks, sources } = makeGraph(output, name)
  audio.setMusic(0)
  audio.setLevel(['overlap', 'burst'].includes(name) ? 1 : 0.65)
  audio.unlock()
  if (!['blocked', 'pending'].includes(name)) await audio.preload()
  if (name === 'muted') await audio.scene('clubhouse')
  let pause, cancel
  if (name === 'tick' || name === 'silent-tick') {
    if (name === 'silent-tick') audio.setLevel(0)
    audio.tick()
  } else if (['driver', 'iron'].includes(name)) audio.impact(0.15, name)
  else if (name === 'late') audio.impact(-0.025)
  else if (['overlap', 'burst'].includes(name)) {
    for (let i = 0; i < 8; i++) audio.impact(name === 'burst' ? 0 : 0.2, 'driver')
  } else if (name === 'pending' || name === 'blocked') {
    audio.cue('preview')
    audio.impact(0.15)()
    audio.stop()
    wake()
    if (name === 'pending') await audio.preload()
    await Promise.resolve()
  } else if (['cancel', 'stop', 'muted'].includes(name)) {
    cancel = audio.impact(0.15, 'driver')
    pause = output.suspend(0.111)
  } else audio.cue(name)
  if (name === 'birdie-drop' &&
      (sources.length !== 2 || Math.abs(sources[1].started[0] - sources[0].started[0] - 0.395) > 0.001))
    throw new Error('Birdie should follow the cup')

  const rendered = output.startRendering()
  if (pause) {
    await pause
    if (name === 'cancel') { cancel(); cancel() }
    else if (name === 'stop') audio.stop()
    else { audio.setLevel(0); audio.setLevel(1) }
    await output.resume()
  }
  const mix = await rendered
  if (tracks.length) throw new Error('Music downloaded while muted')
  const left = mix.getChannelData(0), right = mix.getChannelData(1)
  const pcm = new Int16Array(exportPcm ? 2 * mix.length : 0)
  let peak = 0, at = 0, energy = 0, edge = 0, residual = 0, end = 0, treble = 0
  for (let i = 0; i < mix.length; i++) {
    const value = Math.max(Math.abs(left[i]), Math.abs(right[i]))
    if (!Number.isFinite(value)) throw new Error('Non-finite audio')
    if (value > peak) { peak = value; at = i / rate }
    if (value > 0.0005) end = i / rate
    if (i > 0.13 * rate) residual = Math.max(residual, value)
    if (!i || i === mix.length - 1) edge = Math.max(edge, value)
    if (i) treble += (left[i] - left[i - 1]) ** 2
    energy += left[i] ** 2
    if (exportPcm) {
      pcm[2 * i] = left[i] * 32767
      pcm[2 * i + 1] = right[i] * 32767
    }
  }
  let bytes = ''
  // Keep the room tail and a short pause in the optional audition file.
  const data = new Uint8Array(pcm.buffer).subarray(0, 4 * Math.ceil(rate * (end + .24)))
  for (let i = 0; i < data.length; i += 16384)
    bytes += String.fromCharCode(...data.subarray(i, i + 16384))
  return { peak, at, edge, residual, end, rms: Math.sqrt(energy / mix.length),
    brightness: treble / (energy || 1), pcm: btoa(bytes) }
}
"""

RENDER_MUSIC = """
async ([name, rate]) => {
  const output = new OfflineAudioContext(2, 5 * rate, rate)
  const { audio, sources, tracks } = makeGraph(output, name)
  audio.setMusic(0.18)
  audio.unlock()
  await audio.scene(name)
  await audio.scene(name)
  const loops = sources.filter(source => source.loop)
  if (loops.length !== 1 || !tracks.includes(name + '.mp3'))
    throw new Error('Expected one loop for ' + name + ', loaded ' + tracks)

  // Check the actual decoded loop, including MP3 delay/padding at its join.
  const { buffer, loopStart, loopEnd } = loops[0]
  if (buffer.numberOfChannels !== 2) throw new Error('Expected stereo for ' + name)
  const l = buffer.getChannelData(0), r = buffer.getChannelData(1)
  const start = Math.round(loopStart * rate), end = Math.round(loopEnd * rate) || buffer.length
  const seam = Math.max(Math.abs(l[start] - l[end - 1]), Math.abs(r[start] - r[end - 1]))
  let peak = 0, energy = 0, side = 0, gap = 0, run = 0
  for (let i = start; i < end; i++) {
    const value = Math.max(Math.abs(l[i]), Math.abs(r[i]))
    peak = Math.max(peak, value)
    energy += l[i] ** 2 + r[i] ** 2
    side += (l[i] - r[i]) ** 2
    run = value < 0.0001 ? run + 1 : 0
    gap = Math.max(gap, run)
  }

  // Play through the production mixer, then mute while the loop is playing.
  const pause = output.suspend(2.5)
  const rendered = output.startRendering()
  await pause
  audio.setMusic(0)
  await output.resume()
  const mix = await rendered
  let level = 0, residual = 0
  for (let ch = 0; ch < 2; ch++) {
    const samples = mix.getChannelData(ch)
    for (let i = 0; i < samples.length; i++) {
      level = Math.max(level, Math.abs(samples[i]))
      if (i > rate * 4.5) residual = Math.max(residual, Math.abs(samples[i]))
    }
  }
  return { peak, seam, level, residual, seconds: (end - start) / rate,
    gap: gap / rate, rms: Math.sqrt(energy / (2 * (end - start))), width: Math.sqrt(side / energy) }
}
"""


TRANSITION = """
async rate => {
  const output = new OfflineAudioContext(2, 6 * rate, rate)
  const { audio, sources } = makeGraph(output)
  audio.setMusic(0.3)
  audio.setLevel(1)
  audio.unlock()
  await audio.preload()
  await audio.scene('fairway')
  const original = sources.find(s => s.loop).buffer.getChannelData(0)
  const swing = output.suspend(2), change = output.suspend(3.5), stop = output.suspend(5)
  const rendered = output.startRendering()
  await swing
  audio.impact(0.15, 'driver')
  await output.resume()
  await change
  audio.setLevel(0)
  await audio.scene('green')
  const [when, offset] = sources.filter(s => s.loop).at(-1).started
  if (!(Math.abs(when - offset) < 1 / rate)) throw new Error('Scene change lost the beat')
  await output.resume()
  await stop
  audio.stop()
  await output.resume()
  const mix = await rendered
  const left = mix.getChannelData(0), right = mix.getChannelData(1)

  // Compare against the decoded score where the club has finished ringing.
  // The bed should still be softer there, then return to its initial level.
  function volume(from, to) {
    let dry = 0, wet = 0
    for (let i = Math.round(rate * from); i < Math.round(rate * to); i++) {
      dry += original[i] ** 2
      wet += left[i] ** 2
    }
    return Math.sqrt(wet / dry)
  }
  let peak = 0, next = 0, residual = 0
  for (let i = 0; i < mix.length; i++) {
    const value = Math.max(Math.abs(left[i]), Math.abs(right[i]))
    peak = Math.max(peak, value)
    if (i > rate * 4.6 && i < rate * 5) next = Math.max(next, value)
    if (i > rate * 5.2) residual = Math.max(residual, value)
  }
  return { peak, next, residual, before: volume(1.6, 1.9),
    ducked: volume(2.73, 2.82), restored: volume(3.3, 3.45) }
}
"""


INTERRUPTION = """
async () => {
  const output = new OfflineAudioContext(2, 44100, 44100)
  const { audio, sources } = makeGraph(output)
  audio.setLevel(0)
  audio.unlock()
  // A quick switch must discard the late result. A failed request may retry.
  const original = window.fetch
  let release
  const deferred = new Promise(resolve => { release = resolve })
  try {
    window.fetch = async url => {
      if (url.endsWith('clubhouse.mp3')) await deferred
      if (url.endsWith('match.mp3')) throw Error('offline')
      return original(url)
    }
    const late = audio.scene('clubhouse')
    await audio.scene('green')
    const green = sources[0].buffer
    await audio.scene('match')
    release()
    await late
    if (sources.length !== 1 || sources[0].buffer !== green)
      throw Error('Stale scene replaced the green')
  } finally {
    window.fetch = original
  }
  await audio.scene('match')
  if (sources.length !== 2) throw Error('Missing retry')
  const pending = audio.scene('podium')
  // Hide while two tracks are crossfading and a third is loading.
  audio.stop()
  await pending
  const mix = await output.startRendering()
  if (sources.length !== 2 || mix.getChannelData(0).subarray(4410).some(Boolean))
    throw Error('Music resumed after stop')
}
"""


def check(page, rate, export):
    results = {}
    for name in CLIPS + TESTS:
        r = results[name] = page.evaluate(RENDER, [name, rate, export and name in CLIPS])
        assert r["edge"] < 0.0001 and r["peak"] < 0.85, (name, r["edge"], r["peak"])
        if name in ("blocked", "pending", "silent-tick"):
            assert r["peak"] == 0
        elif name == "tick":
            assert 0.02 < r["peak"] < 0.04 and 0.01 < r["end"] < 0.031, r
        elif name in ("cancel", "muted", "stop"):
            assert r["peak"] > 0.005 and r["residual"] == 0
        elif name in ("overlap", "burst"):
            assert 0.25 < r["peak"] < 0.85
        else:
            assert 0.04 < r["peak"] < 0.55 and 0.05 < r["end"] < 2.95, (name, r["peak"], r["end"])
            assert 3 < r["peak"] / r["rms"] < 150, (name, r["rms"])
            print(f"{rate} Hz {name:8} {20 * log10(r['peak']):6.1f} dBFS peak at "
                  f"{r['at'] * 1000:5.1f} ms, audible tail to {r['end'] * 1000:3.0f} ms")
    assert all(0.149 <= results[name]["at"] < 0.16 for name in ("driver", "iron"))
    assert results["late"]["at"] < 0.01
    assert 0.06 < results["cup"]["at"] < 0.09
    assert results["driver"]["brightness"] > results["iron"]["brightness"]
    assert results["confirm"]["peak"] < results["birdie"]["peak"] < results["iron"]["peak"]
    for name in MUSIC:
        r = page.evaluate(RENDER_MUSIC, [name, rate])
        assert abs(r["seconds"] - 96 * 60 / 126) < 0.03 and r["width"] > 0.01, (name, r)
        assert 0.03 < r["rms"] < 0.2 and r["peak"] < 0.98, (name, r)
        assert r["seam"] < 0.02 and r["gap"] < 0.35, (name, r)
        assert 0.01 < r["level"] < 0.2 and r["residual"] < 0.0001, (name, r)
        print(f"{rate} Hz {name:9} {r['seconds']:4.1f} s, {20 * log10(r['rms']):5.1f} dBFS RMS, "
              f"{20 * log10(r['peak']):5.1f} dBFS peak, seam {r['seam']:.5f}")
    mix = page.evaluate(TRANSITION, rate)
    assert 0.45 < mix["peak"] < 0.95 and mix["next"] > 0.01 and mix["residual"] == 0, mix
    assert 0.28 < mix["before"] < 0.32 and 0.1 < mix["ducked"] < 0.27 < mix["restored"], mix
    return b"".join(base64.b64decode(results[name]["pcm"]) for name in CLIPS)


def main():
    options = ArgumentParser(description=__doc__)
    options.add_argument("--wav", type=Path)
    args = options.parse_args()
    assets = Path(__file__).with_name("assets")
    script = (assets / "audio.js").read_text()
    # Match the site's relative URLs while keeping the entire test off the network.
    origin = "https://sound.test/golfer_maker/"
    files = {origin + "assets/sound/" + path.name: path for path in (assets / "sound").iterdir()
             if path.suffix in (".wav", ".mp3")}

    def serve(route):
        url = route.request.url
        if url == origin:
            route.fulfill(content_type="text/html", body="<!doctype html>")
        elif url in files:
            route.fulfill(path=files[url])
        else:
            route.abort()

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=which("chromium"))
        page = browser.new_page(service_workers="block")
        page.route("**/*", serve)
        page.goto(origin)
        page.add_script_tag(content="window.soundUnderTest = (window, performance, Date) => {\n"
                            + script + "\nreturn CourseAudio }")
        page.add_script_tag(content=MIXER)
        page.evaluate(INTERRUPTION)
        check(page, 44100, False)
        samples = check(page, 48000, bool(args.wav))
        browser.close()
    if args.wav:
        with wave.open(str(args.wav), "wb") as output:
            output.setparams((2, 2, 48000, 0, "NONE", ""))
            output.writeframes(samples)
        print(f"{args.wav} — {', '.join(CLIPS)}")


if __name__ == "__main__":
    main()
