#!/usr/bin/env node
/*
 * Films the intro (scripts/intro/film.ts) into public/intro/, once wide and
 * once tall:
 *
 *   node scripts/build-intro.mjs            both shapes
 *   node scripts/build-intro.mjs --tall     only the one for phones
 *
 * First the site itself is filmed being used (scripts/intro/takes.mjs), from
 * the last build: run `npm run build` before this. FOOTAGE=folder keeps those
 * pictures and uses them again. Then the film is drawn around them. Every
 * picture is a function of its time, so every frame is exact on a slow
 * machine too, and its parts can be drawn side by side. Where things fly, one
 * picture is the mean of several moments, as in a camera.
 *
 * Needs ffmpeg, Playwright's Chromium, and Python with numpy, pillow and
 * soundfile (PYTHON=… to say which). The words, their times and the cuts are
 * in scripts/intro/timeline.json; voice.py laid out voice.ogg and score.py
 * wrote music.ogg.
 */
import { execFileSync } from "node:child_process";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { createServer, preview } from "vite";
import { TAKES, shoot } from "./intro/takes.mjs";

const root = new URL("..", import.meta.url).pathname;
const only = process.argv.find((a) => a === "--tall" || a === "--wide");
const shapes = ["wide", "tall"].filter((s) => !only || only === `--${s}`);
const work = mkdtempSync(join(tmpdir(), "intro-"));
const out = join(root, "public/intro");
mkdirSync(out, { recursive: true });

const python = process.env.PYTHON ?? "python3";
const timeline = JSON.parse(
  readFileSync(join(root, "scripts/intro/timeline.json"), "utf8"),
);

/* ---- The site, being used ---- */
const footage = process.env.FOOTAGE ?? join(work, "footage");
const missing = shapes.flatMap((shape) =>
  Object.keys(TAKES)
    .map((name) => ({ shape, name, folder: join(footage, shape, name) }))
    .filter(({ folder }) => !existsSync(join(folder, "hand.json"))),
);
if (missing.length) {
  const site = await preview({
    root,
    logLevel: "error",
    preview: { port: 0, host: "127.0.0.1" },
  });
  const address = `http://127.0.0.1:${site.httpServer.address().port}`;
  const one = async () => {
    for (let take = missing.shift(); take; take = missing.shift()) {
      const browser = await chromium.launch();
      const { from, to } = timeline.takes[take.name];
      mkdirSync(take.folder, { recursive: true });
      await shoot({ browser, site: address, ...take, from, to });
      await browser.close();
      console.log(`filmed the site: ${take.shape} ${take.name}`);
    }
  };
  await Promise.all([one(), one(), one()]);
  await site.close();
}

const server = await createServer({
  root,
  logLevel: "error",
  server: { port: 0, host: "127.0.0.1", watch: null, hmr: false },
  plugins: [
    {
      name: "footage",
      configureServer: ({ middlewares }) =>
        void middlewares.use("/footage", (request, answer) => {
          const file = join(footage, request.url.split("?")[0]);
          answer.setHeader(
            "content-type",
            file.endsWith("json") ? "application/json" : "image/jpeg",
          );
          createReadStream(file)
            .on("error", () => answer.writeHead(404).end())
            .pipe(answer);
        }),
    },
  ],
});
await server.listen();
const { port } = server.httpServer.address();

async function open(shape) {
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport:
      shape === "tall"
        ? { width: 540, height: 960 }
        : { width: 960, height: 540 },
    deviceScaleFactor: 2,
  });
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto(`http://127.0.0.1:${port}/scripts/intro/index.html`);
  await page.waitForFunction(() => window.filmReady);
  await page.evaluate(() => window.filmReady);
  return { browser, page };
}

const first = await open(shapes[0]);
const film = await first.page.evaluate(() => window.film);
await first.browser.close();
writeFileSync(join(work, "cues.json"), JSON.stringify(film));
const FPS = film.fps;
const frames = Math.round(film.end * FPS);
const sound = join(work, "sound.wav");
execFileSync(
  python,
  [
    join(root, "scripts/intro/sound.py"),
    join(work, "cues.json"),
    join(root, "scripts/intro/voice.ogg"),
    join(root, "scripts/intro/music.ogg"),
    sound,
  ],
  { stdio: "inherit" },
);

// The words for anyone who watches without sound.
const stamp = (t) => new Date(t * 1000).toISOString().slice(11, 23);
const captions = timeline.lines.flatMap(({ at, says, ...line }) => {
  const parts = says.match(/[^.?!]+[.?!]+( |$)/g).reduce((all, text) => {
    const before = all.at(-1);
    if (before && (before + text).length <= 48)
      all[all.length - 1] = before + text;
    else all.push(text);
    return all;
  }, []);
  let start = at;
  return parts.map((text) => {
    const from = start;
    start += (line.for * text.length) / says.length;
    return `${stamp(from)} --> ${stamp(start)}\n${text.trim()}\n`;
  });
});
writeFileSync(
  join(out, "unibench-intro.vtt"),
  `WEBVTT\n\n${captions.join("\n")}`,
);

for (const shape of shapes) {
  const began = Date.now();
  const folder = join(work, shape);
  mkdirSync(folder);
  const PARTS = 12;
  const parts = Array.from({ length: PARTS }, (_, i) =>
    [i, i + 1].map((k) => Math.round((frames * k) / PARTS)),
  );
  const draw = async () => {
    for (let part = parts.shift(); part; part = parts.shift()) {
      const [from, to] = part;
      const { browser, page } = await open(shape);
      for (let i = from; i < to; i += 1) {
        const name = join(folder, String(i).padStart(5, "0"));
        // The shutter is open for half the time between two pictures.
        const looks = Math.max(
          1,
          ...film.flying
            .filter(([a, b]) => i / FPS >= a - 1e-6 && i / FPS < b)
            .map(([, , many]) => many),
        );
        for (let k = 0; k < looks; k += 1) {
          await page.evaluate(
            (t) => window.seek(t),
            Math.min(film.end - 1e-3, (i + (0.5 * k) / looks) / FPS),
          );
          await page.screenshot({
            path: looks > 1 ? `${name}.${k}.jpg` : `${name}.jpg`,
            type: "jpeg",
            quality: 96,
          });
        }
      }
      await browser.close();
    }
  };
  await Promise.all(
    Array.from({ length: Math.max(1, availableParallelism()) }, draw),
  );
  execFileSync(python, [join(root, "scripts/intro/shutter.py"), folder]);
  const file = join(out, `unibench-intro-${shape}.mp4`);
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-framerate",
    String(FPS),
    "-i",
    join(folder, "%05d.jpg"),
    "-i",
    sound,
    "-af",
    "loudnorm=I=-16:TP=-1.5:LRA=11",
    // Without exact rounding the company orange arrives four levels too dark.
    "-vf",
    "scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p",
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    "22",
    "-maxrate",
    "4600k",
    "-bufsize",
    "9200k",
    "-profile:v",
    "high",
    "-colorspace",
    "bt709",
    "-color_primaries",
    "bt709",
    "-color_trc",
    "bt709",
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-ar",
    "48000",
    "-movflags",
    "+faststart",
    "-shortest",
    file,
  ]);
  // Its last frame says it all, so that is what stands there before it plays.
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-i",
    join(folder, `${String(frames - 20).padStart(5, "0")}.jpg`),
    "-vf",
    "scale=iw*2/3:-2",
    "-q:v",
    "4",
    file.replace(".mp4", ".jpg"),
  ]);
  console.log(
    `${shape}: ${frames} frames, ${(statSync(file).size / 1e6).toFixed(1)} MB, ${Math.round((Date.now() - began) / 1000)} s`,
  );
}
await server.close();
rmSync(work, { recursive: true });
