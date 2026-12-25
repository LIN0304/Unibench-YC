"""Mixes the film's sound: the voice, the music under it, and what the blocks do.

    python sound.py cues.json voice.ogg music.ogg out.wav

Needs numpy and soundfile. The music steps back while the voice speaks.
"""
import json, os, sys
import numpy as np, soundfile as sf

cues = json.load(open(sys.argv[1]))
lines = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "timeline.json")))
cut = lines["cuts"]
music, RATE = sf.read(sys.argv[3])
size = round(cues["end"] * RATE)
fit = lambda a: np.pad(a, [(0, max(0, size - len(a)))] + [(0, 0)] * (a.ndim - 1))[:size]
music = fit(music)
voice, rate = sf.read(sys.argv[2])
assert rate == RATE
voice = fit(voice)
rng = np.random.default_rng(3)
clock = lambda long: np.arange(round(long * RATE)) / RATE


def band(noise, low, high):
    """Noise between two pitches."""
    f = np.fft.rfft(noise)
    hz = np.fft.rfftfreq(len(noise), 1 / RATE)
    f *= 1 / (1 + (low / np.maximum(hz, 1)) ** 4) / (1 + (hz / high) ** 4)
    out = np.fft.irfft(f, len(noise))
    return out / abs(out).max()


touch = np.zeros((size, 2))


def add(at, sound, loud, pan=0.0):
    i = max(0, round(at * RATE))
    sound = sound[: size - i]
    touch[i : i + len(sound), 0] += sound * loud * min(1, 1 - pan)
    touch[i : i + len(sound), 1] += sound * loud * min(1, 1 + pan)


def air(at, long, loud, low=240, high=2400, lean=0.7):
    """Something large goes by: from one side to the other."""
    t = clock(long)
    shape = np.sin(np.pi * (t / long) ** lean) ** 2
    add(at, band(rng.standard_normal(len(t)), low, high) * shape, loud, -0.4)
    add(at + 0.02, band(rng.standard_normal(len(t)), low * 1.25, high * 1.25) * shape, loud, 0.4)


def hit(at, loud):
    """One low drum, felt more than heard."""
    t = clock(1.1)
    drum = np.sin(2 * np.pi * (46 * t + 62 / 9 * (1 - np.exp(-9 * t)))) * np.exp(-t * 3.6)
    drum += 0.35 * band(rng.standard_normal(len(t)), 60, 900) * np.exp(-t * 22)
    add(at, drum * np.minimum(1, t / 0.004), loud)


# The first second is a rush that slows down.
t = clock(1.7)
add(0, band(rng.standard_normal(len(t)), 180, 2600) * np.exp(-t * 2.4) * np.minimum(1, t / 0.03), 0.2, -0.25)
add(0, band(rng.standard_normal(len(t)), 260, 3200) * np.exp(-t * 2.4) * np.minimum(1, t / 0.03), 0.2, 0.25)
for at in cues["whoosh"]:
    air(at, 1.25, 0.13)
# Every block is a note, as high as its score: the page can be heard growing.
SCALE = [0, 2, 4, 7, 9]
for at, score in cues["notes"]:
    step = round(score / 100 * 14)
    pitch = 349.23 * 2 ** ((step // 5) + SCALE[step % 5] / 12)
    t = clock(0.22)
    add(at + rng.uniform(-0.012, 0.012), (np.sin(2 * np.pi * pitch * t) + 0.3 * np.sin(2 * np.pi * pitch * 4 * t) * np.exp(-t * 60)) * np.exp(-t * 24), 0.045, rng.uniform(-0.6, 0.6))
# Two prices: one heavy, one after a breath in.
hit(cut["dear"], 0.62)
t = clock(0.55)
add(cut["cheap"] - 0.55, band(rng.standard_normal(len(t)), 500, 5000) * (t / 0.55) ** 3, 0.2)
hit(cut["cheap"], 0.8)
# Thirty small coins, counted out.
for k, at in enumerate(cues["chips"]):
    t = clock(0.09)
    ring = np.sin(2 * np.pi * (1900 + 22 * k) * t) + 0.5 * np.sin(2 * np.pi * (3170 + 35 * k) * t)
    add(at, ring * np.exp(-t * 60), 0.04 + 0.01 * rng.random(), 0.45)
# The block turns, and rests on its side.
air(cues["turn"], 0.7, 0.1, 160, 1100, 1.0)
for at, loud in ((cues["turn"] + 0.62, 0.3),):
    t = clock(0.12)
    add(at, np.sin(2 * np.pi * 150 * t * np.exp(-t * 8)) * np.exp(-t * 50), loud)
# The empty places answer: hollow, once.
t = clock(0.6)
add(cues["empty"], (np.sin(2 * np.pi * 220 * t) + 0.4 * np.sin(2 * np.pi * 662 * t)) * np.exp(-t * 9) * np.minimum(1, t / 0.01), 0.1)
# Each tile closes with a click.
for at in cues["locks"]:
    t = clock(0.06)
    add(at, band(rng.standard_normal(len(t)), 900, 5200) * np.exp(-t * 150), 0.13)
hit(cues["locks"][-1], 0.45)

# How loud the voice is, a little ahead of it and a little after.
level = np.sqrt(np.convolve(voice**2, np.ones(2400) / 2400, "same"))
speaking = np.clip(level / 0.035, 0, 1)
step = 480
coarse = speaking[: size // step * step].reshape(-1, step).max(1)
held = np.array([coarse[max(0, i - 28) : i + 12].max() for i in range(len(coarse))])
held = np.convolve(np.pad(held, 12, "edge"), np.hanning(25) / np.hanning(25).sum(), "valid")
duck = np.interp(np.arange(size), np.arange(len(held)) * step, held)
# Under the voice the music is quieter, most of all where consonants live.
spectrum = np.fft.rfft(music, axis=0)
hz = np.fft.rfftfreq(size, 1 / RATE)
dip = 1 - 0.45 * np.exp(-((np.log2(np.maximum(hz, 1) / 2400)) ** 2) / 1.6)
hollow = np.fft.irfft(spectrum * dip[:, None], size, axis=0)
under = music * (1 - duck)[:, None] + hollow * duck[:, None]
under *= (0.8 - 0.56 * duck)[:, None]

mix = under + touch * 0.8 + voice[:, None] * 1.25
# Peaks bend instead of breaking.
mix = np.tanh(mix * 0.95) / np.tanh(0.95) * 0.9
sf.write(sys.argv[4], mix, RATE, subtype="PCM_16")
db = lambda a: 20 * np.log10(np.sqrt((a**2).mean()) + 1e-9)
talk = duck > 0.9
print(f"voice {db(voice[talk]):.1f} dB over music {db(under[talk]):.1f} dB")
