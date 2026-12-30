// Maps made by players, and packed into links. Anything in a link is untrusted, so it is checked and rebuilt.

import type { CityDef, P, River } from './cities';
import { type V, distToSeg } from './geom';
import { Game } from './sim';
import { Water } from './world';

export interface CustomMap {
  name: string;
  rivers: River[];
  seas: P[][];
  lines: number;
  locos: number;
  tunnels: number;
  /** 1 quiet, 2 normal, 3 busy. */
  crowd: number;
  /** Water came from OpenStreetMap, which asks for credit. */
  osm?: boolean;
}

export const emptyMap = (): CustomMap => ({ name: 'My city', rivers: [], seas: [], lines: 3, locos: 3, tunnels: 3, crowd: 2 });

const MAX_SHAPES = 14;
const MAX_POINTS = 60;

/** Letters, digits and simple punctuation in any language: safe to put on the page. */
export const cleanName = (s: unknown) =>
  String(s ?? '')
    .replace(/[^\p{L}\p{M}\p{N} .'’-]/gu, '')
    .trim()
    .slice(0, 28) || 'My city';

/** Drop points that barely bend the line. */
export function simplify(pts: P[], tolerance = 9): P[] {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]].map(([x, y]) => ({ x, y }));
  let far = 0;
  let at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = { x: pts[i][0], y: pts[i][1] };
    const d = a.x === b.x && a.y === b.y ? Math.hypot(p.x - a.x, p.y - a.y) : distToSeg(p, a, b);
    if (d > far) [far, at] = [d, i];
  }
  if (far < tolerance) return [pts[0], pts[pts.length - 1]];
  return [...simplify(pts.slice(0, at + 1), tolerance).slice(0, -1), ...simplify(pts.slice(at), tolerance)];
}

type Wire = [1, string, number[], number[][], number[][], number];

export function encodeMap(m: CustomMap): string {
  const flat = (pts: P[]) => pts.flat().map(Math.round);
  const wire: Wire = [1, m.name, [m.lines, m.locos, m.tunnels, m.crowd], m.rivers.map((r) => [Math.round(r.w), ...flat(r.pts)]), m.seas.map(flat), m.osm ? 1 : 0];
  const bytes = new TextEncoder().encode(JSON.stringify(wire));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeMap(code: string): CustomMap | null {
  try {
    if (code.length > 12_000) return null;
    const raw = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const [version, name, nums, rivers, seas, osm] = JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0)))) as Wire;
    const int = (n: unknown, lo: number, hi: number) => {
      if (typeof n !== 'number' || !Number.isFinite(n) || n < lo || n > hi) throw new Error('out of range');
      return Math.round(n);
    };
    const points = (flat: number[], min: number): P[] => {
      if (flat.length % 2 || flat.length < min * 2 || flat.length > MAX_POINTS * 2) throw new Error('bad shape');
      return Array.from({ length: flat.length / 2 }, (_, i) => [int(flat[i * 2], -1500, 1500), int(flat[i * 2 + 1], -1500, 1500)]);
    };
    if (version !== 1 || rivers.length > MAX_SHAPES || seas.length > MAX_SHAPES) return null;
    return {
      name: cleanName(name),
      lines: int(nums[0], 1, 7),
      locos: int(nums[1], 1, 8),
      tunnels: int(nums[2], 0, 20),
      crowd: int(nums[3], 1, 3),
      rivers: rivers.map(([w, ...pts]) => ({ w: int(w, 8, 140), pts: points(pts, 2) })),
      seas: seas.map((s) => points(s, 3)),
      osm: osm === 1,
    };
  } catch {
    return null;
  }
}

/** Keep a map within what a link can hold: the longest shapes, with few enough points. */
export function trimMap(m: CustomMap): CustomMap {
  const size = (pts: P[]) => pts.reduce((n, p, i) => (i ? n + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
  const fit = (pts: P[]) => {
    let out = pts;
    for (let t = 9; out.length > MAX_POINTS; t *= 1.6) out = simplify(pts, t);
    return out;
  };
  return {
    ...m,
    rivers: [...m.rivers].sort((a, b) => size(b.pts) - size(a.pts)).slice(0, MAX_SHAPES).map((r) => ({ w: r.w, pts: fit(r.pts) })),
    seas: [...m.seas].sort((a, b) => size(b) - size(a)).slice(0, MAX_SHAPES).map(fit),
  };
}

export function toCity(m: CustomMap): CityDef {
  const city: CityDef = {
    id: 'custom',
    code: encodeMap(m),
    name: m.name,
    country: 'Player map',
    credit: m.osm ? 'Water © OpenStreetMap contributors' : undefined,
    tagline: '',
    difficulty: 2,
    start: [0, 0],
    lines: m.lines,
    maxLines: Math.max(7, m.lines),
    locos: m.locos,
    tunnels: m.tunnels,
    crossing: 'bridge',
    paxRate: [0.85, 1.05, 1.3][m.crowd - 1],
    stationPace: 1,
    palette: ['#2ee6ff', '#ff4fa3', '#b6ff3b', '#ffb72e', '#9d7bff', '#ff6b4a', '#3dffb4', '#f2f5ff'],
    rivers: m.rivers,
    seas: m.seas,
  };
  // Open on the driest spot near the middle.
  const water = new Water(city);
  let best = -Infinity;
  for (let x = -700; x <= 700; x += 100)
    for (let y = -400; y <= 400; y += 100) {
      let dry = -Math.hypot(x, y) / 150;
      for (let i = 0; i < 16; i++) {
        const p: V = { x: x + Math.cos((i * Math.PI) / 8) * (i % 2 ? 80 : 190), y: y + Math.sin((i * Math.PI) / 8) * (i % 2 ? 80 : 150) };
        if (!water.inWater(p, 26)) dry++;
      }
      if (dry > best) [best, city.start] = [dry, [x, y]];
    }
  return city;
}

/** Is there enough dry land for a city to grow? */
export function playable(city: CityDef): boolean {
  const g = new Game(city, 'normal', 1, false, true);
  for (let i = 0; i < 20; i++) g.spawnStation();
  return g.stations.length >= 18;
}
