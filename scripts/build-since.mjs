// Writes data/releases/since-chatgpt.json: every model that came out since
// ChatGPT, one line each, from the release ledger, Epoch AI's list and the
// newest ones typed in by hand (data/releases/additions.json). The rules of
// what counts once are src/lib/sinceChatGPT.ts.
// Usage: node scripts/build-since.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const target = `${root}data/releases/since-chatgpt.json`;
const load = (name) => JSON.parse(readFileSync(`${root}data/${name}`, "utf8"));
const ledger = load("releases/ledger.json");
const epoch = load("independent/models.json");
const additions = load("releases/additions.json");

// The module reads the file this writes: it has to be there the first time.
let current = "";
try {
  current = readFileSync(target, "utf8");
} catch {
  writeFileSync(target, '{"readAt":"","surveyedThrough":"","releases":[]}\n');
}
const server = await createServer({
  root,
  configFile: false,
  appType: "custom",
  logLevel: "error",
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
});
const { onceEach, dayOf, makerName, FIRST_DAY } = await server.ssrLoadModule(
  "/src/lib/sinceChatGPT.ts",
);
await server.close();

/** Names the ledger gives an event, a size or a copy: the models they mean. */
const NAMED = {
  "Kimi-K2-Instruct-0905": ["Kimi K2"],
  "Gemma 4 12B Unified": ["Gemma 4"],
  "MedGemma 27B multimodal": ["MedGemma"],
  "Llama 3.2 quantized 1B and 3B (QLoRA, SpinQuant)": ["Llama 3.2"],
  "Grok Imagine Video 1.5 with References": ["Grok Imagine Video 1.5"],
  "Llama 2 (7B, 13B, 70B; base and Chat)": ["Llama 2"],
  "Grok API public beta (grok-beta)": ["Grok Beta"],
  "gpt-image-2.5-flare": ["GPT-Image-2.5 Flare"],
  "gpt-image-2.5-sunburst": ["GPT-Image-2.5 Sunburst"],
  "GPT-6 in ChatGPT with Intelligent UI (reported as GPT-6 Instant)": [
    "GPT-6 Instant",
  ],
  "GPT-5.4 mini and GPT-5.4 nano": ["GPT-5.4 mini", "GPT-5.4 nano"],
  "GPT-6 Sol and GPT-6 Luna": ["GPT-6 Sol", "GPT-6 Luna"],
  "Grok 4 and Grok 4 Heavy": ["Grok 4", "Grok 4 Heavy"],
  "Llama 4 Scout and Llama 4 Maverick": ["Llama 4 Scout", "Llama 4 Maverick"],
};
const plain = (name) =>
  name
    .replace(/ ?\([^)]*\)/g, "")
    .replace(/\|/g, "/")
    .trim();
const fromLedger = ledger.models
  .filter(({ unit, placement }) => unit === "model" && placement)
  .flatMap(({ name, provider, events, placement }) => {
    const { date, sources } = events[placement.eventIndex];
    return (NAMED[name] ?? [plain(name)]).map((one) => ({
      name: one,
      maker: makerName(provider),
      date,
      day: dayOf(date),
      source: sources[0].url,
      loose: placement.check !== "confirmed",
    }));
  });
/** Epoch AI gives this one the day of the first Mistral 7B, not its own. */
const MISDATED = new Set(["Mistral 7B v0.3"]);
const epochModels = epoch.models.filter(({ name }) => !MISDATED.has(name));
const fromEpoch = epochModels.map(({ name, maker, date }) => ({
  name: plain(name).replace(/-Instruct$| IT$/, ""),
  maker: makerName(maker),
  date,
  day: dayOf(date),
  source: "",
}));
const added = additions.models.map(({ name, maker, date, source }) => ({
  ...{ name, maker: makerName(maker), date, day: dayOf(date), source },
}));
const first = {
  name: "ChatGPT (GPT-3.5)",
  maker: "OpenAI",
  date: FIRST_DAY,
  day: dayOf(FIRST_DAY),
  source: "https://openai.com/index/chatgpt/",
};
const output = `${JSON.stringify(
  {
    readAt: additions.checkedAt,
    // The makers' own pages were read up to here; Epoch AI's list goes on.
    surveyedThrough: ledger.coverage.OpenAI.surveyedThrough,
    releases: onceEach([first, ...fromLedger, ...fromEpoch, ...added]).map(
      ({ date, maker, name, source, loose }) =>
        [date, maker, name, source, ...(loose ? ["?"] : [])].join("|"),
    ),
  },
  null,
  1,
)}\n`;

if (process.argv.includes("--check")) {
  if (current !== output) {
    console.error(
      "data/releases/since-chatgpt.json is out of date; run npm run data:since",
    );
    process.exit(1);
  }
  console.log("data/releases/since-chatgpt.json is current");
} else {
  writeFileSync(target, output);
  console.log(
    `wrote data/releases/since-chatgpt.json (${output.length} bytes)`,
  );
}
