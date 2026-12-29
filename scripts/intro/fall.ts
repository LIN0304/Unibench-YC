/*
 * Things that fall, land and pile up: boxes with weight, for the film's first
 * scene. A small rigid body solver after Erin Catto's Box2D Lite: boxes that
 * touch push each other apart along the axis of least overlap, a few rounds
 * for every step, and remember their push for the next one. It has no chance
 * in it, so the same things fall the same way in every picture.
 */
export interface Box {
  /** Its middle, its turn, half its sides. */
  x: number;
  y: number;
  a: number;
  hw: number;
  hh: number;
  vx?: number;
  vy?: number;
  va?: number;
  /** When it lets go, in seconds; until then it is not there. */
  at?: number;
  /** It hangs where it is until something hits it, or until `lets`. */
  hangs?: boolean;
  lets?: number;
}
export interface Hit {
  at: number;
  x: number;
  hard: number;
}

interface Body extends Required<Box> {
  im: number;
  ii: number;
  fixed: boolean;
}
interface Touch {
  x: number;
  y: number;
  nx: number;
  ny: number;
  gap: number;
  key: string;
  /** What it has pushed so far, along and across. */
  pn: number;
  pt: number;
  mn: number;
  mt: number;
  bias: number;
}
interface Pair {
  a: Body;
  b: Body;
  touches: Touch[];
}

type V = [number, number];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1];

/** One edge of the other box, cut to the width of the face it lies on. */
function cut(edge: { v: V; key: string }[], n: V, off: number, key: string) {
  const [p, q] = edge;
  const [dp, dq] = [dot(n, p.v) - off, dot(n, q.v) - off];
  const out: { v: V; key: string }[] = [];
  if (dp <= 0) out.push(p);
  if (dq <= 0) out.push(q);
  if (dp * dq < 0) {
    const s = dp / (dp - dq);
    out.push({
      v: [p.v[0] + s * (q.v[0] - p.v[0]), p.v[1] + s * (q.v[1] - p.v[1])],
      key,
    });
  }
  return out;
}

function touching(a: Body, b: Body): Touch[] {
  const axes = (o: Body): [V, V] => {
    const [c, s] = [Math.cos(o.a), Math.sin(o.a)];
    return [
      [c, s],
      [-s, c],
    ];
  };
  const [A, B] = [axes(a), axes(b)];
  const d: V = [b.x - a.x, b.y - a.y];
  const [ha, hb] = [
    [a.hw, a.hh],
    [b.hw, b.hh],
  ];
  let best = { gap: -Infinity, face: 0, n: [0, 0] as V };
  for (let face = 0; face < 4; face += 1) {
    const [own, other] = face < 2 ? [A, B] : [B, A];
    const [h, g] = face < 2 ? [ha, hb] : [hb, ha];
    const n = own[face % 2];
    const along = dot(n, d);
    const gap =
      Math.abs(along) -
      h[face % 2] -
      Math.abs(dot(n, other[0])) * g[0] -
      Math.abs(dot(n, other[1])) * g[1];
    if (gap > 0) return [];
    // An earlier face keeps its place unless another is clearly better.
    if (face === 0 || gap > 0.95 * best.gap + 0.01 * h[face % 2])
      best = { gap, face, n: along > 0 ? n : [-n[0], -n[1]] };
  }
  const flip = best.face >= 2;
  const [ref, inc] = flip ? [b, a] : [a, b];
  const [R, I] = flip ? [B, A] : [A, B];
  const h = flip ? hb : ha;
  const front: V = flip ? [-best.n[0], -best.n[1]] : best.n;
  const k = best.face % 2;
  const reach = dot([ref.x, ref.y], front) + h[k];
  const side = R[1 - k];
  const mid = dot([ref.x, ref.y], side);
  // The edge of the other box that faces this one most.
  const own: V = [-dot(I[0], front), -dot(I[1], front)];
  const [gx, gy] = [inc.hw, inc.hh];
  const corner = (x: number, y: number): V => [
    inc.x + I[0][0] * x + I[1][0] * y,
    inc.y + I[0][1] * x + I[1][1] * y,
  ];
  let edge: { v: V; key: string }[];
  if (Math.abs(own[0]) > Math.abs(own[1])) {
    const s = Math.sign(own[0]) || 1;
    edge = [
      { v: corner(s * gx, -gy), key: `x${s}a` },
      { v: corner(s * gx, gy), key: `x${s}b` },
    ];
  } else {
    const s = Math.sign(own[1]) || 1;
    edge = [
      { v: corner(-gx, s * gy), key: `y${s}a` },
      { v: corner(gx, s * gy), key: `y${s}b` },
    ];
  }
  edge = cut(edge, [-side[0], -side[1]], -mid + h[1 - k], "l");
  if (edge.length < 2) return [];
  edge = cut(edge, side, mid + h[1 - k], "r");
  if (edge.length < 2) return [];
  return edge.flatMap(({ v, key }) => {
    const gap = dot(front, v) - reach;
    if (gap > 0) return [];
    return [
      {
        x: v[0] - gap * front[0],
        y: v[1] - gap * front[1],
        nx: best.n[0],
        ny: best.n[1],
        gap,
        key: `${best.face}${key}`,
        pn: 0,
        pt: 0,
        mn: 0,
        mt: 0,
        bias: 0,
      },
    ];
  });
}

/**
 * Lets the boxes fall for `long` seconds between two walls onto a floor, and
 * gives back where each is at any moment, and every hard landing.
 */
export function fall(
  boxes: Box[],
  room: { left: number; right: number; floor: number },
  long: number,
  pull = 2600,
) {
  const RATE = 240;
  const dt = 1 / RATE;
  const [ROUGH, SLOP, PUSH] = [0.35, 0.4, 0.18];
  const bodies: Body[] = boxes.map((box) => {
    const m = box.hw * box.hh * 4;
    return {
      vx: 0,
      vy: 0,
      va: 0,
      at: 0,
      hangs: false,
      lets: Infinity,
      ...box,
      im: 1 / m,
      ii: 12 / (m * 4 * (box.hw ** 2 + box.hh ** 2)),
      fixed: false,
    };
  });
  const T = 400;
  const wall = (x: number, y: number, hw: number, hh: number): Body => ({
    ...{ x, y, a: 0, hw, hh, vx: 0, vy: 0, va: 0, at: 0, hangs: false },
    ...{ lets: Infinity, im: 0, ii: 0, fixed: true },
  });
  const all = [
    ...bodies,
    wall((room.left + room.right) / 2, room.floor + T, 4000, T),
    wall(room.left - T, room.floor - 3000, T, 6000),
    wall(room.right + T, room.floor - 3000, T, 6000),
  ];
  const steps = Math.ceil(long * RATE);
  const track = new Float32Array((steps + 1) * bodies.length * 3);
  const hits: Hit[] = [];
  const pairs = new Map<number, Pair>();
  const still = (o: Body) => o.fixed || o.hangs;
  for (let step = 0; step <= steps; step += 1) {
    const now = step * dt;
    bodies.forEach((o, i) =>
      track.set([o.x, o.y, o.a], (step * bodies.length + i) * 3),
    );
    for (const o of bodies) if (o.hangs && now >= o.lets) o.hangs = false;
    // Who touches whom.
    for (let i = 0; i < all.length; i += 1)
      for (let j = i + 1; j < all.length; j += 1) {
        const [a, b] = [all[i], all[j]];
        const id = i * 1000 + j;
        if (now < a.at || now < b.at || (still(a) && still(b))) {
          pairs.delete(id);
          continue;
        }
        const far = Math.hypot(a.hw, a.hh) + Math.hypot(b.hw, b.hh);
        const near =
          a.fixed || b.fixed || Math.hypot(a.x - b.x, a.y - b.y) < far;
        const touches = near ? touching(a, b) : [];
        if (!touches.length) {
          pairs.delete(id);
          continue;
        }
        const before = pairs.get(id);
        const hard = Math.hypot(a.vx - b.vx, a.vy - b.vy);
        if (!before && hard > 160)
          hits.push({ at: now, x: touches[0].x, hard });
        // What hangs comes loose when it is hit.
        if (hard > 60) for (const o of [a, b]) o.hangs = false;
        for (const touch of touches) {
          const old = before?.touches.find(({ key }) => key === touch.key);
          if (old) [touch.pn, touch.pt] = [old.pn, old.pt];
        }
        pairs.set(id, { a, b, touches });
      }
    for (const o of bodies) if (!o.hangs && now >= o.at) o.vy += pull * dt;
    const weight = (o: Body) =>
      o.hangs ? ([0, 0] as const) : ([o.im, o.ii] as const);
    const shove = (
      o: Body,
      px: number,
      py: number,
      rx: number,
      ry: number,
      sign: number,
    ) => {
      const [im, ii] = weight(o);
      o.vx += sign * im * px;
      o.vy += sign * im * py;
      o.va += sign * ii * (rx * py - ry * px);
    };
    for (const { a, b, touches } of pairs.values())
      for (const c of touches) {
        const [r1x, r1y, r2x, r2y] = [
          c.x - a.x,
          c.y - a.y,
          c.x - b.x,
          c.y - b.y,
        ];
        const [[ima, iia], [imb, iib]] = [weight(a), weight(b)];
        const mass = (nx: number, ny: number) =>
          1 /
          (ima +
            imb +
            iia * (r1x * ny - r1y * nx) ** 2 +
            iib * (r2x * ny - r2y * nx) ** 2);
        c.mn = mass(c.nx, c.ny);
        c.mt = mass(c.ny, -c.nx);
        c.bias = (-PUSH / dt) * Math.min(0, c.gap + SLOP);
        const [px, py] = [c.pn * c.nx + c.pt * c.ny, c.pn * c.ny - c.pt * c.nx];
        shove(a, px, py, r1x, r1y, -1);
        shove(b, px, py, r2x, r2y, 1);
      }
    for (let round = 0; round < 14; round += 1)
      for (const { a, b, touches } of pairs.values())
        for (const c of touches) {
          const [r1x, r1y, r2x, r2y] = [
            c.x - a.x,
            c.y - a.y,
            c.x - b.x,
            c.y - b.y,
          ];
          const speed = (): V => [
            b.vx - b.va * r2y - a.vx + a.va * r1y,
            b.vy + b.va * r2x - a.vy - a.va * r1x,
          ];
          const pn = Math.max(
            0,
            c.pn + c.mn * (-dot(speed(), [c.nx, c.ny]) + c.bias),
          );
          const dn = pn - c.pn;
          c.pn = pn;
          shove(a, dn * c.nx, dn * c.ny, r1x, r1y, -1);
          shove(b, dn * c.nx, dn * c.ny, r2x, r2y, 1);
          const most = ROUGH * c.pn;
          const pt = Math.min(
            most,
            Math.max(-most, c.pt - c.mt * dot(speed(), [c.ny, -c.nx])),
          );
          const dt_ = pt - c.pt;
          c.pt = pt;
          shove(a, dt_ * c.ny, -dt_ * c.nx, r1x, r1y, -1);
          shove(b, dt_ * c.ny, -dt_ * c.nx, r2x, r2y, 1);
        }
    for (const o of bodies) {
      if (o.hangs || now < o.at) continue;
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.a += o.va * dt;
      // Air: nothing spins for ever.
      o.va *= 0.997;
    }
  }
  return {
    hits,
    /** Where box `i` is at `t`. */
    at(i: number, t: number) {
      const s = Math.min(steps - 1e-6, Math.max(0, t * RATE));
      const [k, f] = [Math.floor(s), s % 1];
      const n = bodies.length * 3;
      const get = (d: number) => {
        const p = track[k * n + i * 3 + d];
        return p + (track[(k + 1) * n + i * 3 + d] - p) * f;
      };
      return { x: get(0), y: get(1), a: get(2) };
    },
  };
}
