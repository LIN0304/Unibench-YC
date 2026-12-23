import type { CSSProperties } from "react";

/** Tiles in the order they light; scripts/build-brand.mjs draws the files. */
const LIT = [
  [0, 0],
  [0, 1],
  [0, 2],
  [1, 2],
  [2, 2],
  [2, 1],
  [2, 0],
];

/** The company mark: result tiles spelling a U, the picked one white-hot. */
export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <svg
      className={`brand-glyph ${className}`}
      viewBox="0 0 14 14"
      aria-hidden="true"
    >
      {LIT.map(([x, y], i) => (
        <rect
          key={i}
          x={x * 5}
          y={y * 5}
          width="4"
          height="4"
          style={{ "--i": i } as CSSProperties}
        />
      ))}
    </svg>
  );
}
