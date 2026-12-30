// Medals, achievements and the train styles they unlock.

import { CITIES, type CityDef } from './game/cities';
import { PUZZLES } from './game/puzzles';
import type { Skin } from './game/render';
import type { Game } from './game/sim';
import { type Lifetime, getBest, getLifetime, getSolved, readJSON, writeJSON } from './storage';

const TARGETS = { 1: [250, 500, 900], 2: [220, 450, 800], 3: [180, 400, 700] } as const;
export const MEDALS = ['', 'bronze', 'silver', 'gold'] as const;

/** 0 none, 1 bronze, 2 silver, 3 gold. Extreme counts too. */
export function cityMedal(c: CityDef): number {
  const best = Math.max(getBest(c.id, 'normal'), getBest(c.id, 'extreme'));
  return TARGETS[c.difficulty].filter((t) => best >= t).length;
}
export const nextTarget = (c: CityDef) => TARGETS[c.difficulty][cityMedal(c)] as number | undefined;
export const medalCount = () => CITIES.reduce((n, c) => n + cityMedal(c), 0);

export const SKINS: Record<Skin, { name: string; medals: number }> = {
  classic: { name: 'Classic', medals: 0 },
  bullet: { name: 'Bullet', medals: 2 },
  stripe: { name: 'Striped', medals: 6 },
  tram: { name: 'Tram', medals: 12 },
};

interface Achievement {
  id: string;
  name: string;
  desc: string;
  done(g: Game, life: Lifetime, streak: number): boolean;
}

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first', name: 'Opening day', desc: 'Deliver 100 passengers in a run.', done: (g) => g.score >= 100 },
  { id: 'five', name: 'City mover', desc: 'Deliver 500 passengers in a run.', done: (g) => g.score >= 500 },
  { id: 'thousand', name: 'Metropolis', desc: 'Deliver 1,000 passengers in a run.', done: (g) => g.score >= 1000 },
  { id: 'lean', name: 'Less is more', desc: 'Deliver 300 passengers with three lines or fewer.', done: (g) => g.score >= 300 && g.lines.length <= 3 },
  { id: 'loops', name: 'Going in circles', desc: 'Finish a run with three loops.', done: (g) => g.lines.filter((l) => l.loop).length >= 3 },
  { id: 'water', name: 'Island hopper', desc: 'Finish a run with five water crossings.', done: (g) => g.tunnelsUsed >= 5 },
  { id: 'rainbow', name: 'Full palette', desc: 'Finish a run with seven lines.', done: (g) => g.lines.length >= 7 },
  { id: 'close', name: 'Nerves of steel', desc: 'Survive five near misses in a run.', done: (g) => g.director.nearMissTimes.length >= 5 },
  { id: 'eight', name: 'Two months in', desc: 'Reach week 8.', done: (g) => g.week >= 7 },
  { id: 'vip', name: 'Red carpet', desc: 'Get ten VIPs there on time in one run.', done: (g) => g.vips >= 10 },
  { id: 'bus', name: 'Mixed transit', desc: 'Run two minibus links at once.', done: (g) => g.buses.length >= 2 },
  { id: 'extreme', name: 'No regrets', desc: 'Deliver 200 passengers in Extreme.', done: (g) => g.mode === 'extreme' && g.score >= 200 },
  { id: 'world', name: 'World tour', desc: 'Play all ten cities.', done: (_g, life) => CITIES.every((c) => life.cities[c.id]) },
  { id: 'streak', name: 'Regular commuter', desc: 'Keep a seven day streak on the Daily Line.', done: (_g, _l, streak) => streak >= 7 },
  { id: 'maker', name: 'Cartographer', desc: 'Deliver 100 passengers on a map you were sent or made.', done: (g) => g.city.id === 'custom' && g.score >= 100 },
  { id: 'puzzles', name: 'Problem solved', desc: 'Solve every puzzle.', done: () => PUZZLES.every((p) => getSolved()[p.id]) },
];

const KEY = 'lw.achieved.v1';
export const achieved = () => readJSON<string[]>(KEY, []);

/** Record anything newly earned, and return it. */
export function award(g: Game, streak: number): Achievement[] {
  // A sandbox has nothing at stake, so it earns nothing.
  if (g.mode === 'sandbox') return [];
  const have = achieved();
  const life = getLifetime();
  const fresh = ACHIEVEMENTS.filter((a) => !have.includes(a.id) && a.done(g, life, streak));
  if (fresh.length) writeJSON(KEY, [...have, ...fresh.map((a) => a.id)]);
  return fresh;
}
