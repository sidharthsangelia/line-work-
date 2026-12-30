import { type V, clamp, lerp } from './geom';
import type { Drag } from './input';
import { shapePath } from './shapes';
import { type Game, type Line, type Station, type Train, HANDLE_LEN } from './sim';
import { WORLD } from './world';

export const C = {
  bg: '#061227',
  grid: '#4f8fff',
  waterFill: '#0c2a52',
  waterEdge: '#3f86e0',
  waterFlow: '#14396b',
  stationFill: '#061227',
  stationStroke: '#e9f1ff',
  pax: '#a8c6ff',
  warn: '#ffb72e',
  danger: '#ff4f5e',
};

const LW = 8; // line width (world units)
const SR = 11.5; // station radius
const TRAIN_L = 26;
const TRAIN_W = 14;
const CAR_GAP = 30;

export interface Camera {
  x: number;
  y: number;
  s: number;
}

const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

export class Renderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  cam: Camera = { x: 0, y: 0, s: 1 };
  W = 0;
  H = 0;
  dpr = 1;
  padTop = 76;
  padBottom = 96;
  insetLeft = 0;
  /** Grid, water and vignette, repainted only when the camera, size or city changes. */
  private bg = document.createElement('canvas').getContext('2d', { alpha: false })!;
  private bgKey = '';
  private bgWater: Game['water'] | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.resize();
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = this.canvas.clientWidth;
    this.H = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    this.bg.canvas.width = this.canvas.width;
    this.bg.canvas.height = this.canvas.height;
    this.bgKey = '';
  }

  /** Camera that fits the given world rect inside the play area. */
  fit(b: { minX: number; maxX: number; minY: number; maxY: number }, pad = 1.12): Camera {
    const vw = this.W - this.insetLeft - 40;
    const vh = this.H - this.padTop - this.padBottom;
    const bw = (b.maxX - b.minX) * pad;
    const bh = (b.maxY - b.minY) * pad;
    const s = clamp(Math.min(vw / bw, vh / bh), 0.12, 1.7);
    const cx = (b.minX + b.maxX) / 2 - this.insetLeft / 2 / s;
    const cy = (b.minY + b.maxY) / 2 - (this.padTop - this.padBottom) / 2 / s;
    return { x: cx, y: cy, s };
  }

  follow(target: Camera, dt: number) {
    // Settle once within a fraction of a pixel, so the cached background can be reused.
    const { x, y, s } = this.cam;
    if (Math.hypot(target.x - x, target.y - y) * s < 0.2 && Math.abs(target.s / s - 1) * Math.max(this.W, this.H) < 0.2) {
      this.cam = { ...target };
      return;
    }
    const k = 1 - Math.exp(-dt * 2.2);
    this.cam.x = lerp(this.cam.x, target.x, k);
    this.cam.y = lerp(this.cam.y, target.y, k);
    this.cam.s = lerp(this.cam.s, target.s, k);
  }

  toWorld(sx: number, sy: number): V {
    return { x: (sx - this.W / 2) / this.cam.s + this.cam.x, y: (sy - this.H / 2) / this.cam.s + this.cam.y };
  }
  toScreen(p: V): V {
    return { x: (p.x - this.cam.x) * this.cam.s + this.W / 2, y: (p.y - this.cam.y) * this.cam.s + this.H / 2 };
  }

  private worldTransform() {
    const { s, x, y } = this.cam;
    const d = this.dpr;
    this.ctx.setTransform(s * d, 0, 0, s * d, (this.W / 2 - x * s) * d, (this.H / 2 - y * s) * d);
  }

  // ---------------------------------------------------------------------------

  draw(g: Game, drag: Drag | null, now: number, hover: V | null) {
    const ctx = this.ctx;
    const key = `${this.cam.x},${this.cam.y},${this.cam.s}`;
    if (key !== this.bgKey || g.water !== this.bgWater) {
      this.bgKey = key;
      this.bgWater = g.water;
      this.paintBackground(g);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.bg.canvas, 0, 0);
    this.worldTransform();

    for (const l of g.lines) this.drawLine(g, l, now, drag);
    for (const l of g.lines) for (const t of l.trains) if (!(drag?.kind === 'train' && drag.train === t)) this.drawTrain(g, t);
    for (const s of g.stations) this.drawStation(g, s, now);
    this.drawDrag(g, drag, now);
    if (!drag && hover) this.drawHover(g, hover);
    if (g.over && g.overStation) this.drawGameOverFocus(g.overStation, now);
  }

  private paintBackground(g: Game) {
    const main = this.ctx;
    const ctx = (this.ctx = this.bg);
    const { W, H, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);
    this.worldTransform();
    this.drawGrid();
    this.drawWater(g);
    this.drawBounds(g);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,4,14,0.55)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
    this.ctx = main;
  }

  private drawGrid() {
    const ctx = this.ctx;
    const tl = this.toWorld(0, 0);
    const br = this.toWorld(this.W, this.H);
    const step = 50;
    const x0 = Math.floor(tl.x / step) * step;
    const y0 = Math.floor(tl.y / step) * step;
    const px = 1 / this.cam.s;
    ctx.lineWidth = px;
    ctx.strokeStyle = 'rgba(79,143,255,0.07)';
    ctx.beginPath();
    for (let x = x0; x <= br.x; x += step) {
      if (x % 250 === 0) continue;
      ctx.moveTo(x, tl.y);
      ctx.lineTo(x, br.y);
    }
    for (let y = y0; y <= br.y; y += step) {
      if (y % 250 === 0) continue;
      ctx.moveTo(tl.x, y);
      ctx.lineTo(br.x, y);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(79,143,255,0.15)';
    ctx.beginPath();
    for (let x = Math.floor(tl.x / 250) * 250; x <= br.x; x += 250) {
      ctx.moveTo(x, tl.y);
      ctx.lineTo(x, br.y);
    }
    for (let y = Math.floor(tl.y / 250) * 250; y <= br.y; y += 250) {
      ctx.moveTo(tl.x, y);
      ctx.lineTo(br.x, y);
    }
    ctx.stroke();
  }

  private drawBounds(g: Game) {
    // Faint blueprint crop marks at the world edge.
    const ctx = this.ctx;
    const px = 1 / this.cam.s;
    ctx.strokeStyle = 'rgba(120,170,255,0.22)';
    ctx.lineWidth = px * 1.2;
    const m = 24;
    const { minX, maxX, minY, maxY } = WORLD;
    ctx.beginPath();
    for (const [x, y, sx, sy] of [
      [minX, minY, 1, 1], [maxX, minY, -1, 1], [minX, maxY, 1, -1], [maxX, maxY, -1, -1],
    ]) {
      ctx.moveTo(x, y + sy * m);
      ctx.lineTo(x, y);
      ctx.lineTo(x + sx * m, y);
    }
    ctx.stroke();
    void g;
  }

  drawWater(g: Game) {
    const ctx = this.ctx;
    const w = g.water;
    const px = 1 / this.cam.s;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // Edges first, then fills, so overlaps merge cleanly.
    ctx.strokeStyle = C.waterEdge;
    ctx.fillStyle = C.waterFill;
    for (const s of w.seas) {
      ctx.lineWidth = px * 3;
      ctx.beginPath();
      s.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
    }
    for (const r of w.rivers) {
      ctx.lineWidth = r.w + px * 3;
      this.polyline(r.pts);
      ctx.stroke();
    }
    for (const s of w.seas) {
      ctx.beginPath();
      s.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = C.waterFill;
    for (const r of w.rivers) {
      ctx.lineWidth = r.w;
      this.polyline(r.pts);
      ctx.stroke();
    }
    // Flow lines for a drafted look.
    ctx.strokeStyle = C.waterFlow;
    ctx.setLineDash([18, 14]);
    ctx.lineWidth = px * 1.5;
    for (const r of w.rivers) {
      this.polyline(r.pts);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  private polyline(pts: V[]) {
    const ctx = this.ctx;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  }

  /** Trace a polyline with softly rounded octilinear bends. */
  private roundedPath(pts: V[], radius = 16, closed = false) {
    const ctx = this.ctx;
    ctx.beginPath();
    if (pts.length < 2) return;
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const c = pts[i + 1];
      const l1 = Math.hypot(b.x - a.x, b.y - a.y);
      const l2 = Math.hypot(c.x - b.x, c.y - b.y);
      // Limit radius so the arc's tangent points stay within half of each leg,
      // otherwise sharp reversals make arcTo shoot off to infinity.
      let r = 0;
      if (l1 > 0.01 && l2 > 0.01) {
        const cos = ((a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y)) / (l1 * l2);
        const phi = Math.acos(Math.max(-1, Math.min(1, cos)));
        r = Math.min(radius, (Math.min(l1, l2) / 2) * Math.tan(phi / 2));
      }
      if (r > 0.5 && Number.isFinite(r)) ctx.arcTo(b.x, b.y, c.x, c.y, r);
      else ctx.lineTo(b.x, b.y);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    if (closed) ctx.closePath();
  }

  private drawLine(g: Game, l: Line, now: number, drag: Drag | null) {
    const ctx = this.ctx;
    if (l.pts.length < 2) return;
    const age = g.t - l.born;
    const grow = clamp(age / 0.35, 0, 1);
    const active = drag && 'line' in drag && drag.line === l;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Bridges / tunnels: pale casing over water.
    for (const s of l.segs)
      for (const [a, b] of s.wet) {
        ctx.strokeStyle = 'rgba(233,241,255,0.9)';
        ctx.lineWidth = LW + 7;
        ctx.lineCap = 'butt';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.strokeStyle = C.bg;
        ctx.lineWidth = LW + 3;
        ctx.stroke();
      }
    ctx.lineCap = 'round';

    // Glow
    ctx.globalAlpha = (active ? 0.3 : 0.16) * grow;
    ctx.strokeStyle = l.color;
    ctx.lineWidth = LW * 2.6;
    this.roundedPath(l.pts, 16, l.loop);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = LW * (0.6 + 0.4 * grow);
    ctx.stroke();

    // Terminal handles ("T" caps)
    for (const h of [l.head, l.tail]) {
      if (!h) continue;
      const hovering = drag && drag.kind === 'extend' && drag.line === l;
      const len = HANDLE_LEN * (hovering ? 1 : 0.85);
      const end = { x: h.base.x + h.dir.x * len, y: h.base.y + h.dir.y * len };
      ctx.strokeStyle = l.color;
      ctx.lineWidth = LW;
      ctx.beginPath();
      ctx.moveTo(h.base.x, h.base.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
      const nx = -h.dir.y;
      const ny = h.dir.x;
      ctx.lineWidth = LW * 0.9;
      ctx.beginPath();
      ctx.moveTo(end.x + nx * 11, end.y + ny * 11);
      ctx.lineTo(end.x - nx * 11, end.y - ny * 11);
      ctx.stroke();
    }
    void now;
  }

  private drawTrain(g: Game, t: Train, ghost?: V) {
    const ctx = this.ctx;
    const line = t.line;
    if (line.stations.length < 2 && !ghost) return;
    const cap = 6;
    const units = 1 + t.cars;
    const pax = t.pax;
    for (let k = units - 1; k >= 0; k--) {
      let pos: V;
      let ang: number;
      if (ghost) {
        pos = { x: ghost.x - k * CAR_GAP, y: ghost.y };
        ang = 0;
      } else if (k === 0) {
        pos = t.pos;
        ang = t.angle;
      } else {
        const pa = g.pointAt(line, t.d - t.dir * k * CAR_GAP);
        pos = pa.pos;
        ang = pa.angle;
      }
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.rotate(ang);
      ctx.globalAlpha = ghost ? 0.85 : 1;
      ctx.fillStyle = line.color;
      ctx.strokeStyle = C.bg;
      ctx.lineWidth = 3;
      roundRect(ctx, -TRAIN_L / 2, -TRAIN_W / 2, TRAIN_L, TRAIN_W, 3.5);
      ctx.stroke();
      ctx.fill();
      if (t.express && k === 0) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        roundRect(ctx, -TRAIN_L / 2 - 2.5, -TRAIN_W / 2 - 2.5, TRAIN_L + 5, TRAIN_W + 5, 5);
        ctx.stroke();
      }
      // passengers in this unit
      ctx.fillStyle = C.bg;
      const slice = pax.slice(k * cap, k * cap + cap);
      ctx.beginPath();
      slice.forEach((p, i) => {
        const col = i % 3;
        const row = Math.floor(i / 3);
        shapePath(ctx, p.dest, -7.5 + col * 7.5, -3.2 + row * 6.4, 2.4);
      });
      ctx.fill();
      ctx.restore();
    }
  }

  private drawStation(g: Game, s: Station, now: number) {
    const ctx = this.ctx;
    const age = g.t - s.born;
    const pop = age < 0.7 ? easeOutBack(clamp(age / 0.7, 0, 1)) : 1;
    const r = SR * pop;
    if (r <= 0.1) return;

    // Arrival ripple
    if (age < 2.2 && s.born > 0) {
      const k = age / 2.2;
      ctx.strokeStyle = `rgba(233,241,255,${0.5 * (1 - k)})`;
      ctx.lineWidth = 2 / this.cam.s;
      ctx.beginPath();
      ctx.arc(s.pos.x, s.pos.y, SR + k * 70, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Overcrowding timer
    if (s.crowd > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);
      const col = s.crowd > 0.6 ? C.danger : C.warn;
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.08 + 0.1 * s.crowd * pulse;
      ctx.beginPath();
      ctx.arc(s.pos.x, s.pos.y, 34 + 6 * pulse * s.crowd, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.25;
      ctx.strokeStyle = col;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(s.pos.x, s.pos.y, 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(s.pos.x, s.pos.y, 26, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * s.crowd);
      ctx.stroke();
    }

    if (s.interchange) {
      ctx.fillStyle = C.stationFill;
      ctx.strokeStyle = C.stationStroke;
      ctx.lineWidth = 3;
      ctx.beginPath();
      shapePath(ctx, s.shape, s.pos.x, s.pos.y, r + 8);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = C.stationFill;
    ctx.strokeStyle = C.stationStroke;
    ctx.lineWidth = 3.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    shapePath(ctx, s.shape, s.pos.x, s.pos.y, r);
    ctx.fill();
    ctx.stroke();

    // Waiting passengers
    const cap = g.capacity(s);
    const over = s.queue.length > cap;
    ctx.fillStyle = over ? C.warn : C.pax;
    const per = 6;
    const x0 = s.pos.x + SR + 12;
    const y0 = s.pos.y - 6;
    ctx.beginPath();
    s.queue.forEach((p, i) => {
      const col = i % per;
      const row = Math.floor(i / per);
      shapePath(ctx, p.dest, x0 + col * 10.5, y0 + row * 11, 3.6);
    });
    ctx.fill();
  }

  private drawDrag(g: Game, drag: Drag | null, now: number) {
    if (!drag) return;
    const ctx = this.ctx;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const previewFrom = (from: Station, color: string) => {
      const r = g.computeRoute(from.pos, drag.cursor);
      const ok = r.crossing.count <= g.tunnelsFree;
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = ok ? color : C.danger;
      ctx.lineWidth = LW;
      if (!ok) ctx.setLineDash([10, 10]);
      this.roundedPath(r.pts);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    };
    if (drag.kind === 'newline') {
      const color = g.city.palette[drag.slot % g.city.palette.length];
      previewFrom(drag.from, color);
      this.ring(drag.from.pos, color, now);
    } else if (drag.kind === 'extend') {
      const st = drag.line.stations;
      const from = drag.end === 'tail' ? st[st.length - 1] : st[0];
      if (from) previewFrom(from, drag.line.color);
    } else if (drag.kind === 'segment') {
      const st = drag.line.stations;
      const a = st[drag.seg];
      const b = st[(drag.seg + 1) % st.length];
      if (a && b) {
        previewFrom(a, drag.line.color);
        previewFrom(b, drag.line.color);
      }
    } else if (drag.kind === 'train') {
      this.drawTrain(g, drag.train, drag.cursor);
    } else if (drag.kind === 'resource') {
      this.drawResourceGhost(drag.res, drag.cursor, drag.target);
    }
    const s = g.stationAt(drag.cursor, 26 / Math.min(1, this.cam.s));
    if (s && drag.kind !== 'train' && (drag.kind !== 'resource' || drag.res === 'interchange'))
      this.ring(s.pos, '#ffffff', now);
  }

  private drawResourceGhost(res: string, p: V, target: V | null) {
    const ctx = this.ctx;
    if (target) {
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2 / this.cam.s;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(target.x, target.y, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#e9f1ff';
    ctx.strokeStyle = '#e9f1ff';
    if (res === 'interchange') {
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 18, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      roundRect(ctx, p.x - TRAIN_L / 2, p.y - TRAIN_W / 2, TRAIN_L, TRAIN_W, 3.5);
      if (res === 'car') {
        ctx.lineWidth = 2.5;
        ctx.stroke();
      } else ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawHover(g: Game, p: V) {
    const r = 18 / Math.min(1, this.cam.s);
    const h = g.handleAt(p, r);
    if (h) {
      const hd = h.line[h.end]!;
      this.ring(hd.pos, h.line.color, performance.now(), 14);
    }
  }

  private ring(p: V, color: string, now: number, r = 22) {
    const ctx = this.ctx;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.01);
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.45 + 0.4 * pulse;
    ctx.lineWidth = 2.2 / Math.min(1, this.cam.s);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r + pulse * 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private drawGameOverFocus(s: Station, now: number) {
    const ctx = this.ctx;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.006);
    ctx.strokeStyle = C.danger;
    ctx.lineWidth = 3 / this.cam.s;
    for (let i = 0; i < 3; i++) {
      ctx.globalAlpha = (0.6 - i * 0.18) * (0.6 + 0.4 * pulse);
      ctx.beginPath();
      ctx.arc(s.pos.x, s.pos.y, 40 + i * 18 + pulse * 6, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
