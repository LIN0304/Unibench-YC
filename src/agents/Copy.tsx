/* A line for a terminal, and a button that copies it. */
import { useState } from "react";
import { Check, Copy as CopyIcon } from "lucide-react";

export function Copy({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="agents-copy">
      <span>{label}</span>
      <code tabIndex={0}>{text}</code>
      <button
        className="cs-hex"
        aria-label={`Copy: ${label}`}
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          });
        }}
      >
        {copied ? <Check size={17} /> : <CopyIcon size={17} />}
      </button>
    </div>
  );
}
