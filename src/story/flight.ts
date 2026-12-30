export const clamp = (n: number) => Math.min(1, Math.max(0, n));
/** Quick to leave and slow to arrive. */
export const settle = (t: number) => 1 - (1 - clamp(t)) ** 4;
