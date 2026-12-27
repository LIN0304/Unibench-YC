"""Lays the spoken lines on the film's clock.

    python voice.py <folder with one <id>.wav for each line> voice.ogg

Each line starts where timeline.json says. To use another voice, or your
own, record the lines as they are written there, name each after its id and
run this again. Needs numpy and soundfile.
"""
import json, os, sys
import numpy as np, soundfile as sf

here = os.path.dirname(os.path.abspath(__file__))
time = json.load(open(f"{here}/timeline.json"))
RATE = 48000
SIZE = round(time["cuts"]["over"] * RATE)
track = np.zeros(SIZE)
for line in time["lines"]:
    sound, rate = sf.read(f"{sys.argv[1]}/{line['id']}.wav")
    if sound.ndim > 1:
        sound = sound.mean(1)
    n = round(len(sound) * RATE / rate)
    f = np.fft.rfft(sound)
    f = np.pad(f, (0, max(0, n // 2 + 1 - len(f))))[: n // 2 + 1]
    sound = np.fft.irfft(f, n) * n / len(sound)
    # Every line equally loud, measured where it is spoken.
    level = np.sqrt(np.convolve(sound**2, np.ones(2400) / 2400, "same"))
    sound *= 0.1 / np.sqrt((sound[level > level.max() * 0.12] ** 2).mean())
    i = round(line["at"] * RATE)
    track[i : i + n] += sound[: SIZE - i]
# Out with the rumble; a little nearer; a little air.
hz = np.maximum(np.fft.rfftfreq(SIZE, 1 / RATE), 1)
bump = lambda at, wide, db: 10 ** (db / 20 * np.exp(-((np.log2(hz / at)) ** 2) / (2 * wide**2)))
track = np.fft.irfft(np.fft.rfft(track) / (1 + (75 / hz) ** 6) * bump(190, 0.6, 1.5) * bump(420, 0.5, -2) * bump(3600, 0.7, 2.5) * bump(9500, 0.7, 2), SIZE)
# Loud words come down, soft ones come up.
level = np.sqrt(np.convolve(track**2, np.ones(1200) / 1200, "same"))
track *= np.minimum((np.maximum(level, 0.02) / 0.1) ** -0.35, 1.6)
track *= 0.82 / abs(track).max()
with sf.SoundFile(sys.argv[2], "w", RATE, 1, format="OGG", subtype="VORBIS") as out:
    for i in range(0, SIZE, RATE // 4):
        out.write(track[i : i + RATE // 4])
