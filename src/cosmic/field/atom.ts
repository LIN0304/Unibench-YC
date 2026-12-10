// The evidence atom's counts, shared by the forge (forge/scene.ts) and its
// 2D stand-in (nebula.ts), so both always draw the same atom: one ring per
// score dataset file and one electron per source report, up to a cap.

import type { AtomCounts } from "./types";

/**
 * Most rings and electrons the atom draws. Each is one real item; past
 * these the atom would be a smear, so the page is told how many were drawn
 * (drawnAtom) and must say so in its words when it is fewer than the real
 * count.
 */
export const RINGS_MAX = 24;
export const ELECTRONS_MAX = 256;

/** The counts the atom actually draws, and whether either was capped. */
export function drawnAtom(atom: AtomCounts | null | undefined): {
  rings: number;
  electrons: number;
  capped: boolean;
} {
  const wantRings = Math.max(0, Math.floor(atom?.rings || 0));
  const wantElectrons = Math.max(0, Math.floor(atom?.electrons || 0));
  const rings = Math.min(RINGS_MAX, wantRings);
  // Electrons ride the rings: no ring, no electron.
  const electrons = rings > 0 ? Math.min(ELECTRONS_MAX, wantElectrons) : 0;
  return {
    rings,
    electrons,
    capped: rings < wantRings || (rings > 0 && electrons < wantElectrons),
  };
}
