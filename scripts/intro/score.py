"""Writes the film's music: 120 beats a minute, cut to the picture.

    python score.py music.ogg

Every sound is worked out here, so it needs only numpy and soundfile. The
cuts come from timeline.json: a bare pulse under the two prices, a rush of
hats while the models pile up, the full beat when the product is in the hand,
nothing at all behind "Don't trust us.", and home for the name.
"""
import json, os, sys
import numpy as np, soundfile as sf

here = os.path.dirname(os.path.abspath(__file__))
time = json.load(open(f"{here}/timeline.json"))
cut, BEAT = time["cuts"], time["beat"]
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
t = clock(0.42)
KICK = np.sin(2 * np.pi * (47 * t + 118 / 34 * (1 - np.exp(-34 * t)))) * np.exp(-t * 9.5)
KICK += 0.4 * band(rng.standard_normal(len(t)), 1800, 7000) * np.exp(-t * 260)
KICK = np.tanh(KICK * 1.7) * np.minimum(1, (0.42 - t) / 0.05)
t = clock(0.3)
CLAP = np.stack([band(rng.standard_normal(len(t)), 850, 5200) for _ in "lr"], 1)
hands = sum(np.where(t >= d, np.exp(-(t - d) * 190), 0) for d in (0, 0.011, 0.023)) + 0.55 * np.where(t >= 0.03, np.exp(-(t - 0.03) * 21), 0)
CLAP = CLAP / abs(CLAP).max() * hands[:, None] / hands.max()
t = clock(0.09)
SNAP = band(rng.standard_normal(len(t)), 1500, 4600) * np.exp(-t * 85)
SNAP /= abs(SNAP).max()


def hat(long):
    t = clock(long * 1.6)
    ring = sum(np.sign(np.sin(2 * np.pi * f * t + i)) for i, f in enumerate((4127, 5471, 6323, 7919, 9241)))
    out = band(ring / 5 + 0.8 * rng.standard_normal(len(t)), 7600, 15500, 6)
    return out / abs(out).max() * np.exp(-t * 5 / long)


HATS, OPEN = [hat(0.045) for _ in range(6)], hat(0.19)


# ---- Notes: many overtones, the high ones dying first ----------------------------
def pluck(note, long, bright=1.0, spread=5.0):
    """A soft-edged saw struck once; a little apart in each ear."""
    base, t = hertz(note), clock(long)
    out = np.zeros((len(t), 2))
    for ear, cents in ((0, -spread), (1, spread), (0, spread * 0.3), (1, -spread * 0.3)):
        f = base * 2 ** (cents / 1200)
        for k in range(1, int(min(28, 9500 / f)) + 1):
            out[:, ear] += np.sin(2 * np.pi * f * k * t + k * 0.7 * ear) / k**1.12 * np.exp(-t * (3.2 + 1.9 * k / bright))
    edge = np.minimum(1, t / 0.003) * np.minimum(1, (long - t) / 0.03)
    return out * edge[:, None] * 0.3


def bass(note, long):
    base, t = hertz(note), clock(long)
    out = sum(np.sin(2 * np.pi * base * k * t) / k * np.exp(-t * (1.2 + 3.4 * (k - 1))) for k in range(1, 10))
    return np.tanh(out * 1.15) * np.minimum(1, t / 0.005) * np.minimum(1, (long - t) / 0.03) * 0.6


def pad(notes, long, rise=0.5):
    t = clock(long)
    out = np.zeros((len(t), 2))
    for i, note in enumerate(notes):
        for ear in (0, 1):
            for cents in (-6, 7):
                f = hertz(note) * 2 ** ((cents + ear * 3 - 1.5) / 1200)
                for k in range(1, 7):
                    out[:, ear] += np.sin(2 * np.pi * f * k * t + i + k * ear) / k**1.9
    edge = np.minimum(1, t / rise) * np.minimum(1, (long - t) / 0.4)
    return out / len(notes) * 0.25 * edge[:, None]


def bell(note, long=1.4):
    f, t = hertz(note), clock(long)
    return (np.sin(2 * np.pi * f * t + 1.6 * np.exp(-t * 9) * np.sin(2 * np.pi * f * 3.01 * t)) * np.exp(-t * 4.2)) * np.minimum(1, t / 0.002)


def rise(to, long, loud):
    """Air that opens up to a cut."""
    t = clock(long)
    x = t / long
    low = band(rng.standard_normal((len(t), 2)), 300, 1600)
    top = band(rng.standard_normal((len(t), 2)), 2500, 11000)
    put(air, to - long, (low * (x**2)[:, None] + top * (x**4)[:, None]) * np.minimum(1, (long - t) / 0.012)[:, None], loud)


def boom(at, loud):
    t = clock(1.6)
    drop = np.sin(2 * np.pi * (38 * t + 70 / 7 * (1 - np.exp(-7 * t)))) * np.exp(-t * 2.6)
    put(kit, at, np.tanh(drop * 1.5), loud)
    wash = band(rng.standard_normal((len(clock(1.8)), 2)), 2600, 12000) * np.exp(-clock(1.8) * 3.4)[:, None]
    put(air, at, wash, loud * 0.16)


kit, keys, low, air, sky = track(), track(), track(), track(), track()
kicks = []


def kick(at, loud=0.92):
    kicks.append(at)
    put(kit, at, KICK, loud)


# ---- The hook: a pulse and the two prices ----------------------------------------
HOOK = {cut["dear"]: ("A1", "A3 C4 E4 G4"), cut["cheap"]: ("F1", "A3 C4 F4 G4"), cut["same"]: ("C2", "G3 C4 E4 B4")}
for at, (root, notes) in HOOK.items():
    kick(at)
    put(low, at, bass(root[0] + "2", 0.42), 0.8)
    put(low, at + 1.25, bass(root[0] + "2", 0.2), 0.6)
    for note in notes.split():
        put(keys, at, pluck(note, 1.3, 1.5), 0.62)
        put(keys, at + 0.75, pluck(note, 0.5, 0.8), 0.3)
for i in range(1, 11):
    put(kit, i * BEAT, SNAP, 0.34 if i % 2 else 0.5, 0.2 if i % 2 else -0.2)
for i in range(int(cut["know"] / (BEAT / 2))):
    if i % 2:
        put(kit, i * BEAT / 2, HATS[i % 6], 0.11, 0.3)
boom(cut["same"] + 0.55, 0.42)
rise(cut["know"], 0.7, 0.16)
# The question hangs over an empty bar.
for i, note in enumerate("E4 G4 B4 D5".split()):
    put(keys, cut["know"] + 0.02 + i * 0.15, pluck(note, 1.1, 1.2), 0.5)
kick(cut["know"])

# ---- The pile-up: twice as fast, and twice again -----------------------------------
at, end = cut["flood"], cut["built"]
steps = np.arange(at, end - 0.3, BEAT / 4)
arp = "A3 E4 C4 G4 A4 E4 C5 G4".split()
for i, b in enumerate(steps):
    x = (b - at) / (end - at)
    put(kit, b, HATS[i % 6], 0.1 + 0.16 * x, 0.35 if i % 2 else -0.35)
    put(keys, b, pluck(arp[i % 8] if b < cut["count"] + 0.2 else arp[(i * 3) % 8][:-1] + str(int(arp[(i * 3) % 8][-1]) + 1), 0.32, 0.5 + 1.5 * x), 0.2 + 0.16 * x, 0.4 * np.sin(i))
for b in np.arange(at, end - 0.6, BEAT):
    kick(b, 0.72)
    put(low, b, bass("A1" if b < cut["count"] else "F1", 0.4), 0.75)
    put(low, b + BEAT / 2, bass("A2" if b < cut["count"] else "F2", 0.16), 0.4)
boom(cut["count"], 0.5)
rolls = np.concatenate([np.arange(end - 1.5, end - 0.75, BEAT / 4), np.arange(end - 0.75, end - 0.13, BEAT / 8)])
for i, b in enumerate(rolls):
    put(kit, b, CLAP, 0.1 + 0.26 * i / len(rolls))
rise(end, 1.9, 0.3)

# ---- The name --------------------------------------------------------------------
MOTIF = "E5 G5 B5 E6".split()


def name(at, long):
    boom(at, 0.6)
    kick(at)
    put(sky, at, pad("C3 G3 E4 B4".split(), long, 0.02), 1.15)
    put(low, at, bass("C2", min(long, 1.2)), 0.85)
    for i, note in enumerate(MOTIF):
        put(sky, at + 0.16 + i * 0.125, bell(note), 0.2 + 0.03 * i, 0.4 * (-1) ** i)


name(cut["built"], 1.55)
rise(cut["one"], 0.9, 0.24)

# ---- The product: the whole beat -------------------------------------------------
CHORDS = [("F1", "A3 C4 E4 G4"), ("G1", "B3 D4 G4 A4"), ("A1", "C4 E4 G4 B4"), ("C2", "B3 D4 E4 G4")]
STABS = [0, 0.75, 1.5, 2.25, 2.75, 3.5]
LINE = [(0, 0), (0.75, 0), (1.5, 1), (2, 0), (2.75, 1), (3.5, 0)]


def groove(start, stop, full=True, hush=()):
    """Bars of four beats from `start`; `hush` are spans with the drums out."""
    beats = round((stop - start) / BEAT)
    quiet = lambda b: any(a <= b < z for a, z in hush)
    for i in range(beats):
        b = start + i * BEAT
        if quiet(b):
            continue
        kick(b, 0.95 if full else 0.8)
        if i % 2 and full:
            put(kit, b, CLAP, 0.42)
        elif i % 2:
            put(kit, b, SNAP, 0.5)
        put(kit, b + BEAT / 2, OPEN, 0.17 if full else 0.1, 0.15)
        for q in range(4):
            put(kit, b + q * BEAT / 4, HATS[(i + q) % 6], (0.13, 0.06, 0.1, 0.07)[q], 0.4 if q % 2 else -0.3)
    for bar in range(-(-beats // 4)):
        root, notes = CHORDS[bar % 4]
        b = start + bar * 4 * BEAT
        long = min(4 * BEAT, stop - b)
        put(sky, b, pad(notes.split(), long + 0.3, 0.15), 0.5)
        for s in STABS:
            if s * BEAT < long:
                for note in notes.split():
                    put(keys, b + s * BEAT, pluck(note, 0.55, 1.7 if full else 1.1), 0.42 if s in (0, 1.5) else 0.29)
        for s, up in LINE:
            if s * BEAT < long and not quiet(b + s * BEAT):
                put(low, b + s * BEAT, bass(root[:-1] + str(int(root[-1]) + up), 0.3), 0.8)
        if full:
            top = notes.split()
            for q in range(16):
                if q * BEAT / 4 < long and (q * 7 + bar) % 5 < 3:
                    n = top[(q * 3 + bar) % 4]
                    put(sky, b + q * BEAT / 4, bell(n[:-1] + str(int(n[-1]) + 1), 0.4), 0.05, 0.6 * np.sin(q * 2.1))


boom(cut["one"], 0.42)
# The three tests are three hits: the drums step aside for them.
groove(cut["one"], cut["trust"], hush=[(cut["tests"], cut["price"])])
for at in (cut["tests"], cut["tests"] + BEAT, cut["tests"] + 2 * BEAT + 0.15):
    kick(at)
    put(kit, at, CLAP, 0.4)
rise(cut["pair"], 1.5, 0.2)
boom(cut["pair"], 0.46)
rise(cut["new"], 0.7, 0.18)
boom(cut["new"], 0.36)
rise(cut["back"] + 2.5, 2, 0.16)

# ---- Nothing behind the one line that counts; then one hit ------------------------
kick(cut["trust"])
boom(cut["trust"], 0.4)
for note in "D3 A3 D4".split():
    put(keys, cut["trust"], pluck(note, 1.2, 0.8), 0.45)
rise(cut["check"], 0.55, 0.3)
boom(cut["check"], 0.85)
kick(cut["check"], 1.0)
for note in "A2 A3 C4 E4 B4".split():
    put(keys, cut["check"], pluck(note, 1.6, 2.2), 0.6)
groove(cut["who"], cut["blank"], full=False)
# Blank: the beat is left out as well.
kick(cut["blank"])
put(sky, cut["blank"], pad("A3 C4 E4 G4".split(), 3.0, 0.3), 0.75)
for i, b in enumerate(np.arange(cut["blank"] + 2, cut["end"] - 0.1, BEAT / 2)):
    put(kit, b, CLAP, 0.08 + 0.09 * i)
rise(cut["end"], 1.6, 0.32)

# ---- Home ------------------------------------------------------------------------
name(cut["end"], cut["over"] - cut["end"])
for i, (root, notes) in enumerate([("C2", "G3 C4 E4 B4"), ("F1", "A3 C4 E4 G4")]):
    b = cut["end"] + i * 2
    for s in (0, 0.75, 1.5):
        for note in notes.split():
            put(keys, b + s * BEAT, pluck(note, 1.4, 1.2), 0.34)
    put(low, b, bass(root, 1.6), 0.6)
for note in "C3 G3 E4 B4 D5".split():
    put(keys, cut["end"] + 4, pluck(note, 1.0, 1.0), 0.4)

# ---- The desk --------------------------------------------------------------------
# Everything but the kit bows to the kick.
bow = np.ones(SIZE)
t = clock(0.3)
dip = 1 - 0.62 * np.exp(-t * 13) * np.minimum(1, t / 0.004 + 0.4)
for at in kicks:
    i = round(at * RATE)
    n = min(len(dip), SIZE - i)
    bow[i : i + n] = np.minimum(bow[i : i + n], dip[:n])
keys = room(keys, 1.1, 260, 7500, 0.34)
sky = room(sky, 2.2, 300, 9000, 0.6)
kit = room(kit, 0.35, 500, 9000, 0.1)
mix = kit * 0.9 + (keys * 0.9 + sky * 0.85 + low * 0.85) * bow[:, None] + air * 0.8
# Bright enough for the speaker of a phone, which has no bass to give.
hz = np.maximum(np.fft.rfftfreq(SIZE, 1 / RATE), 1)
gain = -5 / (1 + (hz / 52) ** 3) + 8.5 / (1 + (650 / hz) ** 1.6) + 3.5 / (1 + (5200 / hz) ** 2)
mix = np.fft.irfft((np.fft.rfft(mix, axis=0).T * 10 ** (gain / 20)).T, SIZE, axis=0)
mix = band(mix, 32, 16500, 6)
fade = np.minimum(1, (cut["over"] - np.arange(SIZE) / RATE) / 1.1).clip(0, 1)
mix = np.tanh(mix * 1.05 / np.percentile(abs(mix), 99.7)) * 0.86 * fade[:, None]
# In small pieces: the encoder falls over when handed it all at once.
with sf.SoundFile(sys.argv[1], "w", RATE, 2, format="OGG", subtype="VORBIS") as song:
    for i in range(0, SIZE, RATE // 4):
        song.write(mix[i : i + RATE // 4])
rms = lambda a: 20 * np.log10(np.sqrt((a**2).mean()) + 1e-9)
for key, a, z in [("hook", 0, 7), ("pile", 7, 12), ("beat", 13.5, 31), ("hush", 32, 33.4), ("hit", 33.5, 34.5), ("home", 40, 44)]:
    print(f"{key} {rms(mix[int(a * RATE):int(z * RATE)]):.1f} dB")
