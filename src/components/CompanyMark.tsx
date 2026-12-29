import type { CSSProperties } from "react";
import "./company-mark.css";

const marks: Record<string, string> = {
  "01.AI": "zeroone",
  Alibaba: "alibaba",
  Ai2: "ai2",
  Amazon: "aws",
  Anthropic: "anthropic",
  ByteDance: "bytedance",
  Cohere: "cohere",
  Databricks: "databricks",
  DeepSeek: "deepseek",
  Google: "google",
  Inception: "inception",
  Meta: "meta",
  Microsoft: "microsoft",
  MiniMax: "minimax",
  "Mistral AI": "mistral",
  "Moonshot AI": "moonshot",
  "Nous Research": "nousresearch",
  NVIDIA: "nvidia",
  OpenAI: "openai",
  Perplexity: "perplexity",
  "Sakana AI": "sakana",
  // No mark of its own yet under this name: Grok's stands for it.
  SpaceXSI: "grok",
  StepFun: "stepfun",
  Tencent: "tencent",
  Upstage: "upstage",
  Xiaomi: "xiaomi",
  "Z.ai": "zai",
};

/** The drawing of a company's mark, for pictures that draw it themselves. */
export const markUrl = (provider: string) =>
  marks[provider] && `/company-marks/${marks[provider]}.svg`;

export function CompanyMark({
  provider,
  size = 24,
  className = "",
}: {
  provider: string;
  size?: number;
  className?: string;
}) {
  const mark = markUrl(provider);
  const label = mark
    ? `${provider} brand mark`
    : `${provider || "Unknown"} · text identifier, artwork unavailable`;
  return (
    <span
      className={`company-mark ${mark ? "has-artwork" : "text-identifier"} ${className}`}
      role="img"
      aria-label={label}
      title={label}
      style={
        {
          "--mark-size": `${size}px`,
          ...(mark ? { "--mark-url": `url(${mark})` } : {}),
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
