import type { CityDef } from './cities';
import { type V, clamp, dist, dist2, lerp, offsetPolyline, projectOnSeg, rng } from './geom';
import { Director, baseCurve } from './director';
import { Water, WORLD, type WaterCrossing } from './world';

export type Shape = 'circle' | 'triangle' | 'square' | 'pentagon' | 'star' | 'cross' | 'diamond' | 'gem' | 'wedge';
export const COMMON: Shape[] = ['circle', 'triangle', 'square'];
export const RARE: Shape[] = ['pentagon', 'star', 'cross', 'diamond', 'gem', 'wedge'];
export const isRare = (s: Shape) => RARE.includes(s);

export type Mode = 'normal' | 'endless' | 'extreme';
export type Upgrade = 'line' | 'carriage' | 'interchange' | 'tunnel' | 'express';

// ---- Tunables -------------------------------------------------------------
export const DAY_SECONDS = 13;
export const WEEK_SECONDS = DAY_SECONDS * 7;
const OVERCROWD_SECONDS = 42;
const STATION_CAP = 6;
const INTERCHANGE_CAP = 14;
const CAR_CAP = 6;
const TRAIN_SPEED = 72;
const EXPRESS_SPEED = 115;
const ACCEL = 70;
const DECEL = 90;
const BOARD_TICK = 0.2;
const INTERCHANGE_TICK = 0.09;
const MIN_DWELL = 0.35;
export const LINE_GAP = 11;
export const HANDLE_LEN = 34;
export const MAX_CARS = 5;

export interface Passenger {
  id: number;
  dest: Shape;
  born: number;
}

export interface Station {
  id: number;
  pos: V;
  shape: Shape;
  queue: Passenger[];
  crowd: number;
  interchange: boolean;
  spawnIn: number;
  born: number;
}

export interface Segment {
  a: Station;
  b: Station;
  pts: V[];
  crossing: WaterCrossing;
  offset: number;
  wet: [V, V][];
}

export interface Handle {
  pos: V;
  base: V;
  dir: V;
}

export interface Line {
  id: number;
  slot: number;
  color: string;
  stations: Station[];
  loop: boolean;
  trains: Train[];
  pts: V[];
  cum: number[];
  nodeD: number[];
  total: number;
  segs: Segment[];
  head: Handle | null;
  tail: Handle | null;
  born: number;
}

export interface Train {
  id: number;
  line: Line;
  d: number;
  dir: 1 | -1;
  target: number;
  at: number;
  atStation: Station | null;
  state: 'move' | 'stop';
  dwell: number;
  actionT: number;
  v: number;
  cars: number;
  express: boolean;
  pax: Passenger[];
  pos: V;
  angle: number;
}

export interface Inventory {
  linesUnlocked: number;
  locos: number;
  express: number;
  cars: number;
  interchanges: number;
  tunnels: number;
}

export type GameEvent =
  | { type: 'week'; week: number; options: Upgrade[] }
  | { type: 'gameover'; station: Station }
  | { type: 'deliver'; line: Line; station: Station }
  | { type: 'station'; station: Station }
  | { type: 'warn'; msg: string }
  | { type: 'connect'; line: Line };

interface Route {
  pts: V[];
  crossing: WaterCrossing;
}

export class Game {
  city: CityDef;
  mode: Mode;
  water: Water;
  rand: () => number;

  t = 0;
  week = 0;
  score = 0;
  over = false;
  overStation: Station | null = null;
  pendingUpgrade: Upgrade[] | null = null;

  stations: Station[] = [];
  lines: Line[] = [];
  inv: Inventory;
  tunnelsUsed = 0;
  bounds = { minX: -300, maxX: 300, minY: -200, maxY: 200 };

  events: GameEvent[] = [];
  director: Director;
  recorded = false;

  private nextId = 1;
  private nextStationId = 0;
  private nextPaxId = 1;
  private stationTimer = 6;
  private routeCache = new Map<string, Route>();
  private distByShape = new Map<Shape, Float64Array>();

  /** `portrait` grows the city tall instead of wide, to suit an upright phone. */
  constructor(city: CityDef, mode: Mode, seed = (Math.random() * 1e9) | 0, private portrait = false) {
    this.city = city;
    this.mode = mode;
    this.water = new Water(city);
    this.rand = rng(seed);
    this.director = new Director(mode === 'extreme');
    this.inv = {
      linesUnlocked: city.lines,
      locos: city.locos,
      express: 0,
      cars: 0,
      interchanges: 0,
      tunnels: city.tunnels,
    };
    this.updateBounds();
    for (const s of COMMON) this.spawnStation(s, true);
    this.recompute();
  }

  // ---- Queries -------------------------------------------------------------

  get day() {
    return Math.floor(this.t / DAY_SECONDS) % 7;
  }
  get dayProgress() {
    return (this.t % DAY_SECONDS) / DAY_SECONDS;
  }
  get tunnelsFree() {
    return this.inv.tunnels - this.tunnelsUsed;
  }
  get canStartLine() {
    return this.lines.length < this.inv.linesUnlocked;
  }
  get locked() {
    return this.mode === 'extreme';
  }
  capacity(s: Station) {
    return s.interchange ? INTERCHANGE_CAP : STATION_CAP;
  }
  trainCap(t: Train) {
    return CAR_CAP * (1 + t.cars);
  }
  freeSlot(): number {
    const used = new Set(this.lines.map((l) => l.slot));
    for (let i = 0; i < this.inv.linesUnlocked; i++) if (!used.has(i)) return i;
    return -1;
  }

  stationAt(p: V, r: number): Station | null {
    let best: Station | null = null;
    let bd = r * r;
    for (const s of this.stations) {
      const d = dist2(p, s.pos);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  handleAt(p: V, r: number): { line: Line; end: 'head' | 'tail' } | null {
    let best: { line: Line; end: 'head' | 'tail' } | null = null;
    let bd = r * r;
    for (const l of this.lines) {
      for (const end of ['head', 'tail'] as const) {
        const h = l[end];
        if (!h) continue;
        const d = Math.min(dist2(p, h.pos), dist2(p, { x: (h.pos.x + h.base.x) / 2, y: (h.pos.y + h.base.y) / 2 }));
        if (d < bd) {
          bd = d;
          best = { line: l, end };
        }
      }
    }
    return best;
  }

  segmentAt(p: V, r: number): { line: Line; seg: number; pt: V } | null {
    let best: { line: Line; seg: number; pt: V } | null = null;
    let bd = r * r;
    for (const l of this.lines) {
      l.segs.forEach((s, i) => {
        for (let k = 0; k < s.pts.length - 1; k++) {
          const pr = projectOnSeg(p, s.pts[k], s.pts[k + 1]);
          if (pr.d2 < bd) {
            bd = pr.d2;
            best = { line: l, seg: i, pt: pr.pt };
          }
        }
      });
    }
    return best;
  }

  trainAt(p: V, r: number): Train | null {
    let best: Train | null = null;
    let bd = r * r;
    for (const l of this.lines)
      for (const t of l.trains) {
        const d = dist2(p, t.pos);
        if (d < bd) {
          bd = d;
          best = t;
        }
      }
    return best;
  }

  /** Octilinear route between two stations (canonical: low id → high id). */
  route(a: Station, b: Station): Route {
    const [lo, hi] = a.id < b.id ? [a, b] : [b, a];
    const key = `${lo.id}-${hi.id}`;
    let r = this.routeCache.get(key);
    if (r) return r;
    r = this.computeRoute(lo.pos, hi.pos, (lo.id + hi.id) % 2 === 0);
    this.routeCache.set(key, r);
    return r;
  }

  computeRoute(a: V, b: V, preferStraight = true): Route {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    if (adx < 1 || ady < 1 || Math.abs(adx - ady) < 1) {
      const pts = [a, b];
      return { pts, crossing: this.water.crossings(pts) };
    }
    let m1: V;
    let m2: V;
    if (adx > ady) {
      m1 = { x: a.x + sx * (adx - ady), y: a.y };
      m2 = { x: a.x + sx * ady, y: a.y + sy * ady };
    } else {
      m1 = { x: a.x, y: a.y + sy * (ady - adx) };
      m2 = { x: a.x + sx * adx, y: a.y + sy * adx };
    }
    const p1 = [a, m1, b];
    const p2 = [a, m2, b];
    const c1 = this.water.crossings(p1);
    const c2 = this.water.crossings(p2);
    if (c1.count !== c2.count) return c1.count < c2.count ? { pts: p1, crossing: c1 } : { pts: p2, crossing: c2 };
    return preferStraight ? { pts: p1, crossing: c1 } : { pts: p2, crossing: c2 };
  }

  crossCount(a: Station, b: Station) {
    return this.route(a, b).crossing.count;
  }

  // ---- Network editing ------------------------------------------------------

  createLine(a: Station, b: Station): Line | null {
    const slot = this.freeSlot();
    if (slot < 0 || a === b) return null;
    if (this.crossCount(a, b) > this.tunnelsFree) {
      this.warnTunnels();
      return null;
    }
    const line: Line = {
      id: this.nextId++,
      slot,
      color: this.city.palette[slot % this.city.palette.length],
      stations: [a, b],
      loop: false,
      trains: [],
      pts: [],
      cum: [],
      nodeD: [],
      total: 0,
      segs: [],
      head: null,
      tail: null,
      born: this.t,
    };
    this.lines.push(line);
    this.recompute();
    if (this.inv.locos > 0) this.addTrain(line, false, a.pos);
    else if (this.inv.express > 0) this.addTrain(line, true, a.pos);
    else this.events.push({ type: 'warn', msg: 'No locomotives left. This line has no train yet.' });
    this.events.push({ type: 'connect', line });
    return line;
  }

  extendLine(line: Line, end: 'head' | 'tail', s: Station): boolean {
    if (line.loop || line.stations.includes(s)) return false;
    const endSt = end === 'tail' ? line.stations[line.stations.length - 1] : line.stations[0];
    if (this.crossCount(endSt, s) > this.tunnelsFree) {
      this.warnTunnels();
      return false;
    }
    if (end === 'tail') line.stations.push(s);
    else line.stations.unshift(s);
    this.recompute();
    this.events.push({ type: 'connect', line });
    return true;
  }

  retractLine(line: Line, end: 'head' | 'tail'): boolean {
    if (this.locked || line.loop || line.stations.length < 2) return false;
    if (end === 'tail') line.stations.pop();
    else line.stations.shift();
    this.recompute();
    return true;
  }

  closeLoop(line: Line): boolean {
    if (line.loop || line.stations.length < 3) return false;
    const a = line.stations[line.stations.length - 1];
    const b = line.stations[0];
    if (this.crossCount(a, b) > this.tunnelsFree) {
      this.warnTunnels();
      return false;
    }
    line.loop = true;
    this.recompute();
    this.events.push({ type: 'connect', line });
    return true;
  }

  insertStation(line: Line, seg: number, s: Station): boolean {
    if (line.stations.includes(s)) return false;
    if (this.locked) return false;
    const n = line.stations.length;
    const a = line.stations[seg];
    const b = line.stations[(seg + 1) % n];
    const delta = this.crossCount(a, s) + this.crossCount(s, b) - this.crossCount(a, b);
    if (delta > this.tunnelsFree) {
      this.warnTunnels();
      return false;
    }
    line.stations.splice(seg + 1, 0, s);
    this.recompute();
    this.events.push({ type: 'connect', line });
    return true;
  }

  removeStation(s: Station): boolean {
    if (this.locked) return false;
    let changed = false;
    for (const l of [...this.lines]) {
      const i = l.stations.indexOf(s);
      if (i < 0) continue;
      changed = true;
      l.stations.splice(i, 1);
      if (l.loop && l.stations.length < 3) l.loop = false;
      if (l.stations.length < 2) this.deleteLine(l, false);
    }
    if (changed) this.recompute();
    return changed;
  }

  deleteLine(line: Line, recompute = true) {
    for (const t of [...line.trains]) this.removeTrain(t);
    this.lines = this.lines.filter((l) => l !== line);
    if (recompute) this.recompute();
  }

  addTrain(line: Line, express: boolean, near: V): Train | null {
    if (line.stations.length < 2) return null;
    if (express ? this.inv.express <= 0 : this.inv.locos <= 0) return null;
    if (express) this.inv.express--;
    else this.inv.locos--;
    const d = this.project(line, near);
    const t: Train = {
      id: this.nextId++,
      line,
      d,
      dir: 1,
      target: 0,
      at: -1,
      atStation: null,
      state: 'move',
      dwell: 0,
      actionT: 0,
      v: 0,
      cars: 0,
      express,
      pax: [],
      pos: this.pointAt(line, d).pos,
      angle: 0,
    };
    line.trains.push(t);
    this.retarget(t);
    return t;
  }

  removeTrain(t: Train) {
    const line = t.line;
    this.dropPassengers(t);
    line.trains = line.trains.filter((x) => x !== t);
    if (t.express) this.inv.express++;
    else this.inv.locos++;
    this.inv.cars += t.cars;
  }

  moveTrain(t: Train, to: Line, near: V) {
    if (to.stations.length < 2) return;
    this.dropPassengers(t);
    t.line.trains = t.line.trains.filter((x) => x !== t);
    t.line = to;
    to.trains.push(t);
    t.d = this.project(to, near);
    t.state = 'move';
    t.v = 0;
    t.atStation = null;
    t.pos = this.pointAt(to, t.d).pos;
    this.retarget(t);
  }

  addCarriage(t: Train): boolean {
    if (this.inv.cars <= 0 || t.cars >= MAX_CARS) return false;
    this.inv.cars--;
    t.cars++;
    return true;
  }

  addCarriageToLine(line: Line): boolean {
    const t = [...line.trains].sort((a, b) => a.cars - b.cars)[0];
    return t ? this.addCarriage(t) : false;
  }

  setInterchange(s: Station): boolean {
    if (this.inv.interchanges <= 0 || s.interchange) return false;
    this.inv.interchanges--;
    s.interchange = true;
    return true;
  }

  chooseUpgrade(u: Upgrade) {
    this.director.recordUpgrade(u);
    switch (u) {
      case 'line':
        this.inv.linesUnlocked = Math.min(this.city.maxLines, this.inv.linesUnlocked + 1);
        break;
      case 'carriage':
        this.inv.cars++;
        break;
      case 'interchange':
        this.inv.interchanges++;
        break;
      case 'tunnel':
        this.inv.tunnels += 2;
        break;
      case 'express':
        this.inv.express++;
        break;
    }
    this.pendingUpgrade = null;
  }

  private dropPassengers(t: Train) {
    if (!t.pax.length) return;
    const st = t.atStation ?? this.nearestStationOnLine(t.line, t.pos);
    if (st) {
      for (const p of t.pax) {
        if (p.dest === st.shape) this.deliver(t.line, st);
        else st.queue.push(p);
      }
    }
    t.pax = [];
  }

  private nearestStationOnLine(line: Line, p: V): Station | null {
    let best: Station | null = null;
    let bd = Infinity;
    for (const s of line.stations) {
      const d = dist2(s.pos, p);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  private warnTunnels() {
    const what = this.city.crossing === 'bridge' ? 'bridges' : 'tunnels';
    this.events.push({ type: 'warn', msg: `No ${what} left. Wait for a weekly upgrade.` });
  }

  // ---- Geometry rebuild -----------------------------------------------------

  /** Rebuild every line's path, shared-track offsets, tunnels and routing. */
  recompute() {
    const share = new Map<string, number[]>();
    const keyOf = (a: Station, b: Station) => (a.id < b.id ? `${a.id}-${b.id}` : `${b.id}-${a.id}`);
    for (const l of this.lines) {
      for (const [a, b] of this.pairs(l)) {
        const k = keyOf(a, b);
        const arr = share.get(k) ?? [];
        if (!arr.includes(l.id)) arr.push(l.id);
        share.set(k, arr);
      }
    }
    let used = 0;
    for (const l of this.lines) {
      const pts: V[] = [];
      const cum: number[] = [];
      const nodeD: number[] = [];
      const segs: Segment[] = [];
      const push = (p: V) => {
        if (!pts.length) {
          pts.push(p);
          cum.push(0);
          return;
        }
        const last = pts[pts.length - 1];
        const d = dist(last, p);
        if (d < 0.01) return;
        pts.push(p);
        cum.push(cum[cum.length - 1] + d);
      };
      for (const [a, b] of this.pairs(l)) {
        const r = this.route(a, b);
        const ids = share.get(keyOf(a, b))!;
        const o = (ids.indexOf(l.id) - (ids.length - 1) / 2) * LINE_GAP;
        let off = offsetPolyline(r.pts, o);
        if (a.id > b.id) off = off.slice().reverse();
        push(off[0]);
        nodeD.push(cum[cum.length - 1]);
        for (let i = 1; i < off.length; i++) push(off[i]);
        segs.push({ a, b, pts: off, crossing: r.crossing, offset: o, wet: r.crossing.count ? this.water.crossings(off).intervals : [] });
        used += r.crossing.count;
      }
      if (l.stations.length === 1) {
        push(l.stations[0].pos);
        nodeD.push(0);
      } else {
        nodeD.push(cum[cum.length - 1]);
      }
      l.pts = pts;
      l.cum = cum;
      l.nodeD = nodeD;
      l.total = cum[cum.length - 1] ?? 0;
      l.segs = segs;
      l.head = l.tail = null;
      if (!l.loop && segs.length) {
        const first = segs[0].pts;
        const last = segs[segs.length - 1].pts;
        l.head = this.makeHandle(first[0], first[1]);
        l.tail = this.makeHandle(last[last.length - 1], last[last.length - 2]);
      }
    }
    this.tunnelsUsed = used;
    for (const l of this.lines) for (const t of l.trains) this.remapTrain(t);
    this.recomputeDistances();
  }

  private makeHandle(base: V, toward: V): Handle {
    const dx = base.x - toward.x;
    const dy = base.y - toward.y;
    const L = Math.hypot(dx, dy) || 1;
    const dir = { x: dx / L, y: dy / L };
    return { base, dir, pos: { x: base.x + dir.x * HANDLE_LEN, y: base.y + dir.y * HANDLE_LEN } };
  }

  pairs(l: Line): [Station, Station][] {
    const out: [Station, Station][] = [];
    const s = l.stations;
    for (let i = 0; i < s.length - 1; i++) out.push([s[i], s[i + 1]]);
    if (l.loop && s.length > 2) out.push([s[s.length - 1], s[0]]);
    return out;
  }

  pointAt(line: Line, d: number): { pos: V; angle: number } {
    const { pts, cum } = line;
    if (pts.length < 2) return { pos: pts[0] ?? { x: 0, y: 0 }, angle: 0 };
    if (line.loop) d = ((d % line.total) + line.total) % line.total;
    else d = clamp(d, 0, line.total);
    let lo = 0;
    let hi = cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= d) lo = mid;
      else hi = mid;
    }
    const a = pts[lo];
    const b = pts[hi];
    const segLen = cum[hi] - cum[lo] || 1;
    const t = (d - cum[lo]) / segLen;
    return { pos: { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) }, angle: Math.atan2(b.y - a.y, b.x - a.x) };
  }

  project(line: Line, p: V): number {
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < line.pts.length - 1; i++) {
      const pr = projectOnSeg(p, line.pts[i], line.pts[i + 1]);
      if (pr.d2 < bd) {
        bd = pr.d2;
        best = line.cum[i] + pr.t * (line.cum[i + 1] - line.cum[i]);
      }
    }
    return best;
  }

  private remapTrain(t: Train) {
    const line = t.line;
    if (line.stations.length < 2) return;
    if (t.state === 'stop' && t.atStation) {
      const idx = line.stations.indexOf(t.atStation);
      if (idx >= 0) {
        t.at = idx;
        t.d = line.nodeD[idx];
        return;
      }
    }
    t.d = this.project(line, t.pos);
    t.state = 'move';
    t.atStation = null;
    this.retarget(t);
  }

  /** Choose the next node ahead of the train's current position. */
  private retarget(t: Train) {
    const { nodeD, total, loop } = t.line;
    const m = nodeD.length;
    const eps = 0.5;
    if (t.dir > 0) {
      let i = nodeD.findIndex((x) => x > t.d + eps);
      if (i < 0) {
        if (loop) {
          t.d = 0;
          i = 1;
        } else {
          t.dir = -1;
          i = this.lastBelow(nodeD, t.d - eps);
          if (i < 0) i = 0;
        }
      }
      t.target = i;
    } else {
      let i = this.lastBelow(nodeD, t.d - eps);
      if (i < 0) {
        if (loop) {
          t.d = total;
          i = m - 2;
        } else {
          t.dir = 1;
          i = nodeD.findIndex((x) => x > t.d + eps);
          if (i < 0) i = m - 1;
        }
      }
      t.target = i;
    }
  }

  private lastBelow(arr: number[], x: number) {
    for (let i = arr.length - 1; i >= 0; i--) if (arr[i] < x) return i;
    return -1;
  }

  // ---- Passenger routing ----------------------------------------------------

  private recomputeDistances() {
    const N = this.nextStationId + 1;
    const adj: number[][] = Array.from({ length: N }, () => []);
    for (const l of this.lines) {
      if (l.stations.length < 2) continue;
      for (const [a, b] of this.pairs(l)) {
        adj[a.id].push(b.id);
        adj[b.id].push(a.id);
      }
    }
    this.distByShape.clear();
    const shapes = new Set(this.stations.map((s) => s.shape));
    for (const shape of shapes) {
      const d = new Float64Array(N).fill(Infinity);
      const q: number[] = [];
      for (const s of this.stations)
        if (s.shape === shape) {
          d[s.id] = 0;
          q.push(s.id);
        }
      for (let h = 0; h < q.length; h++) {
        const u = q[h];
        for (const w of adj[u])
          if (d[w] === Infinity) {
            d[w] = d[u] + 1;
            q.push(w);
          }
      }
      this.distByShape.set(shape, d);
    }
  }

  private distTo(shape: Shape, s: Station) {
    const d = this.distByShape.get(shape);
    return d ? d[s.id] : Infinity;
  }

  /** Stations the train will visit next (in order), from its current stop. */
  private ahead(t: Train): Station[] {
    const st = t.line.stations;
    const n = st.length;
    const idx = t.at % n;
    const out: Station[] = [];
    if (t.line.loop) {
      for (let k = 1; k < n; k++) out.push(st[(((idx + t.dir * k) % n) + n) % n]);
      return out;
    }
    let dir = t.dir;
    if (idx + dir < 0 || idx + dir >= n) dir = -dir as 1 | -1;
    for (let i = idx + dir; i >= 0 && i < n; i += dir) out.push(st[i]);
    return out;
  }

  private bestAhead(shape: Shape, ahead: Station[]) {
    let best = Infinity;
    for (let k = 0; k < ahead.length; k++) {
      const v = k + 1 + this.distTo(shape, ahead[k]);
      if (v < best) best = v;
    }
    return best;
  }

  // ---- Simulation -----------------------------------------------------------

  step(dt: number) {
    if (this.over || this.pendingUpgrade) return;
    this.t += dt;

    const wk = Math.floor(this.t / WEEK_SECONDS);
    if (wk > this.week) {
      this.director.closeWeek(this, this.week);
      this.week = wk;
      this.inv.locos++;
      const pool: Upgrade[] = ['carriage', 'interchange', 'tunnel', 'express'];
      if (this.inv.linesUnlocked < this.city.maxLines) pool.push('line', 'line');
      const a = pool[Math.floor(this.rand() * pool.length)];
      const rest = pool.filter((u) => u !== a);
      const b = rest[Math.floor(this.rand() * rest.length)];
      this.pendingUpgrade = [a, b];
      this.events.push({ type: 'week', week: wk, options: [a, b] });
      return;
    }

    this.stationTimer -= dt;
    if (this.stationTimer <= 0) {
      this.spawnStation();
      const base = baseCurve(this.t / WEEK_SECONDS).interval * (this.stations.length > 40 ? 1.6 : 1);
      this.stationTimer = (base * (0.8 + this.rand() * 0.4)) / (this.city.stationPace * this.director.stationMul);
    }

    this.director.update(this, dt);
    const rate = Math.min(0.28, baseCurve(this.t / WEEK_SECONDS).pax * this.city.paxRate * this.director.paxMul);
    const shapesPresent = [...new Set(this.stations.map((s) => s.shape))];
    for (const s of this.stations) {
      s.spawnIn -= dt;
      if (s.spawnIn <= 0) {
        s.spawnIn = (0.4 + this.rand() * 1.2) / rate;
        const options = shapesPresent.filter((x) => x !== s.shape);
        if (options.length) {
          const weights = options.map((x) => (isRare(x) ? 0.55 : 1));
          let r = this.rand() * weights.reduce((a, b) => a + b, 0);
          let pick = options[0];
          for (let i = 0; i < options.length; i++) {
            r -= weights[i];
            if (r <= 0) {
              pick = options[i];
              break;
            }
          }
          s.queue.push({ id: this.nextPaxId++, dest: pick, born: this.t });
          this.director.onSpawn();
        }
      }
      const cap = this.capacity(s);
      if (s.queue.length > cap) s.crowd += dt / OVERCROWD_SECONDS;
      else s.crowd = Math.max(0, s.crowd - (dt / OVERCROWD_SECONDS) * 1.6);
      if (s.crowd >= 1) {
        if (this.mode === 'endless') s.crowd = 0.999;
        else if (!this.over) {
          this.over = true;
          this.overStation = s;
          this.director.closeWeek(this, this.week);
          this.events.push({ type: 'gameover', station: s });
          return;
        }
      }
    }

    for (const l of this.lines) {
      if (l.stations.length < 2) continue;
      for (const t of l.trains) this.stepTrain(t, dt);
    }
  }

  private stepTrain(t: Train, dt: number) {
    const line = t.line;
    if (t.state === 'move') {
      const targetD = line.nodeD[t.target];
      const remaining = (targetD - t.d) * t.dir;
      const vmax = t.express ? EXPRESS_SPEED : TRAIN_SPEED;
      if ((t.v * t.v) / (2 * DECEL) >= remaining) t.v = Math.max(10, t.v - DECEL * dt);
      else t.v = Math.min(vmax, t.v + ACCEL * dt);
      const step = Math.min(t.v * dt, Math.max(0, remaining));
      t.d += t.dir * step;
      if (remaining - step <= 0.01) {
        t.d = targetD;
        t.state = 'stop';
        t.at = t.target;
        t.atStation = line.stations[t.at % line.stations.length];
        t.dwell = MIN_DWELL;
        t.actionT = 0.12;
        t.v = 0;
      }
    } else {
      t.dwell -= dt;
      t.actionT -= dt;
      if (t.actionT <= 0) {
        if (this.trainAction(t)) {
          t.actionT = t.atStation?.interchange ? INTERCHANGE_TICK : BOARD_TICK;
          t.dwell = Math.max(t.dwell, 0.12);
        } else if (t.dwell <= 0) {
          this.depart(t);
        } else {
          t.actionT = 0.05;
        }
      }
    }
    const pa = this.pointAt(line, t.d);
    t.pos = pa.pos;
    let target = pa.angle;
    if (t.dir < 0) target += Math.PI;
    let da = target - t.angle;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    // Trains are symmetric: rotate by at most a quarter turn.
    if (da > Math.PI / 2) da -= Math.PI;
    if (da < -Math.PI / 2) da += Math.PI;
    t.angle += da * Math.min(1, dt * 14);
  }

  private trainAction(t: Train): boolean {
    const s = t.atStation;
    if (!s) return false;
    for (let i = 0; i < t.pax.length; i++) {
      if (t.pax[i].dest === s.shape) {
        t.pax.splice(i, 1);
        this.deliver(t.line, s);
        return true;
      }
    }
    const ahead = this.ahead(t);
    for (let i = 0; i < t.pax.length; i++) {
      const p = t.pax[i];
      const here = this.distTo(p.dest, s);
      if (here < this.bestAhead(p.dest, ahead) - 1e-6) {
        t.pax.splice(i, 1);
        s.queue.push(p);
        return true;
      }
    }
    if (t.pax.length < this.trainCap(t)) {
      for (let i = 0; i < s.queue.length; i++) {
        const p = s.queue[i];
        const here = this.distTo(p.dest, s);
        if (here === Infinity) continue;
        if (this.bestAhead(p.dest, ahead) <= here + 1e-6) {
          s.queue.splice(i, 1);
          t.pax.push(p);
          return true;
        }
      }
    }
    return false;
  }

  private depart(t: Train) {
    const line = t.line;
    const n = line.stations.length;
    t.state = 'move';
    t.atStation = null;
    if (line.loop) {
      if (t.dir > 0 && t.at >= n) {
        t.at = 0;
        t.d = 0;
      }
      if (t.dir < 0 && t.at === 0) {
        t.at = n;
        t.d = line.total;
      }
      t.target = t.at + t.dir;
      return;
    }
    let next = t.at + t.dir;
    if (next < 0 || next >= n) {
      t.dir = -t.dir as 1 | -1;
      next = t.at + t.dir;
    }
    t.target = clamp(next, 0, n - 1);
  }

  private deliver(line: Line, station: Station) {
    this.score++;
    this.director.onDeliver();
    this.events.push({ type: 'deliver', line, station });
  }

  // ---- Stations ---------------------------------------------------------------

  private updateBounds() {
    const f = this.stations.length;
    const long = Math.min(1000, 250 + 15 * f);
    const hy = Math.min(650, this.portrait ? long : long * 0.62);
    // Portrait covers the same area, so station density (and difficulty) match.
    const hx = this.portrait ? Math.min(1000, (long * long * 0.62) / hy) : long;
    const k = clamp(f / 40, 0, 1);
    let cx = lerp(this.city.start[0], 0, k);
    let cy = lerp(this.city.start[1], 0, k);
    cx = clamp(cx, WORLD.minX + hx, WORLD.maxX - hx);
    cy = clamp(cy, WORLD.minY + hy, WORLD.maxY - hy);
    this.bounds = { minX: cx - hx, maxX: cx + hx, minY: cy - hy, maxY: cy + hy };
  }

  private pickShape(): Shape {
    const rarePresent = this.stations.filter((s) => isRare(s.shape)).map((s) => s.shape);
    const allowRare =
      this.week >= 1 && this.stations.length >= 8 && rarePresent.length < Math.min(RARE.length, 1 + Math.floor(this.week / 2));
    if (allowRare && this.rand() < 0.18) {
      const free = RARE.filter((r) => !rarePresent.includes(r));
      if (free.length) return free[Math.floor(this.rand() * free.length)];
    }
    const r = this.rand();
    return r < 0.52 ? 'circle' : r < 0.82 ? 'triangle' : 'square';
  }

  spawnStation(shape?: Shape, initial = false): Station | null {
    const b = this.bounds;
    const inset = 40;
    const minGap = initial ? 120 : 78;
    let tries = 0;
    let found: V | null = null;
    while (tries++ < 160 && !found) {
      let p: V;
      if (initial) {
        const a = this.rand() * Math.PI * 2;
        const r = 60 + this.rand() * 130;
        const [kx, ky] = this.portrait ? [0.8, 1.3] : [1.3, 0.8];
        p = { x: this.city.start[0] + Math.cos(a) * r * kx, y: this.city.start[1] + Math.sin(a) * r * ky };
      } else {
        p = {
          x: lerp(b.minX + inset, b.maxX - inset, this.rand()),
          y: lerp(b.minY + inset, b.maxY - inset, this.rand()),
        };
      }
      if (this.water.inWater(p, 26)) continue;
      if (this.stations.some((s) => dist2(s.pos, p) < minGap * minGap)) continue;
      if (this.lines.some((l) => l.segs.some((sg) => sg.pts.some((q, i) => i > 0 && projectOnSeg(p, sg.pts[i - 1], q).d2 < 18 * 18))))
        continue;
      found = p;
    }
    if (!found) return null;
    const s: Station = {
      id: this.nextStationId++,
      pos: found,
      shape: shape ?? this.pickShape(),
      queue: [],
      crowd: 0,
      interchange: false,
      spawnIn: initial ? 3 + this.rand() * 4 : 2.5 + this.rand() * 3,
      born: this.t,
    };
    this.stations.push(s);
    this.updateBounds();
    this.recomputeDistances();
    if (!initial) this.events.push({ type: 'station', station: s });
    return s;
  }

  drainEvents(): GameEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }
}
