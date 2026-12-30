// Rivers and lakes for a real place, from OpenStreetMap. Only runs when the player asks for a place.

import type { P, River } from '../game/cities';
import { type CustomMap, cleanName, emptyMap, simplify, trimMap } from '../game/custom';

const METRES_PER_UNIT = 9;

interface Way {
  tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
}

const get = async (url: string, init?: RequestInit) => {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error('The map service is busy. Try again in a minute.');
  return r.json();
};

export async function loadPlace(query: string): Promise<CustomMap> {
  const [hit] = (await get(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`)) as { lat: string; lon: string; name?: string }[];
  if (!hit) throw new Error('No place found with that name.');
  const [lat, lon] = [Number(hit.lat), Number(hit.lon)];
  const perLat = 111_320 / METRES_PER_UNIT;
  const perLon = perLat * Math.cos((lat * Math.PI) / 180);
  const box = [lat - 650 / perLat, lon - 1000 / perLon, lat + 650 / perLat, lon + 1000 / perLon].map((n) => n.toFixed(5)).join(',');
  const data = `[out:json][timeout:25];(way[waterway=river](${box});way[natural=water](${box})(if:length()>1800););out tags geom;`;
  const { elements } = (await get('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data }) })) as { elements: Way[] };
  const map = fromWays(elements, (g) => [(g.lon - lon) * perLon, (lat - g.lat) * perLat]);
  if (!map.rivers.length && !map.seas.length) throw new Error('No rivers or lakes on the map there. Try somewhere else.');
  return { ...map, name: cleanName(hit.name || query), osm: true };
}

export function fromWays(ways: Way[], project: (g: { lat: number; lon: number }) => P): CustomMap {
  const inside = ([x, y]: P) => Math.abs(x) < 1400 && Math.abs(y) < 1050;
  const rivers: River[] = [];
  const seas: P[][] = [];
  for (const w of ways) {
    const pts = (w.geometry ?? []).map(project);
    const closed = pts.length > 3 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1];
    if (w.tags?.natural === 'water') {
      if (closed && pts.every(inside)) seas.push(simplify(pts.slice(0, -1)));
      continue;
    }
    const width = Math.min(90, Math.max(20, (parseFloat(w.tags?.width ?? '') || 250) / METRES_PER_UNIT));
    // Keep each stretch that lies on the map.
    let run: P[] = [];
    for (const p of [...pts, [9999, 9999] as P]) {
      if (inside(p)) run.push(p);
      else {
        if (run.length > 1) rivers.push({ w: width, pts: run });
        run = [];
      }
    }
  }
  // A river is mapped as many short ways. Join them end to end.
  const same = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.5;
  for (let i = 0; i < rivers.length; i++) {
    for (let j = i + 1; j < rivers.length; j++) {
      const [a, b] = [rivers[i].pts, rivers[j].pts];
      const joined = same(a[a.length - 1], b[0]) ? [...a, ...b.slice(1)] : same(b[b.length - 1], a[0]) ? [...b, ...a.slice(1)] : null;
      if (!joined) continue;
      rivers[i] = { w: Math.max(rivers[i].w, rivers[j].w), pts: joined };
      rivers.splice(j, 1);
      j = i;
    }
  }
  return trimMap({ ...emptyMap(), rivers: rivers.map((r) => ({ w: Math.round(r.w), pts: simplify(r.pts) })).filter((r) => r.pts.length > 1), seas: seas.filter((s) => s.length > 2) });
}
