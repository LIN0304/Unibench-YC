import type { Locator, Page } from "@playwright/test";

/** Each page's name in the menu, under the topic that holds it. */
const TOPICS: Record<string, string[]> = {
  Discover: [
    "Overview",
    "Pulse studio",
    "Leaderboard",
    "Frontier lab",
    "Model releases",
    "Every release",
    "Observatory",
    "Model space",
    "Model scores",
  ],
  Research: [
    "Benchmark intelligence",
    "Benchmark catalog",
    "Benchmark graph",
    "Comparison lab",
    "Comparison workspace",
    "Ontology",
    "Report coverage",
  ],
  Operations: [
    "Fetch & pricing",
    "Agent monitor",
    "Score router",
    "Sources",
    "Evidence",
  ],
  Learn: ["Journal"],
};

/**
 * A page's button in the menu. Topics are folders, so its topic is opened
 * first where it is closed, as a reader opens it.
 */
export async function menuButton(menu: Locator, name: string) {
  const topic = Object.keys(TOPICS).find((key) => TOPICS[key].includes(name));
  if (!topic) throw new Error(`No topic holds ${name}`);
  const folder = menu.getByRole("button", { name: topic, exact: true });
  if ((await folder.getAttribute("aria-expanded")) !== "true")
    await folder.click();
  return menu.getByRole("button", { name, exact: true });
}
/** The same, in the menu down the side of a wide screen. */
export const railButton = (page: Page, name: string) =>
  menuButton(
    page.getByRole("navigation", { name: "Workspace navigation", exact: true }),
    name,
  );
