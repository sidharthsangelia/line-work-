import type { CityDef } from './cities';
import { type V, dist, distToSeg, pointInPoly, smooth } from './geom';

export interface RiverShape {
  pts: V[];
  w: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface WaterCrossing {
  count: number;
  intervals: [V, V][];
}

export const WORLD = { minX: -1000, maxX: 1000, minY: -650, maxY: 650 };

export class Water {
  rivers: RiverShape[];
  seas: V[][];

  constructor(city: CityDef) {
    this.rivers = city.rivers.map((r) => {
      const pts = smooth(r.pts.map(([x, y]) => ({ x, y })), 10);
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const pad = r.w;
      return {
        pts,
        w: r.w,
        minX: Math.min(...xs) - pad,
        maxX: Math.max(...xs) + pad,
        minY: Math.min(...ys) - pad,
        maxY: Math.max(...ys) + pad,
      };
    });
    this.seas = city.seas.map((s) => smooth(s.map(([x, y]) => ({ x, y })), 6, true));
  }

  /** Is the point in water (optionally with an extra margin of shoreline)? */
  inWater(p: V, margin = 0): boolean {
    for (const r of this.rivers) {
      if (p.x < r.minX - margin || p.x > r.maxX + margin || p.y < r.minY - margin || p.y > r.maxY + margin) continue;
      const lim = r.w / 2 + margin;
      for (let i = 0; i < r.pts.length - 1; i++) {
        if (distToSeg(p, r.pts[i], r.pts[i + 1]) < lim) return true;
      }
    }
    for (const s of this.seas) {
      if (pointInPoly(p, s)) return true;
      if (margin > 0) {
        for (let i = 0; i < s.length; i++) {
          if (distToSeg(p, s[i], s[(i + 1) % s.length]) < margin) return true;
        }
      }
    }
    return false;
  }

  /** Count land→water entries along a polyline, with the wet intervals. */
  crossings(pts: V[]): WaterCrossing {
    const intervals: [V, V][] = [];
    let count = 0;
    let wet = false;
    let enter: V | null = null;
    let last: V = pts[0];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const L = dist(a, b);
      const steps = Math.max(1, Math.ceil(L / 5));
      for (let s = i === 0 ? 0 : 1; s <= steps; s++) {
        const t = s / steps;
        const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        const w = this.inWater(p);
        if (w && !wet) {
          count++;
          enter = p;
        } else if (!w && wet && enter) {
          intervals.push([enter, last]);
          enter = null;
        }
        wet = w;
        last = p;
      }
    }
    if (wet && enter) intervals.push([enter, last]);
    return { count, intervals };
  }
}
