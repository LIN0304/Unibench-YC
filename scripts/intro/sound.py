"""Mixes the film's sound: the voice, the music under it, and the taps.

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


# A key: a short dry tick, never twice the same.
for start, count, step in cues["keys"]:
    for i in range(count):
        t = clock(0.03)
        add(start + i * step, band(rng.standard_normal(len(t)), 1500, 5200) * np.exp(-t * 220), 0.03 + 0.015 * rng.random(), rng.uniform(-0.2, 0.2))
# A tap: a finger on glass.
for at in cues["tap"]:
    t = clock(0.12)
    add(at, np.sin(2 * np.pi * 190 * t * np.exp(-t * 9)) * np.exp(-t * 55), 0.5)
    add(at, band(rng.standard_normal(len(t)), 900, 4200) * np.exp(-t * 170), 0.16)
# Bubbles that come while the voice speaks are only felt.
for at in cues["me"][2:] + cues["answer"]:
    t = clock(0.16)
    add(at, np.sin(2 * np.pi * (420 * t + 900 * t**2)) * np.sin(np.pi * t / 0.16) ** 2 * np.exp(-t * 14), 0.13)
# Air, where the camera flies.
for at, long, loud in ((cues["whoosh"][0] - 0.1, 1.1, 0.1), (cues["whoosh"][1], 1.7, 0.17)):
    t = clock(long)
    air = band(rng.standard_normal(len(t)), 240, 2400) * np.sin(np.pi * (t / long) ** 0.7) ** 2
    add(at, air, loud, -0.35)
    add(at + 0.02, band(rng.standard_normal(len(t)), 300, 3000) * np.sin(np.pi * (t / long) ** 0.7) ** 2, loud, 0.35)
# The question fills the screen: a breath in, then one low hit.
t = clock(0.5)
add(cut["slam"] - 0.5, band(rng.standard_normal(len(t)), 500, 5000) * (t / 0.5) ** 3, 0.17)
t = clock(1.15)
hit = np.sin(2 * np.pi * (46 * t + 62 / 9 * (1 - np.exp(-9 * t)))) * np.exp(-t * 3.4)
hit += 0.35 * band(rng.standard_normal(len(t)), 60, 900) * np.exp(-t * 22)
add(cut["slam"], hit * np.minimum(1, t / 0.004), 0.75)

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
