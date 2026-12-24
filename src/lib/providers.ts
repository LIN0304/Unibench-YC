/**
 * Every model provider the data names, as the site draws it: a colour for
 * charts and legends, and artwork or a text identifier for its mark. Keys are
 * the data's own spellings (`provider` in data/scores, data/frontier and
 * data/pricing); spellings of one company share an entry.
 *
 * tests/providers.test.ts checks that every provider the data names is here,
 * that every mark's artwork is present with its provenance, and that the Pulse
 * page's copy of these colours (public/continuum/integration.js, a static
 * script) still matches.
 */
export interface Provider {
  /** Chart and legend colour. */
  color: string;
  /** Artwork: public/company-marks/<mark>.svg, recorded in provenance.json. */
  mark?: string;
  /** The brand the artwork shows, when the data names the company otherwise. */
  brand?: string;
  /** Text identifier without artwork. Default: the name's first two letters. */
  initials?: string;
}

const mistral: Provider = { color: "#e8bf79", mark: "mistral" };
const moonshot: Provider = { color: "#c2b0f2", mark: "moonshot" };
const xai: Provider = { color: "#b4c0cd", mark: "xai" };
const zai: Provider = { color: "#c1d394", mark: "zai" };

export const providers: Readonly<Record<string, Provider>> = {
  OpenAI: { color: "#99eab5", mark: "openai" },
  Anthropic: { color: "#e9b19b", mark: "anthropic" },
  Google: { color: "#8ebaf3", mark: "google" },
  DeepSeek: { color: "#9aa8f5", mark: "deepseek" },
  "Moonshot AI": moonshot,
  Moonshot: moonshot,
  Meta: { color: "#80bcd3", mark: "meta" },
  Alibaba: { color: "#d5abd8", mark: "alibaba" },
  Zhipu: zai,
  "Z.ai": zai,
  NVIDIA: { color: "#b1d788", mark: "nvidia" },
  Mistral: mistral,
  "Mistral AI": mistral,
  xAI: xai,
  SpaceXAI: { ...xai, brand: "xAI" },
  MiniMax: { color: "#dfaaaa", mark: "minimax" },
  "Thinking Machines Lab": { color: "#abcfdb", initials: "TM" },
  Xiaomi: { color: "#e6b78c", mark: "xiaomi" },
  Tencent: { color: "#c3afd7" },
};

/** Colours for a provider not registered here, chosen by its name. */
export const fallbackColors = ["#a3b5d9", "#c3afd7", "#bdd09d", "#d5b7a0"];

/** The registered provider of that name, if any. */
export const providerOf = (name: string): Provider | undefined =>
  Object.hasOwn(providers, name) ? providers[name] : undefined;

export const providerColor = (name: string) =>
  providerOf(name)?.color ||
  fallbackColors[
    [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) %
      fallbackColors.length
  ];
