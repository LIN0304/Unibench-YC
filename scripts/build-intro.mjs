#!/usr/bin/env node
/*
 * Films the intro (scripts/intro/film.ts) into public/intro/, once wide and
 * once tall:
 *
 *   node scripts/build-intro.mjs            both shapes
 *   node scripts/build-intro.mjs --tall     only the one for phones
 *
 * Every picture is a function of its time, so every frame is exact on a slow
 * machine too, and its parts can be drawn side by side. Where something moves,
 * one picture is the mean of several moments, as in a camera.
 *
 * Needs ffmpeg, Playwright's Chromium, and Python with numpy and soundfile
 * (PYTHON=… to say which). The words, their times and the cuts are in
 * scripts/intro/timeline.json; score.py wrote music.ogg.
 */
import { execFileSync, spawn } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { once } from "node:events";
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
const python = process.env.PYTHON ?? "python3";
const timeline = JSON.parse(
  readFileSync(join(root, "scripts/intro/timeline.json"), "utf8"),
);
const ffmpeg = (...args) =>
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args.map(String)]);

/* A page sends the pixels of its frames here; each part is one encoder. */
const encoders = new Map();
const server = await createServer({
  root,
  logLevel: "error",
  server: { port: 0, host: "127.0.0.1", watch: null, hmr: false },
  plugins: [
    {
      name: "frames",
      configureServer: ({ middlewares }) =>
        void middlewares.use("/frames", async (request, answer) => {
          const { stdin } = encoders.get(request.url.slice(1));
          for await (const piece of request)
            if (!stdin.write(piece)) await once(stdin, "drain");
          // An empty body: that was the last frame.
          if (request.headers["content-length"] === "0") stdin.end();
          answer.end();
        }),
    },
  ],
});
await server.listen();
const { port } = server.httpServer.address();

const size = (shape) => (shape === "tall" ? [540, 960] : [960, 540]);
async function open(shape) {
  const browser = await chromium.launch();
  const [width, height] = size(shape);
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto(`http://127.0.0.1:${port}/scripts/intro/index.html`);
  await page.waitForFunction(() => window.filmReady);
  return { browser, page };
}

// The words for anyone who has them read out.
const stamp = (t) => new Date(t * 1000).toISOString().slice(11, 23);
writeFileSync(
  join(out, "unibench-intro.vtt"),
  `WEBVTT\n\n${timeline.lines
    .map(({ at, until, says }) => `${stamp(at)} --> ${stamp(until)}\n${says}\n`)
    .join("\n")}`,
);

for (const shape of shapes) {
  const began = Date.now();
  const first = await open(shape);
  const film = await first.page.evaluate(() => window.film);
  await first.browser.close();
  // What lands where is different in the two shapes, so each has its sound.
  const sound = join(work, `${shape}.wav`);
  writeFileSync(join(work, "cues.json"), JSON.stringify(film));
  execFileSync(
    python,
    [
      join(root, "scripts/intro/sound.py"),
      join(work, "cues.json"),
      join(root, "scripts/intro/music.ogg"),
      sound,
    ],
    { stdio: "inherit" },
  );
  const frames = Math.round(film.end * film.fps);
  const PARTS = 16;
  const parts = Array.from({ length: PARTS }, (_, i) => ({
    name: `${shape}-${String(i).padStart(2, "0")}`,
    from: Math.round((frames * i) / PARTS),
    to: Math.round((frames * (i + 1)) / PARTS),
  }));
  const names = parts.map(({ name }) => name);
  const [w, h] = size(shape).map((n) => n * 2);
  const draw = async () => {
    for (let part = parts.shift(); part; part = parts.shift()) {
      const { name, from, to } = part;
      const encoder = spawn(
        "ffmpeg",
        [
          ..."-y -loglevel error -f rawvideo -pix_fmt rgba".split(" "),
          ...["-s", `${w}x${h}`, "-framerate", String(film.fps), "-i", "-"],
          ..."-c:v libx264rgb -qp 0 -preset ultrafast".split(" "),
          ...["-threads", "1", join(work, `${name}.mkv`)],
        ],
        { stdio: ["pipe", "inherit", "inherit"] },
      );
      encoders.set(name, encoder);
      // A plain browser: Playwright would keep a copy of every frame sent.
      const browser = spawn(
        chromium.executablePath(),
        [
          ..."--headless --no-sandbox --hide-scrollbars --no-proxy-server".split(
            " ",
          ),
          `--user-data-dir=${join(work, `${name}-browser`)}`,
          `--window-size=${w / 2},${h / 2}`,
          "--remote-debugging-port=0",
          // The page is on this machine; nothing here needs the network.
          "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1",
          `http://127.0.0.1:${port}/scripts/intro/index.html?shoot=${from}-${to}&to=/frames/${name}`,
        ],
        // What it leaves behind goes with the rest of the work.
        { stdio: "ignore", env: { ...process.env, TMPDIR: work } },
      );
      const [code] = await once(encoder, "close");
      browser.kill();
      if (code) throw new Error(`the encoder of ${name} stopped: ${code}`);
    }
  };
  await Promise.all(
    Array.from({ length: Math.max(1, availableParallelism()) }, draw),
  );
  const list = join(work, `${shape}.txt`);
  writeFileSync(list, names.map((name) => `file ${name}.mkv\n`).join(""));
  const file = join(out, `unibench-intro-${shape}.mp4`);
  ffmpeg(
    ...["-f", "concat", "-i", list, "-i", sound],
    ...["-af", "loudnorm=I=-15:TP=-1.5:LRA=11"],
    // Without exact rounding the company orange arrives four levels too dark.
    "-vf",
    "scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p",
    ..."-c:v libx264 -preset slow -crf 19 -maxrate 6000k".split(" "),
    ..."-bufsize 12000k -profile:v high -colorspace bt709".split(" "),
    ..."-color_primaries bt709 -color_trc bt709".split(" "),
    ..."-c:a aac -b:a 160k -ar 48000 -movflags +faststart".split(" "),
    ...["-t", film.end, file],
  );
  // Its last frame says it all, so that is what stands there before it plays.
  ffmpeg(
    ...["-i", join(work, `${names.at(-1)}.mkv`), "-update", 1],
    ...["-vf", "scale=iw*2/3:-2", "-q:v", 3, file.replace(".mp4", ".jpg")],
  );
  console.log(
    `${shape}: ${frames} frames, ${(statSync(file).size / 1e6).toFixed(1)} MB, ${Math.round((Date.now() - began) / 1000)} s`,
  );
}
await server.close();
rmSync(work, { recursive: true });
