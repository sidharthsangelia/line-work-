import { CITIES } from './game/cities';
import { MUTATOR_IDS } from './game/twists';

const DAY = 86_400_000;
const FIRST = Date.UTC(2026, 11, 30); // Daily Line 1

export interface DailyState {
  /** Last day finished. */
  day: number;
  score: number;
  streak: number;
}

/** Everyone changes over together, at midnight UTC. */
export const dayNumber = (now = Date.now()) => Math.max(1, Math.floor((now - FIRST) / DAY) + 1);

export function dailyFor(day: number) {
  // A step of 3 visits all ten cities before repeating, without following the menu order.
  return { city: CITIES[(day * 3) % CITIES.length], seed: Math.imul(day, 0x9e3779b1) >>> 0 };
}

/** Weekly Twists change every seventh daily. */
export const weekNumber = (day: number) => Math.floor((day - 1) / 7) + 1;

export function twistFor(week: number) {
  return {
    city: CITIES[(week * 7) % CITIES.length],
    seed: Math.imul(week, 0x85ebca6b) >>> 0,
    mutator: MUTATOR_IDS[(week - 1) % MUTATOR_IDS.length],
  };
}

/** The first result for a day counts; late results for older days are ignored. */
export function finishDay(s: DailyState, day: number, score: number): DailyState {
  if (day <= s.day) return s;
  return { day, score, streak: day === s.day + 1 ? s.streak + 1 : 1 };
}

/** A streak survives until a whole day is missed. */
export const liveStreak = (s: DailyState, today: number) => (s.day >= today - 1 ? s.streak : 0);
