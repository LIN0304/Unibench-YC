/** A printed tick label's horizontal extent, in pixels. */
export type LabelSpan = { left: number; right: number };

/**
 * Which tick labels a DimensionHead prints when not all of them fit: every
 * k-th label counted from `anchor`, with the smallest k at which each
 * printed label clears the one before it by `gap`. The stride is uniform,
 * so the printed values step evenly, like the ticks they name; greedy
 * thinning printed "3,250 3,350 3,400 3,500" on a 50-step scale, which reads
 * as a scale that bends. The anchor is always printed: the first tick, or
 * a signed scale's zero, which is where its bars start. A label that falls
 * between strides is dropped rather than squeezed in, even the last one.
 * Its extension line still marks the tick. Returns indices in tick order.
 */
export function strideLabels(
  spans: readonly LabelSpan[],
  gap: number,
  anchor = 0,
): number[] {
  const n = spans.length;
  if (n === 0) return [];
  const origin = Math.min(n - 1, Math.max(0, anchor));
  for (let k = 1; k < n; k++) {
    const keep: number[] = [];
    for (let i = origin % k; i < n; i += k) keep.push(i);
    const clear = keep.every(
      (i, j) => j === 0 || spans[i].left >= spans[keep[j - 1]].right + gap,
    );
    if (keep.length > 1 && clear) return keep;
  }
  return [origin];
}
