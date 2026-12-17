"""Rebuild the short PCM golf cues with Python, NumPy and SciPy.

No sampled material. Times in the instrument functions are milliseconds,
frequencies Hz and resonance durations are amplitude decay constants.
Run python3 tools/sound/foley.py from any directory.
"""
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, fftconvolve, sosfilt

OUT = Path(__file__).resolve().parents[2] / 'assets' / 'sound'
RATE = 44100


def samples(ms):
    return round(ms * RATE / 1000)


def band(x, low, high):
    return sosfilt(butter(2, (low, high), 'bandpass', fs=RATE, output='sos'), x, axis=0)


def envelope(t, rise, decay):
    return -np.expm1(-t / rise) * np.exp(-t / decay)


class Take:
    def __init__(self, length, seed):
        self.rng = np.random.default_rng(seed)
        self.dry = np.zeros((samples(length), 2))

    def mix(self, at, x, pan=0):
        start = samples(at)
        part = self.dry[start:start + len(x)]
        part[:, 0] += (x * (1 - pan))[:len(part)]
        part[:, 1] += (x * (1 + pan))[:len(part)]

    def body(self, at, gain, modes, fall=0.04, pan=0):
        """Damped motion of the ball, club face or cavity as contact releases."""
        t = np.arange(samples(max(ms for _, ms, _ in modes) * 8)) * 1000 / RATE
        phase = (t - fall * 1.7 * np.expm1(-t / 1.7)) * (2 * np.pi / 1000)
        x = sum(amp * np.sin(phase * hz) * np.exp(-t / ms) for hz, ms, amp in modes)
        self.mix(at, x * gain, pan)

    def texture(self, at, volume, low, high, rise, decay, pan=0, grains=None):
        """Moving air or a cloud of impacts with different masses and contact times."""
        n = samples(8 * decay)
        t = np.arange(n) * 1000 / RATE
        x = self.rng.normal(size=n)
        if grains:
            # Spread many tiny contacts through the material. grains is an
            # average interval in ms, independent of pitch and output rate.
            x[self.rng.random(n) > 1000 / (RATE * grains)] = 0
        x = band(x, low, high)
        x *= envelope(t, rise, decay)
        self.mix(at, x * volume / np.max(np.abs(x)), pan)

    def wind(self, volume):
        # The closest pass, and the richest high band, are just before impact.
        # Move the rushing shaft off centre without moving the strike itself.
        t = np.arange(samples(330)) * 1000 / RATE
        pan = 0.37 * np.tanh((t - 145) / 41)
        for low, high, width, gain in ((115, 450, 64, 1), (325, 1320, 43, .82),
                                        (1150, 4600, 21, .43), (4500, 9200, 15, .18)):
            x = band(self.rng.normal(size=len(t)), low, high)
            x *= np.exp(-((t - 135) / width)**2)
            self.mix(0, x * volume * gain / max(abs(x)), pan)

    def finish(self, name, peak, distance):
        """Centred transient and decorrelated reflections from the treeline."""
        direct = np.tanh(band(self.dry, 84, 15200))
        mono = direct.mean(axis=1)
        t = np.arange(len(mono)) * 1000 / RATE
        wet = np.zeros_like(direct)
        for side in range(2):
            # A few return paths arrive first. More distant scatter loses
            # top end and thickens into a diffuse, irregular outdoor tail.
            ir = np.zeros_like(t)
            for delay, level in ((11, .095), (28, -.067), (51, .049), (94, -.031)):
                i = samples(delay + self.rng.uniform(-2, 2))
                if i < len(ir):
                    ir[i] = level
            for delay, span, high, gain in ((15, 37, 8300, .123), (56, 83, 3650, .115)):
                x = band(self.rng.normal(size=len(t)), 145, high)
                x *= envelope(np.maximum(0, t - delay), 12, span)
                ir += x * gain / np.linalg.norm(x)
            wet[:, side] = fftconvolve(mono, band(ir, 115, 7200))[:len(t)]
        stereo = direct + distance * wet
        stereo *= np.minimum(1, t / .18)[:, None]
        stereo *= np.minimum(1, t[::-1] / 30)[:, None]
        magnitude = np.max(abs(stereo))
        if not (np.isfinite(magnitude) and magnitude > 0 and 0 < peak < 1):
            raise ValueError(f'Invalid output for {name}')
        pcm = np.rint(stereo * (peak * 32767 / magnitude)).astype(np.int16)
        if name is None:
            return pcm
        wavfile.write(OUT / f'{name}.wav', RATE, pcm)
        at = np.argmax(np.max(abs(pcm), axis=1)) / RATE
        print(f'{name:8} {len(pcm)/RATE:.3f} s   peak {peak:.2f} at {at*1000:6.2f} ms')


def swing(driver):
    s = Take(695 if driver else 615, 903 if driver else 310)
    s.wind(.144 if driver else .112)
    # Compression, face slap and shaft kick have different release times.
    s.body(150, .78, [(181, 7, .64), (369, 3.8, .5), (718, 2, .82), (1604, 1.9, .51)], .23)
    s.texture(150, 1.10, 1830, 11100 if driver else 7300, .15, 2.1)
    s.texture(150.7, .81, 560, 2350, .35, 6.1)
    if driver:
        # A thin curved face splits higher modes into a bright, short crack.
        s.body(150.3, .59, [(493, 11, .52), (850, 8, -.48), (1823, 6, .29),
                            (2897, 16, .34), (3074, 12, .23), (4500, 4, .33)])
        s.texture(150.1, .82, 2600, 5800, .22, 8.1)
        s.texture(151, .34, 4810, 10300, .4, 14.0)
        s.texture(152, .22, 2900, 3300, 2.6, 22.4)
        # Titanium crown ringing after the ball leaves, around the upper
        # partials. The slower shell resonance stays audible on small speakers.
        s.body(150.45, .28, [(1175, 29, .34), (2433, 23, -.22),
                              (3012, 37, .52), (3141, 24, .31), (4211, 25, .24)], .009)
        s.finish('driver', .65, 1.32)
    else:
        s.body(150.3, .52, [(380, 7, .66), (956, 7, .65), (1330, 6, -.48),
                            (2324, 10, .27), (3127, 6, .23)])
        s.texture(151, .44, 1850, 3950, .42, 6)
        # The descending iron takes the turf after the ball, then throws it.
        s.texture(155, .42, 155, 680, 3.2, 21)
        s.texture(158, .34, 800, 4900, 3.6, 19, .05, .4)
        s.texture(171, .16, 1700, 8150, 12, 60, .23, 2.7)
        s.finish('iron', .56, .97)


def roll(s, at, gain):
    # Irregular bumps get slower as friction bleeds off the spin.
    for low, high, spacing, amount in ((140, 490, 3.2, 1), (580, 1800, 1.7, .49),
                                       (2110, 5600, .75, .14)):
        s.texture(at, amount * gain, low, high, 19, 155, .07, spacing)
    for i in range(12):
        s.texture(at + 14*i + 2.7*i*i, gain * (.45 - .025*i), 190, 680, .42, 4.3, .10)


def putt():
    s = Take(670, 470)
    s.texture(0, .43, 1340, 6220, .18, 1.08)
    s.texture(.23, .42, 480, 2040, .5, 2.55)
    s.body(.24, .69, [(263, 6, .36), (608, 8, .56), (997, 10, .39), (1630, 9, -.23),
                      (2410, 3, .31), (4143, 3, .18)])
    roll(s, 10, .076)
    s.finish('putt', .36, .55)


def cup():
    s = Take(500, 717)
    # Brush over the lip, hit the liner, then bounce between wall and base.
    s.texture(0, .14, 540, 4180, 1, 15)
    s.body(.2, .23, [(389, 11, .5), (1170, 4, .28), (2040, 3, -.24)])
    for at, force, pan in [(19, .19, .1), (73, 1, -.09), (109, .64, .12),
                           (162, .46, -.11), (187, .31, .09), (221, .21, -.04),
                           (241, .11, .035), (254, .064, -.02)]:
        s.texture(at, force * .67, 1060, 8750, .11, 2.4, pan)
        s.texture(at, force * .57, 200, 1230, .84, 9, pan)
        s.body(at, force, [(305, 19, .50), (493, 14, .24), (845, 11, -.16),
                           (1383, 8, .21), (2243, 4, .15)], .11, pan)
    s.texture(120, .061, 360, 1580, 23, 62, .01, 1.2)
    s.finish('cup', .40, .51)


def ground(sand):
    s = Take(462 if sand else 560, 130 if sand else 270)
    s.body(0, .73, [(163, 11, .72), (317, 8, .46), (927, 2, .18)], .31)
    s.texture(0, .63, 134, 510 if sand else 765, 1.4, 14)
    if sand:
        # Short heavy plug with two widening fans of grit.
        for side in [-.38, .38]:
            s.texture(.5, .28, 421, 1560, 2.3, 22, side)
            s.texture(5, .14, 1680, 5700, 10, 34, side, .26)
            s.texture(29, .116, 1740, 8990, 21, 94, side, 1.5)
            s.texture(96, .074, 840, 6080, 34, 87, side, 3.7)
        s.finish('sand', .35, .48)
    else:
        s.texture(2, .31, 580, 4250, 2.5, 15, .04, .22)
        for at, level in [(119, .34), (194, .16), (229, .09)]:
            s.texture(at, level, 145, 1600, .27, 7.6, .10)
            s.texture(at, level * .52, 1550, 5200, 1, 9, .12, .39)
        roll(s, 222, .067)
        s.finish('grass', .33, .75)


def water():
    s = Take(749, 208)
    s.texture(0, .34, 880, 6500, 1.6, 13)
    s.texture(0, .84, 144, 800, 1.2, 17)
    for side in [-.45, .45]:
        s.texture(9, .21, 1100, 7200, 13, 59, side)
        s.texture(12, .28, 170, 1100, 8, 44, side)
    # Collapse of the displaced water followed by smaller trapped bubbles.
    for i in range(176):
        at = 4 if not i else 9 + s.rng.gamma(2.4, 70)
        hz = 224 if not i else np.exp(s.rng.uniform(np.log(520), np.log(5900)))
        t = np.arange(samples(85)) / RATE
        chirp = np.sin(2 * np.pi * hz * (t + 7 * t*t))
        amp = .70 if not i else .15 * s.rng.uniform(.24, 1) * np.exp(-at / 221)
        s.mix(at, amp * envelope(t, .00031, .010 * (490 / hz)**.57) * chirp, s.rng.uniform(-.45, .45))
    s.finish('water', .40, .72)


def wood():
    s = Take(120, 907)
    # A compact non-pitched, leather-damped wooden key.
    s.texture(0, .69, 390, 2370, .24, 2.55)
    s.texture(.3, .23, 1690, 5020, .17, 1.6)
    s.body(.4, .56, [(311, 4.2, .69), (522, 3.6, .53), (965, 2.4, -.26)], .14)
    s.texture(8, .18, 230, 1490, .44, 2.3)
    return s.finish(None, .18, .26)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    swing(True)
    swing(False)
    putt()
    cup()
    ground(False)
    ground(True)
    water()
