// Self-checks for shared maps, saved runs, daily dates and challenge links.
import assert from 'node:assert/strict';
import { dailyFor, dayNumber, finishDay, liveStreak, twistFor, weekNumber } from '../src/daily';
import { CITIES } from '../src/game/cities';
import { type CustomMap, cleanName, decodeMap, emptyMap, encodeMap, playable, toCity, trimMap } from '../src/game/custom';
import { PUZZLE_SEED, PUZZLES } from '../src/game/puzzles';
import { BLITZ_SECONDS, DAY_SECONDS, FOG_RADIUS, Game, RULES, TOUR_WEEKS, WEEK_SECONDS } from '../src/game/sim';
import { type EventKind, MUTATOR_IDS } from '../src/game/twists';
import { pack, unpack } from '../src/save';
import { type Challenge, challengeQuery, mapQuery, paceAt, paceOf, parseChallenge } from '../src/share';
import { fromWays } from '../src/ui/place';
import plans from './puzzle-plans.json';
import { attempt } from './solve';

/** Play with a style: how eagerly to build, and which upgrade to take. */
function play(g: Game, seconds: number, busy: boolean) {
  const end = g.t + seconds;
  for (let i = 0; g.t < end && !g.over; i++) {
    g.step(1 / 60);
    for (const e of g.drainEvents()) if (e.type === 'week') g.chooseUpgrade(e.options[busy ? 0 : 1]);
    if (!busy || i % 60) continue;
    const s = g.stations.find((x) => !g.lines.some((l) => l.stations.includes(x)));
    if (!s) continue;
    const other = g.stations.find((x) => x !== s && x.shape !== s.shape)!;
    if (!g.createLine(s, other) && g.lines.length) g.extendLine(g.lines[i % g.lines.length], 'tail', s);
  }
}
const map = (g: Game) => g.stations.map((s) => [s.pos.x, s.pos.y, s.shape, s.born, s.spawnIn]);
const riders = (g: Game) => (g as unknown as { nextPaxId: number }).nextPaxId;

// The same seed gives a builder on a phone and an idle player on a desktop the same city.
for (const city of CITIES) {
  const a = new Game(city, 'endless', 42, true, true);
  const b = new Game(city, 'endless', 42, false, true);
  play(a, 600, true);
  play(b, 600, false);
  assert.ok(a.score > 0 && b.score === 0);
  assert.deepEqual(map(a), map(b), city.id);
  assert.equal(riders(a), riders(b), city.id);
  assert.deepEqual(a.event, b.event, city.id);
}
for (const mutator of MUTATOR_IDS) {
  const a = new Game(CITIES[1], 'endless', 9, false, true, mutator);
  const b = new Game(CITIES[1], 'endless', 9, false, true, mutator);
  play(a, 400, true);
  play(b, 400, false);
  assert.ok(a.score > 0, mutator);
  assert.deepEqual([map(a), riders(a), a.event], [map(b), riders(b), b.event], mutator);
  if (mutator === 'twolines') assert.ok(a.lines.length <= 2);
}

// A restored run carries on exactly like the original.
for (const fair of [false, true]) {
  const a = new Game(CITIES[0], 'endless', 7, false, fair);
  a.tag = { beat: 5 };
  play(a, 200, true);
  const b = unpack(structuredClone(pack(a)))!;
  assert.equal(b.lines[0].trains[0].line, b.lines[0]);
  assert.deepEqual(b.tag, a.tag);
  play(a, 300, true);
  play(b, 300, true);
  assert.deepEqual([map(b), b.score, riders(b), b.inv], [map(a), a.score, riders(a), a.inv]);
}
assert.equal(unpack(undefined), null);
assert.equal(unpack({ ...pack(new Game(CITIES[0], 'normal', 1)), version: 'old' }), null);

// Days change at midnight UTC.
assert.equal(dayNumber(Date.UTC(2026, 11, 30)), 1);
assert.equal(dayNumber(Date.UTC(2026, 11, 30, 23, 59, 59)), 1);
assert.equal(dayNumber(Date.UTC(2026, 11, 31)), 2);
assert.equal(dayNumber(0), 1);
// Every city comes round before any repeats.
assert.equal(new Set(Array.from({ length: CITIES.length }, (_, i) => dailyFor(i + 1).city.id)).size, CITIES.length);

// Streaks grow daily, reset after a gap, and count only the first result.
let s = finishDay({ day: 0, score: 0, streak: 0 }, 5, 100);
assert.deepEqual(s, { day: 5, score: 100, streak: 1 });
s = finishDay(s, 6, 80);
assert.equal(s.streak, 2);
assert.equal(finishDay(s, 6, 999), s);
assert.equal(finishDay(s, 4, 999), s);
assert.equal(liveStreak(s, 7), 2);
assert.equal(liveStreak(s, 8), 0);
assert.equal(finishDay(s, 8, 10).streak, 1);

// Every kind of event happens, ends, and leaves the network working.
const seen = new Set<EventKind>();
for (let seed = 1; seed < 12; seed++) {
  const e = new Game(CITIES[0], 'endless', seed);
  for (let k = 0; k < 40; k++) {
    play(e, 12, true);
    if (e.event?.phase !== 'on') continue;
    seen.add(e.event.kind);
    if (e.event.kind === 'closure') {
      const shut = e.stations.find((x) => x.id === e.event!.station)!;
      assert.ok(e.isClosed(shut) && !e.lines.some((l) => l.trains.some((t) => t.atStation === shut && t.state === 'stop' && t.dwell < -1)));
    }
  }
}
assert.equal(seen.size, 5);

// A held train stays put until released.
{
  const h = new Game(CITIES[9], 'normal', 3);
  h.createLine(h.stations[0], h.stations[1]);
  const t = h.lines[0].trains[0];
  t.held = true;
  for (let i = 0; i < 1200; i++) h.step(1 / 60);
  const [d, state] = [t.d, t.state];
  for (let i = 0; i < 600; i++) h.step(1 / 60);
  assert.deepEqual([t.d, state], [d, 'stop']);
  t.held = false;
  for (let i = 0; i < 120; i++) h.step(1 / 60);
  assert.notEqual(t.d, d);
}

// Undo brings back a deleted line with its trains, and stock adds up.
for (const mutator of [null, 'express', 'long'] as const) {
  const u = new Game(CITIES[0], 'endless', 5, false, false, mutator);
  play(u, 250, true);
  const stock = () => [u.inv.locos + u.inv.express + u.inv.bullets + u.inv.doubles + u.inv.maglevs + u.lines.reduce((n, l) => n + l.trains.length, 0), u.inv.cars + u.lines.reduce((n, l) => n + l.trains.reduce((c, t) => c + t.cars - (mutator === 'long' ? 1 : 0), 0), 0)];
  const [before, had] = [u.network(), stock()];
  u.deleteLine(u.lines[0]);
  u.removeStation(u.lines[0].stations[0]);
  assert.notDeepEqual(u.network(), before);
  u.restoreNetwork(before);
  assert.deepEqual(u.network(), before);
  assert.deepEqual(stock(), had);
  play(u, 60, true);
}

// Berlin's wall costs a crossing until it falls. Istanbul's ferries are free.
{
  const w = new Game(CITIES.find((c) => c.rule === 'wall')!, 'sandbox', 2);
  const [a, b] = [w.placeStation({ x: -60, y: -200 }, 'circle'), w.placeStation({ x: 140, y: -200 }, 'square')];
  w.createLine(a, b);
  assert.equal(w.tunnelsUsed, 1);
  w.week = 5;
  w.recompute();
  assert.equal(w.tunnelsUsed, 0);
  assert.equal(new Game(CITIES.find((c) => c.rule === 'ferries')!, 'normal', 2).tunnelsFree, Infinity);
}

// Minibuses carry people without track, and relief buses clear a platform.
{
  const m = new Game(CITIES[0], 'endless', 11);
  m.inv.buses = 1;
  assert.ok(m.addBus(m.stations[0]) && !m.addBus(m.stations[0]));
  play(m, 200, false);
  assert.ok(m.score > 0 && !m.lines.length);
  const full = m.stations.find((x) => x.queue.length)!;
  assert.ok(m.relieve(full) && !full.queue.length && !m.relieve(full));
}

// Every puzzle can be solved for gold.
PUZZLES.forEach((p, i) => {
  const t = attempt(p, plans[i]);
  assert.ok(t !== null && t <= p.puzzle!.gold, `puzzle ${i + 1}: ${t}`);
  assert.ok(p.puzzle!.gold < p.puzzle!.silver && p.puzzle!.silver < p.puzzle!.limit);
});

// Weekly twists change every seven days.
assert.deepEqual([1, 7, 8, 15].map(weekNumber), [1, 1, 2, 3]);
assert.notEqual(twistFor(1).mutator, twistFor(2).mutator);

// Player maps survive a link, and hostile ones are refused.
const mine: CustomMap = { ...emptyMap(), name: 'São Tomé', rivers: [{ w: 40, pts: [[-900, 0], [0, 80], [900, -20]] }], seas: [[[300, 300], [600, 300], [500, 600]]] };
assert.deepEqual(decodeMap(encodeMap(mine)), { ...mine, osm: false });
assert.equal(cleanName('<img src=x onerror=alert(1)>'), 'img srcx onerroralert1');
const forged = (wire: unknown) => decodeMap(Buffer.from(JSON.stringify(wire)).toString('base64url'));
assert.ok(!/[<>"&]/.test(forged([1, '"><script>', [3, 3, 3, 2], [], [], 0])!.name));
for (const bad of [
  [1, 'x', [99, 3, 3, 2], [], [], 0],
  [1, 'x', [3, 3, 3, 2], [[40, 0, 0]], [], 0],
  [1, 'x', [3, 3, 3, 2], [[40, 0, 0, 1e9, 5]], [], 0],
  [1, 'x', [3, 3, 3, 2], [[40, 0, 0, '<b>', 5]], [], 0],
  [1, 'x', [3, 3, 3, 2], Array(50).fill([40, 0, 0, 9, 9]), [], 0],
  { nope: 1 },
])
  assert.equal(forged(bad), null);
assert.ok(playable(toCity(mine)));
assert.ok(!playable(toCity({ ...mine, seas: [[[-1400, -1400], [1400, -1400], [1400, 1400], [-1400, 1400]]] })));
const squiggle: [number, number][] = Array.from({ length: 900 }, (_, i) => [i * 2 - 900, Math.sin(i / 4) * 60]);
assert.ok(decodeMap(encodeMap(trimMap({ ...mine, rivers: [{ w: 30, pts: squiggle }] }))));

// Real rivers arrive in pieces, and are joined up and clipped to the map.
const geo = (pts: number[][]) => pts.map(([lon, lat]) => ({ lat, lon }));
const real = fromWays(
  [
    { tags: { waterway: 'river' }, geometry: geo([[0, 0], [300, 50]]) },
    { tags: { waterway: 'river' }, geometry: geo([[-5000, 0], [-900, 0], [0, 0]]) },
    { tags: { natural: 'water' }, geometry: geo([[0, 0], [90, 0], [90, 90], [0, 90], [0, 0]]) },
  ],
  (p) => [p.lon, p.lat],
);
assert.equal(real.rivers.length, 1);
assert.deepEqual([real.rivers[0].pts[0], real.seas.length], [[-900, 0], 1]);

// Challenge links survive a round trip, and bad ones are refused.
const g = new Game(CITIES[3], 'extreme', dailyFor(9).seed, false, true);
g.score = 842;
assert.deepEqual(parseChallenge(challengeQuery(g)), { city: CITIES[3], mode: 'extreme', seed: g.seed, beat: 842, pace: [842], mutator: null, stale: false });
const sent = parseChallenge(mapQuery(toCity(mine), 'normal', 5, 'rush')) as Challenge;
assert.deepEqual([sent.city.name, sent.mutator, sent.beat], ['São Tomé', 'rush', undefined]);
assert.equal(parseChallenge(''), null);
assert.equal(parseChallenge('?utm_source=x'), null);
const ok = `?c=tokyo&m=normal&s=1&v=${RULES}`;
assert.equal((parseChallenge(ok) as { beat?: number }).beat, undefined);
assert.equal((parseChallenge(`?c=tokyo&m=normal&s=1&v=${RULES + 1}`) as { stale: boolean }).stale, true);
for (const bad of ['?c=atlantis&m=normal&s=1&v=1', '?c=tokyo&m=endless&s=1&v=1', '?c=tokyo&m=normal&s=-1&v=1', '?c=tokyo&m=normal&s=99999999999&v=1', '?c=tokyo&m=normal&s=1', '?map=junk&m=normal&s=1&v=1', `${ok}&x=nope`, `${ok}&beat=<b>`, `${ok}&beat=`])
  assert.equal(parseChallenge(bad), 'bad', bad);

// Pace runs through each week's total.
const paced = new Game(CITIES[0], 'endless', 8);
play(paced, WEEK_SECONDS * 2.5, true);
const pace = paceOf(paced);
assert.equal(pace.length, 3);
assert.equal(pace[2], paced.score);
assert.ok(pace[0] <= pace[1] && pace[1] <= pace[2]);
assert.equal(paceAt([10, 30], WEEK_SECONDS * 1.5), 20);
assert.equal(paceAt([10, 30], WEEK_SECONDS * 9), 30);
assert.ok(DAY_SECONDS * 7 === WEEK_SECONDS);

// Train kinds: a bullet runs through plain stations, a double-decker seats twice as many,
// and a maglev keeps its speed in the rain.
{
  const k = new Game(PUZZLES[0], 'puzzle', PUZZLE_SEED, false, true);
  const [a, b, c] = k.stations;
  const line = k.createLine(a, b)!;
  k.extendLine(line, 'tail', c);
  Object.assign(k.inv, { bullets: 1, doubles: 1, maglevs: 1 });
  const bullet = k.addTrain(line, 'bullet', a.pos)!;
  assert.ok(k.stopsAt(bullet, a) && k.stopsAt(bullet, c) && !k.stopsAt(bullet, b));
  b.interchange = true;
  assert.ok(k.stopsAt(bullet, b));
  const dd = k.addTrain(line, 'double', a.pos)!;
  assert.equal(k.trainCap(dd), 2 * k.trainCap(line.trains[0]));
  const mag = k.addTrain(line, 'maglev', a.pos)!;
  k.event = { kind: 'rain', phase: 'on', at: 0, until: 1e9, roll: 0, station: null, shape: null, slot: null };
  const speed = (t: typeof mag) => (k as unknown as { speedOf(t: typeof mag, a: number): number }).speedOf(t, 0);
  assert.equal(speed(mag), 1);
  assert.equal(speed(line.trains[0]), 0.75);
  const had = k.inv.bullets + k.inv.doubles + k.inv.maglevs;
  for (const t of [bullet, dd, mag]) k.removeTrain(t);
  assert.equal(k.inv.bullets + k.inv.doubles + k.inv.maglevs, had + 3);
}

// Blitz ends on the clock, not on a crowded station; Chaos keeps an event on the calendar.
{
  const bz = new Game(CITIES[0], 'blitz', 3);
  play(bz, BLITZ_SECONDS + 5, true);
  assert.ok(bz.over && (bz.overStation !== null || Math.abs(bz.t - BLITZ_SECONDS) < 0.1));
  const ch = new Game(CITIES[0], 'chaos', 3);
  let events = 0;
  for (let i = 0; i < WEEK_SECONDS * 2 * 60 && !ch.over; i++) {
    ch.step(1 / 60);
    for (const e of ch.drainEvents()) {
      if (e.type === 'week') ch.chooseUpgrade(e.options[0]);
      if (e.type === 'city' && e.event.phase === 'on') events++;
    }
  }
  assert.ok(events >= 3, `chaos had ${events} events in two weeks`);
  assert.equal(new Game(CITIES[0], 'brutal', 3).inv.relief, 0);
}

// Fog hides new stations until the network comes near; a tour leg ends after its weeks;
// landmarks turn up; Chongqing caps line length.
{
  const f = new Game(CITIES[0], 'fog', 11);
  play(f, WEEK_SECONDS * 1.5, false);
  const hidden = f.stations.filter((x) => x.hidden);
  assert.ok(hidden.length > 0 && hidden.every((x) => !x.queue.length), 'fog hides quiet stations');
  assert.equal(f.stationAt(hidden[0].pos, 5), null);
  const near = f.stations.filter((x) => !x.hidden).sort((a, b) => (a.pos.x - hidden[0].pos.x) ** 2 + (a.pos.y - hidden[0].pos.y) ** 2 - ((b.pos.x - hidden[0].pos.x) ** 2 + (b.pos.y - hidden[0].pos.y) ** 2));
  const a = near.find((x) => x.shape !== near[0].shape) ?? near[1];
  f.createLine(near[0], a);
  if (Math.hypot(near[0].pos.x - hidden[0].pos.x, near[0].pos.y - hidden[0].pos.y) < FOG_RADIUS) assert.ok(!hidden[0].hidden, 'building nearby reveals it');

  const tour = new Game(CITIES[1], 'tour', 4);
  let leg = false;
  for (let i = 0; i < WEEK_SECONDS * (TOUR_WEEKS + 1) * 60 && !tour.over; i++) {
    tour.step(1 / 60);
    tour.overStation = null;
    for (const s of tour.stations) s.crowd = 0;
    for (const e of tour.drainEvents()) {
      if (e.type === 'week') tour.chooseUpgrade(e.options[0]);
      if (e.type === 'leg') leg = true;
    }
  }
  assert.ok(leg && tour.week === TOUR_WEEKS, 'a tour leg ends after its weeks');

  const lm = new Game(CITIES[2], 'endless', 21);
  play(lm, WEEK_SECONDS * 8, true);
  assert.ok(lm.stations.some((x) => x.landmark), 'landmarks turn up');
  assert.equal(new Set(lm.stations.filter((x) => x.landmark).map((x) => x.landmark)).size, lm.stations.filter((x) => x.landmark).length);

  const cq = new Game(CITIES.find((c) => c.id === 'chongqing')!, 'sandbox', 2);
  for (let i = 0; i < 12; i++) cq.placeStation({ x: -500 + i * 90, y: -500 }, i % 2 ? 'circle' : 'square');
  const row = cq.stations.slice(3);
  const l = cq.createLine(row[0], row[1])!;
  for (const x of row.slice(2)) cq.extendLine(l, 'tail', x);
  assert.equal(l.stations.length, cq.stopLimit);
}

console.log('checks passed');
