/* Whose model, whose report, and the colour that company has on every page. */
import { PARTS } from "./inks";

/** Three companies have a colour of their own; the others share one. */
export const HOMES: Record<string, string> = {
  Anthropic: PARTS[0],
  OpenAI: PARTS[1],
  Google: PARTS[4],
};
export const ELSE = "#8d8177";
export const inkOf = (maker: string) => HOMES[maker] ?? ELSE;

const BY: [RegExp, string][] = [
  [/^mistral/, "Mistral AI"],
  [/^claude/, "Anthropic"],
  [/^(openai|gpt)/, "OpenAI"],
  [/^gemini/, "Google"],
  [/^kimi/, "Moonshot AI"],
  [/^qwen/, "Alibaba"],
  [/^glm/, "Z.ai"],
  [/^minimax/, "MiniMax"],
  [/^nvidia/, "NVIDIA"],
  [/^inkling/, "Thinking Machines Lab"],
  [/^grok/, "SpaceXSI"],
  [/^deepseek/, "DeepSeek"],
  [/^muse/, "Meta"],
];
/** The company behind a report, from the report's own id or name. */
export const makerOf = (report: string) =>
  BY.find(([like]) => like.test(report.toLowerCase()))?.[1];
