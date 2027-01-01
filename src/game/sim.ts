import type { CityDef } from './cities';
import { type V, clamp, dist, dist2, lerp, offsetPolyline, projectOnSeg, RNG_STEP, rngMix } from './geom';
import { Director, baseCurve } from './director';
import { type CityEvent, type EventKind, type Mutator, WALL_FALLS } from './twists';
import { Water, WORLD, type WaterCrossing } from './world';

export type Shape = 'circle' | 'triangle' | 'square' | 'pentagon' | 'star' | 'cross' | 'diamond' | 'gem' | 'wedge';
export const COMMON: Shape[] = ['circle', 'triangle', 'square'];
export const RARE: Shape[] = ['pentagon', 'star', 'cross', 'diamond', 'gem', 'wedge'];
export const isRare = (s: Shape) => RARE.includes(s);

export type Mode = 'normal' | 'endless' | 'extreme' | 'sandbox' | 'puzzle' | 'blitz' | 'brutal' | 'chaos' | 'fog' | 'tour';
/** Modes with a final score worth comparing, and so worth a challenge link. */
export const SCORED: Mode[] = ['normal', 'extreme', 'blitz', 'brutal', 'chaos', 'fog'];
/** Weeks to survive in each city of a World Tour, and how many cities it visits. */
export const TOUR_WEEKS = 3;
export const TOUR_LEGS = 3;
/** How far from the network Fog mode lets you see. */
export const FOG_RADIUS = 300;
/** Chance that a new station (from week 3) is a landmark, while some kind is still missing. */
export const LANDMARK_CHANCE = 0.12;
export type Landmark = 'airport' | 'university' | 'hospital';
export const LANDMARKS: Record<Landmark, { name: string; desc: string }> = {
  airport: { name: 'Airport', desc: 'Holds 4 more, but a planeload arrives every morning.' },
  university: { name: 'University', desc: 'Packed in the mornings, quiet at night.' },
  hospital: { name: 'Hospital', desc: 'Overcrowds a little faster, but everyone delivered there counts double.' },
};
export type Upgrade = 'line' | 'carriage' | 'interchange' | 'tunnel' | 'express' | 'bus' | 'depot' | 'platform' | 'quick' | 'bullet' | 'double' | 'maglev';
export type TrainKind = 'loco' | 'express' | 'bullet' | 'double' | 'maglev';
/** What each kind of train is like, next to a plain locomotive. */
export const TRAINS: Record<TrainKind, { stock: keyof Inventory; speed: number; seats: number; board: number }> = {
  loco: { stock: 'locos', speed: 72, seats: 6, board: 1 },
  express: { stock: 'express', speed: 115, seats: 6, board: 1 },
  // Only stops at interchanges and the ends of its line.
  bullet: { stock: 'bullets', speed: 150, seats: 5, board: 1 },
  double: { stock: 'doubles', speed: 64, seats: 12, board: 1.6 },
  // Ignores weather and terrain.
  maglev: { stock: 'maglevs', speed: 92, seats: 6, board: 1 },
};

/** Version of the rules behind shared maps. Bump when a change makes the same seed play differently. */
export const RULES = 2;

// ---- Tunables -------------------------------------------------------------
export const DAY_SECONDS = 13;
export const WEEK_SECONDS = DAY_SECONDS * 7;
const OVERCROWD_SECONDS = 42;
const STATION_CAP = 6;
const INTERCHANGE_CAP = 14;
const ACCEL = 70;
const DECEL = 90;
const BOARD_TICK = 0.2;
const INTERCHANGE_TICK = 0.09;
const MIN_DWELL = 0.35;
const BUS_SECONDS = 7;
const BUS_SEATS = 6;
const GROUP = 4;
/** Length of a Blitz run. */
export const BLITZ_SECONDS = 6 * 60;
export const VIP_SECONDS = 45;
export const VIP_SCORE = 5;
export const LINE_GAP = 11;
export const HANDLE_LEN = 34;
export const MAX_CARS = 5;

export interface Passenger {
  id: number;
  dest: Shape;
  born: number;
  /** A VIP is worth more if delivered before `due`; a tour group arrives all at once. */
  kind?: 'vip' | 'group';
  due?: number;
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
  landmark?: Landmark;
  /** Fog mode: not found yet. */
  hidden?: boolean;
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
  kind: TrainKind;
  pax: Passenger[];
  pos: V;
  angle: number;
  /** The player has asked it to wait at its next stop. */
  held: boolean;
}

/** A minibus linking two stations without track. */
export interface Bus {
  a: Station;
  b: Station;
  t: number;
}

/** The network's shape at one moment: enough to undo an edit or replay a run. */
export type NetLine = [id: number, slot: number, stations: number[], loop: boolean, trains: number];
export interface NetLog {
  t: number;
  lines: NetLine[];
}

export interface Inventory {
  linesUnlocked: number;
  locos: number;
  express: number;
  cars: number;
  interchanges: number;
  tunnels: number;
  buses: number;
  /** Relief buses: clear a whole platform. One a week. */
  relief: number;
  bullets: number;
  doubles: number;
  maglevs: number;
}

export type GameEvent =
  | { type: 'week'; week: number; options: Upgrade[] }
  | { type: 'gameover'; station: Station }
  | { type: 'deliver'; slot: number; station: Station; points: number }
  | { type: 'city'; event: CityEvent }
  | { type: 'wall' }
  | { type: 'solved' }
  | { type: 'timeout' }
  | { type: 'leg' }
  | { type: 'station'; station: Station }
  | { type: 'warn'; msg: string }
  | { type: 'connect'; line: Line };

/** What kind of shared run this is, if any. */
export interface RunTag {
  /** Day number of a Daily Line map. */
  daily?: number;
  /** A replay of the daily that does not count. */
  practice?: boolean;
  /** Score to beat, from a challenge link. */
  beat?: number;
  /** Running total at the end of each week, to race against. */
  pace?: number[];
  /** Week number of a Weekly Twist. */
  weekly?: number;
  /** A World Tour: which city this is, points from earlier ones, and the perks picked on the way. */
  tour?: { leg: number; banked: number; cities: string[]; picks: Upgrade[] };
}

interface Route {
  pts: V[];
  crossing: WaterCrossing;
}

export class Game {
  city: CityDef;
  mode: Mode;
  water: Water;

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
  tag: RunTag = {};
  event: CityEvent | null = null;
  buses: Bus[] = [];
  perks = { depot: 0, platform: 0, quick: 0 };
  vips = 0;
  solved = false;
  log: NetLog[] = [];

  private nextId = 1;
  private nextStationId = 0;
  private nextPaxId = 1;
  private stationTimer = 6;
  private routeCache = new Map<string, Route>();
  private distByShape = new Map<Shape, Float64Array>();

  /** Separate random streams, so what a player does never changes the map or the passengers. */
  streams: { map: number; pax: number; upgrade: number; event: number };

  /**
   * `portrait` grows the city tall instead of wide, to suit an upright phone.
   * `fair` makes a seed give everyone the same stations and passengers, however they play.
   */
  constructor(
    city: CityDef,
    mode: Mode,
    readonly seed = (Math.random() * 1e9) | 0,
    private portrait = false,
    readonly fair = false,
    readonly mutator: Mutator | null = null,
  ) {
    this.city = city;
    this.mode = mode;
    this.water = new Water(city);
    if (fair) this.portrait = false;
    this.streams = { map: seed >>> 0, pax: (seed ^ 0x9e3779b9) >>> 0, upgrade: (seed ^ 0x51ed270b) >>> 0, event: (seed ^ 0x2545f491) >>> 0 };
    this.director = new Director(mode === 'extreme' || mode === 'brutal', fair);
    this.inv = {
      linesUnlocked: city.lines,
      locos: city.locos,
      express: 0,
      cars: 0,
      interchanges: 0,
      tunnels: city.tunnels,
      buses: 0,
      relief: city.puzzle || mode === 'brutal' ? 0 : 1,
      bullets: 0,
      doubles: 0,
      maglevs: 0,
    };
    if (city.rule === 'express') this.inv.express = 1;
    if (city.rule === 'danfo') this.inv.buses = 2;
    if (city.rule === 'skyrail') this.inv.tunnels += 3;
    if (mutator === 'twolines') {
      this.inv.linesUnlocked = 2;
      this.inv.locos += 2;
      this.inv.cars += 2;
    }
    if (city.puzzle) {
      this.inv.express = city.puzzle.express;
      this.inv.cars = city.puzzle.cars;
      this.inv.bullets = city.puzzle.bullets ?? 0;
      this.inv.doubles = city.puzzle.doubles ?? 0;
      this.inv.maglevs = city.puzzle.maglevs ?? 0;
    }
    if (mode === 'sandbox') this.inv = { linesUnlocked: city.maxLines, locos: 40, express: 20, cars: 60, interchanges: 30, tunnels: 99, buses: 10, relief: 99, bullets: 10, doubles: 10, maglevs: 10 };
    this.updateBounds();
    if (city.puzzle) for (const [x, y, shape] of city.puzzle.stations) this.placeStation({ x, y }, shape, true);
    else for (const s of COMMON) this.spawnStation(s, true);
    this.recompute();
    if (mode === 'chaos') this.planEvent(DAY_SECONDS * 2, 2);
  }

  /** Seconds the run lasts, when it's against the clock. */
  get timeLimit(): number | null {
    return this.city.puzzle?.limit ?? (this.mode === 'blitz' ? BLITZ_SECONDS : null);
  }

  private rand(stream: keyof Game['streams']) {
    this.streams[stream] = (this.streams[stream] + RNG_STEP) >>> 0;
    return rngMix(this.streams[stream]);
  }

  // ---- Queries -------------------------------------------------------------

  get day() {
    return Math.floor(this.t / DAY_SECONDS) % 7;
  }
  get dayProgress() {
    return (this.t % DAY_SECONDS) / DAY_SECONDS;
  }
  get tunnelsFree() {
    return this.city.rule === 'ferries' ? Infinity : this.inv.tunnels - this.tunnelsUsed;
  }
  get canStartLine() {
    return this.lines.length < this.inv.linesUnlocked;
  }
  get locked() {
    return this.mode === 'extreme';
  }
  /** Events and special passengers belong to growing cities, not to puzzles or the sandbox. */
  private get lively() {
    return this.mode !== 'sandbox' && this.mode !== 'puzzle';
  }
  active(kind: EventKind) {
    return this.event?.phase === 'on' && this.event.kind === kind;
  }
  isClosed(s: Station) {
    return this.active('closure') && this.event!.station === s.id;
  }
  get monsoon() {
    return this.city.rule === 'monsoon' && this.week % 2 === 1 && this.day >= 2 && this.day <= 4;
  }
  /** Venice: the afternoon tide. */
  get tide() {
    return this.city.rule === 'tides' && this.dayProgress > 0.55 && this.dayProgress < 0.8;
  }
  get midday() {
    return this.dayProgress > 0.35 && this.dayProgress < 0.65;
  }
  /** The line dividing the city, while it stands. */
  get wallX(): number | null {
    return this.city.rule === 'wall' && this.week < WALL_FALLS ? this.city.start[0] : null;
  }
  crossesWall(a: V, b: V) {
    const x = this.wallX;
    return x !== null && a.x < x !== b.x < x;
  }
  get weeklyLocos() {
    return this.mutator === 'rush' || this.city.rule === 'boom' ? 2 : 1;
  }
  get maxLines() {
    return this.mutator === 'twolines' ? 2 : this.city.maxLines;
  }
  /** Can this passenger get where they want to go on the network as it stands? */
  canTravel(p: Passenger, s: Station) {
    return this.distTo(p.dest, s) < Infinity;
  }
  capacity(s: Station) {
    const extra = this.perks.platform * 2 + (this.city.rule === 'cafes' ? 2 : this.city.rule === 'vertical' ? 3 : 0) + (s.landmark === 'airport' ? 4 : 0);
    return (s.interchange ? INTERCHANGE_CAP : STATION_CAP) + extra;
  }
  trainCap(t: Train) {
    return TRAINS[t.kind].seats * (1 + t.cars);
  }
  /** Bullet trains run straight through ordinary stations. */
  stopsAt(t: Train, s: Station) {
    if (this.isClosed(s)) return false;
    if (t.kind !== 'bullet' || s.interchange) return true;
    const st = t.line.stations;
    return !t.line.loop && (s === st[0] || s === st[st.length - 1]);
  }
  freeSlot(): number {
    const used = new Set(this.lines.map((l) => l.slot));
    for (let i = 0; i < this.inv.linesUnlocked; i++) if (!used.has(i)) return i;
    return -1;
  }

  /** Chongqing: no line may have more stops than this. */
  get stopLimit() {
    return this.city.rule === 'skyrail' ? 8 : Infinity;
  }
  private full(line: Line) {
    if (line.stations.length < this.stopLimit) return false;
    this.events.push({ type: 'warn', msg: `Lines here can have at most ${this.stopLimit} stops.` });
    return true;
  }
  /** Singapore: the afternoon shower. */
  get shower() {
    return this.city.rule === 'showers' && this.dayProgress > 0.6 && this.dayProgress < 0.75;
  }

  stationAt(p: V, r: number): Station | null {
    let best: Station | null = null;
    let bd = r * r;
    for (const s of this.stations) {
      if (s.hidden) continue;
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
    return this.route(a, b).crossing.count + (this.crossesWall(a.pos, b.pos) ? 1 : 0);
  }

  // ---- Network editing ------------------------------------------------------

  createLine(a: Station, b: Station): Line | null {
    const slot = this.freeSlot();
    if (slot < 0 || a === b || a.hidden || b.hidden) return null;
    if (this.crossCount(a, b) > this.tunnelsFree) {
      this.warnTunnels();
      return null;
    }
    const line = this.blankLine(this.nextId++, slot, [a, b]);
    this.lines.push(line);
    this.recompute();
    const kind = (['loco', 'express', 'maglev', 'double', 'bullet'] as const).find((k) => this.inv[TRAINS[k].stock] > 0);
    if (kind) this.addTrain(line, kind, a.pos);
    else this.events.push({ type: 'warn', msg: 'No locomotives left. This line has no train yet.' });
    this.events.push({ type: 'connect', line });
    return line;
  }

  extendLine(line: Line, end: 'head' | 'tail', s: Station): boolean {
    if (line.loop || line.stations.includes(s) || s.hidden || this.full(line)) return false;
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
    if (line.stations.includes(s) || s.hidden) return false;
    if (this.locked || this.full(line)) return false;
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

  addTrain(line: Line, kind: TrainKind, near: V): Train | null {
    if (line.stations.length < 2) return null;
    const stock = TRAINS[kind].stock;
    if (this.inv[stock] <= 0) return null;
    this.inv[stock]--;
    if (kind === 'loco' && this.mutator === 'express') kind = 'express';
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
      cars: this.mutator === 'long' ? 1 : 0,
      kind,
      pax: [],
      pos: this.pointAt(line, d).pos,
      angle: 0,
      held: false,
    };
    line.trains.push(t);
    this.retarget(t);
    return t;
  }

  removeTrain(t: Train) {
    const line = t.line;
    this.dropPassengers(t);
    line.trains = line.trains.filter((x) => x !== t);
    // Under these twists the express engine or first carriage is part of every train, not stock to hand back.
    if (t.kind === 'express' && this.mutator === 'express') this.inv.locos++;
    else this.inv[TRAINS[t.kind].stock]++;
    this.inv.cars += t.cars - (this.mutator === 'long' ? 1 : 0);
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

  /** Link a station to its nearest neighbour that has no direct track to it. */
  addBus(s: Station): boolean {
    if (this.inv.buses <= 0) return false;
    const linked = (x: Station) =>
      this.buses.some((b) => (b.a === s && b.b === x) || (b.b === s && b.a === x)) ||
      this.lines.some((l) => this.pairs(l).some(([a, b]) => (a === s && b === x) || (b === s && a === x)));
    const to = this.stations.filter((x) => x !== s && !linked(x)).sort((x, y) => dist2(x.pos, s.pos) - dist2(y.pos, s.pos))[0];
    if (!to) return false;
    this.inv.buses--;
    this.buses.push({ a: s, b: to, t: 0 });
    this.recomputeDistances();
    return true;
  }

  /** Send everyone waiting at a station away by road. They don't count as delivered. */
  relieve(s: Station): boolean {
    if (this.inv.relief <= 0 || !s.queue.length) return false;
    this.inv.relief--;
    s.queue = [];
    s.crowd = 0;
    return true;
  }

  network(): NetLine[] {
    return this.lines.map((l) => [l.id, l.slot, l.stations.map((s) => s.id), l.loop, l.trains.length]);
  }

  /** Put the tracks back as they were. Time, passengers and stock stay as they are now. */
  restoreNetwork(net: NetLine[]) {
    const byId = new Map(this.stations.map((s) => [s.id, s]));
    for (const l of [...this.lines]) if (!net.some((n) => n[0] === l.id)) this.deleteLine(l, false);
    const missing: [Line, number][] = [];
    this.lines = net.map(([id, slot, ids, loop, trains]) => {
      const stations = ids.map((i) => byId.get(i)!);
      const old = this.lines.find((l) => l.id === id);
      if (old) return Object.assign(old, { stations, loop });
      const line = this.blankLine(id, slot, stations, loop);
      missing.push([line, trains]);
      return line;
    });
    this.recompute();
    for (const [line, trains] of missing)
      for (let i = 0; i < trains; i++) if (!this.addTrain(line, 'loco', line.stations[i % line.stations.length].pos)) this.addTrain(line, 'express', line.stations[0].pos);
  }

  private blankLine(id: number, slot: number, stations: Station[], loop = false): Line {
    return {
      id,
      slot,
      color: this.city.palette[slot % this.city.palette.length],
      stations,
      loop,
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
        this.inv.tunnels += this.city.rule === 'canals' ? 3 : 2;
        break;
      case 'express':
        this.inv.express++;
        break;
      case 'bus':
        this.inv.buses++;
        break;
      case 'bullet':
      case 'double':
      case 'maglev':
        this.inv[TRAINS[u].stock]++;
        break;
      default:
        this.perks[u]++;
    }
    this.pendingUpgrade = null;
  }

  private dropPassengers(t: Train) {
    if (!t.pax.length) return;
    const st = t.atStation ?? this.nearestStationOnLine(t.line, t.pos);
    if (st) {
      for (const p of t.pax) {
        if (p.dest === st.shape) this.deliver(t.line.slot, st, p);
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
        used += this.crossCount(a, b);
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
    this.reveal();
    for (const l of this.lines) for (const t of l.trains) this.remapTrain(t);
    this.recomputeDistances();
    // Edits made in the same instant are one step.
    if (this.log[this.log.length - 1]?.t === this.t) this.log.pop();
    this.log.push({ t: this.t, lines: this.network() });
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
    for (const { a, b } of this.buses) {
      adj[a.id].push(b.id);
      adj[b.id].push(a.id);
    }
    this.distByShape.clear();
    const shapes = new Set(this.stations.map((s) => s.shape));
    for (const shape of shapes) {
      const d = new Float64Array(N).fill(Infinity);
      const q: number[] = [];
      for (const s of this.stations)
        if (s.shape === shape && !this.isClosed(s)) {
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
    return this.stopsAhead(t).filter((s) => this.stopsAt(t, s));
  }

  private stopsAhead(t: Train): Station[] {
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

    const puzzle = this.city.puzzle;
    const limit = this.timeLimit;
    if (limit !== null && this.t >= limit) {
      this.over = true;
      if (!puzzle) this.director.closeWeek(this, this.week);
      this.events.push({ type: 'timeout' });
      return;
    }

    const wk = Math.floor(this.t / WEEK_SECONDS);
    if (wk > this.week && this.mode === 'sandbox') {
      this.director.closeWeek(this, this.week);
      this.week = wk;
    } else if (wk > this.week && !puzzle) {
      this.director.closeWeek(this, this.week);
      const walled = this.wallX !== null;
      this.week = wk;
      if (walled && this.wallX === null) {
        this.recompute();
        this.events.push({ type: 'wall' });
      }
      this.inv.locos += this.weeklyLocos;
      if (this.mode !== 'brutal') this.inv.relief = Math.max(1, this.inv.relief);
      if (this.city.rule === 'danfo') this.inv.buses++;
      if (this.mode === 'tour' && wk >= TOUR_WEEKS) {
        this.over = true;
        this.events.push({ type: 'leg' });
        return;
      }
      if (this.mode !== 'chaos' || !this.event) this.planEvent();
      const pool: Upgrade[] = ['carriage', 'interchange', 'express', 'bus'];
      // New kinds of train turn up once the network has grown a little.
      if (wk >= 2) pool.push('double', 'maglev');
      if (wk >= 3) pool.push('bullet');
      if (this.city.rule !== 'ferries') pool.push('tunnel');
      if (this.perks.depot < 3) pool.push('depot');
      if (this.perks.platform < 2) pool.push('platform');
      if (this.perks.quick < 1) pool.push('quick');
      if (this.inv.linesUnlocked < this.maxLines) pool.push('line', 'line', 'line');
      const a = pool[Math.floor(this.rand('upgrade') * pool.length)];
      const rest = pool.filter((u) => u !== a);
      const b = rest[Math.floor(this.rand('upgrade') * rest.length)];
      this.pendingUpgrade = [a, b];
      this.events.push({ type: 'week', week: wk, options: [a, b] });
      return;
    }

    this.stepEvent();
    this.stepBuses(dt);
    // A planeload lands at each airport every morning.
    const today = Math.floor(this.t / DAY_SECONDS);
    if (today > Math.floor((this.t - dt) / DAY_SECONDS))
      for (const s of this.stations) if (s.landmark === 'airport' && !s.hidden) for (let i = 0; i < 3; i++) this.arrive(s, this.anyOther(s));

    if (!puzzle) this.stationTimer -= dt;
    if (this.stationTimer <= 0) {
      this.spawnStation();
      const base = baseCurve(this.t / WEEK_SECONDS).interval * (this.stations.length > 40 ? 1.6 : 1);
      this.stationTimer = (base * (0.8 + this.rand('map') * 0.4)) / (this.city.stationPace * this.director.stationMul * (this.mode === 'blitz' ? 1.5 : 1));
    }

    this.director.update(this, dt);
    const rate = puzzle ? puzzle.rate : Math.min(0.28, baseCurve(this.t / WEEK_SECONDS).pax * this.city.paxRate * this.director.paxMul) * this.busyness();
    const shapesPresent = [...new Set(this.stations.filter((s) => !s.hidden).map((s) => s.shape))];
    for (const s of this.stations) {
      if (this.isClosed(s) || s.hidden) continue;
      const campus = s.landmark !== 'university' ? 1 : this.dayProgress < 0.4 ? 1.8 : this.dayProgress > 0.7 ? 0.4 : 1;
      s.spawnIn -= dt * campus * (this.active('stadium') && this.event!.station === s.id ? 4 : 1);
      if (s.spawnIn <= 0) {
        s.spawnIn = (0.4 + this.rand('pax') * 1.2) / rate;
        const options = shapesPresent.filter((x) => x !== s.shape);
        if (options.length) {
          const weights = options.map((x) => (isRare(x) ? 0.55 : 1) * this.pull(s.shape, x));
          let r = this.rand('pax') * weights.reduce((a, b) => a + b, 0);
          let pick = options[0];
          for (let i = 0; i < options.length; i++) {
            r -= weights[i];
            if (r <= 0) {
              pick = options[i];
              break;
            }
          }
          this.arrive(s, pick);
        }
      }
      const cap = this.capacity(s);
      const strain = (this.city.rule !== 'heat' ? 1 : this.midday ? 1.5 : this.dayProgress > 0.75 ? 0.7 : 1) * (this.mode === 'brutal' ? 2 : 1) * (s.landmark === 'hospital' ? 1.25 : 1);
      if (this.mode === 'sandbox') s.crowd = 0;
      else if (s.queue.length > cap) s.crowd += (dt * strain) / OVERCROWD_SECONDS;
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

  /** How much busier than usual the city is right now. */
  private busyness() {
    let k = this.mutator === 'rush' ? 1.33 : this.mutator === 'express' ? 1.2 : 1;
    if (this.mode === 'blitz') k *= 1.5;
    const weekend = this.day >= 5;
    if (this.city.rule === 'nights' && weekend) k *= 1.3;
    if (this.city.rule === 'crush' && !weekend && this.midday) k *= 1.6;
    if (this.city.rule === 'vertical') k *= 1.15;
    return k;
  }

  /** Commuters: out from the suburbs (circles) to offices (squares) in the morning, and home at night. */
  private pull(from: Shape, to: Shape) {
    let k = 1;
    const rush = this.city.rule === 'commute' ? 5 : 2.5;
    if (from === 'circle' && to === 'square' && this.dayProgress < 0.3) k = rush;
    if (from !== 'circle' && to === 'circle' && this.dayProgress > 0.6) k = rush;
    if (this.active('festival') && this.event!.shape === to) k *= 5;
    return k;
  }

  /** A destination for someone at `s`: any other shape on the map, common ones more often. */
  private anyOther(s: Station): Shape {
    const options = [...new Set(this.stations.filter((x) => !x.hidden && x.shape !== s.shape).map((x) => x.shape))];
    return options[Math.floor(this.rand('pax') * options.length)] ?? s.shape;
  }

  private arrive(s: Station, dest: Shape) {
    // Always draw, so special passengers never shift the ones after them.
    const r = this.rand('pax');
    const special = this.lively && this.week >= 1;
    const kind = special && r < 0.03 ? 'vip' : special && r < 0.05 ? 'group' : undefined;
    for (let i = kind === 'group' ? GROUP : 1; i > 0; i--) {
      const p: Passenger = { id: this.nextPaxId++, dest, born: this.t };
      if (kind) p.kind = kind;
      if (kind === 'vip') p.due = this.t + VIP_SECONDS;
      s.queue.push(p);
      this.director.onSpawn();
    }
  }

  /** Plan the next event, on one of `spread` days starting at `from`. */
  private planEvent(from = this.week * WEEK_SECONDS + DAY_SECONDS * 2, spread = 3) {
    const [a, b, roll] = [this.rand('event'), this.rand('event'), this.rand('event')];
    if (!this.lively) return;
    const storms = this.mutator === 'storms';
    const kinds: EventKind[] = ['stadium', 'rain', 'festival', 'closure', 'powercut'];
    const at = from + DAY_SECONDS * Math.floor(b * spread);
    const carnival = this.city.rule === 'carnival' && this.week % 2 === 1;
    this.event = {
      kind: storms ? 'rain' : carnival ? 'festival' : kinds[Math.floor(a * kinds.length)],
      phase: 'planned',
      at,
      until: at + DAY_SECONDS * (storms || carnival ? 3 : 1.5),
      roll,
      station: null,
      shape: null,
      slot: null,
    };
  }

  private stepEvent() {
    const e = this.event;
    if (!e) return;
    if (e.phase === 'planned' && this.t >= e.at - DAY_SECONDS) {
      const pick = <T>(list: T[]) => list[Math.floor(e.roll * list.length)];
      if (e.kind === 'closure') {
        // Only close a station if another of its shape can take over.
        const spare = this.stations.filter((s) => this.stations.some((x) => x !== s && x.shape === s.shape));
        if (spare.length) e.station = pick(spare).id;
        else e.kind = 'rain';
      } else if (e.kind === 'stadium') e.station = pick(this.stations).id;
      else if (e.kind === 'festival') e.shape = pick([...new Set(this.stations.map((s) => s.shape))]);
      else if (e.kind === 'powercut') e.slot = Math.floor(e.roll * Math.min(this.city.lines, this.maxLines));
      e.phase = 'soon';
      this.events.push({ type: 'city', event: e });
    } else if (e.phase === 'soon' && this.t >= e.at) {
      e.phase = 'on';
      this.recomputeDistances();
      this.events.push({ type: 'city', event: e });
    } else if (e.phase === 'on' && this.t >= e.until) {
      this.event = null;
      this.recomputeDistances();
      // Chaos: the next one is never more than a couple of days away.
      if (this.mode === 'chaos') this.planEvent(this.t + DAY_SECONDS * 1.5, 2);
    }
  }

  private stepBuses(dt: number) {
    for (const bus of this.buses) {
      bus.t += dt;
      if (bus.t < BUS_SECONDS) continue;
      bus.t = 0;
      for (const [from, to] of [[bus.a, bus.b], [bus.b, bus.a]]) {
        if (this.isClosed(from) || this.isClosed(to)) continue;
        let seats = BUS_SEATS;
        for (const p of [...from.queue]) {
          if (!seats) break;
          if (!(this.distTo(p.dest, to) < this.distTo(p.dest, from))) continue;
          seats--;
          from.queue.splice(from.queue.indexOf(p), 1);
          if (p.dest === to.shape) this.deliver(0, to, p);
          else to.queue.push(p);
        }
      }
    }
  }

  /** Speed multiplier from upgrades, weather, terrain and twists. */
  private speedOf(t: Train, angle: number) {
    const rule = this.city.rule;
    let k = 1 + 0.12 * this.perks.depot;
    if (this.active('powercut') && this.event!.slot === t.line.slot) return 0;
    if (t.kind === 'maglev') return k;
    if (this.active('rain') || this.shower) k *= 0.75;
    if (this.mutator === 'long') k *= 0.88;
    if (rule === 'nights' && this.day >= 5) k *= 1.25;
    if (rule === 'crush') k *= 1.12;
    if (rule === 'express' && t.kind === 'express') k *= 1.15;
    if (rule === 'hills') k *= 1 + 0.28 * Math.sin(angle) * t.dir;
    if ((rule === 'ferries' || rule === 'canals' || this.monsoon || this.tide) && this.water.inWater(t.pos))
      k *= rule === 'ferries' ? 0.5 : rule === 'canals' ? 0.8 : this.tide ? 0.3 : 0.4;
    return k;
  }

  private stepTrain(t: Train, dt: number) {
    const line = t.line;
    if (t.state === 'move') {
      const targetD = line.nodeD[t.target];
      const remaining = (targetD - t.d) * t.dir;
      const vmax = TRAINS[t.kind].speed * this.speedOf(t, this.pointAt(line, t.d).angle);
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
        if (!this.stopsAt(t, t.atStation)) {
          t.atStation = null;
          t.dwell = t.actionT = 0;
        } else if (this.perks.quick && !this.trainAction(t)) t.dwell = t.actionT = 0;
      }
    } else {
      t.dwell -= dt;
      t.actionT -= dt;
      if (t.actionT <= 0) {
        if (this.trainAction(t)) {
          t.actionT = (t.atStation?.interchange ? INTERCHANGE_TICK : BOARD_TICK) * (this.city.rule === 'cafes' ? 1.4 : 1) * TRAINS[t.kind].board;
          t.dwell = Math.max(t.dwell, 0.12);
        } else if (t.dwell <= 0 && !(t.held && t.atStation)) {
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
    if (!s || this.isClosed(s)) return false;
    for (let i = 0; i < t.pax.length; i++) {
      if (t.pax[i].dest === s.shape) {
        const [p] = t.pax.splice(i, 1);
        this.deliver(t.line.slot, s, p);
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

  private deliver(slot: number, station: Station, p: Passenger) {
    const points = (p.kind === 'vip' && this.t <= p.due! ? VIP_SCORE : 1) * (station.landmark === 'hospital' ? 2 : 1);
    if (points > 1) this.vips++;
    this.score += points;
    this.director.onDeliver();
    this.events.push({ type: 'deliver', slot, station, points });
    if (this.city.puzzle && this.score >= this.city.puzzle.goal && !this.over) {
      this.over = this.solved = true;
      this.events.push({ type: 'solved' });
    }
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
    if (allowRare && this.rand('map') < 0.18) {
      const free = RARE.filter((r) => !rarePresent.includes(r));
      if (free.length) return free[Math.floor(this.rand('map') * free.length)];
    }
    const r = this.rand('map');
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
        const a = this.rand('map') * Math.PI * 2;
        const r = 60 + this.rand('map') * 130;
        const [kx, ky] = this.portrait ? [0.8, 1.3] : [1.3, 0.8];
        p = { x: this.city.start[0] + Math.cos(a) * r * kx, y: this.city.start[1] + Math.sin(a) * r * ky };
      } else {
        p = {
          x: lerp(b.minX + inset, b.maxX - inset, this.rand('map')),
          y: lerp(b.minY + inset, b.maxY - inset, this.rand('map')),
        };
      }
      if (this.water.inWater(p, 26)) continue;
      if (this.stations.some((s) => dist2(s.pos, p) < minGap * minGap)) continue;
      if (!this.fair && this.lines.some((l) => l.segs.some((sg) => sg.pts.some((q, i) => i > 0 && projectOnSeg(p, sg.pts[i - 1], q).d2 < 18 * 18))))
        continue;
      found = p;
    }
    return found && this.placeStation(found, shape ?? this.pickShape(), initial);
  }

  /** Fog mode: uncover anything close enough to the network. */
  private reveal() {
    if (this.mode !== 'fog') return;
    const on = this.lines.flatMap((l) => l.stations);
    for (const s of this.stations)
      if (s.hidden && on.some((x) => dist2(x.pos, s.pos) < FOG_RADIUS * FOG_RADIUS)) {
        s.hidden = false;
        s.born = this.t;
        this.events.push({ type: 'station', station: s });
      }
  }

  placeStation(pos: V, shape: Shape, initial = false): Station {
    const s: Station = {
      id: this.nextStationId++,
      pos,
      shape,
      queue: [],
      crowd: 0,
      interchange: false,
      spawnIn: initial ? 3 + this.rand('map') * 4 : 2.5 + this.rand('map') * 3,
      born: this.t,
    };
    // Always draw, so landmarks never shift the map for anyone else on the same seed.
    const roll = initial ? 1 : this.rand('map');
    const taken = new Set(this.stations.map((x) => x.landmark));
    const free = (Object.keys(LANDMARKS) as Landmark[]).filter((k) => !taken.has(k));
    if (this.lively && this.week >= 2 && free.length && roll < LANDMARK_CHANCE) s.landmark = free[Math.floor((roll / LANDMARK_CHANCE) * free.length)];
    if (this.mode === 'fog' && !initial) s.hidden = true;
    this.stations.push(s);
    this.updateBounds();
    this.reveal();
    this.recomputeDistances();
    if (!initial && !s.hidden && this.mode !== 'fog') this.events.push({ type: 'station', station: s });
    return s;
  }

  drainEvents(): GameEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }
}
