// The Director: a piecewise base difficulty curve plus a hidden, bounded
// dynamic-difficulty adjustment driven by a smoothed "network pressure" signal.

import type { Game, Upgrade } from './sim';

/** [week, passenger spawn rate per station per second, seconds between new stations] */
const CURVE: [number, number, number][] = [
  [0, 0.028, 24],
  [1, 0.036, 20],
  [3, 0.05, 15.5],
  [6, 0.066, 12.5],
  [10, 0.085, 10.5],
  [16, 0.105, 9],
];

export function baseCurve(weekF: number): { pax: number; interval: number } {
  if (weekF <= CURVE[0][0]) return { pax: CURVE[0][1], interval: CURVE[0][2] };
  for (let i = 1; i < CURVE.length; i++) {
    const [w1, p1, s1] = CURVE[i];
    const [w0, p0, s0] = CURVE[i - 1];
    if (weekF <= w1) {
      const k = (weekF - w0) / (w1 - w0);
      return { pax: p0 + (p1 - p0) * k, interval: s0 + (s1 - s0) * k };
    }
  }
  const last = CURVE[CURVE.length - 1];
  return { pax: last[1], interval: last[2] };
}

export interface PressureParts {
  capacity: number; // how full the fullest stations are
  waiting: number; // how long passengers have been waiting
  trains: number; // how full trains run
  crowding: number; // worst overcrowding timer
  backlog: number; // spawning outpacing deliveries
}

export interface WeekStat {
  week: number;
  delivered: number;
  pressure: number; // mean pressure over the week, 0..1
  peak: number; // max pressure in the week
  nearMisses: number;
  stations: number;
  upgrade?: Upgrade;
}

const SAMPLE = 0.5; // seconds between measurements
const GRACE = 75; // seconds before adaptation starts
const MAX_UP = 1.5;
const MAX_DOWN = 0.6;
/** Seconds ahead the Director looks when stations are filling up. */
const LOOKAHEAD = 20;

export class Director {
  /** Smoothed overall pressure, 0 (idle) … 1 (collapsing). */
  pressure = 0;
  parts: PressureParts = { capacity: 0, waiting: 0, trains: 0, crowding: 0, backlog: 0 };
  /** Multiplier applied to the base curve, within [MAX_DOWN, MAX_UP]. */
  dda = 1;
  history: WeekStat[] = [];
  samples: { t: number; p: number; score: number }[] = [];
  nearMissTimes: number[] = [];

  private acc = 0;
  private spawned = 0;
  private delivered = 0;
  private spawnRate = 0;
  private deliverRate = 0;
  private week = { delivered: 0, pSum: 0, pN: 0, peak: 0, near: 0 };
  private armed = new Set<number>();
  private lastSampleT = -99;
  /** Fast-reacting pressure (~4s) used as a leading indicator for easing off. */
  private fast = 0;
  /** How quickly the fullest stations are filling, per second (smoothed). */
  private trend = 0;
  private lastFill = -1;

  constructor(
    private extreme: boolean,
    private fair = false,
  ) {}

  get paxMul() {
    return this.dda;
  }
  /** New stations arrive a little faster when the player is coasting (half strength). */
  get stationMul() {
    return 1 + (this.dda - 1) * 0.5;
  }

  onSpawn() {
    this.spawned++;
  }
  onDeliver() {
    this.delivered++;
    this.week.delivered++;
  }

  update(g: Game, dt: number) {
    this.acc += dt;
    if (this.acc < SAMPLE) return;
    const step = this.acc;
    this.acc = 0;
    this.measure(g, step);
    this.adapt(g, step);
  }

  private measure(g: Game, dt: number) {
    const st = g.stations;
    if (!st.length) return;

    const fills = st.map((s) => Math.min(1.5, s.queue.length / g.capacity(s))).sort((a, b) => b - a);
    const top = fills.slice(0, 3);
    const capacity = Math.min(1, top.reduce((a, b) => a + b, 0) / top.length / 1.2);

    let waitSum = 0;
    let waitN = 0;
    for (const s of st)
      for (const p of s.queue) {
        waitSum += g.t - p.born;
        waitN++;
      }
    const waiting = waitN ? Math.min(1, waitSum / waitN / 45) : 0;

    let loadSum = 0;
    let trainN = 0;
    for (const l of g.lines)
      for (const t of l.trains) {
        loadSum += t.pax.length / g.trainCap(t);
        trainN++;
      }
    const trains = trainN ? loadSum / trainN : 0.6;

    let crowding = 0;
    for (const s of st) {
      crowding = Math.max(crowding, s.crowd);
      if (s.crowd > 0.75) this.armed.add(s.id);
      else if (s.crowd === 0 && this.armed.has(s.id)) {
        this.armed.delete(s.id);
        this.week.near++;
        this.nearMissTimes.push(g.t);
      }
    }

    // Throughput: compare spawn vs delivery rates (EMA, ~30s).
    const k = 1 - Math.exp(-dt / 30);
    this.spawnRate += (this.spawned / dt - this.spawnRate) * k;
    this.deliverRate += (this.delivered / dt - this.deliverRate) * k;
    this.spawned = this.delivered = 0;
    const backlog = this.spawnRate > 0.01 ? Math.max(0, Math.min(1, (this.spawnRate - this.deliverRate) / this.spawnRate)) : 0;

    // Trouble shows up as stations filling before any of them overflows.
    if (this.lastFill >= 0) this.trend += ((capacity - this.lastFill) / dt - this.trend) * (1 - Math.exp(-dt / 8));
    this.lastFill = capacity;

    this.parts = { capacity, waiting, trains, crowding, backlog };
    const raw = 0.28 * capacity + 0.2 * waiting + 0.12 * trains + 0.28 * crowding + 0.12 * backlog;
    this.pressure += (raw - this.pressure) * (1 - Math.exp(-dt / 12));
    this.fast += (raw - this.fast) * (1 - Math.exp(-dt / 4));

    this.week.pSum += this.pressure;
    this.week.pN++;
    this.week.peak = Math.max(this.week.peak, this.pressure);
    if (g.t - this.lastSampleT >= 3) {
      this.samples.push({ t: g.t, p: this.pressure, score: g.score });
      this.lastSampleT = g.t;
    }
  }

  private adapt(g: Game, dt: number) {
    if (this.fair || g.t < GRACE) return;
    // Judge by what ends runs: full platforms, how fast they fill, and overcrowding.
    // Slow journeys alone are not a reason to go easy.
    const risk = Math.max(this.parts.crowding, this.parts.capacity + Math.max(0, this.trend) * LOOKAHEAD);
    // Later weeks are allowed to run fuller before the city counts as calm.
    const calm = 0.35 + 0.1 * Math.min(1, g.t / (13 * 7 * 6));
    if (risk > 0.55) this.dda -= (risk - 0.55) * 0.25 * dt;
    else if (risk < calm && this.parts.crowding === 0) this.dda += (calm - risk) * 0.02 * dt;
    const lo = this.extreme ? 1 : MAX_DOWN;
    this.dda = Math.max(lo, Math.min(MAX_UP, this.dda));
  }

  /** Close out a week's stats (on rollover or at game end). */
  closeWeek(g: Game, week: number) {
    const w = this.week;
    this.history.push({
      week,
      delivered: w.delivered,
      pressure: w.pN ? w.pSum / w.pN : 0,
      peak: w.peak,
      nearMisses: w.near,
      stations: g.stations.length,
    });
    this.week = { delivered: 0, pSum: 0, pN: 0, peak: 0, near: 0 };
  }

  recordUpgrade(u: Upgrade) {
    const last = this.history[this.history.length - 1];
    if (last) last.upgrade = u;
  }
}
