/**
 * The amber glass and the metal of the honeycombs, for cells drawn as SVG:
 * `fill: url(#alloy-glass)` and `stroke: url(#alloy-rim)` in any sheet.
 * Rendered once, in the app's shell; deck.css draws the same material in CSS
 * and since/hive.ts on a canvas.
 */
export const AlloyPaint = () => (
  <svg className="alloy-paint" width="0" height="0" aria-hidden="true">
    <defs>
      <linearGradient id="alloy-glass" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ff9a4d" stopOpacity="0.26" />
        <stop offset="0.5" stopColor="#ff8226" stopOpacity="0.52" />
        <stop offset="1" stopColor="#ff6a0a" stopOpacity="0.92" />
      </linearGradient>
      <linearGradient id="alloy-smoke" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#c9a88c" stopOpacity="0.1" />
        <stop offset="1" stopColor="#c9a88c" stopOpacity="0.42" />
      </linearGradient>
      <linearGradient id="alloy-rim" x1="0.2" y1="0" x2="0.8" y2="1">
        <stop offset="0" stopColor="#ffd9b0" />
        <stop offset="0.45" stopColor="#c47a42" />
        <stop offset="1" stopColor="#6b3414" />
      </linearGradient>
      <linearGradient id="alloy-steel" x1="0.2" y1="0" x2="0.8" y2="1">
        <stop offset="0" stopColor="#b3a192" />
        <stop offset="1" stopColor="#4a3f37" />
      </linearGradient>
    </defs>
  </svg>
);
