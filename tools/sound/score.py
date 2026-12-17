"""Birdie Club. Six synchronized arrangements of the same 24-bar score.
Offline only. Requires NumPy, SciPy, FFmpeg, libfluidsynth and TimGM6mb.
TimGM6mb by Tim Brechbill and David Bolton is used locally for instrument
voices. Only the rendered recordings are distributed with the game.
Run without arguments to build all loops and their listening preview.
"""

import ctypes as c
import ctypes.util
import subprocess
from collections import defaultdict
from pathlib import Path

import numpy as np
from scipy import signal as sg

OUT = Path(__file__).resolve().parents[2] / 'assets' / 'sound'
SR = 44100
BPM = 126
BEAT = 60 / BPM
BARS = 24
FRAMES = round(4 * BARS * BEAT * SR)
# Fold releases over the downbeat instead of cutting off the room at the join.
LENGTH = FRAMES + round(1.5 * SR)
rng = np.random.default_rng(7396)
tau = 2 * np.pi


def clock(length):
    return np.arange(round(SR * length)) / SR


def sm(x):
    return np.sin(np.clip(x, 0, 1) * np.pi / 2) ** 2


def band(y, lo=25, hi=18500, degree=2):
    return sg.sosfilt(sg.butter(degree, [lo, hi], btype='bandpass', fs=SR, output='sos'), y, axis=0)


def rms(y):
    return np.sqrt(np.mean(y * y) + 1e-15)


def scale(y):
    n = len(y) // 882 * 882
    if n == 0:
        return rms(y)
    env = np.mean(y[:n].reshape(n // 882, -1) ** 2, axis=1)
    keep = env[env > np.max(env) * 0.005]
    return np.sqrt(np.percentile(keep, 78) + 1e-12) if len(keep) else 1


def db(v):
    return 10 ** (v / 20)


def midi(note):
    if isinstance(note, str):
        return (
            (int(note[-1]) + 1) * 12
            + dict(C=0, D=2, E=4, F=5, G=7, A=9, B=11)[note[0]]
            + note.count('#')
            - note.count('b')
        )
    return note


def notes(s):
    return [midi(x) for x in s.split()]


def mixin(buf, x, at, vol=1, pan=0):
    i = round(SR * at)
    if i < 0:
        x = x[-i:]
        i = 0
    q = buf[i : i + len(x)]
    if not len(q):
        return
    y = x[: len(q)]
    if y.ndim < 2:
        y = y[:, None]
    q += y * vol * np.sqrt([1 - pan, 1 + pan])


def ambience(x, decay=1.05, early=0.014):
    t = clock(decay * 1.2)
    out = np.zeros_like(x)
    for a in range(2):
        ir = band(rng.normal(size=len(t)), 240, 8000)
        ir *= sm((t - early) / 0.023) * np.exp(-6 * t / decay)
        ir /= np.linalg.norm(ir)
        for t0, w in [(early, 0.43), (0.049, 0.31), (0.096, 0.22), (0.136, 0.15)]:
            ir[int((t0 + a * 0.009) * SR)] += w
        out[:, a] = sg.fftconvolve(ir, x.mean(1))[: len(x)]
    return out


class Player:
    # Local instrumental timbres, independent parts, with post-production per stem.
    def __init__(self):
        lib = c.CDLL(ctypes.util.find_library('fluidsynth'))
        V = c.c_void_p
        I = c.c_int
        S = c.c_char_p
        N = c.c_double

        def bind(name, result, *args):
            f = getattr(lib, name)
            f.restype = result
            f.argtypes = list(args)
            return f

        st = bind('new_fluid_settings', V)()
        for name, x in [('synth.sample-rate', SR), ('synth.gain', 0.65)]:
            bind('fluid_settings_setnum', I, V, S, N)(st, name.encode(), x)
        for name, x in [
            ('synth.reverb.active', 0),
            ('synth.chorus.active', 0),
            ('synth.threadsafe-api', 0),
        ]:
            bind('fluid_settings_setint', I, V, S, I)(st, name.encode(), x)
        sy = bind('new_fluid_synth', V, V)(st)
        sf = bind('fluid_synth_sfload', I, V, S, I)(sy, b'/usr/share/sounds/sf2/TimGM6mb.sf2', 1)
        if sf < 0:
            raise RuntimeError("Install the timgm6mb-soundfont package")
        self.close_synth = bind('delete_fluid_synth', None, V)
        self.close_settings = bind('delete_fluid_settings', None, V)
        self.settings = st
        self.sy = sy
        self.sf = sf
        self.select = bind('fluid_synth_program_select', I, V, I, I, I, I)
        self.on = bind('fluid_synth_noteon', I, V, I, I, I)
        self.off = bind('fluid_synth_noteoff', I, V, I, I)
        self.render = bind('fluid_synth_write_float', I, V, I, V, I, I, V, I, I)
        self.clear = bind('fluid_synth_all_sounds_off', I, V, I)

    def close(self):
        self.close_synth(self.sy)
        self.close_settings(self.settings)

    def produce(self, events, length, program):
        sy = self.sy
        self.clear(sy, -1)
        ch = 9 if program < 0 else 0
        self.select(sy, ch, self.sf, 128 if program < 0 else 0, max(0, program))
        commands = []
        for t, n, d, v in events:
            on = max(0, int((0.1 + t) * SR))
            commands.append((on, 1, n, v))
            commands.append((on + int(d * SR), 0, n, v))
        buf = np.zeros((length + int(SR * 0.1), 2), dtype=np.float32)
        now = 0
        for at, gate, n, v in sorted(commands) + [(len(buf), -1, 0, 0)]:
            if at > len(buf):
                at = len(buf)
            if at > now:
                self.render(sy, at - now, buf.ctypes.data, 2 * now, 2, buf.ctypes.data, 2 * now + 1, 2)
                now = at
            if gate == 1:
                self.on(sy, ch, n, v)
            elif gate == 0:
                self.off(sy, ch, n)
        return buf[int(0.1 * SR) :].astype(float)


def noise(t, lo, hi):
    x = band(rng.normal(size=len(t)), lo, hi)
    return x / rms(x)


def drum(kind):
    t = clock(1)
    if kind == 'thump':
        a = np.sin(tau * (53 * t + 2.01 * (1 - np.exp(-t / 0.014)) + 0.32 * (1 - np.exp(-t / 0.002))))
        return np.tanh(1.6 * a) * np.exp(-t / 0.094) + 0.32 * noise(t, 1700, 8100) * np.exp(-t / 0.004)
    if kind == 'snap':
        a = noise(t, 750, 10700)
        env = sum(np.exp(-np.maximum(0, t - e) / 0.008) * (t > e) for e in [0, 0.009, 0.015, 0.025])
        return a * (env * 0.44 + 0.36 * np.exp(-t / 0.082)) + 0.54 * np.sin(
            tau * (196 * t + 0.6 * (1 - np.exp(-t / 0.012)))
        ) * np.exp(-t / 0.063)
    if kind == 'tick':
        return noise(t, 6300, 17200) * np.exp(-t / 0.025)
    if kind == 'shaker':
        return noise(t, 4400, 13900) * sm(t / 0.022) * np.exp(-t / 0.043)
    if kind == 'wash':
        return noise(t, 1900, 13500) * sm(t / 0.004) * np.exp(-t / 0.29)


events = defaultdict(list)
hits = {k: drum(k) for k in ('thump', 'snap', 'shaker', 'tick', 'wash')}
beat_track = np.zeros((LENGTH, 2))
nsteps = []


def put(k, beat, n, d, v=100, shift=0):
    if isinstance(n, str) and ' ' in n:
        n = notes(n)
    for p in n if isinstance(n, (tuple, list)) else [n]:
        events[k].append(
            (
                beat * BEAT + shift + rng.normal(0, 0.0025),
                int(midi(p)),
                d * BEAT,
                int(np.clip(v + rng.normal(0, 2), 2, 127)),
            )
        )


def hit(beat, num, vel=95):
    put('kit', beat, num, 0.28, vel)


def extra(k, beat, v=1, p=0, offset=0):
    mixin(beat_track, hits[k], beat * BEAT + offset, v, p)


def kick(beat, vel=1):
    extra('thump', beat, vel)
    hit(beat, 36, round(102 * vel))
    nsteps.append(beat)


def snare(beat, vel=1):
    extra('snap', beat, 0.8 * vel, 0, 0.004)
    hit(beat, 40, round(118 * vel))


def rhythm():
    for measure in range(BARS):
        i = measure % 12
        bar = measure * 4
        light = i in (6, 7)
        if i in (0, 2, 4, 8, 10, 11):
            hit(bar, 49 if i % 4 == 0 else 57, 92 if i % 4 == 0 else 78)
            extra('wash', bar, 0.048)
        if i == 11:
            for j in (0, 0.75, 1.5):
                kick(bar + j, 0.9)
                hit(bar + j, 45 if not j else 47)
            snare(bar + 1.5)
            # A short fill picks up the answering chorus or the next loop.
            for j, n in enumerate([50, 48, 45, 43]):
                hit(bar + 3 + j * 0.25, n, 57 + 10 * j)
            continue
        if light:
            kicks = [0, 2.5] if i == 6 else [0]
        else:
            kicks = [[0, 0.75, 2, 2.75], [0, 1.5, 2.5, 3.75]][i % 2]
        for a in kicks:
            kick(bar + a, 0.64 if light else 0.85 if a % 1 else 1)
        if not light:
            for j in (1, 3):
                snare(bar + j, 1 if j == 3 else 0.94)
        else:
            hit(bar + 2, 37, 70)
        for j in range(8):
            a = j / 2
            off = 0.014 if j % 2 else 0
            if light and j % 2 == 0:
                continue
            hat = 46 if (j in (3, 7) and not light) else 42
            hit(
                bar + a,
                hat,
                (70 if hat != 46 else 61) + (6 if j % 2 else 0) + (-18 if light else 0),
            )
            extra('tick', bar + a, 0.088 if j % 2 else 0.058, 0.23, off)
            if not light:
                extra('shaker', bar + a + 0.25, 0.04, -0.31, 0.012)
        if i in (1, 3, 5, 7, 9):
            if i in (7, 9):
                for j, n in enumerate([50, 48, 45, 43]):
                    hit(bar + 3 + j * 0.25, n, 67 + 9 * j)
            else:
                hit(bar + 2.75, 38, 48)
                hit(bar + 3.5, 38, 78)
                hit(bar + 3.75, 38, 61)


def seq(k, s, beat, vel, trans=0, offset=0):
    for event in s.split():
        a, n, d = event.split('/')
        put(k, beat + float(a), midi(n) + trans, float(d), vel + (4 if float(d) > 0.5 else 0), offset)


def write_parts():
    rhythm()
    changes = [
        ('Bb1', 'D4 F4 A4 C5'),
        ('C2', 'E4 G4 Bb4 D5'),
        ('A1', 'C4 E4 G4 B4'),
        ('D2', 'C4 F#4 A4 E5'),
        ('G1', 'Bb3 D4 F4 A4'),
        ('C2', 'Bb3 E4 G4 D5'),
        ('F1', 'A3 D4 G4 C5'),
        ('F1', 'A3 Eb4 G4 C5'),
        ('Bb1', 'D4 F4 A4 C5'),
        ('C2', 'E4 G4 Bb4 D5'),
        ('F1', 'A3 C4 D4 G4'),
        ('F1', 'A3 D4 G4 C5'),
    ]
    # Melody notation within each bar is beat / note / duration in beats.
    hooks = [
        '0/F4/.39 .75/Bb4/.2 1/D5/.34 1.5/C5/.84 2.75/A4/.2 3/F4/.35 3.5/G4/.36',
        '0/G4/.65 .75/E4/.19 1/F4/.23 1.5/G4/.42 2.5/C5/.32 3/Bb4/.38 3.5/G4/.23',
        '0/E4/.42 .75/A4/.19 1/C5/.31 1.5/B4/.77 2.75/A4/.19 3/G4/.26 3.5/E4/.25',
        '0/F#4/.83 1/A4/.37 1.5/C5/.45 2.25/D5/.17 2.5/E5/.18 2.75/C5/.21 3/A4/.53',
        '0/G4/.4 .75/Bb4/.2 1/D5/.32 1.5/F5/.85 2.75/E5/.2 3/D5/.31 3.5/Bb4/.22',
        '0/G4/.45 .75/Bb4/.24 1/C5/.29 1.5/E5/.42 2.5/D5/.26 3/C5/.54',
        '0/A4/.74 1/C5/.44 1.5/G4/.53 2.5/F4/1',
        '.5/A4/.39 1/C5/.3 1.5/Eb5/.48 2.5/C5/.25 3/A4/.38 3.5/F4/.42',
        '0/F4/.39 .75/Bb4/.2 1/D5/.32 1.5/C5/.84 2.75/A4/.2 3/F4/.35 3.5/G4/.37',
        '0/E4/.44 .5/G4/.4 1/Bb4/.34 1.5/C5/.35 2/D5/.19 2.25/E5/.21 2.5/F5/.39 3/G5/.45',
        '0/A5/.65 .75/G5/.21 1/F5/.4 1.5/C5/.41 2/A4/.28 2.75/C5/.19 3/D5/.34 3.5/E5/.31',
        '0/F5/.37 .75/C5/.36 1.5/F5/1.68',
    ]
    # A second chorus answers the horns with electric piano and mallets.
    hooks += [
        '0/D5/.54 1/Bb4/.25 1.5/F4/.33 2.5/G4/.36 3/A4/.52',
        '.5/G4/.41 1/E4/.26 1.5/D4/.38 2/E4/.25 2.75/G4/.51 3.5/Bb4/.29',
        '0/C5/.66 1/E5/.26 1.5/B4/.63 2.75/G4/.29 3/A4/.63',
        '0/A4/.37 .75/C5/.24 1.5/D5/.37 2.5/E5/.29 3/F#5/.38 3.5/A4/.24',
        '0/Bb4/.55 .75/D5/.22 1/F5/.67 2.5/D5/.39 3/A4/.65',
        '.5/G4/.35 1/Bb4/.31 1.5/D5/.37 2.5/C5/.66 3.5/Bb4/.32',
        '0/A4/1.31 1.5/G4/.68 2.5/D4/.22 3/F4/.66',
        '.5/G4/.4 1/A4/.24 1.5/C5/.46 2.5/Eb5/.35 3/F5/.49 3.5/A4/.26',
        hooks[0],
        hooks[9],
        hooks[10],
        '0/F5/.42 .75/C5/.34 1.5/F5/.81 3/Eb5/.29 3.5/C5/.38',
    ]
    for measure, (r, voicing) in enumerate(changes * 2):
        i = measure % 12
        a = 4 * measure
        root = midi(r)
        h = notes(voicing)
        if i not in (6, 7) and not 12 <= measure < 20:
            seq('brass', hooks[measure], a, 104)
            seq('sax', hooks[measure], a, 101, -12, 0.013)
        else:
            seq('keyslead', hooks[measure], a, 100)
        if i in (1, 3, 4, 5, 8, 9, 10, 11) and not 12 <= measure < 20:
            seq('lead', hooks[measure], a, 88, 0, 0.007)
        if i == 11:
            rh = [(0, 0, 0.36), (0.75, 7, 0.4), (1.5, 0, 1.9)]
        elif i in [6, 7]:
            rh = [(0, 0, 1.47), (1.5, 7, 0.67), (2.5, 12, 0.33), (3, 7, 0.67)]
        elif i % 2:
            rh = [
                (0, 0, 0.67),
                (0.75, 0, 0.22),
                (1, 12, 0.24),
                (1.5, 7, 0.61),
                (2.5, 12, 0.41),
                (3, 7, 0.39),
                (3.5, midi(changes[i + 1][0]) - root + 1, 0.39),
            ]
        else:
            rh = [
                (0, 0, 0.64),
                (0.75, 12, 0.26),
                (1.5, 7, 0.33),
                (2, 0, 0.48),
                (2.75, 12, 0.26),
                (3, 10 if i == 4 else 9, 0.22),
                (3.5, 7, 0.29),
            ]
        for j, k, d in rh:
            put('bass', a + j, root + k, d, 100 if j % 1 == 0 else 90)
        for j in ([0, 0.75, 1.5] if i == 11 else ([0, 2.5] if i in (6, 7) else [0, 1.5, 2.25, 3.5])):
            put('keys', a + j, h, 2 if i == 11 and j > 1 else 0.52 if j % 1 == 0 else 0.26, 91)
        if i in (6, 7):
            continue
        for j in ([0, 0.75, 1.5] if i == 11 else [0.5, 1.25, 1.75, 2.5, 3, 3.25]):
            put(
                'guitar',
                a + j,
                h[1:],
                0.116 if j % 1 != 0.5 else 0.19,
                88 if j % 1 == 0.5 else 66,
                0.01,
            )
            if j in (0.5, 2.5):
                put('gtr2', a + j, [x - 12 for x in h], 0.16, 77)
        for j in (0, 1.5, 3):
            if i in (4, 5, 8, 9, 10) and j in (0, 3) or i == 11 and j != 3:
                put(
                    'brasslo', a + j, [x - 12 for x in h[:3]], 0.34 if i != 11 or j != 1.5 else 1.37, 95
                )
    for measure in range(BARS):
        a = measure * 4
        i = measure % 12
        root, voicing = changes[i]
        h = notes(voicing)
        for j in (0, 1.5, 2.5):
            put(
                'softbass',
                a + j,
                midi(root) + (7 if j == 1.5 else 12 if j else 0),
                1.18 if j == 0 else 0.64,
                82,
            )
        put('brush', a, 36, 0.31, 68)
        put('brush', a + 2, 37, 0.2, 61)
        for j in (0.5, 1.5, 2.5, 3.5):
            put('brush', a + j, 42, 0.21, 55)
        for j in range(8):
            put(
                'strings',
                a + j / 2,
                h[[0, 2, 1, 3, 0, 2, 3, 2][j]] - 12,
                0.32,
                88 if j % 2 == 0 else 76,
            )
        for j in (0, 1.5, 3):
            put('swell', a + j, [h[0], h[2]], 0.76 if j == 0 else 0.45, 85)
        seq('full', hooks[measure], a, 95)
        # Wider gaps between phrases leave space for the swing and the putt.
        if i % 2 == 0:
            seq('answer', hooks[measure], a, 86)
        for j in (0, 2.5):
            put('bed', a + j, h, 2.2 if j == 0 else 1.24, 70)
        for j in (0, 0.75, 1.5, 2.5, 3.25):
            put('clav', a + j, h[:2], 0.13, 90 if not j else 74, 0.008)


def render_stems(player):
    def part(k, program, v, pan=0, low=90, high=14900, dist=0):
        x = player.produce(events[k], LENGTH, program) if program is not None else beat_track
        if dist:
            x = np.tanh(x / scale(x) * dist)
        x = band(x, low, high)
        return x * (db(v) / scale(x)) * np.sqrt([1 - pan, 1 + pan])

    drums = part('kit', -1, -18.4, low=43) + part('beat', None, -17.6, low=41)
    horns = (
        part('brass', 56, -20.4, -0.13, 290)
        + part('sax', 66, -23, 0.16, 158)
        + part('lead', 57, -28, 0.27, 228)
    )
    stabs = part('brasslo', 61, -27, 0.12, 151)
    vibes = part('keyslead', 11, -20, 0.02, 195)
    keys = part('keys', 4, -24, -0.39, 153)
    guitar = part('guitar', 28, -28, 0.44, 295) + part('gtr2', 27, -27.3, 0.14, 238)
    bass = part('bass', 36, -16.8, 0, 40, 7040, 0.47)
    rim = part('brush', -1, -20.4, low=45)
    soft = part('softbass', 33, -19, 0, 44, 4200)
    warm = part('bed', 4, -24, -0.18, 148)
    mallets = part('answer', 11, -22, 0.15, 240, 9800)
    nylon = part('full', 24, -20, 0.07, 154)
    clav = part('clav', 7, -24, 0.28, 265)
    organ = part('full', 17, -22, -0.12, 220, 10200)
    strings = part('strings', 45, -22, 0.19, 128)
    section = part('swell', 48, -24, 0.22, 224)
    bells = part('full', 9, -27, -0.25, 550)
    # Lead, rhythm section, bass, accompaniment, room send, mastering level.
    return {
        'clubhouse': (horns + stabs + vibes, drums, bass, keys + guitar, 0.18, 0.137),
        'practice': (
            organ + 0.68 * nylon + 0.51 * stabs,
            0.96 * drums,
            bass,
            clav + 0.88 * guitar + 0.62 * keys,
            0.13,
            0.13,
        ),
        'fairway': (
            nylon + 0.48 * mallets,
            rim + 0.37 * drums,
            soft,
            warm + 0.92 * guitar + 0.26 * clav,
            0.19,
            0.11,
        ),
        'match': (
            0.7 * horns + stabs + 0.82 * vibes,
            drums + 0.32 * rim,
            bass,
            strings + 0.64 * keys + 0.7 * section,
            0.12,
            0.133,
        ),
        'green': (mallets + 0.24 * nylon, 0.62 * rim, 0.8 * soft, warm + 0.21 * keys, 0.25, 0.081),
        'podium': (
            horns + 1.32 * stabs + 0.93 * vibes + bells,
            drums,
            bass,
            section + 0.9 * keys + 0.55 * guitar,
            0.2,
            0.137,
        ),
    }


def export(name, mel, drums, bass, pads, depth, level):
    space = ambience(mel + 0.68 * pads, 0.97) * depth
    grooves = np.ones(LENGTH)
    envelope = 0.17 * np.exp(-clock(0.4) / 0.048)
    for beat in nsteps:
        start = round(beat * BEAT * SR)
        grooves[start : start + len(envelope)] -= envelope
    score = band(drums + (bass + mel + pads + space) * grooves[:, None], 34, 17800)
    score[: LENGTH - FRAMES] += score[FRAMES:]
    score = score[:FRAMES]
    score = np.tanh(score / scale(score) * 0.263)
    score *= min(level / rms(score), 0.83 / np.max(abs(score)))
    edge = sm(np.linspace(0, 1, round(SR * 0.002)))[:, None]
    score[: len(edge)] *= edge
    score[-len(edge) :] *= edge[::-1]
    subprocess.run(
        [
            'ffmpeg',
            '-v',
            'error',
            '-y',
            '-f',
            's16le',
            '-ar',
            str(SR),
            '-ac',
            '2',
            '-i',
            'pipe:0',
            '-map_metadata',
            '-1',
            '-c:a',
            'libmp3lame',
            '-b:a',
            '128k',
            '-write_xing',
            '1',
            str(OUT / (name + '.mp3')),
        ],
        input=np.rint(score * 32767).astype('<i2').tobytes(),
        check=True,
    )
    print(name, FRAMES / SR, rms(score), np.max(abs(score)), flush=True)


def preview(names):
    """Concatenate seven seconds per score for the README, outside the app cache."""
    args = ['ffmpeg', '-y', '-v', 'error']
    filters = []
    for i, name in enumerate(names):
        args.extend(['-i', str(OUT / f'{name}.mp3')])
        filters.append(
            f'[{i}]atrim=end=7,asetpts=PTS-STARTPTS,'
            f'afade=t=in:d=0.12,afade=t=out:st=6.4:d=0.6[s{i}]'
        )
    inputs = ''.join(f'[s{i}]' for i in range(len(names)))
    filters.append(f'{inputs}concat=n={len(names)}:v=0:a=1')
    destination = OUT.parents[1] / 'preview' / 'score.mp3'
    destination.parent.mkdir(exist_ok=True)
    subprocess.run(
        args
        + [
            '-filter_complex',
            ';'.join(filters),
            '-codec:a',
            'libmp3lame',
            '-b:a',
            '144k',
            str(destination),
        ],
        check=True,
    )


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    write_parts()
    player = Player()
    try:
        scores = render_stems(player)
    finally:
        player.close()
    for name, mix in scores.items():
        export(name, *mix)
    preview(scores)
