"""Writes the film's music: real instruments from a sound font.

    python score.py music.ogg

Needs fluidsynth, the MuseScore General sound font (MIT licence), and Python
with mido, numpy and soundfile. The result, music.ogg, is kept beside this
file, so filming needs none of them. 100 beats a minute, and every cut of
timeline.json that has a bar of its own begins on one.
"""
import json, os, subprocess, sys, tempfile
import mido, numpy as np, soundfile as sf

here = os.path.dirname(os.path.abspath(__file__))
time = json.load(open(f"{here}/timeline.json"))
cut, BEAT = time["cuts"], 60 / time["bpm"]
BAR = 4 * BEAT
FONT = os.environ.get("SOUNDFONT", "/usr/share/sounds/sf3/MuseScore_General_Full.sf3")
RATE = 48000
stems = {}


def play(stem, at, note, long, loud):
    stems.setdefault(stem, []).append((at, note, long, loud))


N = {n: i for i, n in enumerate(["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"])}
p = lambda name: N[name[:-1]] + 12 * (int(name[-1]) + 1)
chord = lambda text: [p(n) for n in text.split()]
rng = np.random.default_rng(11)
soft = lambda v: int(np.clip(v + rng.integers(-5, 6), 1, 127))

# ---- The crowd: too many of them, and a pulse that asks -----------------------
for bar, (low, high) in enumerate([("A1", "A3 C4 E4 B4"), ("F1", "A3 C4 F4 G4")]):
    b = bar * BAR
    for n in chord(high):
        play("tremolo", b, n, BAR * 1.02, 46 + bar * 16)
    play("bass", b, p(low) + 12, BAR * 0.95, 62)
    notes = chord(high)
    for i in range(16):
        # One in four is left out, so that it never sounds like a clock.
        if (i * 5 + bar) % 4 != 3:
            play("pizz", b + i * BEAT / 4, notes[(i * 3) % 4] + (12 if i % 5 == 0 else 0), 0.2, soft(44 + i + bar * 12))
for i in range(8):
    play("drums", cut["line"] - BAR / 2 + i * BEAT / 4, 38, 0.1, 22 + i * 9)

# ---- The groove ----------------------------------------------------------------
bars = [  # from cut["line"]
    ("F2", "A3 C4 E4 G4", "full"), ("C2", "G3 C4 E4 G4", "full"),
    ("A2", "A3 C4 E4 G4", "light"), ("G2", "G3 B3 D4 G4", "light"),
    ("F2", "A3 C4 F4 G4", "stop"), ("C2", "G3 C4 E4 G4", "full"),
    ("A2", "A3 C4 E4 G4", "full"), ("G2", "B3 D4 G4 A4", "full"),
    ("D2", "A3 D4 F4 C5", "empty"), ("G2", "A3 C4 D4 G4", "rise"),
    ("F2", "A3 C4 F4 A4", "home"),
]
PUSH = [0, 0.75, 1.5, 2.5, 3.25]
for bar, (low, high, kind) in enumerate(bars):
    b = cut["line"] + bar * BAR
    notes = chord(high)
    quiet = kind in ("empty", "rise")
    if kind == "stop":
        # The dearer price falls on the second beat; then nothing until the other.
        for n in notes:
            play("piano", b, n, 0.4, soft(66))
            play("piano", cut["dear"], n - 12, 0.5, 88)
        play("bass", b, p(low), BEAT * 0.8, 80)
        play("bass", cut["dear"], p(low), BEAT, 104)
        play("drums", b, 36, 0.2, 90)
        play("drums", cut["dear"], 36, 0.2, 116)
        play("drums", cut["dear"], 39, 0.2, 84)
        continue
    for n in notes:
        play("strings", b, n + (12 if kind == "home" else 0), BAR * 1.02, 46 if quiet else 60)
    if kind == "home":
        for n in notes + [p(low) + 12]:
            play("piano", b, n, BAR, 84)
        play("bass", b, p(low), BAR * 0.95, 92)
        play("drums", b, 36, 0.2, 108)
        play("drums", b, 49, 2, 52)
        for beat in (1.5, 2.5, 3.25):
            play("drums", b + beat * BEAT, 36, 0.2, 64)
        continue
    for i, push in enumerate([0, 2.5] if quiet else PUSH):
        for n in notes:
            play("piano", b + push * BEAT, n, 1.2 if quiet else 0.5, soft((60 if i else 76) - (18 if quiet else 0)))
        if not quiet or i == 0:
            play("bass", b + push * BEAT, p(low), BEAT * (3 if quiet else 0.6), soft(60 if quiet else 90))
    if quiet:
        # Where there is no score there are no drums, only the way up to the end.
        if kind == "rise":
            for i in range(8):
                play("drums", b + (2 + i / 4) * BEAT, 38, 0.1, 24 + i * 9)
        continue
    # A line over it, in the gaps between the chords.
    for beat, i in ((0.5, 3), (1.25, 2), (2, 3), (3, 1), (3.5, 2)):
        play("bells", b + beat * BEAT, notes[i] + 12, 0.3, soft(42))
    for beat in (0, 1.5, 2, 3.25):
        play("drums", b + beat * BEAT, 36, 0.2, soft(100 if beat in (0, 2) else 74))
    if kind == "full":
        for beat in (1, 3):
            play("drums", b + beat * BEAT, 39, 0.2, soft(72))
            play("drums", b + beat * BEAT, 37, 0.2, soft(48))
    for i in range(8):
        play("drums", b + i / 2 * BEAT, 42, 0.05, soft(52 if i % 2 else 36))
        play("drums", b + (i / 2 + 0.25) * BEAT, 70, 0.05, soft(24))

# The other price: everything at once.
for n in chord("C3 G3 C4 E4 G4 C5"):
    play("piano", cut["cheap"], n, 1.1, 92)
play("drums", cut["cheap"], 49, 1.6, 58)

# The end: one last chord, let go.
b = cut["last"]
for n in chord("C2 G2 C3 E3 G3 C4 E4 G4 D5"):
    play("piano", b, n, 3, 74)
play("bass", b, p("C2"), 2.4, 84)
play("drums", b, 36, 0.2, 88)
play("drums", b, 49, 2, 40)

# ---- The company sound: seven notes, one for each tile as it closes ------------
# (film.ts: `shut`)
for i, n in enumerate(chord("C5 D5 F5 G5 A5 C6 E6")):
    at = cut["mark"] + 0.29 + i * 0.0875
    play("sign", at, n, 0.8, 80 + i * 5)
    play("bells", at, n + 12, 0.8, 52 + i * 4)

PROGRAM = {  # program, level while it plays in dB, pan, reverb
    "pizz": (45, -25, 58, 46), "tremolo": (44, -28, 64, 70), "piano": (0, -20, 64, 34),
    "strings": (49, -28, 64, 70), "bass": (33, -22, 64, 6), "bells": (11, -31, 80, 60),
    "sign": (12, -19, 64, 44), "drums": (25, -22, 64, 14),
}
mix = None
with tempfile.TemporaryDirectory() as work:
    for stem, notes in stems.items():
        program, level, pan, wet = PROGRAM[stem]
        channel = 9 if stem == "drums" else 0
        track = mido.MidiTrack()
        song = mido.MidiFile(ticks_per_beat=960, tracks=[track])
        track.append(mido.MetaMessage("set_tempo", tempo=500000))
        tick = lambda s: round(s * 1920)
        events = [(0, mido.Message("program_change", channel=channel, program=program))]
        for control, value in ((7, 100), (10, pan), (91, wet)):
            events.append((0, mido.Message("control_change", channel=channel, control=control, value=value)))
        for at, note, long, loud in notes:
            events.append((tick(at) + 1, mido.Message("note_on", channel=channel, note=note, velocity=int(loud))))
            events.append((tick(at + long), mido.Message("note_off", channel=channel, note=note)))
        now = 0
        for at, message in sorted(events, key=lambda e: e[0]):
            track.append(message.copy(time=at - now))
            now = at
        song.save(f"{work}/{stem}.mid")
        subprocess.run(["fluidsynth", "-ni", "-g", "0.7", "-r", str(RATE), "-F", f"{work}/{stem}.wav", FONT, f"{work}/{stem}.mid"],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        sound, _ = sf.read(f"{work}/{stem}.wav")
        size = round(cut["over"] * RATE)
        sound = np.pad(sound, ((0, max(0, size - len(sound))), (0, 0)))[:size]
        blocks = np.sqrt((sound[: size // 4800 * 4800].reshape(-1, 9600) ** 2).mean(1))
        loud = np.sqrt((blocks[blocks > blocks.max() * 0.15] ** 2).mean())
        sound = sound * 10 ** (level / 20) / loud
        print(f"{stem:8} {len(notes):4} notes  peak {abs(sound).max():.2f}")
        mix = sound if mix is None else mix + sound

fade = np.ones(len(mix))
fade[-RATE:] = np.linspace(1, 0, RATE) ** 1.5
# Before the second price everything holds its breath.
t = np.arange(len(mix)) / RATE
hush = np.interp(t, [cut["dear"] + 0.5, cut["dear"] + 0.95, cut["cheap"] - 0.02, cut["cheap"]], [1, 0.08, 0.08, 1])
mix = mix * (fade * hush)[:, None]
mix *= 0.7 / abs(mix).max()
sf.write(sys.argv[1], mix, RATE, format="OGG", subtype="VORBIS")
