// Headless smoke test: a naive bot plays every city and we check invariants.
import { CITIES } from '../src/game/cities';
import { Game, type Station } from '../src/game/sim';

function bot(g: Game) {
  // Connect any unconnected station to the nearest line end; start new lines when possible.
  const onLine = new Set(g.lines.flatMap((l) => l.stations));
  for (const s of g.stations) {
    if (onLine.has(s)) continue;
    if (g.canStartLine) {
      const pool = g.stations.filter((x) => x !== s && x.shape !== s.shape && (onLine.size === 0 || onLine.has(x)));
      const other = nearest(pool, s);
      if (other && g.createLine(s, other)) return;
    }
    let best: { l: (typeof g.lines)[0]; end: 'head' | 'tail'; d: number } | null = null;
    for (const l of g.lines) {
      if (l.loop) continue;
      for (const end of ['head', 'tail'] as const) {
        const e = end === 'tail' ? l.stations[l.stations.length - 1] : l.stations[0];
        const d = Math.hypot(e.pos.x - s.pos.x, e.pos.y - s.pos.y);
        if (!best || d < best.d) best = { l, end, d };
      }
    }
    if (best && g.extendLine(best.l, best.end, s)) return;
  }
  const byNeed = [...g.lines].sort((a, b) => a.trains.length / a.total - b.trains.length / b.total);
  for (const l of byNeed) {
    if (g.inv.locos > 0) g.addTrain(l, 'loco', l.stations[0].pos);
    else if (g.inv.express > 0) g.addTrain(l, 'express', l.stations[1].pos);
    else if (g.inv.maglevs > 0) g.addTrain(l, 'maglev', l.stations[1].pos);
    else if (g.inv.doubles > 0) g.addTrain(l, 'double', l.stations[1].pos);
    else if (g.inv.bullets > 0) g.addTrain(l, 'bullet', l.stations[0].pos);
    else if (g.inv.cars > 0 && l.trains.length) g.addCarriageToLine(l);
    break;
  }
  const busiest = [...g.stations].sort((a, b) => b.queue.length - a.queue.length)[0];
  if (g.inv.interchanges > 0 && busiest) g.setInterchange(busiest);
}

function nearest(list: Station[], s: Station) {
  let best: Station | null = null;
  let bd = Infinity;
  for (const x of list) {
    const d = (x.pos.x - s.pos.x) ** 2 + (x.pos.y - s.pos.y) ** 2;
    if (d < bd) {
      bd = d;
      best = x;
    }
  }
  return best;
}

let failed = false;
for (const city of CITIES) {
  for (const [mode, portrait] of [['normal', false], ['endless', false], ['normal', true], ['endless', true]] as const) {
    const g = new Game(city, mode, 1234, portrait);
    const dt = 1 / 60;
    let steps = 0;
    const t0 = performance.now();
    while (!g.over && g.t < 25 * 60 && steps < 25 * 60 * 60) {
      g.step(dt);
      steps++;
      for (const e of g.drainEvents()) {
        if (e.type === 'week') g.chooseUpgrade(e.options[0]);
      }
      if (steps % 30 === 0) bot(g);
      if (steps % 600 === 0) {
        // Exercise editing paths.
        const l = g.lines[0];
        if (l && l.stations.length > 3 && !l.loop) {
          const s = l.stations[1];
          g.removeStation(s);
          if (g.lines.includes(l)) g.insertStation(l, 0, s);
        }
      }
      for (const l of g.lines)
        for (const t of l.trains) {
          if (!Number.isFinite(t.d) || !Number.isFinite(t.pos.x)) throw new Error(`NaN train in ${city.id}`);
          if (t.target < 0 || t.target >= l.nodeD.length) throw new Error(`bad target ${t.target} in ${city.id}`);
        }
    }
    const ms = performance.now() - t0;
    const pax = g.stations.reduce((a, s) => a + s.queue.length, 0);
    console.log(
      `${city.id.padEnd(13)} ${mode.padEnd(7)} ${portrait ? 'tall' : 'wide'} t=${(g.t / 60).toFixed(1)}m wk=${g.week} score=${g.score} stations=${g.stations.length} lines=${g.lines.length} trains=${g.lines.reduce((a, l) => a + l.trains.length, 0)} waiting=${pax} tunnels=${g.tunnelsUsed}/${g.inv.tunnels} over=${g.over}${g.overStation ? ` (onLine=${g.lines.some((l) => l.stations.includes(g.overStation!))} q=${g.overStation.queue.length})` : ''} ${ms.toFixed(0)}ms`,
    );
    if (g.score === 0) failed = true;
  }
}
if (failed) {
  console.error('FAIL: some city delivered nobody');
  process.exit(1);
}

if (process.env.DEBUG) {
  const g = new Game(CITIES[0], 'normal', 1234);
  let steps = 0;
  while (!g.over && steps < 60 * 60 * 10) {
    g.step(1 / 60);
    steps++;
    for (const e of g.drainEvents()) if (e.type === 'week') g.chooseUpgrade(e.options[0]);
    if (steps % 30 === 0) bot(g);
  }
  const anyG = g as any;
  for (const s of g.stations) {
    const unreachable = s.queue.filter((p) => anyG.distTo(p.dest, s) === Infinity).length;
    console.log(`st${s.id} ${s.shape} q=${s.queue.length} unreachable=${unreachable} lines=${g.lines.filter((l) => l.stations.includes(s)).map((l) => l.id)}`);
  }
  for (const l of g.lines)
    console.log(`line${l.id} loop=${l.loop} st=[${l.stations.map((s) => s.id)}] len=${l.total.toFixed(0)} trains=${l.trains.map((t) => `${t.state} pax${t.pax.length}/${g.trainCap(t)} tgt${t.target} at${t.at}`).join(' | ')}`);
}
