"""Writes the film's music: real instruments from a sound font.

    python score.py music.ogg

Needs fluidsynth, the MuseScore General sound font (MIT licence), and Python
with mido, numpy and soundfile. The result, music.ogg, is kept beside this
file, so filming needs none of them. 100 beats a minute; the groove starts
where the question becomes the company mark (timeline.json).
"""
import json, os, subprocess, sys, tempfile
import mido, numpy as np, soundfile as sf

here = os.path.dirname(os.path.abspath(__file__))
time = json.load(open(f"{here}/timeline.json"))
cut, BEAT = time["cuts"], 60 / time["bpm"]
FONT = os.environ.get("SOUNDFONT", "/usr/share/sounds/sf3/MuseScore_General_Full.sf3")
RATE = 48000
G = cut["mark"]  # the first bar of the groove
stems = {}


def play(stem, at, note, long, loud, channel=0):
    stems.setdefault(stem, []).append((at, note, long, loud))


N = {n: i for i, n in enumerate(["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"])}
p = lambda name: N[name[:-1]] + 12 * (int(name[-1]) + 1)
chord = lambda text: [p(n) for n in text.split()]
rng = np.random.default_rng(7)
soft = lambda v: int(np.clip(v + rng.integers(-5, 6), 1, 127))

# ---- The chat: plucked strings, curious, with room for the voice ----------
walk = [
    ("A2", "E4 A4 C5"), ("F2", "C4 F4 A4"), ("D2", "A3 D4 F4"), ("E2", "B3 E4 Ab4"),
]
for bar, (low, high) in enumerate(walk):
    b = bar * 4 * BEAT
    play("pizz", b, p(low), 0.5, 74)
    notes = chord(high)
    for beat, i in ((1, 0), (1.5, 1), (2.5, 2), (3, 1)):
        if b + beat * BEAT < cut["slam"] - 0.9:
            play("pizz", b + beat * BEAT, notes[i], 0.3, soft(58))
    if b + 2 * BEAT < cut["slam"] - 1:
        play("pizz", b + 2 * BEAT, p(low) + 12, 0.4, 56)

# ---- The groove ------------------------------------------------------------
bars = [
    ("F2", "A3 C4 E4 G4", "F"), ("C2", "G3 C4 E4 G4", "C"),
    ("G2", "G3 B3 D4 G4", "G"), ("A2", "A3 C4 E4 G4", "Am"),
    ("F2", "A3 C4 F4 G4", "F"), ("G2", "B3 D4 G4 A4", "G"),
    ("A2", "A3 C4 E4 B4", "quiet"), ("F2", "A3 C4 F4 G4", "rise"),
    ("C2", "G3 C4 E4 G4", "C"), ("F2", "A3 C4 F4 A4", "F"),
]
PUSH = [0, 0.75, 1.5, 2.5, 3.25]
for bar, (low, high, kind) in enumerate(bars):
    b = G + bar * 4 * BEAT
    notes = chord(high)
    quiet = kind in ("quiet", "rise")
    if b >= cut["over"] - 1.4:
        break
    last = b >= cut["end"] + 4 * BEAT - 0.01
    for n in notes:
        play("strings", b, n + (12 if bar in (0, 8, 9) else 0), 4 * BEAT * (1.4 if last else 1.02), 50 if quiet else 62)
    if last:
        break
    for i, push in enumerate([0, 2] if quiet else PUSH):
        for n in notes:
            play("piano", b + push * BEAT, n, 0.5 if not quiet else 1.1, soft((62 if i else 76) - (16 if quiet else 0)))
        if not quiet or i == 0:
            play("bass", b + push * BEAT, p(low), BEAT * (0.6 if not quiet else 3), soft(88 if not quiet else 62))
    # A line over it, in the gaps between the chords.
    if not quiet:
        for beat, i in ((0.5, 3), (1.25, 2), (2, 3), (3, 1), (3.5, 2)):
            play("bells", b + beat * BEAT, notes[i] + 12, 0.3, soft(44))
    # Drums rest where the score is missing.
    if bar == 0 or quiet:
        if kind == "rise":
            for i in range(8):
                play("drums", b + (2 + i / 4) * BEAT, 38, 0.1, 26 + i * 7)
            play("drums", b + 2 * BEAT, 36, 0.2, 60)
        if bar == 0:
            for beat in (0, 1.5, 2.5):
                play("drums", b + beat * BEAT, 36, 0.2, 84)
        continue
    for beat in (0, 1.5, 2, 3.25):
        play("drums", b + beat * BEAT, 36, 0.2, soft(98 if beat in (0, 2) else 74))
    for beat in (1, 3):
        play("drums", b + beat * BEAT, 39, 0.2, soft(70))
        play("drums", b + beat * BEAT, 37, 0.2, soft(48))
    for i in range(8):
        play("drums", b + i / 2 * BEAT, 42, 0.05, soft(52 if i % 2 else 36))
        play("drums", b + (i / 2 + 0.25) * BEAT, 70, 0.05, soft(24))

# The end: one last chord, let go.
b = G + 9 * 4 * BEAT
if b < cut["over"]:
    for n in chord("F2 C3 A3 C4 F4 A4"):
        play("piano", b, n, 0.9, 34)
b = cut["last"]
for n in chord("C2 G2 C3 E3 G3 C4 E4 G4 D5"):
    play("piano", b, n, 3, 74)
play("bass", b, p("C2"), 2.6, 84)
play("drums", b, 36, 0.2, 88)
play("drums", b, 49, 2, 40)

# ---- The company sound: seven notes for seven tiles ------------------------
def sign(at, step, text):
    for i, n in enumerate(chord(text)):
        play("sign", at + i * step, n, 0.7, 72 + i * 4)
        play("bells", at + i * step, n + 12, 0.7, 48 + i * 3)


sign(cut["mark"] + 0.34, 0.062, "C5 D5 F5 G5 A5 C6 E6")
sign(cut["end"], 0.09, "C5 D5 E5 G5 A5 C6 E6")

# ---- Every message has a sound that fits the chord --------------------------
timed = lambda key: {line["id"]: line["at"] for line in time["lines"]}[key]
for at, text in ((timed("friend") + 0.9, "E5 C5"), (timed("friend") + 3.05, "F5 A5"),
                 (timed("good") + 0.5, "D5 A5"), (timed("who") + 0.36, "E5 B5")):
    for i, n in enumerate(chord(text)):
        play("sign", at + i * 0.075, n, 0.25, 84)

PROGRAM = {  # program, level while it plays in dB, pan, reverb
    "pizz": (45, -23, 58, 46), "piano": (0, -20, 64, 34), "strings": (49, -28, 64, 70),
    "bass": (33, -22, 64, 6), "bells": (11, -31, 80, 60), "sign": (12, -21, 64, 44),
    "drums": (25, -23, 64, 14),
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
# The question on the full screen is held in silence.
t = np.arange(len(mix)) / RATE
hush = np.interp(t, [cut["slam"] - 0.12, cut["slam"], cut["mark"] - 0.02, cut["mark"]], [1, 0.12, 0.12, 1])
mix = mix * (fade * hush)[:, None]
mix *= 0.7 / abs(mix).max()
sf.write(sys.argv[1], mix, RATE, format="OGG", subtype="VORBIS")
