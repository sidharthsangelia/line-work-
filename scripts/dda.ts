// Compare how the Director responds to a strong vs. a weak player.
import { CITIES } from '../src/game/cities';
import { Game } from '../src/game/sim';

function run(strong: boolean, cityIdx: number) {
  const g = new Game(CITIES[cityIdx], 'normal', 99);
  const trace: string[] = [];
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
        if (l) { if (g.inv.locos) g.addTrain(l, false, l.stations[0].pos); else if (g.inv.express) g.addTrain(l, true, l.stations[0].pos); else if (g.inv.cars) g.addCarriageToLine(l); }
        const busiest = [...g.stations].sort((a, b) => b.queue.length - a.queue.length)[0];
        if (g.inv.interchanges && busiest) g.setInterchange(busiest);
      }
    }
    if (steps % (60 * 60) === 0) trace.push(`${(g.t / 60).toFixed(0)}m:p${g.director.pressure.toFixed(2)}/x${g.director.dda.toFixed(2)}`);
  }
  console.log(`${strong ? 'STRONG' : 'weak  '} ${CITIES[cityIdx].id.padEnd(8)} lasted ${(g.t / 60).toFixed(1)}m score ${g.score} | ${trace.join(' ')}`);
}
for (const c of [0, 2, 4]) { run(true, c); run(false, c); }
