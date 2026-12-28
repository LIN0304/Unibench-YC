"""Mixes the film's sound: the music, and everything that lands, locks or is pressed.

    python sound.py cues.json music.ogg out.wav

Needs numpy and soundfile. The cues are the film's own: every thud is a name
that landed in the picture.
"""
import json, os, sys
import numpy as np, soundfile as sf

cues = json.load(open(sys.argv[1]))
cut = json.load(open(f"{os.path.dirname(os.path.abspath(__file__))}/timeline.json"))["cuts"]
music, RATE = sf.read(sys.argv[2])
size = round(cues["end"] * RATE)
music = np.pad(music, [(0, max(0, size - len(music))), (0, 0)])[:size]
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


def click(long, low, high, fast):
    t = clock(long)
    return band(rng.standard_normal(len(t)), low, high) * np.exp(-t * fast)


# What lands: the harder, the louder and the lower. Never two in one breath.
wide = max(hit["x"] for hit in cues["hits"])
last = -1
for hit in sorted(cues["hits"], key=lambda hit: hit["at"]):
    if hit["at"] - last < 0.028:
        continue
    last = hit["at"]
    hard = min(1, hit["hard"] / 1100)
    pan = 0.7 * (hit["x"] / wide * 2 - 1)
    add(hit["at"], drop(340 - 170 * hard + 40 * rng.random(), 0.07 + 0.06 * hard, 0.7), 0.1 + 0.3 * hard, pan)
    add(hit["at"], click(0.04, 700, 5200, 190), 0.05 + 0.16 * hard, pan)
# A model counted is a tick.
for i, at in enumerate(cues["ticks"]):
    add(at, click(0.03, 2200, 7600, 260), 0.15, 0.5 * (i % 8 - 3.5) / 3.5)
    add(at, drop(620, 0.04), 0.07)
# Each half dollar is a drop, a little higher than the last.
for i, at in enumerate(cues["coins"]):
    add(at, drop(330 * 2 ** (i / 20), 0.09, 0.5), 0.26, 0.5 * (i % 5 - 2) / 2)
    add(at, click(0.03, 1800, 7000, 240), 0.1)
# Each square locks.
for at in cues["locks"]:
    add(at, click(0.07, 700, 4800, 120), 0.3)
    add(at, drop(196, 0.1, 0.8), 0.3)
# A key goes down, and comes up again.
for at in cues["taps"]:
    add(at - 0.01, click(0.06, 400, 3600, 130), 0.5)
    add(at - 0.01, drop(150, 0.12, 1.4), 0.55)
    add(at + 0.09, click(0.03, 1500, 6500, 240), 0.16)
# What pops open runs up in pitch.
for at in cues["pops"]:
    t = clock(0.09)
    add(at, np.sin(2 * np.pi * (420 * t + 2600 * t**2)) * np.exp(-t * 32) * np.minimum(1, t / 0.002), 0.26)
# The air of every cut, from one side to the other.
for i, at in enumerate([cut["count"], cut["name"] + 0.3, cut["blocks"] - 0.08, cut["pair"] + 0.08, cut["price"] + 0.25, cut["check"] + 0.25, cut["end"] + 0.25]):
    t = clock(0.6)
    x = (t - 0.3) / 0.13
    wash = band(rng.standard_normal(len(t)), 350, 4200) * np.exp(-(x**2) / 2)
    side = (-1) ** i * np.clip(x / 3, -1, 1)
    j = round((at - 0.3) * RATE)
    touch[j : j + len(t)] += np.stack([wash * (1 - side), wash * (1 + side)], 1)[: size - j] * 0.13

mix = music * 0.72 + touch * 0.8
# Peaks bend instead of breaking.
mix = np.tanh(mix * 0.95) / np.tanh(0.95) * 0.9
sf.write(sys.argv[3], mix, RATE, subtype="PCM_16")
db = lambda a: 20 * np.log10(np.sqrt((a**2).mean()) + 1e-9)
print(f"music {db(music * 0.72):.1f} dB, touch {db(touch * 0.8):.1f} dB, {len(cues['hits'])} landings")
