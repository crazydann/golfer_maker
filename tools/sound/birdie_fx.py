"""Render the five Birdie Club cues. No recordings or external instruments.

Run python3 tools/sound/birdie_fx.py with NumPy and SciPy installed.
Timing is in seconds. The room and key contact share the audition's noise
sequence so a rebuild also reproduces the small details of each transient.
"""
import numpy as np
from scipy.io import wavfile
from scipy.signal import fftconvolve

from foley import OUT, RATE, band, wood

BEAT = 60 / 126
TAU = 2 * np.pi
MIDI = {'A4': 69, 'E5': 76, 'F5': 77, 'G5': 79, 'A5': 81, 'C6': 84, 'E6': 88, 'F6': 89}


def clock(seconds):
    return np.arange(round(RATE * seconds)) / RATE


def ease(x):
    return np.sin(np.clip(x, 0, 1) * np.pi / 2) ** 2


def noise(rng, t, low, high):
    x = band(rng.normal(size=len(t)), low, high)
    return x / np.sqrt(np.mean(x * x) + 1e-15)


def keys(rng, notes, spacing, decay, tail):
    """Sprung hardwood key with a brief metallic attack and a stereo room."""
    notes = notes.split()
    sound = np.zeros((int((spacing * len(notes) + tail * 5 + .3) * RATE), 2))
    for i, note in enumerate(notes):
        last = i == len(notes) - 1
        fade = tail if last else decay
        t = clock(fade * 5)
        phase = TAU * 440 * 2 ** ((MIDI[note] - 69) / 12) * t
        x = np.sin(phase + .65 * np.exp(-t / .03) * np.sin(phase * 2))
        x += .28 * np.sin(phase * 1.997) + .29 * np.sin(phase * 4.05) * np.exp(-t / .029)
        x += .21 * noise(rng, t, 3200, 10600) * np.exp(-t / .009)
        x += .27 * np.sin(phase * .5) * np.exp(-t / .12)
        x *= ease(t / .003) * np.exp(-t / fade) * ease((t[-1] - t) / .027)
        pan = .16 * (i % 3 - 1)
        at = round(RATE * i * spacing)
        sound[at:at + len(t)] += x[:, None] * (1 if last else .75) * np.sqrt([1 - pan, 1 + pan])

    mono = sound.mean(axis=1)
    t = clock(.64 * 1.2)
    for side in range(2):
        ir = band(rng.normal(size=len(t)), 240, 8000)
        ir *= ease((t - .014) / .023) * np.exp(-6 * t / .64)
        ir /= np.linalg.norm(ir)
        for delay, level in ((.014, .43), (.049, .31), (.096, .22), (.136, .15)):
            ir[int((delay + side * .009) * RATE)] += level
        sound[:, side] += .21 * fftconvolve(ir, mono)[:len(sound)]
    return sound


def rise(rng, seconds, low, high):
    t = clock(seconds)
    phase = TAU * (low * t + (high - low) * t * t / (2 * t[-1]))
    tone = np.sin(phase) + .33 * np.sin(2 * phase)
    x = .64 * noise(rng, t, 700, 6300) + .17 * tone + .8 * noise(rng, t, 100, 600)
    return (x * np.sin(np.pi * t / seconds)**2)[:, None]


def write(name, peak, duration, *layers):
    t = clock(duration)
    sound = np.zeros((len(t), 2))
    for at, level, layer in layers:
        start = round(at * RATE)
        part = sound[start:start + len(layer)]
        part += layer[:len(part)] * (level / np.max(np.abs(layer)))
    # Use the preview's soft saturation, then leave headroom for live mixing.
    sound = np.tanh(sound * 1.30) * ease((t[-1] - t) / .035)[:, None]
    pcm = np.rint(sound * (peak * 32767 / np.max(np.abs(sound)))).astype(np.int16)
    wavfile.write(OUT / f'{name}.wav', RATE, pcm)


def render():
    OUT.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(7396)
    rng.normal(size=5 * RATE)  # Five one-second kit textures preceded the audition.
    write('wood', .22, .45, (0, .20, wood() / 32768),
          (0, .37, keys(rng, 'G5 C6', .046, .026, .032)))
    write('start', .32, 1.15, (0, .23, rise(rng, .211, 480, 1310)),
          (.14, .49, keys(rng, 'A4 E5 A5', .067, .065, .148)))
    # Skip the two noise bands of the preview's fly-by. Keep the actual club
    # impact and cup independent of music, with the game controlling timing.
    rng.normal(size=2 * round(.398 * RATE))
    write('birdie', .35, .91, (0, .29, keys(rng, 'A5 C6', .09, .061, .124)))
    write('confirm', .28, .99, (0, .48, keys(rng, 'G5 C6 E6', .076, .078, .126)))
    triplet = BEAT / 3
    write('reward', .44, 2.86, (0, .235, rise(rng, .37, 445, 1520)),
          (.352, .53, keys(rng, 'F5 A5 C6 A5 C6 F6', triplet, .102, .305)),
          *((.352 + 5 * triplet, .24, keys(rng, note, .1, .042, .26)) for note in ('F5', 'A5', 'C6')))


if __name__ == '__main__':
    render()
