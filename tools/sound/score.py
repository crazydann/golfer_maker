"""Golfer Maker original score. Offline renderer: Python, NumPy, SciPy and ffmpeg.
Run this file with no arguments to rebuild all six loops and three stingers.
There are no sample, MIDI or soundfont inputs.
"""
from functools import lru_cache
from pathlib import Path
import subprocess
import sys
import wave

import numpy as np
from scipy import signal

OUT = Path(__file__).resolve().parents[2] / 'assets' / 'sound'
SR = 32000
TAU = 2 * np.pi
PC = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
rng = np.random.default_rng(1)


def pitch(note):
    return (int(note[-1]) + 1) * 12 + PC[note[0]] + note.count('#') - note.count('b')


def time(length):
    return np.arange(round(length * SR)) / SR


def band(x, lo, hi):
    return signal.sosfilt(signal.butter(2, [lo, hi], fs=SR, btype='bandpass', output='sos'), x)


def noise(t, lo, hi):
    out = band(rng.standard_normal(len(t)), lo, hi)
    return out / max(.001, out.std())


def ease(x):
    return .5 - .5 * np.cos(np.pi * np.clip(x, 0, 1))


@lru_cache(maxsize=180)
def voice(kind, midi, variant):
    """Render whole notes with different attacks. The performance damps the tail."""
    f = 440 * 2 ** ((midi - 69 + .008 * variant) / 12)
    t = time(6 if kind in ('string', 'bell') else 3.8)
    phase = TAU * f * t
    if kind == 'string':
        # Slow, unsynchronised bows, with changing overtone strength.
        out = np.zeros(len(t))
        for cents in (-8, -2, 4, 9):
            p = rng.random() * TAU
            a = phase * 2 ** (cents / 1200) + p + .18 * np.sin(TAU * rng.uniform(4,5) * t + p)
            a += .31 * np.sin(TAU * .8 * t + p)
            tone = np.sin(a) + .29 * np.sin(2*a) + .18 * np.sin(3*a) + .07 * np.sin(4*a)
            out += tone * (.43 + .06*np.sin(3*t + p))
        return out * ease(t/.58) * np.exp(-t/6)
    if kind == 'keys':
        # The tine starts bright and relaxes into a mellow, slowly beating dyad.
        body = .94 * np.sin(phase + (.4+.046*variant)*np.exp(-t/.18)*np.sin(2*phase))
        body += .20 * np.sin(phase * 1.0018) + .13 * np.sin(2*phase) * np.exp(-t/.55)
        body += .048 * noise(t, 380, 1900)*np.exp(-t/.024)
        return np.tanh(body) * ease(t/.007) * np.exp(-t/1.36)
    if kind == 'bell':
        out = np.sin(phase) + .34*np.sin(phase*2.003)*np.exp(-t/.88)
        out += .09*np.sin(phase*3.99)*np.exp(-t/.19)
        return out * ease(t/.013) * np.exp(-t/1.38)
    # Stretched partials, split courses, soundboard knock and finger contact.
    weights, decay, contact, stretch = {
        'felt': ([1,.54,.24,.20,.065,.09,.045,.024], 1.43, .065, .00014),
        'nylon': ([1,.52,.25,.055,.14,.092,.034,.032,.026], .84, .11, .000037),
        'bass': ([1,.79,.44,.19,.13,.08,.035,.051,.03], .89, .079, .00010),
        'mute': ([1,.54,.37,.09,.16,.046], .145, .091, .00006),
    }[kind]
    decay *= np.clip((330 / f)**.34, .6, 1.22)
    out = np.zeros(len(t))
    for i, strength in enumerate(weights, 1):
        p = phase * i * np.sqrt(1 + stretch * (i*i-1))
        p += .048*i*(1-np.exp(-t/.028))
        partial = np.sin(p)
        if kind == 'felt':
            partial = .59*partial + .41*np.sin(p*1.0016+.22)
        out += strength * partial * np.exp(-t * i**.81 / decay)
    out += noise(t, 230, 2600) * contact * np.exp(-t/.018)
    out += np.sin(TAU*(112 if kind == 'bass' else 203)*t) * .21 * np.exp(-t/.032)
    return .82 * out * ease(t/(.006 if kind == 'felt' else .0025))


@lru_cache(maxsize=32)
def kit(kind, variant):
    t = time(.62)
    if kind == 'kick':
        s = np.sin(TAU*(63*t + 1.62*(1-np.exp(-t/.021)))) * np.exp(-t/.087)
        s += noise(t, 150, 1300)*.19*np.exp(-t/.012)
    elif kind == 'rim':
        s = sum(np.sin(TAU*f*t)*np.exp(-t/d)*a for f,d,a in
                [(375,.016,.75),(827,.021,.21),(1170,.013,.31),(2089,.007,.2)])
        s += noise(t, 430, 4100)*.4*np.exp(-t/.024)
    elif kind == 'brush':
        s = noise(t, 780, 4900)*np.exp(-((t-.138)/.092)**2)*ease(t/.075)
    else:
        s = noise(t, 5600, 12500)*np.exp(-t/(.043 if variant else .026))*ease(t/.007)
    return s * ease(t/.002)


class Mix:
    def __init__(self, bpm, bars, swing=0):
        self.beat = 60/bpm
        self.bus = np.zeros((2, round(SR*bars*4*self.beat)))
        self.swing = swing
        self.bars = bars

    def add(self, seconds, mono, gain, pan):
        # Fold the previous performance's note and reverb tails over the downbeat.
        stereo = mono[None,:] * gain * np.sqrt(np.array([[1-pan],[1+pan]]))
        left = round(seconds*SR) % self.bus.shape[1]
        pivot = min(len(mono), self.bus.shape[1] - left)
        self.bus[:,left:left+pivot] += stereo[:,:pivot]
        if self.bars >= 1:
            self.bus[:,:len(mono)-pivot] += stereo[:,pivot:]

    def play(self, kind, b, note, length, gain, pan=0, late=0):
        midi = pitch(note) if isinstance(note,str) else note
        clip = voice(kind, midi, int(rng.integers(2)))
        fade = {'string':.85,'keys':.28,'bell':.52,'felt':.34,'nylon':.2}.get(kind,.085)
        hold = length*self.beat
        sound = clip[:round(SR*(hold+fade))].copy()
        n = min(len(sound),round(SR*fade))
        sound[-n:] *= ease(np.linspace(1,0,n))
        offset = self.swing if b%1 == .5 else 0
        at = (b+offset)*self.beat + late + rng.normal(0,.006)
        self.add(at,sound,gain*rng.uniform(.92,1.06),pan)

    def chord(self, kind, b, notes, length, gain, pan, spread=.03):
        for i,midi in enumerate(notes):
            self.play(kind,b,midi,length,gain/(1+.08*i),pan+.09*i,spread*i)

    def hit(self, b, drum, gain, pan=0):
        offset = self.swing if b%1 == .5 else 0
        self.add((b+offset)*self.beat+rng.normal(0,.007),kit(drum,int(rng.integers(4))),gain,pan)

    def room(self, decay, wet):
        # Decorrelated, frequency-dependent late field plus a few early returns.
        t = time(decay * 1.3)
        for ch in range(2):
            ir = band(rng.standard_normal(len(t)),190,5800)
            ir *= np.exp(-6*t/decay)*ease((t-.024)/.041)
            ir /= np.linalg.norm(ir)
            for dt,level in ((.019,.44),(.052,-.23),(.084,.21)):
                ir[int(SR*(dt+.007*ch))] += level
            echo = signal.fftconvolve(self.bus[ch],ir)
            self.bus[ch] += wet * echo[:self.bus.shape[1]]
            if self.bars >= 1:
                self.bus[ch,:len(ir)-1] += wet * echo[self.bus.shape[1]:]

    def write(self, name, target=.124, peak=.72, loop=True):
        x = self.bus
        x -= x.mean(axis=1,keepdims=True)
        x *= target / np.sqrt(np.mean(x*x))
        x = np.tanh(x*.88) / .88
        x *= min(1,peak/np.max(abs(x))) if loop else peak/np.max(abs(x))
        n = round(SR*.0015)
        x[:,:n] *= ease(np.linspace(0,1,n))
        x[:,-n:] *= ease(np.linspace(1,0,n))
        raw=(x.T*32767).round().astype('<i2').tobytes()
        if loop:
            output = OUT/(name+'.mp3')
            subprocess.run(['ffmpeg','-v','error','-y','-f','s16le','-ar',str(SR),'-ac','2',
                            '-i','pipe:0','-c:a','libmp3lame','-b:a','112k',
                            '-map_metadata','-1','-write_xing','1',str(output)],input=raw,check=True)
        else:
            with wave.open(str(OUT/(name+'.wav')), 'wb') as wav:
                wav.setparams((2,2,SR,0,'NONE',''))
                wav.writeframes(raw)
        print('%-11s %5.1fs    rms %4.1f dB   peak %4.1f dB' % (
              name,x.shape[1]/SR,10*np.log10(np.mean(x*x)),20*np.log10(np.max(abs(x)))),flush=True)


def sting(name):
    # The same D–F#–A–E contour recurs in the clubhouse and the score reveal.
    notes, spacing, peak, seconds = {
        'confirm': ('D4 A4 E5',.036,.24,.74),
        'birdie': ('D4 F#4 A4 E5',.083,.34,1.46),
        'reward': ('B3 D4 F#4 A4 D5 E5 A5',.078,.42,2.18),
    }[name]
    mix=Mix(60,seconds/4)
    for i,note in enumerate(notes.split()):
        mix.play('nylon' if name=='confirm' else 'felt',.018+i*spacing,note,
                 seconds*.38,.64 if i==0 else .46,-.24+i*.078)
    if name!='confirm':
        mix.play('bell',.05+i*spacing,note,.54,.19,.28)
        mix.play('keys',.03,'D3',seconds*.46,.54,.06)
    mix.room(.76,.23)
    mix.bus *= ease(np.linspace(0,1,mix.bus.shape[1])/.009) * ease(np.linspace(1,0,mix.bus.shape[1])/.45)
    mix.write(name,.083,peak,False)


# Bass and upper voicings, with common tones held through the changes.
HARMONY = {
    'D': 'D2 F#3 A3 C#4 E4', 'D6': 'D2 F#3 A3 B3 E4',
    'D/F#': 'F#2 D3 A3 D4 E4', 'A/C#': 'C#2 E3 A3 B3 E4',
    'Bm': 'B1 F#3 A3 C#4 D4', 'Bm7': 'B1 F#3 A3 D4 F#4',
    'G': 'G2 F#3 A3 B3 D4', 'G6': 'G2 G3 B3 D4 E4',
    'Em': 'E2 E3 G3 B3 D4', 'Em9': 'E2 G3 B3 D4 F#4',
    'A': 'A1 G3 A3 D4 E4', 'A7': 'A1 G3 B3 C#4 E4',
    'F#m': 'F#2 E3 A3 C#4 F#4', 'F#7': 'F#2 E3 A#3 C#4 F#4',
    'C': 'C2 G3 B3 D4 E4', 'Am': 'A1 G3 B3 C4 E4',
    'G/A': 'A1 G3 B3 D4 F#4', 'B7': 'B1 F#3 A3 C4 D#4',
    'E': 'E2 E3 G#3 B3 D4', 'A6': 'A1 E3 A3 B3 F#4',
}


def lead(mix, kind, parts, gain, pan, offset=0):
    # Each phrase is a two-bar line. Leave breaths between responses.
    for i,phrase in enumerate(parts):
        for token in phrase.split():
            beat,note,duration=token.split('/')
            at = offset + i*8 + float(beat)
            mix.play(kind, at, note, float(duration), gain, pan)


def pulse(mix, b, pattern):
    k = mix.hit
    bossa = pattern=='bossa'
    drive = pattern=='drive'
    for j in range(2):
        beat = b+2*j
        k(beat,'kick',.33 if drive else .25)
        if bossa or drive or j:
            k(beat+1.5,'kick',.16 if not drive else .23)
        if not bossa or j:
            k(beat+1,'rim',.13 if drive else .098,.13)
        k(beat+.76,'brush',.009 if drive else .014,-.34)
        for i in range(4):
            k(beat+i*.5,'hat',(.030,.049,.020,.037)[i],.38)
        if drive:
            k(beat+.75,'hat',.021,-.32)
            k(beat+1.75,'rim',.039,-.22)
    if bossa:
        k(b+.5,'rim',.067,.13)
        k(b+2,'rim',.048,.13)


def leaves(mix, strength):
    # Slow gusts and distant birds. Smooth the gust field through the loop seam.
    t=time(mix.bars*mix.beat*4)
    for i in (0,1):
        gust=1+.30*np.sin(TAU*(3+i)*t/t[-1])+.17*np.sin(TAU*11*t/t[-1])
        breeze=(noise(t,180,690)*.51+noise(t,1480,6500)*.19)
        mix.bus[i] += strength*gust*breeze
    for b,p in [(6,.58),(39,-.5)]:
        for i,(start,hz,end) in enumerate([(0,2810,2300),(.18,2290,3140),(.31,2950,2410)]):
            t=time(.137)
            a=hz*t+(end-hz)*t*t/(2*t[-1])
            voice=np.sin(TAU*a+.42*np.sin(130*t))*np.sin(np.pi*t/t[-1])**2
            mix.add(b*mix.beat+start,voice,.92*strength,p)


def compose(name):
    # One related family of melodies, different grooves and arrangements.
    bpm, swing, changes = {
        'clubhouse':(76,.065,'D Bm Em9 A7 F#m Bm G A C G D/F# B7 Em9 A D6 A7'),
        'practice':(98,.039,'G D/F# Em9 A7 G F#m Bm7 D6 Em D/F# G E Em9 A7 D D6'),
        'fairway':(72,0,'D6 G D/F# A6 Bm G Em A D G C G Bm7 D/F# G A'),
        'match':(100,.012,'Bm G D A/C# Bm G6 Em F#7 Bm D/F# G A Em9 G Bm F#7'),
        'green':(60,0,'D6 G D/F# A6 Bm7 Em9 G6 A'),
        'podium':(88,.035,'D6 A/C# Bm7 G D/F# Em9 A D G D/F# Em A7'),
    }[name]
    changes=changes.split()
    mix=Mix(bpm,len(changes),swing)
    for i,harmony in enumerate(changes):
        b=i*4
        root,*chord=[pitch(n) for n in HARMONY[harmony].split()]
        fifth=root+7
        if '/' in harmony: fifth=chord[1]-12
        if name in ('clubhouse','practice','match'):
            groove={'clubhouse':'bossa','practice':'shuffle','match':'drive'}[name]
            if i!=len(changes)-1 or name!='clubhouse':
                pulse(mix,b,groove)
            mix.play('bass',b,root,1.25,.44)
            mix.play('bass',b+2,fifth,.85,.35)
            if i%4 in (0,2):
                mix.play('bass',b+3.5,root+12,.38,.21)
        if name=='clubhouse':
            mix.chord('keys',b,chord,1.34,.21,-.31)
            mix.chord('keys',b+1.5,chord[1:],.5,.12,-.22,.011)
            mix.chord('keys',b+(2.5 if i%2 else 3),chord[:-1],.54,.17,-.2,.017)
            if 8<=i<14:
                mix.chord('string',b,chord[1:3],3.62,.078,.27)
        elif name=='practice':
            mix.chord('keys',b,chord,2.85,.15,-.32)
            for j,p in enumerate((0,2,3,1,2)):
                mix.play('mute', b+(0,.5,1.5,2.5,3.5)[j],chord[p],.27,
                         (.15,.21,.18,.23,.12)[j],.24)
            if i in (3,7,11,15):
                mix.hit(b+3.25,'rim',.049,-.31)
                mix.hit(b+3.5,'rim',.074,-.14)
        elif name=='match':
            mix.chord('string',b,(chord[0],chord[2]),3.75,.115,-.19)
            for j,p in enumerate((0,1,2,1,0,1,3,1)):
                mix.play('mute', b+j*.5,chord[p]+(12 if 8<=i<12 else 0),.31,
                         .14 if j%2 else .21,.28 if j%2 else -.28)
            mix.chord('felt',b+1.5,chord[1:],.77,.145,-.25,.012)
        elif name=='fairway':
            mix.chord('string',b-.24,chord[0:3],3.7,.079,-.21)
            mix.play('bass',b,root,2.6,.29)
            for j,p in enumerate((0,2,1,3,2,1)):
                mix.play('nylon',b+(0,.5,1,2,2.5,3.5)[j],chord[p],1.26,.127,.28)
            if 8<=i<15:
                mix.hit(b,'kick',.125)
                mix.hit(b+1.78,'brush',.009,-.28)
        elif name=='green':
            mix.chord('string',b-.35,chord[:3],3.84,.054,-.28,.11)
            mix.play('keys',b,root+12,2.68,.118,-.07)
            if i%2==0:
                mix.play('bell',b+1.5,chord[-1]+12,2.3,.048,.32)
            else:
                mix.play('felt',b+.25,chord[2],1.65,.079,.09)
                mix.play('felt',b+2,chord[1],1.68,.061,-.03)
        else:
            mix.play('bass',b,root,1.94,.32)
            mix.chord('string',b-.2,chord,3.45,.117,-.31)
            mix.chord('keys',b,chord,2,.155,-.32)
            mix.chord('nylon',b+2.5,chord[1:],1.36,.118,.18,.052)
            mix.hit(b+1.68,'brush',.012,.38)
            mix.hit(b,'kick',.245)
            mix.hit(b+2.5,'kick',.11)
    if name=='clubhouse':
        lead(mix,'nylon',[
            '.5/F#4/.64 1.5/A4/.52 2/E5/1.55 4.5/D5/.8 5.5/B4/1.34',
            '0/B4/.6 .75/A4/.41 1.5/F#4/1.1 3/G4/.56 4.5/E4/1.5',
            '1/A4/.54 1.5/C#5/.44 2/E5/.65 3/F#5/1.1 5/D5/.78 6/B4/1.25',
            '.5/A4/.7 1.5/F#4/1.16 3/G4/.44 4/E4/1.6 7/D4/.56',
            '0/G4/.95 1/E4/.6 2/D4/1 4/B3/.7 5/D4/.73 6/A4/.92',
            '.5/F#4/1.38 2/A4/.65 3/C#5/.6 4/B4/.75 5.5/F#4/1.6',
            '0/G4/.7 1/B4/.42 1.5/E5/1.6 4/D5/.91 5/C#5/1.58',
            '0/A4/.63 1/F#4/.42 1.5/E4/.4 2/D4/1.68 6.5/E4/.75',
        ],.3,.13)
    elif name=='practice':
        lead(mix,'felt',[
            '.5/D5/.6 1.5/B4/.44 2/A4/.59 3/B4/.5 4.5/A4/1.05 6/F#4/.67',
            '0/G4/.45 .5/A4/.58 1.5/B4/.72 3/D5/.43 4/C#5/1 5/E5/.56 6/A4/.56',
            '.5/D5/.63 1.5/B4/.41 2/A4/.58 3/B4/.43 4.5/C#5/.64 5.5/F#5/.54 6/E5/.92',
            '0/D5/1 1/B4/.5 2/F#4/.6 4/A4/.63 4.75/B4/.46 5.5/D5/.82',
            '0/E4/.41 1/G4/.4 2/B4/.6 3/A4/.38 4/D5/1.17 6/A4/.54',
            '0/B4/.45 .5/D5/.64 1.5/A4/.6 3/G4/.6 4/G#4/.7 5/B4/.75 6/E5/1.18',
            '.5/D5/.8 1.5/B4/.45 2/G4/.66 3/B4/.4 4/A4/.94 5/E4/.44 6/C#4/.92',
            '0/D4/.81 1/F#4/.48 1.5/A4/.45 2/E5/1.4 4/D5/1.7',
        ],.28,-.07)
    elif name=='fairway':
        lead(mix,'felt',[
            '.5/D4/1.2 2/F#4/.7 3/A4/1.27 5/B4/.62 6/D5/1.24',
            '0/A4/1.35 2/F#4/.8 3/D4/.72 4/E4/2.2',
            '1/F#4/.74 2/A4/.66 3/B4/.48 4/D5/1.68 6/A4/1.27',
            '.5/G4/1.4 2/E4/1.44 5/D4/1.4',
            '0/F#4/1 1/A4/.72 2/E5/1.7 4/D5/.94 5/B4/1.54',
            '0/G4/.68 1/A4/.52 2/E4/1.6 4/D4/.66 5/B3/.62 6/D4/1.27',
            '0/B3/1.38 2/D4/1 3/F#4/.6 4/A4/2.13',
            '1/B4/.77 2/D5/1.04 4/A4/1.32 6/E4/.91',
        ],.265,-.11)
        leaves(mix,.016)
    elif name=='match':
        lead(mix,'keys',[
            '0/F#4/.67 1.5/B4/.44 2/D5/1.05 4.5/B4/1.2 6/A4/.52',
            '0/F#4/.65 1.5/A4/.46 2/E5/1.24 4.5/C#5/1 6/E4/.8',
            '0/F#4/.66 1.5/B4/.44 2/D5/1 4.5/G4/.77 5.5/B4/.5 6/D5/.76',
            '0/E5/.71 1/D5/.86 2/B4/1 4/A#4/1.18 6/F#4/.88',
            '.5/B4/.5 1.5/D5/.6 2/F#5/1 4/E5/.71 5/D5/.73 6/A4/.87',
            '1/B4/.63 2/D5/.86 3/B4/.77 4.5/A4/.58 6/E4/1.5',
            '0/G4/.53 1.5/B4/.61 2/D5/.82 4.5/B4/.87 6/G4/.58',
            '0/F#4/1.24 2/D4/.91 4/C#4/1.38 6/A#3/.55',
        ],.33,-.07)
    elif name=='podium':
        lead(mix,'felt',[
            '0/D4/.64 .75/F#4/.43 1.5/A4/.45 2/E5/1.5 4/C#5/1 5/A4/.63 6/E4/1.25',
            '0/F#4/.88 1/B4/.62 2/D5/1.7 4.5/B4/.51 5.5/G4/1.37',
            '0/A4/.63 1/D5/.56 2/F#5/1.53 4/E5/1.2 6/B4/.92',
            '0/A4/1.34 2/E4/.79 3/C#4/.56 4/D4/2',
            '.5/G4/.61 1.5/A4/.51 2/B4/1 3/D5/.54 4/A4/1.51 6/F#4/.95',
            '0/E4/.72 1/G4/.61 2/B4/.88 3/D5/.61 4/C#5/1 5/A4/.72 6/E4/1',
        ],.32,.12)
    else:
        lead(mix,'felt',[
            '.5/F#4/2.1 3/A4/.98 4/E5/2.52',
            '.5/D5/1.7 2.5/A4/2.1 6/F#4/1.55',
            '1/B4/1.7 3/D5/.95 4/E5/2.1 6.5/B4/.94',
            '1/A4/1.81 3/F#4/.91 5/E4/2.4',
        ],.114,.16)
        leaves(mix,.009)
    mix.room(2.95 if name in ('green','fairway','podium') else 1.58, .247 if name=='green' else .173)
    mix.write(name,{'green':.067,'fairway':.107}.get(name,.126))


def preview(names):
    """Concatenate seven seconds per score for the README, outside the app cache."""
    args = ['ffmpeg', '-y', '-v', 'error']
    filters = []
    for i, name in enumerate(names):
        args.extend(['-i', str(OUT / f'{name}.mp3')])
        filters.append(f'[{i}]atrim=end=7,asetpts=PTS-STARTPTS,'
                       f'afade=t=in:d=0.12,afade=t=out:st=6.4:d=0.6[s{i}]')
    inputs = ''.join(f'[s{i}]' for i in range(len(names)))
    filters.append(f'{inputs}concat=n={len(names)}:v=0:a=1')
    destination = OUT.parents[1] / 'preview' / 'score.mp3'
    destination.parent.mkdir(exist_ok=True)
    subprocess.run(args + ['-filter_complex', ';'.join(filters), '-codec:a', 'libmp3lame',
                           '-b:a', '144k', str(destination)], check=True)


if __name__=='__main__':
    OUT.mkdir(parents=True,exist_ok=True)
    scenes=['confirm','birdie','reward','clubhouse','practice','fairway','match','green','podium']
    for title in sys.argv[1:] or scenes:
        rng = np.random.default_rng(951+scenes.index(title))
        voice.cache_clear()
        kit.cache_clear()
        (sting if title in scenes[:3] else compose)(title)
    if len(sys.argv) == 1:
        preview(scenes[3:])
