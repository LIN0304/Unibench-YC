import type { CSSProperties } from "react";
// Styles: company-mark.css, which dashboard.tsx loads in cascade order.

const marks: Record<string, string> = {
  OpenAI: "openai",
  Anthropic: "anthropic",
  Google: "google",
  DeepSeek: "deepseek",
  Meta: "meta",
  Alibaba: "alibaba",
  NVIDIA: "nvidia",
  Mistral: "mistral",
  "Mistral AI": "mistral",
  xAI: "xai",
  SpaceXAI: "xai",
  Xiaomi: "xiaomi",
  MiniMax: "minimax",
  "Moonshot AI": "moonshot",
  Moonshot: "moonshot",
  "Z.ai": "zai",
  Zhipu: "zai",
};

export function CompanyMark({
  provider,
  size = 24,
  className = "",
  decorative = false,
}: {
  provider: string;
  size?: number;
  className?: string;
  /** The provider name is visible next to the mark, so the mark is not announced. */
  decorative?: boolean;
}) {
  const mark = marks[provider];
  const label = mark
    ? `${provider === "SpaceXAI" ? "xAI" : provider} brand mark${provider === "SpaceXAI" ? "; source provider: SpaceXAI" : ""}`
    : `${provider || "Unknown"} · text identifier, artwork unavailable`;
  return (
    <span
      className={`company-mark ${mark ? "has-artwork" : "text-identifier"} ${className}`}
      {...(decorative
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": label, title: label })}
      style={
        {
          "--mark-size": `${size}px`,
          ...(mark
            ? { "--mark-url": `url('/company-marks/${mark}.svg')` }
            : {}),
        } as CSSProperties
      }
    >
      {mark ? (
        <span aria-hidden="true" />
      ) : (
        <span aria-hidden="true">
          {provider === "Thinking Machines Lab"
            ? "TM"
            : provider === "Unknown"
              ? "?"
              : provider.slice(0, 2).toUpperCase()}
        </span>
      )}
    </span>
  );
}
