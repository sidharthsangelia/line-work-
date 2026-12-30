const KEY = 'lw.best.v1';

type Best = Record<string, number>;

function read(): Best {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}') as Best;
  } catch {
    return {};
  }
}

export function getBest(city: string, mode: string): number {
  return read()[`${city}:${mode}`] ?? 0;
}

export function saveBest(city: string, mode: string, score: number): boolean {
  const all = read();
  const k = `${city}:${mode}`;
  if (score <= (all[k] ?? 0)) return false;
  all[k] = score;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* ignore */
  }
  return true;
}

export function getFlag(name: string): boolean {
  try {
    return localStorage.getItem(`lw.${name}`) === '1';
  } catch {
    return false;
  }
}

export function setFlag(name: string) {
  try {
    localStorage.setItem(`lw.${name}`, '1');
  } catch {
    /* ignore */
  }
}

// ---- Lifetime stats ----------------------------------------------------------

export interface CityLife {
  runs: number;
  passengers: number;
  weeks: number;
}

export interface Lifetime {
  runs: number;
  passengers: number;
  seconds: number;
  longestWeeks: number;
  stations: number;
  cities: Record<string, CityLife>;
  upgrades: Record<string, number>;
}

export interface RunRecord {
  city: string;
  mode: string;
  score: number;
  weeks: number;
  seconds: number;
  history: { week: number; delivered: number; pressure: number; peak: number; nearMisses: number; stations: number; upgrade?: string }[];
  samples: { t: number; p: number }[];
  nearMissTimes: number[];
  at: number;
}

const LIFE = 'lw.life.v1';
const LAST = 'lw.lastrun.v1';

export function getLifetime(): Lifetime {
  const empty: Lifetime = { runs: 0, passengers: 0, seconds: 0, longestWeeks: 0, stations: 0, cities: {}, upgrades: {} };
  try {
    return { ...empty, ...(JSON.parse(localStorage.getItem(LIFE) || '{}') as Partial<Lifetime>) };
  } catch {
    return empty;
  }
}

export function recordRun(r: RunRecord, stations: number) {
  const life = getLifetime();
  life.runs++;
  life.passengers += r.score;
  life.seconds += r.seconds;
  life.stations += stations;
  life.longestWeeks = Math.max(life.longestWeeks, r.weeks);
  const c = (life.cities[r.city] ??= { runs: 0, passengers: 0, weeks: 0 });
  c.runs++;
  c.passengers += r.score;
  c.weeks += r.weeks;
  for (const h of r.history) if (h.upgrade) life.upgrades[h.upgrade] = (life.upgrades[h.upgrade] ?? 0) + 1;
  try {
    localStorage.setItem(LIFE, JSON.stringify(life));
    localStorage.setItem(LAST, JSON.stringify(r));
  } catch {
    /* ignore */
  }
}

export function getLastRun(): RunRecord | null {
  try {
    return JSON.parse(localStorage.getItem(LAST) || 'null') as RunRecord | null;
  } catch {
    return null;
  }
}
