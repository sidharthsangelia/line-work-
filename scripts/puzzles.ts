// Search for good networks for each puzzle, to set medal times: npm run puzzles [number]
import { PUZZLES } from '../src/game/puzzles';
import { type Plan, attempt } from './solve';

const only = Number(process.argv[2]);
const rnd = (n: number) => Math.floor(Math.random() * n);

function randomPlan(n: number, lines: number): Plan {
  const order = Array.from({ length: n }, (_, i) => i).sort(() => Math.random() - 0.5);
  const plan: Plan = Array.from({ length: lines }, () => []);
  order.forEach((s, i) => plan[i % lines].push(s));
  return plan.map((p, i) => (i || lines === 1 ? [...new Set([...p, ...(lines > 1 ? [plan[0][rnd(plan[0].length)]] : [])])] : p));
}

function mutate(plan: Plan, n: number): Plan {
  const p = plan.map((l) => [...l]);
  for (let k = 1 + rnd(2); k > 0; k--) {
    const l = p[rnd(p.length)];
    const loop = l.length > 3 && l[0] === l[l.length - 1];
    if (loop) l.pop();
    const move = rnd(5);
    if (move === 0) l.splice(rnd(l.length + 1), 0, rnd(n));
    else if (move === 1 && l.length > 2) l.splice(rnd(l.length), 1);
    else if (move === 2) {
      const [a, b] = [rnd(l.length), rnd(l.length)].sort((x, y) => x - y);
      l.splice(a, b - a + 1, ...l.slice(a, b + 1).reverse());
    } else if (move === 3) l.splice(rnd(l.length + 1), 0, ...l.splice(rnd(l.length), 1));
    const uniq = [...new Set(l)];
    l.splice(0, l.length, ...uniq);
    if (l.length > 2 && (move === 4 ? !loop : loop)) l.push(l[0]);
  }
  return p;
}

PUZZLES.forEach((city, i) => {
  if (only && only !== i + 1) return;
  const n = city.puzzle!.stations.length;
  let best: { plan: Plan; t: number } | null = null;
  const firsts: number[] = [];
  const end = Date.now() + 15_000;
  for (let restart = 0; Date.now() < end; restart++) {
    let cur = randomPlan(n, city.lines);
    let t = attempt(city, cur, 400) ?? 1e9;
    for (let k = 0, stale = 0; stale < 250 && Date.now() < end; k++) {
      const next = mutate(cur, n);
      if (next.some((l) => l.length < 2)) continue;
      const nt = attempt(city, next, 400) ?? 1e9;
      if (nt < t) stale = 0;
      else stale++;
      if (nt <= t) [cur, t] = [next, nt];
    }
    if (t < 1e9) firsts.push(t);
    if (t < 1e9 && (!best || t < best.t)) best = { plan: cur, t };
  }
  console.log(JSON.stringify({ puzzle: i + 1, best: best && Math.round(best.t), typical: Math.round(firsts.sort((a, b) => a - b)[firsts.length >> 1]), tries: firsts.length, plan: best?.plan }));
});
