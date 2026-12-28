"""Writes the film's music: 120 beats a minute, cut to the picture.

    python score.py music.ogg

Every sound is worked out here, so it needs only numpy and soundfile. The cuts
come from timeline.json: a bare pulse under the question, a rush while the
names fall, the whole beat on every idea, nothing at all behind "Don't trust
us.", and home for the name.
"""
import json, os, sys
import numpy as np, soundfile as sf

here = os.path.dirname(os.path.abspath(__file__))
time = json.load(open(f"{here}/timeline.json"))
cut, BEAT = time["cuts"], time["beat"]
STEP = BEAT / 4
RATE = 48000
SIZE = round((cut["over"] + 0.05) * RATE)
rng = np.random.default_rng(4)
clock = lambda long: np.arange(round(long * RATE)) / RATE
NAMES = {n: i for i, n in enumerate("C Db D Eb E F Gb G Ab A Bb B".split())}
hertz = lambda name: 440 * 2 ** ((NAMES[name[:-1]] + 12 * int(name[-1]) - 57) / 12)


def track():
    return np.zeros((SIZE, 2))


def put(on, at, sound, loud=1.0, pan=0.0):
    i = round(at * RATE)
    if i < 0 or i >= SIZE:
        return
    if sound.ndim == 1:
        sound = np.stack([sound * min(1, 1 - pan), sound * min(1, 1 + pan)], 1)
    sound = sound[: SIZE - i]
    on[i : i + len(sound)] += sound * loud


def band(noise, low, high, steep=4):
    f = np.fft.rfft(noise, axis=0)
    hz = np.maximum(np.fft.rfftfreq(len(noise), 1 / RATE), 1)
    shape = 1 / (1 + (low / hz) ** steep) / (1 + (hz / high) ** steep)
    return np.fft.irfft((f.T * shape).T, len(noise), axis=0)


def room(sound, long, low, high, loud):
    """The same sound in a space: a different one for each ear."""
    t = clock(long)
    wet = np.zeros_like(sound)
    n = len(sound) + len(t)
    for ear in (0, 1):
        tail = band(rng.standard_normal(len(t)), low, high) * np.exp(-6.9 * t / long)
        tail /= np.sqrt((tail**2).sum())
        wet[:, ear] = np.fft.irfft(np.fft.rfft(sound[:, ear], n) * np.fft.rfft(tail, n), n)[: len(sound)]
    return sound + wet * loud


# ---- The kit --------------------------------------------------------------------
t = clock(0.36)
KICK = np.sin(2 * np.pi * (49 * t + 130 / 38 * (1 - np.exp(-38 * t)))) * np.exp(-t * 11)
KICK += 0.45 * band(rng.standard_normal(len(t)), 1800, 7000) * np.exp(-t * 280)
KICK = np.tanh(KICK * 1.8) * np.minimum(1, (0.36 - t) / 0.05)
t = clock(0.26)
CLAP = np.stack([band(rng.standard_normal(len(t)), 900, 5600) for _ in "lr"], 1)
hands = sum(np.where(t >= d, np.exp(-(t - d) * 200), 0) for d in (0, 0.010, 0.021)) + 0.6 * np.where(t >= 0.028, np.exp(-(t - 0.028) * 25), 0)
CLAP = CLAP / abs(CLAP).max() * hands[:, None] / hands.max()
t = clock(0.09)
SNAP = band(rng.standard_normal(len(t)), 1500, 4600) * np.exp(-t * 85)
SNAP /= abs(SNAP).max()


def shake(long):
    t = clock(long)
    out = band(rng.standard_normal(len(t)), 5200, 12500) * np.minimum(1, t / 0.012) * np.exp(-t * 5 / long)
    return out / abs(out).max()


SHAKES = [shake(0.055) for _ in range(6)]
t = clock(0.3)
OPEN = band(sum(np.sign(np.sin(2 * np.pi * f * t + i)) for i, f in enumerate((4127, 5471, 6323, 7919, 9241))) / 5 + 0.8 * rng.standard_normal(len(t)), 7600, 15500, 6)
OPEN = OPEN / abs(OPEN).max() * np.exp(-t * 26)


# ---- Notes -----------------------------------------------------------------------
def stab(note, long, bright=1.0, spread=6.0):
    """A soft-edged saw struck once; a little apart in each ear."""
    base, t = hertz(note), clock(long)
    out = np.zeros((len(t), 2))
    for ear, cents in ((0, -spread), (1, spread), (0, spread * 0.3), (1, -spread * 0.3)):
        f = base * 2 ** (cents / 1200)
        for k in range(1, int(min(26, 9500 / f)) + 1):
            out[:, ear] += np.sin(2 * np.pi * f * k * t + k * 0.7 * ear) / k**1.1 * np.exp(-t * (4.5 + 2.2 * k / bright))
    edge = np.minimum(1, t / 0.003) * np.minimum(1, (long - t) / 0.03)
    return out * edge[:, None] * 0.3


def wood(note, long=0.5):
    """A bar of wood, struck: the tune of the film."""
    f, t = hertz(note), clock(long)
    out = np.sin(2 * np.pi * f * t) * np.exp(-t * 9)
    out += 0.42 * np.sin(2 * np.pi * 3.98 * f * t) * np.exp(-t * 30)
    out += 0.2 * np.sin(2 * np.pi * 9.1 * f * t) * np.exp(-t * 70)
    out += 0.16 * band(rng.standard_normal(len(t)), 1200, 6000) * np.exp(-t * 180)
    return out * np.minimum(1, t / 0.001) * np.minimum(1, (long - t) / 0.05)


def bass(note, long, slide=None):
    t = clock(long)
    f = hertz(note) * (1 if slide is None else 1 + (hertz(slide) / hertz(note) - 1) * np.exp(-t * 30))
    turn = np.cumsum(np.broadcast_to(f, t.shape)) / RATE
    out = sum(np.sin(2 * np.pi * turn * k) / k * np.exp(-t * (1.5 + 4.2 * (k - 1))) for k in range(1, 12))
    return np.tanh(out * 1.3) * np.minimum(1, t / 0.004) * np.minimum(1, (long - t) / 0.02) * 0.6


def pad(notes, long, rise=0.5):
    t = clock(long)
    out = np.zeros((len(t), 2))
    for i, note in enumerate(notes):
        for ear in (0, 1):
            for cents in (-6, 7):
                f = hertz(note) * 2 ** ((cents + ear * 3 - 1.5) / 1200)
                for k in range(1, 7):
                    out[:, ear] += np.sin(2 * np.pi * f * k * t + i + k * ear) / k**1.9
    edge = np.minimum(1, t / rise) * np.minimum(1, (long - t) / 0.3)
    return out / len(notes) * 0.25 * edge[:, None]


kit, keys, low, air, sky = track(), track(), track(), track(), track()
kicks = []


def rise(to, long, loud):
    """Air that opens up to a cut."""
    t = clock(long)
    x = t / long
    lows = band(rng.standard_normal((len(t), 2)), 300, 1600)
    top = band(rng.standard_normal((len(t), 2)), 2500, 11000)
    put(air, to - long, (lows * (x**2)[:, None] + top * (x**4)[:, None]) * np.minimum(1, (long - t) / 0.012)[:, None], loud)


def boom(at, loud):
    t = clock(1.4)
    drop = np.sin(2 * np.pi * (40 * t + 78 / 8 * (1 - np.exp(-8 * t)))) * np.exp(-t * 3.2)
    put(kit, at, np.tanh(drop * 1.5), loud)
    t = clock(1.5)
    put(air, at, band(rng.standard_normal((len(t), 2)), 3000, 13000) * np.exp(-t * 4)[:, None], loud * 0.17)


def kick(at, loud=0.95):
    kicks.append(at)
    put(kit, at, KICK, loud)


CHORD = {
    "F": ("F1", "A3 C4 E4 G4"),
    "G": ("G1", "B3 D4 E4 G4"),
    "E": ("E1", "G3 B3 D4 E4"),
    "A": ("A1", "G3 C4 E4 G4"),
    "D": ("D2", "A3 C4 E4 F4"),
    "C": ("C2", "G3 B3 D4 E4"),
}
# Two bars that stay in the ear; every note fits every chord.
TUNE = [
    [(0, "A5"), (3, "C6"), (6, "E6"), (8, "D6"), (11, "C6"), (14, "A5")],
    [(0, "G5"), (3, "A5"), (6, "C6"), (10, "A5"), (12, "G5"), (14, "E5")],
]
LINE = [(0, 0, 3), (3, 0, 2), (6, 1, 1), (7, 0, 2), (10, 0, 2), (12, 1, 1), (14, 0, 2)]
STABS = [3, 6, 11, 14]


def groove(start, stop, chords, drums=1.0, tune=1.0, bright=1.4, turn=0):
    """Bars of four beats from `start`, one chord to a bar."""
    steps = round((stop - start) / STEP)
    for i in range(steps):
        bar, s = divmod(i, 16)
        # The off steps come a hair late: that is what makes it walk.
        b = start + i * STEP + (0.013 if s % 2 else 0)
        root, notes = CHORD[chords[bar % len(chords)]]
        if s % 4 == 0:
            kick(b, 0.95 * min(1, drums + 0.15))
        if s in (4, 12):
            put(kit, b, CLAP, 0.44 * drums)
            put(kit, b, SNAP, 0.2 * drums)
        if s % 4 == 2:
            put(kit, b, OPEN, 0.15 * drums, 0.2)
        put(kit, b, SHAKES[i % 6], (0.1, 0.05, 0.13, 0.06)[s % 4] * drums, 0.35 if s % 2 else -0.3)
        for at, up, long in LINE:
            if at == s:
                note = root[:-1] + str(int(root[-1]) + up)
                put(low, b, bass(note, long * STEP * 0.92, root if up else None), 0.86)
        if s in STABS:
            for note in notes.split():
                put(keys, b, stab(note, 0.34, bright), 0.34 if s in (3, 11) else 0.26)
        if s == 0:
            put(sky, b, pad(notes.split(), min(2.2, stop - b + 0.1), 0.05), 0.42)
        for at, note in TUNE[(bar + turn) % 2]:
            if at == s and tune:
                put(sky, b, wood(note), 0.2 * tune, 0.25 if s % 4 else -0.25)


def hit(at, chord, loud=1.0, long=1.4):
    kick(at)
    boom(at, 0.5 * loud)
    root, notes = CHORD[chord]
    put(low, at, bass(root, min(long, 0.9)), 0.85)
    for note in notes.split() + [notes.split()[0][:-1] + "5"]:
        put(keys, at, stab(note, long, 2.0), 0.5 * loud)


# ---- The question: a pulse, and a note to each word ----------------------------------
for i, note in enumerate("A4 C5 E5 D5 A4".split()):
    put(sky, 0.04 + i * 0.125, wood(note), 0.34)
for i in range(3):
    kick(i * BEAT, 0.8)
    put(kit, i * BEAT + BEAT / 2, SNAP, 0.4)
put(low, 0, bass("A1", 0.4), 0.8)
put(low, 0.75, bass("A1", 0.2), 0.7)
put(low, 1.0, bass("G1", 0.24), 0.7)

# ---- They fall: every bar fuller -------------------------------------------------------
at, end = cut["fall"], cut["count"]
for i in range(round((end - at) / STEP)):
    b, x = at + i * STEP, i * STEP / (end - at)
    if i % 4 == 0:
        kick(b, 0.85)
    if i % 8 == 4:
        put(kit, b, CLAP, 0.34)
    put(kit, b, SHAKES[i % 6], 0.07 + 0.12 * x, 0.35 if i % 2 else -0.35)
    root = "F1" if b < 3 else "G1"
    if i % 16 in (0, 3, 6, 8, 11, 14):
        put(low, b, bass(root if i % 3 else root[0] + "2", STEP * 1.6), 0.8)
    if i % 2 == 0:
        put(sky, b, wood("A4 C5 E5 G5 A5 C6".split()[(i // 2) % 6 if b < 3 else (i * 5 // 2) % 6]), 0.12 + 0.16 * x, 0.4 * np.sin(i))
for i in range(8):
    put(kit, end - BEAT + i * BEAT / 8, CLAP, 0.1 + 0.035 * i)
rise(end, 1.4, 0.26)

# ---- How many, then the name -------------------------------------------------------------
hit(cut["count"], "F", 0.8)
groove(cut["count"], cut["name"], "F", bright=1.7)
kick(cut["name"], 0.8)
# The seven squares are seven notes, up to the light one.
LOCK = cut["lock"]
for i, note in enumerate("A4 C5 D5 E5 G5 A5 C6".split()):
    b = LOCK + max(0, i - 1) * (cut["named"] - LOCK - 0.15) / 5 + 0.05
    put(sky, b, wood(note, 0.8), 0.36 + 0.02 * i)
rise(cut["named"], 0.6, 0.2)
hit(cut["named"], "C", 0.9, 1.6)
kick(cut["named"])
groove(8, cut["blocks"], "C", drums=0.7, tune=0, bright=1.0)
rise(cut["blocks"], 0.8, 0.26)

# ---- The picture --------------------------------------------------------------------------
boom(cut["blocks"], 0.4)
groove(cut["blocks"], cut["pair"], "FGEA", bright=1.5)
rise(cut["taller"], 0.5, 0.12)
boom(cut["taller"], 0.36)
rise(cut["pair"], 0.8, 0.2)

# ---- One score, two prices ----------------------------------------------------------------
hit(cut["pair"], "D", 0.7)
kick(cut["pair"] + BEAT / 2)
groove(cut["pair"] + BEAT, 20, "D", drums=0.85, tune=0.7, turn=1)
kick(20)
put(low, 20, bass("E1", 0.4), 0.8)
# While the cells are counted the beat holds its breath, then says it.
kick(cut["price"])
put(low, cut["price"], bass("A1", 0.6), 0.8)
put(sky, cut["price"], pad("G3 C4 E4 G4".split(), 1.9, 0.4), 0.6)
rise(cut["price"] + 2, 1.5, 0.28)
for i in range(16):
    put(kit, cut["price"] + i * STEP, SHAKES[i % 6], 0.05 + 0.012 * i, 0.3 if i % 2 else -0.3)
for i in range(8):
    put(kit, cut["price"] + 1 + i * STEP, SNAP, 0.14 + 0.05 * i)
hit(cut["price"] + 2, "F", 1.1)
groove(cut["price"] + 2.5, cut["trust"], "G", bright=1.8)

# ---- Nothing behind the one line that counts; then two notes --------------------------------
kick(cut["trust"], 0.9)
boom(cut["trust"], 0.4)
for i, note in enumerate("A4 E5".split()):
    put(sky, 25 + i * 0.25, wood(note, 0.9), 0.4)
kick(25, 0.8)
put(low, 25, bass("A1", 0.5), 0.8)
rise(cut["check"] + 0.05, 0.7, 0.3)

# ---- Who tested it, then home ---------------------------------------------------------------
hit(cut["check"], "F", 0.9)
groove(cut["check"], cut["end"], "FG", bright=1.6)
rise(cut["end"] + 0.42, 0.6, 0.18)
kick(cut["end"])
for i, note in enumerate("A4 C5 D5 E5 G5 A5 C6".split()):
    put(sky, cut["end"] + 0.42 + i * BEAT / 8, wood(note, 0.8), 0.34)
hit(30, "C", 1.0, 1.8)
groove(30, 32, "C", drums=0.9, tune=0, bright=1.2)
groove(32, 33, "F", drums=0.8, tune=0, bright=1.2)
hit(33, "C", 0.9, 1.0)
for i, note in enumerate("E5 G5 C6".split()):
    put(sky, 33 + i * BEAT / 4, wood(note, 0.9), 0.34)

# ---- The desk --------------------------------------------------------------------
# Everything but the kit bows to the kick.
bow = np.ones(SIZE)
t = clock(0.3)
dip = 1 - 0.62 * np.exp(-t * 13) * np.minimum(1, t / 0.004 + 0.4)
for at in kicks:
    i = round(at * RATE)
    n = min(len(dip), SIZE - i)
    bow[i : i + n] = np.minimum(bow[i : i + n], dip[:n])
keys = room(keys, 0.9, 260, 7500, 0.3)
sky = room(sky, 1.6, 300, 9000, 0.42)
kit = room(kit, 0.3, 500, 9000, 0.1)
mix = kit * 0.9 + (keys * 0.95 + sky * 0.95 + low * 0.9) * bow[:, None] + air * 0.8
# Bright enough for the speaker of a phone, which has no bass to give.
hz = np.maximum(np.fft.rfftfreq(SIZE, 1 / RATE), 1)
gain = -4 / (1 + (hz / 50) ** 3) + 7 / (1 + (650 / hz) ** 1.6) + 4.5 / (1 + (4600 / hz) ** 2)
mix = np.fft.irfft((np.fft.rfft(mix, axis=0).T * 10 ** (gain / 20)).T, SIZE, axis=0)
mix = band(mix, 32, 16500, 6)
fade = np.minimum(1, (cut["over"] - np.arange(SIZE) / RATE) / 0.6).clip(0, 1)
mix = np.tanh(mix * 1.05 / np.percentile(abs(mix), 99.7)) * 0.86 * fade[:, None]
# In small pieces: the encoder falls over when handed it all at once.
with sf.SoundFile(sys.argv[1], "w", RATE, 2, format="OGG", subtype="VORBIS") as song:
    for i in range(0, SIZE, RATE // 4):
        song.write(mix[i : i + RATE // 4])
rms = lambda a: 20 * np.log10(np.sqrt((a**2).mean()) + 1e-9)
for key, a, z in [("ask", 0, 1.5), ("fall", 1.5, 4.5), ("count", 4.5, 6.5), ("name", 6.5, 8), ("beat", 10, 18), ("price", 22, 24), ("hush", 24.6, 25), ("check", 26, 29.5), ("home", 30, 33)]:
    print(f"{key} {rms(mix[int(a * RATE):int(z * RATE)]):.1f} dB")
