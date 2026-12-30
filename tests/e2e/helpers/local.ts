import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";

// The local server of docs/LOCAL.md, played: what it really does is tested in
// tests/test_local_router.py.
export const start = JSON.parse(
  readFileSync("data/router/start.json", "utf8"),
) as {
  models: { id: string; runner: string }[];
};
export const PHONE = { width: 440, height: 764 };
export const away = (page: Page) =>
  page.route("**/api/router", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
/** A computer with Claude Code on it, which keeps what the page sends. */
export async function home(page: Page) {
  const kept: { settings: unknown; saved: number } = {
    settings: {
      ...{ version: 1, scores: {}, rule: { mode: "best", within: 5 } },
      models: start.models.map((model) => ({
        ...{ ...model, on: true, price: null },
      })),
      lead: "",
    },
    saved: 0,
  };
  await page.route("**/api/router", (route) => {
    if (route.request().method() === "POST") {
      kept.settings = route.request().postDataJSON();
      kept.saved += 1;
    }
    return route.fulfill({
      json: {
        ...{ saved: kept.saved > 0, settings: kept.settings, keys: {} },
        found: { claude: "/usr/bin/claude", codex: null },
        states: Object.fromEntries(
          start.models.map(({ id, runner }) => [
            id,
            runner === "claude"
              ? { ready: true, why: "" }
              : { ready: false, why: "Not installed" },
          ]),
        ),
      },
    });
  });
  return kept;
}
export const quiet = (errors: string[]) =>
  errors.filter((text) => !/40[34]|50[234]|Failed to load/.test(text));

/** A real run as the server tells it, before and after the reader's yes. */
export const runOf = (status: string, at: number) => ({
  ...{ id: "20261230-120000-abcd", name: "Write a report", error: "" },
  ...{ goal: "Why?", folder: "/home/me/.unibench/runs/x", status },
  ...{ seconds: 12 + at, agents: [{ id: "lead", name: "Lead" }] },
  steps: [
    {
      ...{ id: "plan", title: "Plan the work", agent: "lead", after: [] },
      ...{ status: "done", model: "claude-opus-5-6", began: 0, ended: 8 },
      acts: [{ at: 3, kind: "write", text: "Two parts" }],
      ...{ tries: [], tokens: 90, cost: 0.01, output: "Two parts." },
    },
    {
      ...{ id: "ok", title: "You agree", agent: "you", after: ["plan"] },
      ...{ model: null, began: 8, acts: [], tries: [], tokens: 0 },
      ...{ status: at ? "done" : "waiting", cost: null, output: "" },
      ...(at ? { ended: 10 } : {}),
    },
    {
      ...{ id: "text", title: "Write it", agent: "lead", after: ["ok"] },
      ...{ status: at ? "done" : "queued", model: "claude-opus-5-6" },
      ...(at ? { began: 10, ended: 15 } : {}),
      acts: at ? [{ at: 12, kind: "write", text: "The report" }] : [],
      ...{ tries: [], tokens: 0, cost: null },
      output: at ? "On the door and on the web." : "",
    },
  ],
});
