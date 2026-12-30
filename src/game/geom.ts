export interface V {
  x: number;
  y: number;
}

export const v = (x: number, y: number): V => ({ x, y });
export const add = (a: V, b: V): V => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: V, s: number): V => ({ x: a.x * s, y: a.y * s });
export const len = (a: V) => Math.hypot(a.x, a.y);
export const dist = (a: V, b: V) => Math.hypot(a.x - b.x, a.y - b.y);
export const dist2 = (a: V, b: V) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
export const lerpV = (a: V, b: V, t: number): V => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const norm = (a: V): V => {
  const l = Math.hypot(a.x, a.y) || 1;
  return { x: a.x / l, y: a.y / l };
};
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Closest point parameters of p on segment ab. */
export function projectOnSeg(p: V, a: V, b: V): { t: number; d2: number; pt: V } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  let t = l2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
  t = clamp(t, 0, 1);
  const pt = { x: a.x + dx * t, y: a.y + dy * t };
  return { t, d2: dist2(p, pt), pt };
}

export function distToSeg(p: V, a: V, b: V) {
  return Math.sqrt(projectOnSeg(p, a, b).d2);
}

export function pointInPoly(p: V, poly: V[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Centripetal-ish Catmull–Rom densification for smooth rivers/coasts. */
export function smooth(points: V[], steps = 8, closed = false): V[] {
  const n = points.length;
  if (n < 3) return points.slice();
  const out: V[] = [];
  const get = (i: number) => {
    if (closed) return points[((i % n) + n) % n];
    return points[clamp(i, 0, n - 1)];
  };
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  if (!closed) out.push(points[n - 1]);
  return out;
}

/** Offset an open polyline by o along its left normal, mitring the joins. */
export function offsetPolyline(pts: V[], o: number): V[] {
  if (o === 0 || pts.length < 2) return pts.slice();
  const normals: V[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const d = norm(sub(pts[i + 1], pts[i]));
    normals.push({ x: -d.y, y: d.x });
  }
  const out: V[] = [add(pts[0], mul(normals[0], o))];
  for (let i = 1; i < pts.length - 1; i++) {
    const n1 = normals[i - 1];
    const n2 = normals[i];
    const m = add(n1, n2);
    const k = o / (1 + n1.x * n2.x + n1.y * n2.y);
    out.push(add(pts[i], mul(m, k)));
  }
  out.push(add(pts[pts.length - 1], mul(normals[normals.length - 1], o)));
  return out;
}

/** Seeded PRNG (mulberry32). */
/** Mulberry32 as plain numbers, so generator state can be saved: add RNG_STEP to the state, then mix it into [0, 1). */
export const RNG_STEP = 0x6d2b79f5;
export function rngMix(a: number) {
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
