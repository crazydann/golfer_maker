"""Render the real Web Audio graph in Chromium. Pass --wav PATH for the stereo audition."""

import base64
import wave
from argparse import ArgumentParser
from math import log10
from pathlib import Path
from shutil import which

from playwright.sync_api import sync_playwright

CLIPS = ("driver", "iron", "putt", "cup", "confirm", "birdie")
TESTS = ("preview", "late", "overlap", "burst", "muted", "cancel", "stop", "blocked", "pending")
RENDER = """
async ([name, rate, exportPcm]) => {
  const output = new OfflineAudioContext(2, rate, rate)
  let wake
  class AudioContext {
    constructor() {
      if (name === 'blocked') throw new Error('Audio is unavailable')
      this.state = name === 'pending' ? 'suspended' : 'running'
      this.destination = output.destination
    }
    get currentTime() { return output.currentTime }
    createBuffer(...args) { return output.createBuffer(...args) }
    createBufferSource() { return output.createBufferSource() }
    createGain() { return output.createGain() }
    resume() {
      return new Promise(resolve => {
        wake = () => { this.state = 'running'; resolve() }
      })
    }
  }

  // Freeze wall time for the simulated frame. Audio time advances in real samples.
  const audio = soundUnderTest({ AudioContext }, { now: () => 0 }, { now: () => 4729 })
  audio.setLevel(['overlap', 'burst'].includes(name) ? 1 : 0.65)
  audio.unlock()
  if (['driver', 'iron'].includes(name)) audio.impact(0.15, name)
  else if (name === 'late') audio.impact(-0.025)
  else if (['overlap', 'burst'].includes(name)) {
    for (let i = 0; i < 8; i++) audio.impact(name === 'burst' ? 0 : 0.2, 'driver')
  } else if (name === 'pending' || name === 'blocked') {
    audio.cue('preview')
    audio.impact(0.15)()
    audio.stop()
    wake?.()
    await Promise.resolve()
  } else if (['cancel', 'stop', 'muted'].includes(name)) {
    const cancel = audio.impact(0.15, 'driver')
    output.suspend(0.111).then(() => {
      if (name === 'cancel') { cancel(); cancel() }
      else if (name === 'stop') audio.stop()
      else { audio.setLevel(0); audio.setLevel(1) }
      return output.resume()
    })
  } else audio.cue(name)

  const mix = await output.startRendering()
  const left = mix.getChannelData(0), right = mix.getChannelData(1)
  const pcm = new Int16Array(exportPcm ? 2 * rate : 0)
  let peak = 0, at = 0, energy = 0, edge = 0, residual = 0, end = 0, treble = 0
  for (let i = 0; i < rate; i++) {
    const value = Math.max(Math.abs(left[i]), Math.abs(right[i]))
    if (!Number.isFinite(value)) throw new Error('Non-finite audio')
    if (value > peak) { peak = value; at = i / rate }
    if (value > 0.0005) end = i / rate
    if (i > 0.13 * rate) residual = Math.max(residual, value)
    if (!i || i === rate - 1) edge = Math.max(edge, value)
    if (i) treble += (left[i] - left[i - 1]) ** 2
    energy += left[i] ** 2
    if (exportPcm) {
      pcm[2 * i] = left[i] * 32767
      pcm[2 * i + 1] = right[i] * 32767
    }
  }
  let bytes = ''
  const data = new Uint8Array(pcm.buffer)
  for (let i = 0; i < data.length; i += 16384)
    bytes += String.fromCharCode(...data.subarray(i, i + 16384))
  return { peak, at, edge, residual, end, rms: Math.sqrt(energy / rate),
    brightness: treble / (energy || 1), pcm: btoa(bytes) }
}
"""


def check(page, rate, export):
    results = {}
    for name in CLIPS + TESTS:
        r = results[name] = page.evaluate(RENDER, [name, rate, export and name in CLIPS])
        assert r["edge"] < 0.0001 and r["peak"] < 0.85, (name, r["edge"], r["peak"])
        if name in ("blocked", "pending"):
            assert r["peak"] == 0
        elif name in ("cancel", "muted", "stop"):
            assert r["peak"] > 0.005 and r["residual"] == 0
        elif name in ("overlap", "burst"):
            assert 0.25 < r["peak"] < 0.85
        else:
            assert 0.06 < r["peak"] < 0.3 and 0.08 < r["end"] < 0.75
            assert 5 < r["peak"] / r["rms"] < 55
            print(f"{rate} Hz {name:8} {20 * log10(r['peak']):6.1f} dBFS peak at "
                  f"{r['at'] * 1000:5.1f} ms, audible tail to {r['end'] * 1000:3.0f} ms")
    assert all(0.149 <= results[name]["at"] < 0.16 for name in ("driver", "iron"))
    assert results["late"]["at"] < 0.01
    assert 0.06 < results["cup"]["at"] < 0.09
    assert results["driver"]["brightness"] > results["iron"]["brightness"]
    assert results["confirm"]["peak"] < results["birdie"]["peak"] < results["iron"]["peak"]
    return b"".join(base64.b64decode(results[name]["pcm"]) for name in CLIPS)


def main():
    options = ArgumentParser(description=__doc__)
    options.add_argument("--wav", type=Path)
    args = options.parse_args()
    script = Path(__file__).with_name("assets").joinpath("audio.js").read_text()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=which("chromium"))
        page = browser.new_page()
        page.add_script_tag(content="window.soundUnderTest = (window, performance, Date) => {\n"
                            + script + "\nreturn CourseAudio }")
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
