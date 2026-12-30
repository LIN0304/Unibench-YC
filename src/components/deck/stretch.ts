/** The stretch of a scale its numbers need, out to the next mark each way. */
export function stretch(shares: readonly number[], marks: readonly number[]) {
  const [low, high] = shares.length
    ? [Math.min(...shares), Math.max(...shares)]
    : [0, 1];
  const before = marks.filter((mark) => mark <= low + 1e-9);
  const after = marks.filter((mark) => mark >= high - 1e-9);
  let from = before.length ? Math.max(...before) : low;
  let to = after.length ? Math.min(...after) : high;
  if (to - from < 1e-6) [from, to] = [from - 0.05, to + 0.05];
  return { from, to, of: (share: number) => (share - from) / (to - from) };
}
