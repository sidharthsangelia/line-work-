// The finished network as a printable transit map.

import { C, tint } from '../game/themes';
import type { V } from '../game/geom';
import { Renderer } from '../game/render';
import type { Game, Station } from '../game/sim';

const W = 1200;
const H = 1500;
const M = 64;

// Invented names: 14 × 10 = 140, comfortably more than a run's stations.
const FIRST = ['Ash', 'Bell', 'Copper', 'Dover', 'Elm', 'Fern', 'Garnet', 'Harbour', 'Iron', 'Juniper', 'Kings', 'Lantern', 'Mill', 'North'];
const LAST = ['gate', ' Cross', ' Park', ' Hill', ' Quay', ' Street', 'field', ' Row', ' Green', ' Yard'];

export function stationName(seed: number, id: number) {
  // 37 shares no factor with 140, so names never repeat within a run.
  const n = ((seed % 140) + id * 37) % 140;
  return FIRST[n % 14] + LAST[Math.floor(n / 14)];
}

type Box = [x0: number, y0: number, x1: number, y1: number];
const hits = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

export async function posterPNG(g: Game): Promise<Blob> {
  await Promise.all(['700 80px "Space Grotesk"', '500 19px "Space Grotesk"', '600 24px "JetBrains Mono"'].map((f) => document.fonts.load(f))).catch(() => {});
  const canvas = document.createElement('canvas');
  const r = new Renderer(canvas);
  r.resize(W, H, 1);
  r.padTop = 230;
  r.padBottom = 150;
  const xs = g.stations.map((s) => s.pos.x);
  const ys = g.stations.map((s) => s.pos.y);
  r.cam = r.fit({ minX: Math.min(...xs) - 50, maxX: Math.max(...xs) + 50, minY: Math.min(...ys) - 40, maxY: Math.max(...ys) + 40 });
  r.drawPoster(g);

  const ctx = r.ctx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  labels(ctx, r, g);

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.stationStroke;
  ctx.font = '700 80px "Space Grotesk", sans-serif';
  ctx.fillText(g.city.name, M, 136);
  ctx.font = '600 24px "JetBrains Mono", monospace';
  ctx.fillStyle = tint(g.city.palette[0]);
  const weeks = `${g.week + 1} ${g.week ? 'weeks' : 'week'}`;
  ctx.fillText(`${g.score.toLocaleString()} passengers · ${weeks} · ${g.stations.length} stations`, M, 184);

  g.lines.forEach((l, i) => {
    ctx.fillStyle = tint(l.color);
    ctx.fillRect(M + i * 58, H - 112, 44, 8);
  });
  ctx.fillStyle = C.pax;
  ctx.font = '400 21px "JetBrains Mono", monospace';
  const date = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  ctx.fillText(date, M, H - 62);
  ctx.textAlign = 'right';
  ctx.fillText(`Linework · ${location.host}`, W - M, H - 62);
  if (g.city.credit) ctx.fillText(g.city.credit, W - M, H - 30);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No image'))), 'image/png'));
}

function labels(ctx: CanvasRenderingContext2D, r: Renderer, g: Game) {
  const size = 19;
  const gap = 20 * r.cam.s + 5;
  const taken: Box[] = g.stations.map((s) => {
    const p = r.toScreen(s.pos);
    const k = (s.interchange ? 22 : 15) * r.cam.s;
    return [p.x - k, p.y - k, p.x + k, p.y + k];
  });
  const track: V[] = [];
  for (const l of g.lines) for (let d = 0; d <= l.total; d += 8) track.push(r.toScreen(g.pointAt(l, d).pos));

  // Busiest stations get their names placed first.
  const served = (s: Station) => g.lines.filter((l) => l.stations.includes(s)).length + (s.interchange ? 9 : 0);
  ctx.font = `500 ${size}px "Space Grotesk", sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const s of [...g.stations].sort((a, b) => served(b) - served(a))) {
    const name = stationName(g.seed, s.id);
    const p = r.toScreen(s.pos);
    const w = ctx.measureText(name).width;
    const spots: V[] = [
      { x: p.x + gap, y: p.y },
      { x: p.x - gap - w, y: p.y },
      { x: p.x - w / 2, y: p.y - gap - size / 2 },
      { x: p.x - w / 2, y: p.y + gap + size / 2 },
    ];
    const free = spots
      .map((at) => ({ at, box: [at.x - 4, at.y - size / 2 - 2, at.x + w + 4, at.y + size / 2 + 2] as Box }))
      .filter(({ box }) => box[0] > 16 && box[2] < W - 16 && !taken.some((t) => hits(t, box)));
    const onTrack = (b: Box) => track.filter((t) => t.x > b[0] && t.x < b[2] && t.y > b[1] && t.y < b[3]).length;
    const best = free.sort((a, b) => onTrack(a.box) - onTrack(b.box))[0];
    if (!best) continue;
    taken.push(best.box);
    ctx.strokeStyle = C.bg;
    ctx.lineWidth = 6;
    ctx.strokeText(name, best.at.x, best.at.y);
    ctx.fillStyle = C.stationStroke;
    ctx.fillText(name, best.at.x, best.at.y);
  }
}
