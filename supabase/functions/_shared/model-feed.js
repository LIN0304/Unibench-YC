/*
 * The live model feed: every model that is on a public API right now, with
 * its company, price and first day, from two public lists that need no key.
 *
 *   OpenRouter   https://openrouter.ai/api/v1/models   ~90 companies, exact listing time
 *   models.dev   https://models.dev/api.json           the makers' own APIs and own prices
 *
 * One file, no dependencies, plain JavaScript, because three runtimes share it:
 * the website's endpoint (api/new-models.js, Node), the page itself (the words
 * at the end) and the Telegram watcher (supabase/functions/model-watch, Deno).
 *
 * Rules:
 * - a price is shown only when a source states it. The maker's own price wins
 *   over OpenRouter's, which is the cheapest host's and can be far from it;
 * - a price in a unit the source does not name (speech, transcription) is left
 *   out, and "0" is never read as "free" unless the listing says free;
 * - one model is one row: the :batch, :tee and :free variants, "-latest"
 *   aliases and the same model on the other list fold into it;
 * - a maker moves a plain name to its newest version: "deepseek-v4-pro" was
 *   April's model and is now August's. So a dated version answers to its own
 *   name, and to the plain one only for a release of the same days.
 */

export const OPENROUTER_URL =
  "https://openrouter.ai/api/v1/models?output_modalities=all";
export const MODELS_DEV_URL = "https://models.dev/api.json";

/** Fewer rows than this means a broken answer, not a small catalogue. */
const MIN_OPENROUTER = 100;
const MIN_MODELS_DEV = 40;
const FETCH_TIMEOUT_MS = 12000;
const DAY_MS = 86400000;
/** Two lists that mean one release name days no further apart than this. */
const SAME_RELEASE_MS = 3 * DAY_MS;

/**
 * OpenRouter's company slugs, in the names the rest of the site uses. A
 * company goes by its newest name: xAI is SpaceXSI since October 2026.
 */
const COMPANIES = {
  alibaba: "Alibaba",
  qwen: "Alibaba",
  amazon: "Amazon",
  anthropic: "Anthropic",
  bytedance: "ByteDance",
  "bytedance-seed": "ByteDance",
  cohere: "Cohere",
  deepseek: "DeepSeek",
  google: "Google",
  meta: "Meta",
  "meta-llama": "Meta",
  microsoft: "Microsoft",
  minimax: "MiniMax",
  mistralai: "Mistral AI",
  moonshotai: "Moonshot AI",
  nvidia: "NVIDIA",
  openai: "OpenAI",
  tencent: "Tencent",
  thinkingmachines: "Thinking Machines Lab",
  "x-ai": "SpaceXSI",
  xiaomi: "Xiaomi",
  "z-ai": "Z.ai",
};

const MAIN = new Set(Object.values(COMPANIES));
/** One of the companies whose models the site shows without being asked. */
export const isMainCompany = (company) => MAIN.has(company);

/*
 * models.dev lists 300+ providers, most of which resell. These are makers'
 * own APIs. Some also host other companies' models, so those carry a pattern
 * for their own; the rest sell only their own.
 */
const MAKERS = {
  alibaba: ["Alibaba", /^(qwen|qwq|qvq|wan|happy)/i],
  anthropic: ["Anthropic"],
  cohere: ["Cohere"],
  deepseek: ["DeepSeek", /^deepseek-(?!flash$|pro$)/i],
  google: ["Google"],
  inception: ["Inception"],
  meta: ["Meta"],
  minimax: ["MiniMax", /^(minimax|m\d)/i],
  mistral: [
    "Mistral AI",
    /^(open-)?(mistral|mixtral|ministral|magistral|codestral|devstral|pixtral|voxtral)/i,
  ],
  moonshotai: ["Moonshot AI", /^(kimi|moonshot)/i],
  openai: ["OpenAI"],
  perplexity: ["Perplexity", /^(sonar|pplx)/i],
  sakana: ["Sakana AI"],
  stepfun: ["StepFun", /^step/i],
  thinkingmachines: ["Thinking Machines Lab"],
  upstage: ["Upstage", /^(solar|syn)/i],
  xai: ["SpaceXSI"],
  xiaomi: ["Xiaomi", /^mimo/i],
  zai: ["Z.ai", /^(glm|cogview|cogvideo)/i],
};

const squash = (text) =>
  text
    .toLowerCase()
    .replaceAll("+", "plus") // "Command A+" is not "Command A"
    .replace(/[^a-z0-9]/g, "");
const DATED = /-(\d{8}|\d{4}-\d{2}-\d{2})$/;
const undated = (id) => id.replace(DATED, "");

/** Text from a source, safe to store and show: one line, no controls, capped. */
const clean = (value, limit = 120) =>
  typeof value === "string"
    ? value
        // eslint-disable-next-line no-control-regex
        .replace(
          /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g,
          " ",
        )
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, limit)
    : "";

/** A price per token as dollars per million, without floating-point dust. */
function perMillion(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value) * 1e6;
  return Number.isFinite(n) && n >= 0 && n < 1e6 ? round(n) : null;
}
const round = (n) => Number(n.toFixed(n < 1 ? 6 : 4));
const dollars = (value) =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= 0 &&
  value < 1e6
    ? round(value)
    : null;
const count = (value) =>
  Number.isSafeInteger(value) && value > 0 ? value : null;

/** A day that exists: "2026-02-30" would stop the watcher's database. */
const isDay = (value) =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().startsWith(value);

const KINDS = [
  "video",
  "speech",
  "audio",
  "image",
  "transcription",
  "embeddings",
  "rerank",
  "decisions",
];
const kindOf = (outputs) =>
  KINDS.find((kind) => Array.isArray(outputs) && outputs.includes(kind)) ??
  "text";

function openRouterPrice(kind, pricing, free) {
  if (free) return { unit: "free", by: "openrouter" };
  // Speech and transcription are billed by characters or seconds, and the
  // list does not say which.
  if (kind === "speech" || kind === "transcription") return null;
  const input = perMillion(pricing.prompt);
  const output = perMillion(pricing.completion);
  const image = perMillion(pricing.image_output);
  const request = Number(pricing.request);
  const tier = Array.isArray(pricing.overrides)
    ? count(pricing.overrides[0]?.min_prompt_tokens)
    : null;
  if (input || output || image)
    return {
      unit: "tokens",
      input: input || null,
      // An embedding, a ranking or a decision has no output price of its own.
      output: output || null,
      ...(image && kind === "image" ? { image } : {}),
      ...(tier ? { tier } : {}),
      by: "openrouter",
    };
  if (Number.isFinite(request) && request > 0 && request < 1e4)
    return { unit: "request", amount: round(request), by: "openrouter" };
  return null;
}

/** OpenRouter's answer as rows. Throws when it is not the list it should be. */
export function parseOpenRouter(json) {
  const list = json?.data;
  if (!Array.isArray(list) || list.length < MIN_OPENROUTER)
    throw new Error("OpenRouter's list is missing or too short");
  const rows = new Map();
  for (const item of list) {
    const match =
      typeof item?.id === "string" &&
      /^([a-z0-9][\w.-]*)\/([\w.-]+)(?::([\w-]+))?$/i.exec(item.id);
    // "~company/x-latest" aliases do not match; a router has no price of its
    // own ("-1") and is not a model.
    if (!match || Number(item.pricing?.prompt) < 0) continue;
    const [, slug, model, variant] = match;
    const base = `${slug}/${model}`;
    if (variant && rows.has(base)) continue;
    const listed = clean(item.name).replace(/ \((free|batch|TEE)\)$/i, "");
    const split = listed.indexOf(": ");
    const company =
      COMPANIES[slug.toLowerCase()] ??
      MAKERS[slug.toLowerCase()]?.[0] ??
      (split > 0 ? listed.slice(0, split) : clean(slug));
    const canonical =
      typeof item.canonical_slug === "string"
        ? (item.canonical_slug.split("/")[1] ?? "")
        : "";
    // The undated name is another name for the model ("claude-4.5-opus" for
    // "claude-opus-4.5"), the plain name of a version ("deepseek-v4-pro" for
    // "deepseek-v4-pro-0813"), or a different model ("glm-4.6" for "glm-4.6v").
    const plain = undated(canonical);
    const rest = model.startsWith(plain) ? model.slice(plain.length) : null;
    const version = /^-[\d-]+$/.test(rest ?? "");
    const kind = kindOf(item.architecture?.output_modalities);
    const at = Number(item.created) * 1000;
    const name = split > 0 ? listed.slice(split + 2) : listed || model;
    rows.set(base, {
      id: base,
      name,
      company,
      kind,
      context: count(item.context_length),
      open: item.is_open_weight === true,
      since:
        Number.isFinite(at) && at > 0
          ? new Date(at).toISOString().replace(/:\d\d\.\d{3}Z$/, "Z")
          : null,
      price: openRouterPrice(kind, item.pricing ?? {}, variant === "free"),
      url: `https://openrouter.ai/${base}`,
      from: ["openrouter"],
      keys: keysOf(company, [
        model,
        canonical,
        rest === null ? plain : "",
        version ? "" : name,
      ]),
      ...(version ? { versionOf: keysOf(company, [plain])[0] } : {}),
    });
  }
  return [...rows.values()];
}

/** Every name the same model goes by, so either list recognises the other's. */
function keysOf(company, names) {
  const maker = squash(company);
  return [
    ...new Set(
      names
        .map(squash)
        .filter(Boolean)
        .map((name) => `${maker}/${name}`),
    ),
  ];
}

/** models.dev's answer as rows, the makers' own APIs only. */
export function parseModelsDev(json) {
  if (!json || typeof json !== "object")
    throw new Error("models.dev's list is missing");
  const rows = [];
  for (const [id, [company, own]] of Object.entries(MAKERS)) {
    const provider = Object.hasOwn(json, id) ? json[id] : null;
    for (const model of Object.values(provider?.models ?? {})) {
      const slug = typeof model?.id === "string" ? model.id : "";
      if (
        !/^[\w.-]+$/.test(slug) ||
        /-latest$/i.test(slug) ||
        (own && !own.test(slug))
      )
        continue;
      const outputs = model.modalities?.output;
      const kind = /embed/i.test(slug)
        ? "embeddings"
        : kindOf(outputs) === "audio"
          ? "speech"
          : kindOf(outputs);
      const input = dollars(model.cost?.input);
      const output = dollars(model.cost?.output);
      const since = isDay(model.release_date) ? model.release_date : null;
      const doc = clean(provider.doc, 300);
      const plain = undated(slug);
      const version = plain !== slug;
      rows.push({
        id: `${id}/${slug}`,
        name: clean(model.name) || slug,
        company,
        kind,
        context: count(model.limit?.context),
        open: model.open_weights === true,
        since,
        price:
          (input || output) && kind !== "speech" && kind !== "video"
            ? {
                unit: "tokens",
                input: input || null,
                output: output || null,
                ...(model.cost.context_over_200k ? { tier: 200000 } : {}),
                by: "maker",
              }
            : null,
        url: /^https:\/\/[^\s"'<>]+$/.test(doc) ? doc : "https://models.dev",
        from: ["models.dev"],
        keys: [
          ...keysOf(company, [slug, version ? "" : clean(model.name)]),
          // The name on that day, which stays this model's when it moves on.
          ...(since ? [`${keysOf(company, [slug])[0]}@${since}`] : []),
        ],
        ...(version ? { versionOf: keysOf(company, [plain])[0] } : {}),
      });
    }
  }
  if (rows.length < MIN_MODELS_DEV)
    throw new Error("models.dev's list is too short");
  return rows;
}

/** When a model came, as a number to sort and compare by. */
export const sinceTime = (since) => (since ? Date.parse(since) : 0) || 0;

/** The two lists as one, newest first. */
export function mergeFeeds(openRouter = [], modelsDev = []) {
  const byKey = new Map();
  const versions = new Map();
  const models = [];
  const add = ({ versionOf, ...row }) => {
    const model = { ...row, keys: [...row.keys] };
    models.push(model);
    for (const key of row.keys) if (!byKey.has(key)) byKey.set(key, model);
    if (versionOf)
      versions.set(versionOf, [...(versions.get(versionOf) ?? []), model]);
  };
  for (const row of openRouter) add(row);
  for (const row of modelsDev) {
    const apart = (model) =>
      model.since && row.since
        ? Math.abs(sinceTime(model.since) - sinceTime(row.since))
        : Infinity;
    const named = row.keys.map((key) => byKey.get(key)).find(Boolean);
    const dated = [
      byKey.get(row.versionOf),
      ...[...row.keys, row.versionOf].flatMap((key) => versions.get(key)),
    ].filter(Boolean);
    const known =
      [named, ...dated]
        .filter((model) => model && apart(model) <= SAME_RELEASE_MS)
        .sort((a, b) => apart(a) - apart(b))[0] ?? named;
    if (!known) {
      add(row);
      continue;
    }
    if (apart(known) > SAME_RELEASE_MS) {
      // The plain name now means some other version: not this one's price.
      if (dated.length) continue;
      // "fugu-max", three months later and called "Fugu Max v2": a new model
      // under the old name.
      if (
        sinceTime(row.since) > sinceTime(known.since) &&
        squash(row.name) !== squash(known.name)
      ) {
        add({
          ...row,
          id: `${row.id}@${row.since}`,
          keys: row.keys.filter((key) => !byKey.has(key)),
        });
        continue;
      }
    }
    for (const key of row.keys)
      if (!byKey.has(key) && (known === named || key.includes("@"))) {
        byKey.set(key, known);
        known.keys.push(key);
      }
    if (known.from.includes("models.dev")) continue; // a dated twin
    known.from = [...known.from, "models.dev"];
    // The maker's own price. An image model keeps the list that names its
    // image price.
    if (row.price && !known.price?.image)
      known.price = {
        ...row.price,
        ...(known.price?.tier ? { tier: known.price.tier } : {}),
      };
    known.context ??= row.context;
    // Both name the same day to within a time zone: keep the exact time. A
    // clearly earlier day means the maker had it before OpenRouter did.
    if (
      row.since &&
      (!known.since ||
        sinceTime(known.since) - sinceTime(row.since) > 2 * DAY_MS)
    )
      known.since = row.since;
  }
  return models.sort(
    (a, b) =>
      sinceTime(b.since) - sinceTime(a.since) || a.id.localeCompare(b.id),
  );
}

/**
 * Both lists, fetched together. `memory` keeps each list's last good rows
 * between calls: a list that fails is served from there and says so, and
 * models.dev (7 MB) is only sent again when it has changed.
 */
export async function loadFeed({
  fetch: get = fetch,
  memory = {},
  now = Date.now,
} = {}) {
  const read = async (name, url, parse) => {
    const last = memory[name];
    try {
      const response = await get(url, {
        headers: {
          accept: "application/json",
          ...(last?.etag ? { "if-none-match": last.etag } : {}),
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (response.status === 304 && last) {
        last.at = now();
      } else {
        if (!response.ok) throw new Error(`answered ${response.status}`);
        memory[name] = {
          rows: parse(await response.json()),
          etag: response.headers.get("etag") ?? "",
          at: now(),
        };
      }
      return { name, ok: true, at: memory[name].at };
    } catch (error) {
      return {
        name,
        ok: false,
        at: last?.at ?? null,
        error: clean(error?.message, 160) || "did not answer",
      };
    }
  };
  const sources = await Promise.all([
    read("openrouter", OPENROUTER_URL, parseOpenRouter),
    read("models.dev", MODELS_DEV_URL, parseModelsDev),
  ]);
  const rows = (name) => memory[name]?.rows ?? [];
  const models = mergeFeeds(rows("openrouter"), rows("models.dev"));
  if (!models.length)
    throw new Error(
      sources.map((source) => `${source.name}: ${source.error}`).join("; "),
    );
  return { checkedAt: new Date(now()).toISOString(), sources, models };
}

/* ------------------------------------------------------------------ words */

/** "$8", "$1.84", "$0.80", "$0.035": cents, and finer only below a dollar. */
export function money(value) {
  if (value === null || value === undefined) return "—";
  if (Number.isInteger(value)) return `$${value.toLocaleString("en")}`;
  if (value >= 1) return `$${value.toFixed(2)}`;
  const decimals = (String(value).split(".")[1] ?? "").length;
  return `$${value.toFixed(Math.min(4, Math.max(2, decimals)))}`;
}

/** "1.05M", "262K". */
export function tokens(value) {
  if (!value) return "—";
  if (value >= 1e6) return `${Number((value / 1e6).toFixed(2))}M`;
  return value >= 1000 ? `${Math.round(value / 1000)}K` : String(value);
}

/** A price in one line: "$8 in / $40 out per 1M tokens". */
export function priceWords(price) {
  if (!price) return "Price not listed";
  if (price.unit === "free") return "Free on OpenRouter";
  if (price.unit === "request") return `${money(price.amount)} per request`;
  const parts = [];
  if (price.input) parts.push(`${money(price.input)} in`);
  if (price.output) parts.push(`${money(price.output)} out`);
  if (price.image) parts.push(`${money(price.image)} image out`);
  return `${parts.join(" / ")} per 1M tokens`;
}

/** "4 min ago", "9 h ago", then the day: "Dec 21", "Dec 21, 2025". UTC days. */
export function sinceWords(since, now = Date.now()) {
  if (!since) return "Not dated";
  const time = sinceTime(since);
  const age = now - time;
  if (since.includes("T") && age >= 0 && age < DAY_MS) {
    const minutes = Math.max(1, Math.round(age / 60000));
    return minutes < 60
      ? `${minutes} min ago`
      : `${Math.round(minutes / 60)} h ago`;
  }
  const year = new Date(time).getUTCFullYear();
  return new Date(time).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    ...(year === new Date(now).getUTCFullYear() ? {} : { year: "numeric" }),
  });
}

export const KIND_WORDS = {
  text: "Text",
  image: "Image",
  video: "Video",
  speech: "Speech",
  audio: "Audio",
  transcription: "Transcription",
  embeddings: "Embeddings",
  rerank: "Rerank",
  decisions: "Decisions",
};
