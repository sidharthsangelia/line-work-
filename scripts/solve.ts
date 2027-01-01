// Plays a puzzle with a fixed network: enough to search for solutions and to prove they still work.
import type { CityDef } from '../src/game/cities';
import { PUZZLE_SEED } from '../src/game/puzzles';
import { Game, TRAINS, type TrainKind } from '../src/game/sim';

/** The fastest train still in stock. */
const spare = (g: Game) => (['bullet', 'express', 'maglev', 'double', 'loco'] as TrainKind[]).find((k) => g.inv[TRAINS[k].stock] > 0);

/** Stations per line, by index. A repeated first station closes a loop. */
export type Plan = number[][];

/** Seconds to solve, or null if the network isn't allowed or doesn't make it. */
export function attempt(city: CityDef, plan: Plan, limit = city.puzzle!.limit): number | null {
  const g = new Game({ ...city, puzzle: { ...city.puzzle!, limit } }, 'puzzle', PUZZLE_SEED, false, true);
  for (const ids of plan) {
    const s = ids.map((i) => g.stations[i]);
    const line = g.createLine(s[0], s[1]);
    if (!line) return null;
    for (const next of s.slice(2)) if (!(next === s[0] ? g.closeLoop(line) : g.extendLine(line, 'tail', next))) return null;
  }
  // Spare trains go to the longest stretch of track per train, spread out along it.
  const need = () => [...g.lines].sort((a, b) => b.total / (b.trains.length + 0.01) - a.total / (a.trains.length + 0.01))[0];
  for (let kind = spare(g); kind; kind = spare(g)) {
    const l = need();
    const at = l.stations[Math.floor((l.trains.length * l.stations.length) / 2) % l.stations.length].pos;
    if (!g.addTrain(l, kind, at)) break;
  }
  while (g.inv.cars && g.addCarriageToLine(need()));
  while (!g.over) {
    g.step(1 / 60);
    g.events.length = 0;
  }
  return g.solved ? g.t : null;
}
