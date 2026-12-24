/*
 * Every screen of the Telegram bot, one function each.
 *
 * A screen has an address, such as "models:text:0". The bot (model-watch) and
 * the picture (the website's /api/card) both call screen() with it, so the
 * words and the picture under one message always say the same:
 *
 *   title, line, art, foot   what api/_lib/draw.js draws, in the site's style
 *   text                     the words under the picture, as Telegram HTML
 *   list                     the picture's rows in words, for when there is no picture
 *   keys                     rows of buttons: [label, address] or [label, https://…]
 *
 * An address is also a button's callback data, so it stays within 64 bytes.
 * Pictures are public: a screen never draws words that come from its address.
 */
import {
  KIND_WORDS,
  money,
  priceWords,
  sinceTime,
  sinceWords,
  tokens,
} from "./model-feed.js";

export const SITE = "https://unibench-yc.vercel.app";
const page = (view) => `${SITE}/dashboard?view=${view}`;
const ROWS = 6;
const MAKERS_ROWS = 8;
/** New models in one message, when more than a few come at once. */
export const DIGEST = 8;
const DAY_MS = 86400000;
const CREDIT = "Epoch AI, CC BY 4.0";
const LISTS = "OpenRouter, models.dev";

/* ---------------------------------------------------------------- helpers */

export const escape = (text) =>
  String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const cut = (text, most) =>
  text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text;
const n = (value) => value.toLocaleString("en-US");
const many = (count, one, more = `${one}s`) =>
  `${n(count)} ${count === 1 ? one : more}`;
const link = (url, text) => `<a href="${escape(url)}">${escape(text)}</a>`;
const day = (date) =>
  new Date(date).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  });
/** The reader's own time zone where Telegram can, UTC where it cannot. */
export const when = (since) =>
  since.includes("T")
    ? `<tg-time unix="${Date.parse(since) / 1000}" format="Dt">${day(since)}, ${since.slice(11, 16)} UTC</tg-time>`
    : day(since);

/** A short, steady name for a button (cyrb53, base 36). */
export function keyOf(text) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a =
    Math.imul(a ^ (a >>> 16), 2246822507) ^
    Math.imul(b ^ (b >>> 13), 3266489909);
  b =
    Math.imul(b ^ (b >>> 16), 2246822507) ^
    Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** "$8 / $40", or the price in words when it is not per token. */
const priceShort = (price) =>
  price?.unit === "tokens" && price.input && price.output
    ? `${money(price.input)} / ${money(price.output)}`
    : price?.unit === "free"
      ? "Free"
      : price
        ? priceWords(price).replace(" per 1M tokens", "")
        : "Not listed";
const whose = (model) =>
  model.price?.by === "maker"
    ? ` (${model.company}'s own price)`
    : model.price && model.price.unit !== "free"
      ? " (on OpenRouter)"
      : "";

const modelLine = (model) =>
  `${link(model.url, cut(model.name, 48))}, ${escape(cut(model.company, 24))}: ${escape(priceShort(model.price))}`;
const modelRow = (now) => (model) => ({
  company: model.company,
  name: model.name,
  note: [
    model.company,
    ...(model.kind === "text" ? [] : [KIND_WORDS[model.kind].toLowerCase()]),
    sinceWords(model.since, now),
  ].join(", "),
  value: priceShort(model.price),
  quiet: !model.price,
});
const modelKeys = (models) =>
  pairs(
    models.map((model) => [cut(model.name, 26), `model:${keyOf(model.id)}`]),
  );
const pairs = (keys, wide = 2) =>
  Array.from({ length: Math.ceil(keys.length / wide) }, (_, row) =>
    keys.slice(row * wide, (row + 1) * wide),
  );
const tick = (on, label) => (on ? `✓ ${label}` : label);

/** One page of a list, and the keys that turn it. */
function paged(list, asked, size, address, [back, on] = ["Newer", "Older"]) {
  const pages = Math.max(1, Math.ceil(list.length / size));
  const at = Math.min(Math.max(0, Math.trunc(Number(asked)) || 0), pages - 1);
  return {
    items: list.slice(at * size, (at + 1) * size),
    part: (at + 1) / pages,
    of: pages > 1 ? `Page ${at + 1} of ${pages}. ` : "",
    turn: [
      ...(at > 0 ? [[`‹ ${back}`, `${address}:${at - 1}`]] : []),
      ...(at < pages - 1 ? [[`${on} ›`, `${address}:${at + 1}`]] : []),
    ],
  };
}

/** The models whose name and company hold every one of the words. */
export function search(models, words) {
  const said = words
    .toLowerCase()
    .split(/[^a-z0-9.+]+/)
    .filter(Boolean);
  return models.filter((model) => {
    const name = `${model.name} ${model.company}`.toLowerCase();
    return said.length && said.every((word) => name.includes(word));
  });
}

/** Companies with their models, most models first. */
function makers(models) {
  const all = new Map();
  for (const model of models)
    all.set(model.company, [...(all.get(model.company) ?? []), model]);
  return [...all]
    .map(([company, own]) => ({ company, models: own }))
    .sort(
      (a, b) =>
        b.models.length - a.models.length || a.company.localeCompare(b.company),
    );
}

const perToken = (model) =>
  model.kind === "text" &&
  model.price?.unit === "tokens" &&
  model.price.input &&
  model.price.output;

/** Models that came in each of the last `count` spans of `days`, oldest first. */
function spans(models, count, days, now) {
  const end = Math.floor(now / DAY_MS) + 1;
  const all = Array.from({ length: count }, (_, i) => ({
    label: day((end - (count - i) * days) * DAY_MS),
    members: [],
  }));
  for (const model of models) {
    if (!model.since) continue;
    const ago = end - 1 - Math.floor(sinceTime(model.since) / DAY_MS);
    const at = count - 1 - Math.floor(ago / days);
    if (ago >= 0 && at >= 0) all[at].members.push(model.company);
  }
  return all;
}

const MENU = [["All commands", "start"]];

/* ---------------------------------------------------------------- screens */

const screens = {
  /** The menu; "start:linked" greets the chat that was just connected. */
  start({ feed }, [how]) {
    const { models } = feed;
    const companies = makers(models).length;
    return {
      place: "Menu",
      title: "Every new model, live.",
      line: `${many(models.length, "model")} from ${companies} companies. One square is one of them.`,
      art: { type: "disc", squares: models.map((model) => model.company) },
      foot: LISTS,
      text: [
        how === "linked" ? "<b>Connected</b>" : "<b>UniBench</b>",
        "You get a message for every new AI model on a public API. The lists are read every minute.",
        "",
        ...COMMANDS.slice(0, -1).map(([name, words]) => `/${name}  ${words}`),
        "",
        "Or type a name, such as <i>claude</i>.",
      ].join("\n"),
      keys: [
        [
          ["Models", "models:all:0"],
          ["Companies", "companies:0"],
        ],
        [
          ["Benchmarks", "tests:0"],
          ["Charts", "chart:weeks"],
        ],
        [
          ["Sites", "sites"],
          ["Alerts", "alerts"],
        ],
      ],
    };
  },

  models({ feed, now }, [kind = "all", asked]) {
    const kinds = ["all", "text", "image", "video", "speech", "embeddings"];
    if (!kinds.includes(kind)) return null;
    const list = feed.models.filter((m) => kind === "all" || m.kind === kind);
    const { items, part, of, turn } = paged(
      list,
      asked,
      ROWS,
      `models:${kind}`,
    );
    const word = kind === "all" ? "" : `${KIND_WORDS[kind].toLowerCase()} `;
    return {
      place: "Models",
      title:
        kind === "all" ? "The newest models." : `The newest ${word}models.`,
      line: "Input / output price, in US dollars per 1M tokens.",
      art: { type: "rows", rows: items.map(modelRow(now)) },
      part,
      foot: LISTS,
      text: [
        `<b>${n(list.length)} ${word}models, newest first</b>`,
        `${of}Press one for its card.`,
      ].join("\n"),
      list: items.map(modelLine),
      keys: [
        ...modelKeys(items),
        turn,
        ...pairs(
          kinds.map((k) => [
            tick(k === kind, k === "all" ? "All" : KIND_WORDS[k]),
            `models:${k}:0`,
          ]),
          3,
        ),
      ],
    };
  },

  /** One model; "model:<key>:new" is the message that announces it. */
  model({ feed }, [key, how]) {
    const news = how === "new";
    const model = feed.models.find((m) => keyOf(m.id) === key);
    if (!model) return null;
    const { price, company, kind } = model;
    const own = feed.models.filter((m) => m.company === company);
    const priced = feed.models.filter(perToken);
    const dearer = perToken(model)
      ? priced.filter((m) => m.price.output > price.output).length
      : 0;
    const type = KIND_WORDS[kind] ?? kind;
    return {
      place: news ? "New model" : "Model",
      title: cut(model.name, 60),
      company,
      line: perToken(model)
        ? `Cheaper output than ${n(dearer)} of ${n(priced.length)} priced text models.`
        : own.length > 1
          ? `One of ${n(own.length)} models from ${company}.`
          : `The only model from ${company}.`,
      figures: [
        ...(price?.unit === "tokens"
          ? [
              ...(price.input ? [[money(price.input), "input"]] : []),
              ...(price.output ? [[money(price.output), "output"]] : []),
              ...(price.image ? [[money(price.image), "image out"]] : []),
            ].slice(0, 2)
          : [
              [
                priceShort(price).replace(" per request", ""),
                price?.unit === "request" ? "per request" : "price",
              ],
            ]),
        model.context ? [tokens(model.context), "context"] : [type, "type"],
      ],
      art: perToken(model)
        ? {
            type: "prices",
            at: price.output,
            company,
            all: priced.map((m) => m.price.output),
          }
        : {
            type: "disc",
            squares: feed.models.map((m) => m.company),
            mark: feed.models.indexOf(model),
          },
      foot: model.from.includes("models.dev") ? LISTS : "OpenRouter",
      text: [
        `<b>${news ? "New model: " : ""}${escape(model.name)}</b>`,
        `${escape(company)}, ${escape(type.toLowerCase())}${model.open ? ", open weights" : ""}`,
        "",
        escape(priceWords(price) + whose(model)),
        ...(price?.tier
          ? [`Costs more above ${tokens(price.tier)} prompt tokens`]
          : []),
        ...(model.context
          ? [`${tokens(model.context)} tokens of context`]
          : []),
        ...(model.since ? [`On an API since ${when(model.since)}`] : []),
      ].join("\n"),
      keys: [
        [
          ["Open listing", model.url],
          [cut(`More from ${company}`, 26), `company:${keyOf(company)}:0`],
        ],
        [["Newest models", "models:all:0"], ...MENU],
      ],
    };
  },

  /** Several new models in one message. */
  new({ feed, now }, [keys = ""]) {
    const asked = keys.split(".").slice(0, DIGEST);
    const items = asked
      .map((key) => feed.models.find((model) => keyOf(model.id) === key))
      .filter(Boolean);
    if (!items.length) return null;
    return {
      place: "New models",
      title: `${many(items.length, "new model")}.`,
      line: "Input / output price, in US dollars per 1M tokens.",
      art: { type: "rows", rows: items.map(modelRow(now)) },
      foot: LISTS,
      text: [
        `<b>${many(items.length, "new model")}</b>`,
        escape(items.map((m) => cut(m.name, 40)).join(", ")),
      ].join("\n"),
      list: items.map(modelLine),
      keys: [...modelKeys(items), [["Newest models", "models:all:0"], ...MENU]],
    };
  },

  find({ feed, now }, [words = "", asked]) {
    const hits = search(feed.models, words);
    if (!hits.length)
      return {
        text: [
          words
            ? `<b>No model called “${escape(words)}”</b>`
            : "<b>Type a model's name</b>",
          "Try a shorter name, or a company, such as <i>gemini</i> or <i>mistral</i>.",
        ].join("\n"),
        keys: [
          [
            ["Newest models", "models:all:0"],
            ["Companies", "companies:0"],
          ],
        ],
      };
    const { items, part, of, turn } = paged(hits, asked, ROWS, `find:${words}`);
    return {
      place: "Search",
      title: `${many(hits.length, "model")} found.`,
      line: "Input / output price, in US dollars per 1M tokens.",
      art: { type: "rows", rows: items.map(modelRow(now)) },
      part,
      foot: LISTS,
      text: [
        `<b>${many(hits.length, "model")} for “${escape(words)}”</b>`,
        `${of}Newest first.`,
      ].join("\n"),
      list: items.map(modelLine),
      keys: [
        ...modelKeys(items),
        turn,
        [["Newest models", "models:all:0"], ...MENU],
      ],
    };
  },

  companies({ feed, now }, [asked]) {
    const list = makers(feed.models);
    const { items, part, of, turn } = paged(
      list,
      asked,
      MAKERS_ROWS,
      "companies",
      ["Larger", "Smaller"],
    );
    return {
      place: "Companies",
      title: "Who makes them.",
      line: "One square is one model you can call today.",
      art: {
        type: "tiles",
        most: list[0].models.length,
        rows: items.map(({ company, models }) => ({
          name: company,
          members: models.map(() => company),
        })),
      },
      part,
      foot: LISTS,
      text: [
        `<b>${n(list.length)} companies, most models first</b>`,
        `${of}Press one for its models, or type its name.`,
      ].join("\n"),
      list: items.map(
        ({ company, models }) =>
          `${escape(company)}: ${many(models.length, "model")}, newest ${escape(sinceWords(models[0].since, now))}`,
      ),
      keys: [
        ...pairs(
          items.map(({ company }) => [
            cut(company, 26),
            `company:${keyOf(company)}:0`,
          ]),
        ),
        turn,
        MENU,
      ],
    };
  },

  company({ feed, now }, [key, asked]) {
    const found = makers(feed.models).find((m) => keyOf(m.company) === key);
    if (!found) return null;
    const { company, models } = found;
    const { items, part, of, turn } = paged(
      models,
      asked,
      ROWS,
      `company:${key}`,
    );
    return {
      place: "Company",
      title: cut(company, 40),
      company,
      line: `${many(models.length, "model")} on an API, newest ${sinceWords(models[0].since, now)}.`,
      art: {
        type: "rows",
        rows: items.map((model) => ({
          ...modelRow(now)(model),
          note: `${KIND_WORDS[model.kind]}, ${sinceWords(model.since, now)}`,
        })),
      },
      part,
      foot: LISTS,
      text: [`<b>${escape(company)}</b>`, `${of}Press one for its card.`].join(
        "\n",
      ),
      list: items.map(modelLine),
      keys: [
        ...modelKeys(items),
        turn,
        [["All companies", "companies:0"], ...MENU],
      ],
    };
  },

  chart({ feed, tests, now }, [which = "weeks"]) {
    const { models } = feed;
    const charts = {
      weeks: () => {
        const towers = spans(models, 12, 7, now);
        const total = towers.reduce((sum, t) => sum + t.members.length, 0);
        return {
          title: "New models by week.",
          line: "One square is one model, in its company's colour.",
          art: { type: "towers", towers },
          foot: LISTS,
          words: `${n(total)} models in the last 12 weeks, ${n(towers.at(-1).members.length)} of them in the last 7 days.`,
        };
      },
      prices: () => {
        const rows = models.filter(perToken).slice(0, 9);
        return {
          title: "What new models cost.",
          line: "Hollow is input, filled is output. US dollars per 1M tokens, each step ten times the last.",
          art: {
            type: "spans",
            rows: rows.map((m) => ({
              company: m.company,
              name: m.name,
              from: m.price.input,
              to: m.price.output,
            })),
          },
          foot: LISTS,
          words: `The ${rows.length} newest text models with a price.`,
          list: rows.map(modelLine),
        };
      },
      kinds: () => {
        const rows = Object.keys(KIND_WORDS)
          .map((kind) => ({
            name: KIND_WORDS[kind],
            members: models
              .filter((m) => m.kind === kind)
              .map((m) => m.company),
          }))
          .filter((row) => row.members.length)
          .sort((a, b) => b.members.length - a.members.length);
        return {
          title: "What they make.",
          line: "One square is one model, in its company's colour.",
          art: { type: "tiles", most: rows[0].members.length, rows },
          foot: LISTS,
          words: rows
            .map((row) => `${row.name} ${n(row.members.length)}`)
            .join(", "),
        };
      },
      progress: () => {
        if (!tests?.index.length) return null;
        const best = tests.index.reduce((a, b) => (b.score > a.score ? b : a));
        return {
          title: "The climb so far.",
          line: "Epoch AI's index of many tests. One square is one model.",
          art: { type: "scatter", points: tests.index },
          foot: CREDIT,
          words: `${n(tests.index.length)} models. The highest now is ${best.model} (${best.company}) at ${best.score}.`,
          more: [["About the index", "https://epoch.ai/benchmarks/eci"]],
        };
      },
    };
    const chart = Object.hasOwn(charts, which) ? charts[which]() : null;
    if (!chart) return null;
    const { words, list, more = [], ...drawn } = chart;
    const names = [
      ["weeks", "Releases"],
      ["prices", "Prices"],
      ["progress", "Progress"],
      ["kinds", "Types"],
    ];
    return {
      place: "Charts",
      ...drawn,
      part: (names.findIndex(([id]) => id === which) + 1) / names.length,
      text: escape(words),
      list,
      keys: [
        ...pairs(
          names.map(([id, label]) => [
            tick(id === which, label),
            `chart:${id}`,
          ]),
        ),
        [...more, ...MENU],
      ],
    };
  },

  tests({ tests }, [asked]) {
    if (!tests) return null;
    const { items, part, of, turn } = paged(tests.tests, asked, ROWS, "tests");
    const fresh = (test) =>
      test.ran ? `run ${day(test.ran)}` : `newest model ${day(test.until)}`;
    return {
      place: "Benchmarks",
      title: "The newest results.",
      line: "The best model on each test, newest run first.",
      art: {
        type: "rows",
        rows: items.map((test) => ({
          company: test.rows[0].company,
          name: test.name,
          note: `${test.rows[0].model}, ${fresh(test)}`,
          value: `${test.rows[0].score}%`,
        })),
      },
      part,
      foot: CREDIT,
      text: [
        `<b>${n(tests.tests.length)} tests, newest first</b>`,
        `${of}Press one for its chart.`,
      ].join("\n"),
      list: items.map(
        (test) =>
          `${escape(test.name)}: ${escape(test.rows[0].model)} ${test.rows[0].score}% (${fresh(test)})`,
      ),
      keys: [
        ...pairs(items.map((test) => [cut(test.name, 26), `test:${test.id}`])),
        turn,
        [["Progress chart", "chart:progress"], ...MENU],
      ],
    };
  },

  test({ tests }, [id]) {
    const test = tests?.tests.find((t) => t.id === id);
    if (!test) return null;
    const { newest } = test;
    // The best seven, and the newest one wherever it stands.
    const top = test.rows.slice(0, 7);
    const inTop = top.some((row) => row.model === newest.model);
    const rows = inTop ? test.rows.slice(0, 8) : [...top, newest];
    return {
      place: "Benchmark",
      title: cut(test.name, 40),
      line: `The best of ${test.count} models, each at its best setting. Ringed is the newest result.`,
      art: {
        type: "stems",
        rows: rows.map((row) => ({
          company: row.company,
          name: row.model,
          at: row.score,
          place: row.place,
          mark: row.model === newest.model,
        })),
      },
      foot: CREDIT,
      text: [
        `<b>${escape(test.name)}</b>`,
        `Newest: ${escape(newest.model)} (${escape(newest.company)}), ${newest.score}%, place ${newest.place} of ${test.count}${newest.ran ? `, run ${day(newest.ran)}` : ""}.`,
        `Results: ${link("https://epoch.ai/benchmarks", "Epoch AI")}, CC BY 4.0`,
      ].join("\n"),
      list: rows.map(
        (row) =>
          `${row.place}. ${escape(row.model)}, ${escape(row.company)}: ${row.score}%`,
      ),
      keys: [
        [
          ["All tests", "tests:0"],
          ["Progress chart", "chart:progress"],
        ],
        [...MENU],
      ],
    };
  },

  sites({ feed, tests, now }) {
    const from = (name) =>
      feed.models.filter((model) => model.from.includes(name));
    const answer = (name) => {
      const source = feed.sources.find((s) => s.name === name);
      return source?.ok
        ? `answered ${sinceWords(new Date(source.at).toISOString(), now)}`
        : "not answering now";
    };
    const rows = [
      {
        name: "OpenRouter",
        gives: "New models and prices",
        url: "https://openrouter.ai/models",
        squares: from("openrouter").map((m) => m.company),
        unit: "models",
        state: answer("openrouter"),
        every: "read every minute",
      },
      {
        name: "models.dev",
        gives: "The makers' own prices",
        url: "https://models.dev",
        squares: from("models.dev").map((m) => m.company),
        unit: "models",
        state: answer("models.dev"),
        every: "read every minute",
      },
      ...(tests
        ? [
            {
              name: "Epoch AI",
              gives: "Benchmark results",
              url: "https://epoch.ai/benchmarks",
              squares: tests.tests.map((test) => test.rows[0].company),
              unit: "tests",
              state: tests.ok
                ? `newest run ${day(tests.tests[0].ran ?? tests.tests[0].until)}`
                : "not answering now",
              every: "rebuilt by Epoch every day",
            },
          ]
        : []),
    ];
    return {
      place: "Sites",
      title: "Where it comes from.",
      line: "One square is one model, or one test, read there.",
      art: { type: "sources", rows },
      foot: "Public lists, no sign-in",
      text: [
        `<b>The ${rows.length} sites this bot reads</b>`,
        ...rows.map((row) => `${link(row.url, row.name)}: ${row.every}`),
        ...(tests
          ? []
          : ["Epoch AI (benchmark results) is not answering now."]),
      ].join("\n"),
      list: rows.map(
        (row) =>
          `${row.name}: ${row.gives.toLowerCase()}, ${n(row.squares.length)} ${row.unit}, ${escape(row.state)}`,
      ),
      keys: [
        rows.map((row) => [row.name, row.url]),
        [["Reports on UniBench", page("sources")], ...MENU],
      ],
    };
  },

  alerts({ feed, now, alerts = "on" }, [asked]) {
    const mode = ["on", "silent", "off"].includes(asked) ? asked : alerts;
    const towers = spans(feed.models, 14, 1, now);
    const total = towers.reduce((sum, t) => sum + t.members.length, 0);
    return {
      address: `alerts:${mode}`,
      place: "Alerts",
      title: {
        on: "Alerts are on.",
        silent: "Alerts are silent.",
        off: "Alerts are off.",
      }[mode],
      line: `What came in the last 14 days: ${many(total, "new model")}.`,
      art: { type: "towers", towers },
      foot: LISTS,
      text: {
        on: "Every new model gets a message, with a sound.",
        silent: "Every new model gets a message, without a sound.",
        off: "No messages about new models. What comes meanwhile is not sent later; /models still shows it.",
      }[mode],
      keys: [
        [
          [tick(mode === "on", "On"), "set:on"],
          [tick(mode === "silent", "Silent"), "set:silent"],
          [tick(mode === "off", "Off"), "set:off"],
        ],
        MENU,
      ],
    };
  },
};

/** The bot's menu, in order. Also what /start prints. */
export const COMMANDS = [
  ["models", "The newest models, with prices", "models:all:0"],
  ["company", "One company's models", "companies:0"],
  ["benchmarks", "The latest test results", "tests:0"],
  ["charts", "Releases, prices, progress", "chart:weeks"],
  ["sites", "Which sites the bot reads", "sites"],
  ["alerts", "Sound, silent or off", "alerts"],
  ["help", "All commands", "start"],
];

/** Whether a screen reads the benchmark results, which come separately. */
export const needsTests = (address) =>
  /^(tests?\b|sites$|chart:progress)/.test(address);

/** The screen at an address, or null when there is none (any more). */
export function screen(address, data) {
  const [name, ...rest] = String(address).split(":");
  if (!Object.hasOwn(screens, name)) return null;
  const made = screens[name]({ now: Date.now(), ...data }, rest);
  return (
    made && {
      address,
      ...made,
      keys: made.keys.filter((row) => row.length),
    }
  );
}
