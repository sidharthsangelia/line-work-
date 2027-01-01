import { CITIES, type CityDef } from './game/cities';
import { decodeMap, playable, toCity } from './game/custom';
import type { WeekStat } from './game/director';
import { type Game, type Mode, RULES, SCORED, WEEK_SECONDS } from './game/sim';
import { MUTATOR_IDS, type Mutator } from './game/twists';

export interface Challenge {
  city: CityDef;
  mode: Mode;
  seed: number;
  beat?: number;
  pace?: number[];
  mutator: Mutator | null;
  /** Made under different rules, so scores may not compare. */
  stale: boolean;
}

const int = (s: string | null, max: number) => (s && /^\d{1,10}$/.test(s) && Number(s) <= max ? Number(s) : null);

/** null: not a challenge link. 'bad': one that can't be read. */
export function parseChallenge(query: string): Challenge | 'bad' | null {
  const q = new URLSearchParams(query);
  if (!q.has('c') && !q.has('s') && !q.has('map')) return null;
  const map = q.has('map') ? decodeMap(q.get('map')!) : null;
  const custom = map && toCity(map);
  const city = custom ? (playable(custom) ? custom : undefined) : CITIES.find((c) => c.id === q.get('c'));
  const mutator = q.has('x') ? MUTATOR_IDS.find((m) => m === q.get('x')) : null;
  // Only decoration for the score, so a bad pace is dropped rather than refused.
  const steps = q.get('p')?.split('.').map((n) => int(n, 1e6)) ?? [];
  const pace = steps.length && steps.length <= 80 && steps.every((n) => n !== null) ? (steps as number[]) : undefined;
  const mode = q.get('m');
  const seed = int(q.get('s'), 0xffffffff);
  const version = int(q.get('v'), 1e6);
  const beat = q.has('beat') ? int(q.get('beat'), 1e6) : undefined;
  // Endless has no final score, so it can't be a challenge.
  if (!city || !SCORED.includes(mode as Mode) || seed === null || version === null || beat === null || mutator === undefined) return 'bad';
  return { city, mode: mode as Mode, seed, beat, pace, mutator, stale: version !== RULES };
}

/** Score at the end of each week, finishing with the final score. */
export function paceOf(g: Game): number[] {
  const { samples } = g.director;
  return Array.from({ length: g.week + 1 }, (_, w) => (w === g.week ? g.score : samples.filter((s) => s.t <= (w + 1) * WEEK_SECONDS).pop()?.score ?? 0));
}

/** What a rival with this pace had at time t. */
export function paceAt(pace: number[], t: number) {
  const w = t / WEEK_SECONDS;
  const i = Math.floor(w);
  if (i >= pace.length) return pace[pace.length - 1];
  const from = i ? pace[i - 1] : 0;
  return Math.round(from + (pace[i] - from) * (w - i));
}

/** Link to a map, with nothing to beat yet. */
export function mapQuery(city: CityDef, mode: Mode, seed: number, mutator: Mutator | null = null) {
  return `?${city.code ? `map=${city.code}` : `c=${city.id}`}&m=${mode}&s=${seed}&v=${RULES}${mutator ? `&x=${mutator}` : ''}`;
}

export function challengeQuery(g: Game) {
  return `${mapQuery(g.city, g.mode, g.seed, g.mutator)}&beat=${g.score}&p=${paceOf(g).join('.')}`;
}

export function resultText(g: Game, history: WeekStat[], origin: string) {
  const title = g.tag.daily ? `Linework Daily ${g.tag.daily}${g.tag.practice ? ' (practice)' : ''}` : g.tag.weekly ? `Linework Weekly Twist ${g.tag.weekly}` : 'Linework';
  const weeks = history.map((h) => (h.peak > 0.55 ? '🟥' : h.peak > 0.3 ? '🟨' : '🟩')).join('');
  return `${title} · ${g.city.name}${g.mode !== 'normal' ? ` · ${g.mode[0].toUpperCase()}${g.mode.slice(1)}` : ''}
${g.score.toLocaleString()} passengers in ${g.week + 1} ${g.week ? 'weeks' : 'week'}
${weeks}
${origin}/${g.fair ? challengeQuery(g) : ''}`;
}
