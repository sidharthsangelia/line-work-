// Does the Director help? The same bot plays the same seeds with it on and off:
// it should keep a weak player alive longer and push a strong one harder.
import assert from 'node:assert/strict';
import { CITIES } from '../src/game/cities';
import { Game } from '../src/game/sim';

function run(strong: boolean, cityIdx: number, seed: number, on: boolean, calm = false) {
  const city = CITIES[cityIdx];
  // Stands in for an expert: a city the network handles easily, which the Director should lean on.
  const g = new Game(calm ? { ...city, paxRate: city.paxRate * 0.5 } : city, 'normal', seed);
  if (!on) (g.director as unknown as { fair: boolean }).fair = true;
  let lo = 1;
  let hi = 1;
  let steps = 0;
  while (!g.over && g.t < 20 * 60) {
    g.step(1 / 60);
    steps++;
    for (const e of g.drainEvents()) if (e.type === 'week') g.chooseUpgrade(strong ? (e.options.includes('line') ? 'line' : e.options[0]) : e.options[0]);
    if (steps % 30 === 0) {
      const on = new Set(g.lines.flatMap((l) => l.stations));
      for (const s of g.stations) {
        if (on.has(s)) continue;
        // strong: start new lines from the hub, spread trains; weak: one long line only
        if (strong && g.canStartLine) {
          const pool = g.stations.filter((x) => x !== s && x.shape !== s.shape && on.has(x));
          const o = pool.sort((a, b) => Math.hypot(a.pos.x - s.pos.x, a.pos.y - s.pos.y) - Math.hypot(b.pos.x - s.pos.x, b.pos.y - s.pos.y))[0] ?? g.stations.find((x) => x !== s && x.shape !== s.shape);
          if (o && g.createLine(s, o)) break;
        }
        const l = g.lines.filter((x) => !x.loop).sort((a, b) => a.stations.length - b.stations.length)[0];
        if (!l) { const o = g.stations.find((x) => x !== s && x.shape !== s.shape); if (o) g.createLine(s, o); break; }
        if (!g.extendLine(l, 'tail', s)) g.extendLine(l, 'head', s);
        break;
      }
      if (strong) {
        const l = [...g.lines].sort((a, b) => a.trains.length / a.total - b.trains.length / b.total)[0];
        if (l) { if (g.inv.locos) g.addTrain(l, 'loco', l.stations[0].pos); else if (g.inv.express) g.addTrain(l, 'express', l.stations[0].pos); else if (g.inv.cars) g.addCarriageToLine(l); }
        const busiest = [...g.stations].sort((a, b) => b.queue.length - a.queue.length)[0];
        if (g.inv.interchanges && busiest) g.setInterchange(busiest);
      }
    }
    lo = Math.min(lo, g.director.dda);
    hi = Math.max(hi, g.director.dda);
  }
  return { t: g.t, lo, hi };
}

const SEEDS = [99, 7, 123, 2024, 555];
let weakGain = 0;
let strongPush = 0;
for (const strong of [true, false])
  for (const c of [0, 2, 4]) {
    let off = 0;
    let on = 0;
    let lo = 1;
    let hi = 1;
    for (const seed of SEEDS) {
      off += run(strong, c, seed, false).t;
      const r = run(strong, c, seed, true);
      on += r.t;
      lo = Math.min(lo, r.lo);
      hi = Math.max(hi, r.hi);
    }
    const gain = (on - off) / off;
    if (!strong) weakGain += gain / 3;
    else strongPush += hi / 3;
    console.log(`${strong ? 'STRONG' : 'weak  '} ${CITIES[c].id.padEnd(8)} lasted ${(off / SEEDS.length / 60).toFixed(1)}m off → ${(on / SEEDS.length / 60).toFixed(1)}m on (${gain >= 0 ? '+' : ''}${(gain * 100).toFixed(0)}%)  range x${lo.toFixed(2)}–${hi.toFixed(2)}`);
  }
console.log(`weak players last ${(weakGain * 100).toFixed(0)}% longer; strong players pushed to x${strongPush.toFixed(2)} on average`);
const expert = SEEDS.map((seed) => run(true, 0, seed, true, true).hi);
const push = expert.reduce((a, b) => a + b, 0) / expert.length;
console.log(`an expert's city gets busier, up to x${push.toFixed(2)}`);
assert.ok(push > 1.2, 'the Director should push a comfortable player harder');
assert.ok(weakGain > 0.05, 'the Director should keep a struggling player alive longer');
