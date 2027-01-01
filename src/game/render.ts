import { type V, clamp, lerp } from './geom';
import type { Drag } from './input';
import { shapePath } from './shapes';
import { type Game, type Line, type Passenger, type Station, type Train, HANDLE_LEN, TRAINS } from './sim';
import { C, tint } from './themes';
import { WORLD } from './world';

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

const beyond = (p: V): V => ({
  x: p.x + (p.x > WORLD.maxX ? 1500 : p.x < WORLD.minX ? -1500 : 0),
  y: p.y + (p.y > WORLD.maxY ? 1500 : p.y < WORLD.minY ? -1500 : 0),
});

export type Skin = 'classic' | 'bullet' | 'stripe' | 'tram';

interface Pop {
  p: V;
  color: string;
  text: string;
  at: number;
}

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
  skin: Skin = 'classic';
  /** Shakes, pops and rain. Off for people who prefer less motion. */
  effects = true;
  /** Keyboard play: where the cursor is, and the station a line is being drawn from. */
  focus: Station | null = null;
  picked: Station | null = null;
  private pops: Pop[] = [];
  /** Grid, water and vignette, repainted only when the camera, size or city changes. */
  private bg = document.createElement('canvas').getContext('2d', { alpha: false })!;
  private bgKey = '';
  private bgWater: Game['water'] | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.resize();
  }

  resize(w = this.canvas.clientWidth, h = this.canvas.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2)) {
    this.dpr = dpr;
    this.W = w;
    this.H = h;
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    this.bg.canvas.width = this.canvas.width;
    this.bg.canvas.height = this.canvas.height;
    this.bgKey = '';
  }

  /** Forget the painted background, after a theme change. */
  repaint() {
    this.bgKey = '';
  }

  private seen = new WeakMap<Line | Station, number>();

  pop(p: V, color: string, text = '') {
    if (this.effects && this.pops.length < 60) this.pops.push({ p, color, text, at: performance.now() });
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
    this.refreshBackground(g);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.bg.canvas, 0, 0);
    this.worldTransform();

    this.drawNight(g);
    this.drawWall(g);
    this.drawBuses(g);
    for (const l of g.lines) this.drawLine(g, l, now, drag);
    for (const l of g.lines) for (const t of l.trains) if (!(drag?.kind === 'train' && drag.train === t)) this.drawTrain(g, t);
    for (const s of g.stations) this.drawStation(g, s, now);
    this.drawEvent(g, now);
    this.drawPops(now);
    if (this.picked) this.ring(this.picked.pos, C.warn, now, 26);
    if (this.focus) this.ring(this.focus.pos, C.stationStroke, now, 20);
    this.drawDrag(g, drag, now);
    if (!drag && hover) this.drawHover(g, hover);
    if (g.over && g.overStation) this.drawGameOverFocus(g.overStation, now);
    if (this.effects && (g.active('rain') || g.monsoon)) this.drawRain(now);
  }

  /** Just the map: no trains, passengers or warnings. */
  drawPoster(g: Game) {
    this.refreshBackground(g);
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.drawImage(this.bg.canvas, 0, 0);
    this.worldTransform();
    this.drawWall(g);
    this.drawBuses(g);
    for (const l of g.lines) this.drawLine(g, { ...l, born: -Infinity }, 0, null);
    for (const s of g.stations) this.drawStation(g, { ...s, queue: [], crowd: 0, born: -Infinity }, 0);
  }

  private refreshBackground(g: Game) {
    const key = `${this.cam.x},${this.cam.y},${this.cam.s}`;
    if (key === this.bgKey && g.water === this.bgWater) return;
    this.bgKey = key;
    this.bgWater = g.water;
    this.paintBackground(g);
  }

  /** Dusk falls late in each day: the map dims and windows light up around the stations. */
  private drawNight(g: Game) {
    const d = g.dayProgress;
    const night = clamp(Math.min((d - 0.68) / 0.12, (1 - d) / 0.08), 0, 1);
    if (!night || !this.effects) return;
    const ctx = this.ctx;
    ctx.globalAlpha = 0.28 * night;
    ctx.fillStyle = C.vignette;
    const [a, b] = [this.toWorld(0, 0), this.toWorld(this.W, this.H)];
    ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
    ctx.globalAlpha = 0.75 * night;
    ctx.fillStyle = C.window;
    for (const s of g.stations)
      for (let i = 0; i < 9; i++) {
        // Scattered, but in the same places every night.
        const angle = s.id * 1.7 + i * 2.4;
        const r = 24 + ((s.id * 31 + i * 47) % 40);
        ctx.fillRect(s.pos.x + Math.cos(angle) * r, s.pos.y + Math.sin(angle) * r, 2.6, 2.6);
      }
    ctx.globalAlpha = 1;
  }

  private drawWall(g: Game) {
    const x = g.wallX;
    if (x === null) return;
    const ctx = this.ctx;
    ctx.strokeStyle = C.danger;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 5;
    ctx.setLineDash([22, 7]);
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(x, WORLD.minY - 1500);
    ctx.lineTo(x, WORLD.maxY + 1500);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  private drawBuses(g: Game) {
    const ctx = this.ctx;
    for (const { a, b, t } of g.buses) {
      ctx.strokeStyle = ctx.fillStyle = C.pax;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.setLineDash([1, 9]);
      ctx.beginPath();
      ctx.moveTo(a.pos.x, a.pos.y);
      ctx.lineTo(b.pos.x, b.pos.y);
      ctx.stroke();
      ctx.setLineDash([]);
      const k = Math.abs(((t / 7) * 2) % 2 - 1);
      roundRect(ctx, lerp(a.pos.x, b.pos.x, k) - 7, lerp(a.pos.y, b.pos.y, k) - 5, 14, 10, 3);
      ctx.fill();
    }
  }

  /** Mark the station, shape or line a city event is about. */
  private drawEvent(g: Game, now: number) {
    const e = g.event;
    if (!e || e.phase === 'planned') return;
    const color = e.phase === 'on' ? C.danger : C.warn;
    for (const s of g.stations) {
      if (s.id !== e.station && (e.kind !== 'festival' || s.shape !== e.shape)) continue;
      this.ring(s.pos, color, now, 30);
      if (!g.isClosed(s)) continue;
      const ctx = this.ctx;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(s.pos.x - 15, s.pos.y - 15);
      ctx.lineTo(s.pos.x + 15, s.pos.y + 15);
      ctx.stroke();
    }
  }

  private drawPops(now: number) {
    const ctx = this.ctx;
    this.pops = this.pops.filter((p) => now - p.at < 900);
    ctx.textAlign = 'center';
    for (const { p, color, text, at } of this.pops) {
      const k = (now - at) / 900;
      ctx.globalAlpha = (1 - k) ** 2;
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.lineWidth = 3 * (1 - k) + 0.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, SR + 26 * (1 - (1 - k) ** 3), 0, Math.PI * 2);
      ctx.stroke();
      if (!text) continue;
      ctx.font = `700 ${18 / Math.min(1, this.cam.s)}px "Space Grotesk", sans-serif`;
      ctx.fillText(text, p.x, p.y - 22 - 26 * k);
    }
    ctx.textAlign = 'start';
    ctx.globalAlpha = 1;
  }

  private drawRain(now: number) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.strokeStyle = C.waterEdge;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 110; i++) {
      const speed = 0.5 + (i % 7) * 0.06;
      const y = (i * 97 + now * speed) % (this.H + 40) - 20;
      const x = ((i * 151 - now * speed * 0.18) % this.W + this.W) % this.W;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 3, y + 15);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    this.worldTransform();
  }

  /** Riders grouped by how they look, so each group is a single fill. */
  private drawRiders(g: Game, list: Passenger[], at: (i: number) => V, r: number, plain: string, stranded?: (p: Passenger) => boolean) {
    const ctx = this.ctx;
    const looks: Record<string, [Passenger, number][]> = { plain: [], vip: [], group: [], stranded: [] };
    list.forEach((p, i) => looks[p.kind === 'vip' && g.t <= p.due! ? 'vip' : stranded?.(p) ? 'stranded' : p.kind === 'group' ? 'group' : 'plain'].push([p, i]));
    for (const [look, riders] of Object.entries(looks)) {
      if (!riders.length) continue;
      ctx.fillStyle = ctx.strokeStyle = look === 'vip' ? C.vip : look === 'group' ? C.group : plain;
      ctx.beginPath();
      for (const [p, i] of riders) shapePath(ctx, p.dest, at(i).x, at(i).y, look === 'vip' ? r * 1.25 : r);
      // Hollow: there is no way to get there yet.
      if (look === 'stranded') {
        ctx.lineWidth = 1.3;
        ctx.stroke();
      } else ctx.fill();
    }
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
    v.addColorStop(0, C.vignette + '00');
    v.addColorStop(1, C.vignette + '8c');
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
    ctx.strokeStyle = C.grid + '12';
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
    ctx.strokeStyle = C.grid + '26';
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
    ctx.strokeStyle = C.grid + '48';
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
    // Water that leaves the world keeps going, so tall and wide views don't show it stopping short.
    const seas = g.water.seas.map((s) => s.map(beyond));
    const rivers = g.water.rivers.map((r) => ({ w: r.w, pts: r.pts.map(beyond) }));
    const px = 1 / this.cam.s;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // Edges first, then fills, so overlaps merge cleanly.
    ctx.strokeStyle = C.waterEdge;
    ctx.fillStyle = C.waterFill;
    for (const s of seas) {
      ctx.lineWidth = px * 3;
      ctx.beginPath();
      s.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
    }
    for (const r of rivers) {
      ctx.lineWidth = r.w + px * 3;
      this.polyline(r.pts);
      ctx.stroke();
    }
    for (const s of seas) {
      ctx.beginPath();
      s.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = C.waterFill;
    for (const r of rivers) {
      ctx.lineWidth = r.w;
      this.polyline(r.pts);
      ctx.stroke();
    }
    // Flow lines for a drafted look.
    ctx.strokeStyle = C.waterFlow;
    ctx.setLineDash([18, 14]);
    ctx.lineWidth = px * 1.5;
    for (const r of rivers) {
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

  /** Seconds since something appeared. Real time counts too, so things pop in while the game is paused. */
  private age(g: Game, o: Line | Station, now: number) {
    if (!this.seen.has(o)) this.seen.set(o, now);
    return Math.max(g.t - o.born, (now - this.seen.get(o)!) / 1000);
  }

  private drawLine(g: Game, l: Line, now: number, drag: Drag | null) {
    const ctx = this.ctx;
    if (l.pts.length < 2) return;
    const age = this.age(g, l, now);
    const grow = clamp(age / 0.35, 0, 1);
    const active = drag && 'line' in drag && drag.line === l;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Bridges / tunnels: pale casing over water.
    for (const s of l.segs)
      for (const [a, b] of s.wet) {
        ctx.strokeStyle = C.stationStroke + 'e6';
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
    ctx.strokeStyle = tint(l.color);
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
      ctx.strokeStyle = tint(l.color);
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
    const cap = TRAINS[t.kind].seats;
    const cols = cap > 6 ? 6 : 3;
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
      ctx.globalAlpha = ghost ? 0.85 : g.active('powercut') && g.event!.slot === line.slot ? 0.45 : 1;
      ctx.fillStyle = tint(line.color);
      ctx.strokeStyle = C.bg;
      ctx.lineWidth = 3;
      roundRect(ctx, -TRAIN_L / 2, -TRAIN_W / 2, TRAIN_L, TRAIN_W, this.skin === 'bullet' ? 6.9 : this.skin === 'tram' ? 1 : 3.5);
      ctx.stroke();
      ctx.fill();
      if (this.skin === 'stripe' || this.skin === 'tram') {
        ctx.fillStyle = C.bg + '55';
        if (this.skin === 'stripe') ctx.fillRect(-TRAIN_L / 2, -1.5, TRAIN_L, 3);
        else for (const x of [-9, 6]) ctx.fillRect(x, -TRAIN_W / 2, 3, TRAIN_W);
      }
      if (t.held && k === 0) {
        ctx.strokeStyle = C.warn;
        ctx.lineWidth = 2.5;
        roundRect(ctx, -TRAIN_L / 2 - 4, -TRAIN_W / 2 - 4, TRAIN_L + 8, TRAIN_W + 8, 6);
        ctx.stroke();
      }
      if (t.kind === 'double') {
        // Two decks: a line along every car.
        ctx.fillStyle = C.bg + '88';
        ctx.fillRect(-TRAIN_L / 2, -0.6, TRAIN_L, 1.2);
      }
      if (t.kind !== 'loco' && t.kind !== 'double' && k === 0) {
        ctx.strokeStyle = C.stationStroke;
        ctx.lineWidth = 2;
        if (t.kind === 'maglev') ctx.setLineDash([3, 3]);
        roundRect(ctx, -TRAIN_L / 2 - 2.5, -TRAIN_W / 2 - 2.5, TRAIN_L + 5, TRAIN_W + 5, t.kind === 'bullet' ? 8 : 5);
        ctx.stroke();
        ctx.setLineDash([]);
        if (t.kind === 'bullet') {
          // Pointed noses at both ends.
          ctx.fillStyle = C.stationStroke;
          for (const s of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(s * (TRAIN_L / 2 + 7), 0);
            ctx.lineTo(s * (TRAIN_L / 2 + 2), -3.5);
            ctx.lineTo(s * (TRAIN_L / 2 + 2), 3.5);
            ctx.fill();
          }
        }
      }
      // passengers in this unit
      const gap = 22.5 / cols;
      this.drawRiders(g, pax.slice(k * cap, k * cap + cap), (i) => ({ x: -11.25 + gap / 2 + (i % cols) * gap, y: -3.2 + Math.floor(i / cols) * 6.4 }), cols > 3 ? 1.5 : 2.4, C.bg);
      ctx.restore();
    }
  }

  private drawStation(g: Game, real: Station, now: number) {
    // Nerves show: a station close to failing trembles.
    if (real.hidden) {
      // Fog: something is out there.
      this.ctx.fillStyle = C.stationStroke;
      this.ctx.globalAlpha = 0.18;
      this.ctx.beginPath();
      this.ctx.arc(real.pos.x, real.pos.y, 4, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.globalAlpha = 1;
      return;
    }
    const shake = this.effects && real.crowd > 0.6 && !g.over ? (real.crowd - 0.6) * 5 : 0;
    const s = shake ? { ...real, pos: { x: real.pos.x + Math.sin(now * 0.07) * shake, y: real.pos.y + Math.cos(now * 0.09) * shake } } : real;
    const ctx = this.ctx;
    const age = this.age(g, real, now);
    const pop = age < 0.7 ? easeOutBack(clamp(age / 0.7, 0, 1)) : 1;
    const r = SR * pop;
    if (r <= 0.1) return;

    // Arrival ripple
    if (age < 2.2 && s.born > 0) {
      const k = age / 2.2;
      ctx.strokeStyle = C.stationStroke;
      ctx.globalAlpha = 0.5 * (1 - k);
      ctx.lineWidth = 2 / this.cam.s;
      ctx.beginPath();
      ctx.arc(s.pos.x, s.pos.y, SR + k * 70, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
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

    if (s.landmark) {
      // A small tag under the station: A(irport), U(niversity), H(ospital).
      const y = s.pos.y + r + 13;
      ctx.fillStyle = s.landmark === 'hospital' ? C.danger : C.stationStroke;
      ctx.beginPath();
      ctx.arc(s.pos.x, y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = C.bg;
      ctx.font = '700 10px "Space Grotesk", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.landmark[0].toUpperCase(), s.pos.x, y + 0.5);
    }

    // Waiting passengers
    const cap = g.capacity(s);
    const over = s.queue.length > cap;
    const per = 6;
    const x0 = s.pos.x + SR + 12;
    const y0 = s.pos.y - 6;
    this.drawRiders(g, s.queue, (i) => ({ x: x0 + (i % per) * 10.5, y: y0 + Math.floor(i / per) * 11 }), 3.6, over ? C.warn : C.pax, (p) => !g.canTravel(p, s));
  }

  private drawDrag(g: Game, drag: Drag | null, now: number) {
    if (!drag) return;
    const ctx = this.ctx;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const previewFrom = (from: Station, color: string) => {
      const r = g.computeRoute(from.pos, drag.cursor);
      const ok = r.crossing.count + (g.crossesWall(from.pos, drag.cursor) ? 1 : 0) <= g.tunnelsFree;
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
      const color = tint(g.city.palette[drag.slot % g.city.palette.length]);
      previewFrom(drag.from, color);
      this.ring(drag.from.pos, color, now);
    } else if (drag.kind === 'extend') {
      const st = drag.line.stations;
      const from = drag.end === 'tail' ? st[st.length - 1] : st[0];
      if (from) previewFrom(from, tint(drag.line.color));
    } else if (drag.kind === 'segment') {
      const st = drag.line.stations;
      const a = st[drag.seg];
      const b = st[(drag.seg + 1) % st.length];
      if (a && b) {
        previewFrom(a, tint(drag.line.color));
        previewFrom(b, tint(drag.line.color));
      }
    } else if (drag.kind === 'train') {
      this.drawTrain(g, drag.train, drag.cursor);
    } else if (drag.kind === 'resource') {
      this.drawResourceGhost(drag.res, drag.cursor, drag.target);
    }
    const s = g.stationAt(drag.cursor, 26 / Math.min(1, this.cam.s));
    if (s && drag.kind !== 'train' && (drag.kind !== 'resource' || drag.res === 'interchange'))
      this.ring(s.pos, C.stationStroke, now);
  }

  private drawResourceGhost(res: string, p: V, target: V | null) {
    const ctx = this.ctx;
    if (target) {
      ctx.strokeStyle = C.stationStroke + 'b3';
      ctx.lineWidth = 2 / this.cam.s;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(target.x, target.y, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = C.stationStroke;
    ctx.strokeStyle = C.stationStroke;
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

  /** Beginner's hint: a dot that keeps tracing the move to make. */
  drawHint(a: V, b: V, now: number) {
    const ctx = this.ctx;
    this.worldTransform();
    const k = Math.min(1, ((now / 1600) % 1) * 1.3);
    const p = { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) };
    ctx.strokeStyle = ctx.fillStyle = C.stationStroke;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 3;
    ctx.setLineDash([3, 9]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  private drawHover(g: Game, p: V) {
    const r = 18 / Math.min(1, this.cam.s);
    const h = g.handleAt(p, r);
    if (h) {
      const hd = h.line[h.end]!;
      this.ring(hd.pos, tint(h.line.color), performance.now(), 14);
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
