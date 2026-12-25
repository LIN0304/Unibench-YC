#!/usr/bin/env node
/*
 * Films the intro (scripts/intro/film.ts) into public/intro/, once wide and
 * once tall:
 *
 *   node scripts/build-intro.mjs            both shapes
 *   node scripts/build-intro.mjs --tall     only the one for phones
 *
 * The film's page runs on a clock this script moves, and so does the site
 * inside it, so every frame is exact on a slow machine too. A film is cut
 * into parts that are drawn side by side.
 *
 * Needs ffmpeg, Playwright's Chromium, and Python with numpy and soundfile
 * (PYTHON=… to say which). The words, their times and the cuts are in
 * scripts/intro/timeline.json, the voice in voice.ogg, and the music, which
 * scripts/intro/score.py wrote, in music.ogg.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";

const root = new URL("..", import.meta.url).pathname;
const only = process.argv.find((a) => a === "--tall" || a === "--wide");
const shapes = ["wide", "tall"].filter((s) => !only || only === `--${s}`);
const work = mkdtempSync(join(tmpdir(), "intro-"));
const out = join(root, "public/intro");
mkdirSync(out, { recursive: true });

const server = await createServer({
  root,
  logLevel: "error",
  server: { port: 0, host: "127.0.0.1", watch: null, hmr: false },
});
await server.listen();
const { port } = server.httpServer.address();

async function open(shape) {
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: shape === "tall" ? { width: 540, height: 960 } : { width: 960, height: 540 },
    deviceScaleFactor: 2,
  });
  page.on("pageerror", (error) => {
    throw error;
  });
  // The film and the site in it have no time but the one they are given.
  await page.addInitScript(() => {
    window.clock = 0;
    window.queue = [];
    performance.now = () => window.clock;
    window.requestAnimationFrame = (run) => window.queue.push(run);
    window.cancelAnimationFrame = () => {};
  });
  await page.route("**/api/**", (route) => route.abort());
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
  process.env.PYTHON ?? "python3",
  [join(root, "scripts/intro/sound.py"), join(work, "cues.json"), join(root, "scripts/intro/voice.ogg"), join(root, "scripts/intro/music.ogg"), sound],
  { stdio: "inherit" },
);

// The words for anyone who watches without sound.
const { lines } = JSON.parse(readFileSync(join(root, "scripts/intro/timeline.json"), "utf8"));
const stamp = (t) => new Date(t * 1000).toISOString().slice(11, 23);
const captions = lines.flatMap(({ at, says, ...line }) => {
  const parts = says.match(/[^.?!]+[.?!]+( |$)/g).reduce((all, text) => {
    const before = all.at(-1);
    if (before && (before + text).length <= 48) all[all.length - 1] = before + text;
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
writeFileSync(join(out, "unibench-intro.vtt"), `WEBVTT\n\n${captions.join("\n")}`);

for (const shape of shapes) {
  const began = Date.now();
  const folder = join(work, shape);
  mkdirSync(folder);
  // The site's part takes the longest and is walked to from its beginning,
  // so it is cut finest and drawn first.
  const [wake, sleep] = film.site;
  const third = (sleep - wake) / 3;
  const parts = [
    [wake + third * 2, sleep], [wake + third, wake + third * 2], [wake, wake + third],
    [sleep, film.end], [0, wake / 2], [wake / 2, wake],
  ].map((part) => part.map((t) => Math.round(t * FPS)));
  const draw = async () => {
    for (let part = parts.shift(); part; part = parts.shift()) {
      const [from, to] = part;
      const { browser, page } = await open(shape);
      if (from / FPS > wake && from / FPS < sleep)
        await page.evaluate(
          async ([wake, from, step]) => {
            for (let t = wake; t < from; t += step) {
              window.seek(t);
              await new Promise((done) => setTimeout(done, 3));
            }
          },
          [wake, (from - 0.5) / FPS, 1 / FPS],
        );
      for (let i = from; i < to; i += 1) {
        await page.evaluate((t) => window.seek(t), i / FPS);
        await page.screenshot({
          path: join(folder, `${String(i).padStart(5, "0")}.jpg`),
          type: "jpeg",
          quality: 96,
        });
      }
      await browser.close();
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, availableParallelism()) }, draw));
  const file = join(out, `unibench-intro-${shape}.mp4`);
  execFileSync("ffmpeg", [
    "-y", "-loglevel", "error",
    "-framerate", String(FPS), "-i", join(folder, "%05d.jpg"),
    "-i", sound,
    "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
    "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
    "-c:v", "libx264", "-preset", "slower", "-crf", "24", "-maxrate", "2600k", "-bufsize", "7800k", "-profile:v", "high",
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
    "-c:a", "aac", "-b:a", "128k", "-ar", "48000",
    "-movflags", "+faststart", "-shortest", file,
  ]);
  // Its last frame says it all, so that is what stands there before it plays.
  execFileSync("ffmpeg", [
    "-y", "-loglevel", "error",
    "-i", join(folder, `${String(frames - 20).padStart(5, "0")}.jpg`),
    "-vf", "scale=iw*2/3:-2", "-q:v", "4", file.replace(".mp4", ".jpg"),
  ]);
  console.log(
    `${shape}: ${frames} frames, ${(statSync(file).size / 1e6).toFixed(1)} MB, ${Math.round((Date.now() - began) / 1000)} s`,
  );
}
await server.close();
rmSync(work, { recursive: true });
