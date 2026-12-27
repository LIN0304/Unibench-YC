"""Mixes the film's sound: the voice, the music under it, and what is touched.

    python sound.py cues.json voice.ogg music.ogg out.wav

Needs numpy and soundfile. The music steps back while the voice speaks.
"""
import json, sys
import numpy as np, soundfile as sf

cues = json.load(open(sys.argv[1]))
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
    sound = sound[: max(0, size - i)]
    touch[i : i + len(sound), 0] += sound * loud * min(1, 1 - pan)
    touch[i : i + len(sound), 1] += sound * loud * min(1, 1 + pan)


def drop(pitch, long, bend=0.0):
    """A small round sound, like a stone on wood."""
    t = clock(long)
    turn = pitch * t + pitch * bend * (1 - np.exp(-60 * t)) / 60
    return (np.sin(2 * np.pi * turn) + 0.25 * np.sin(2 * np.pi * 2.76 * turn) * np.exp(-t * 90)) * np.exp(-t * 7 / long) * np.minimum(1, t / 0.001)


# A dollar is a drop; each a little higher than the last.
for i, at in enumerate(cues["coins"]):
    add(at, drop(330 * 2 ** (i / 15), 0.09, 0.5), 0.15, 0.5 * (i % 5 - 2) / 2)
# A model counted is a tick.
for i, at in enumerate(cues["ticks"]):
    t = clock(0.03)
    add(at, band(rng.standard_normal(len(t)), 2200, 7600) * np.exp(-t * 260), 0.16, 0.5 * (i % 8 - 3.5) / 3.5)
    add(at, drop(520 * 2 ** (i / 38), 0.05), 0.07)
# Each tile locks.
for at in cues["locks"]:
    t = clock(0.07)
    add(at, band(rng.standard_normal(len(t)), 700, 4800) * np.exp(-t * 120), 0.2)
    add(at, drop(196, 0.1, 0.8), 0.22)
# A finger on glass.
for at in cues["taps"]:
    t = clock(0.05)
    add(at - 0.01, band(rng.standard_normal(len(t)), 500, 3800) * np.exp(-t * 170), 0.34)
    add(at - 0.01, drop(262, 0.08, 1.0), 0.3)

# How loud the voice is, a little ahead of it and a little after.
level = np.sqrt(np.convolve(voice**2, np.ones(2400) / 2400, "same"))
speaking = np.clip(level / 0.035, 0, 1)
step = 480
coarse = speaking[: size // step * step].reshape(-1, step).max(1)
held = np.array([coarse[max(0, i - 24) : i + 8].max() for i in range(len(coarse))])
held = np.convolve(np.pad(held, 10, "edge"), np.hanning(21) / np.hanning(21).sum(), "valid")
duck = np.interp(np.arange(size), np.arange(len(held)) * step, held)
# Under the voice the music is quieter, most of all where consonants live.
hz = np.fft.rfftfreq(size, 1 / RATE)
dip = 1 - 0.5 * np.exp(-((np.log2(np.maximum(hz, 1) / 2200)) ** 2) / 1.8)
hollow = np.fft.irfft(np.fft.rfft(music, axis=0) * dip[:, None], size, axis=0)
under = music * (1 - duck)[:, None] + hollow * duck[:, None]
under *= (0.64 - 0.42 * duck)[:, None]

mix = under + touch * 0.62 + voice[:, None] * 1.3
# Peaks bend instead of breaking.
mix = np.tanh(mix * 0.95) / np.tanh(0.95) * 0.9
sf.write(sys.argv[4], mix, RATE, subtype="PCM_16")
db = lambda a: 20 * np.log10(np.sqrt((a**2).mean()) + 1e-9)
talk = duck > 0.9
print(f"voice {db(voice[talk] * 1.3):.1f} dB over music {db(under[talk]):.1f} dB")
