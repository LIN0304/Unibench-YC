/*
 * A company is shown by its newest name only. A reader who types the name
 * they remember still finds it: every search over models reads these too.
 */
const FORMER: Record<string, string> = {
  // xAI became SpaceXAI in July 2026 and SpaceXSI that October.
  SpaceXSI: "xAI x.ai SpaceXAI",
  "Z.ai": "Zhipu",
};
/** A company's name as a search reads it. */
export const makerWords = (maker: string) =>
  maker in FORMER ? `${maker} ${FORMER[maker]}` : maker;
