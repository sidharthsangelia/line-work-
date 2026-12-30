import type { CityDef, P, River } from './cities';
import type { Shape } from './sim';
import type { RuleId } from './twists';

export interface PuzzleDef {
  id: string;
  stations: [x: number, y: number, shape: Shape][];
  /** Passengers to deliver before `limit` seconds. */
  goal: number;
  limit: number;
  /** Finish within these seconds for a gold or silver medal. */
  gold: number;
  silver: number;
  /** Passengers per station per second. */
  rate: number;
  cars: number;
  express: number;
}

const PALETTE = ['#2ee6ff', '#ff4fa3', '#ffb72e', '#b6ff3b', '#9d7bff', '#ff6b4a', '#3dffb4', '#f2f5ff'];
const SHAPES: Record<string, Shape> = { o: 'circle', t: 'triangle', s: 'square', p: 'pentagon', x: 'cross', d: 'diamond', g: 'gem', w: 'wedge', '*': 'star' };

interface Spec {
  name: string;
  hint: string;
  /** "shape x y" per station. */
  map: string;
  goal: number;
  /** Gold, silver and limit, in seconds. Medal times come from `npm run puzzles`. */
  times: [gold: number, silver: number, limit: number];
  lines: number;
  trains: number;
  crossings?: number;
  cars?: number;
  express?: number;
  rate?: number;
  rule?: RuleId;
  bridge?: boolean;
  rivers?: River[];
  seas?: P[][];
}

const SPECS: Spec[] = [
  {
    name: 'First loop',
    hint: 'One line, one train. Lines can join up with themselves.',
    map: 'o -160 -90, t 150 -110, s 170 110, o -140 120, t 0 170',
    goal: 25, times: [115, 140, 180], lines: 1, trains: 1,
  },
  {
    name: 'Two banks',
    hint: 'One tunnel. Everything has to share it.',
    map: 'o -260 -120, t -90 -150, o 110 -130, s 260 -100, o -200 130, s -30 160, t 170 150',
    goal: 35, times: [105, 125, 160], lines: 2, trains: 3, crossings: 1,
    rivers: [{ w: 46, pts: [[-1060, 20], [-300, -10], [0, 20], [300, 0], [1060, 30]] }],
  },
  {
    name: 'Hub and spoke',
    hint: 'One square, in the middle of everyone.',
    map: 's 0 0, o -240 -10, o 230 20, t 10 -190, t -20 190, o -190 -170, o 190 170, t 200 -160, t -200 160',
    goal: 45, times: [110, 135, 170], lines: 3, trains: 3,
  },
  {
    name: 'Three islands',
    hint: 'Three islands, two bridges.',
    map: 'o -340 -90, t -290 80, s -390 60, o -30 -110, s 40 60, t -50 110, o 330 -80, s 300 90, t 400 50',
    goal: 40, times: [90, 110, 145], lines: 3, trains: 3, crossings: 2, bridge: true,
    rivers: [{ w: 90, pts: [[-190, -700], [-170, 0], [-190, 700]] }, { w: 90, pts: [[180, -700], [170, 0], [190, 700]] }],
  },
  {
    name: 'Far square',
    hint: 'Everybody wants the square. It is a long way off.',
    map: 'o -330 -60, o -260 90, t -180 -130, o -120 40, t -60 160, o -30 -90, s 380 0',
    goal: 40, times: [120, 145, 185], lines: 2, trains: 2, express: 1,
  },
  {
    name: 'Long train',
    hint: 'One line and one engine, but plenty of carriages.',
    map: 'o -280 -60, t -140 -150, s 20 -90, o 170 -140, t 280 0, s 130 110, o -30 130, t -190 120',
    goal: 45, times: [120, 145, 185], lines: 1, trains: 1, cars: 4, rate: 0.07,
  },
  {
    name: 'Uphill',
    hint: 'Trains climb north slowly. Which way round is quicker?',
    map: 'o -180 220, s -60 -230, t 90 -120, o 200 -220, s 190 60, t -170 -60, o 20 210, o -30 40',
    goal: 45, times: [120, 145, 190], lines: 2, trains: 3, rule: 'hills',
  },
  {
    name: 'Ferry day',
    hint: 'Cross wherever you like, but the water is slow.',
    map: 'o -260 -130, t -80 -170, s 130 -150, o 280 -110, o -250 150, s -60 170, t 120 140, o 270 170',
    goal: 45, times: [120, 145, 190], lines: 3, trains: 3, rule: 'ferries',
    rivers: [{ w: 110, pts: [[-1060, 0], [-300, 10], [0, -10], [300, 10], [1060, 0]] }],
  },
  {
    name: 'Through the wall',
    hint: 'Two crossings. Neither side has everything.',
    map: 'o -300 -110, o -240 100, t -120 -160, t -100 60, o -160 200, s 120 -120, s 240 60, p 110 120, s 280 -170, o 150 220',
    goal: 45, times: [95, 120, 150], lines: 3, trains: 4, crossings: 2, rule: 'wall',
  },
  {
    name: 'One of each',
    hint: 'Nine stations, nine shapes. Nobody has a choice.',
    map: 'o -250 -130, t -80 -170, s 100 -140, p 260 -90, x 270 90, d 90 160, g -90 150, w -260 90, * 0 0',
    goal: 45, times: [115, 135, 175], lines: 3, trains: 4,
  },
  {
    name: 'Rush hour',
    hint: 'Six trains and very full platforms.',
    map: 'o -290 -100, t -130 -170, s 30 -110, o 190 -160, t 310 -30, s 200 130, o 40 170, t -120 120, o -280 110, s -40 20',
    goal: 90, times: [105, 130, 165], lines: 3, trains: 6, rate: 0.11,
  },
  {
    name: 'Whole city',
    hint: 'Two rivers, three crossings, thirteen stations.',
    map: 'o -390 -130, s -330 90, o -250 -210, t -140 -90, o -110 130, s 20 -190, * 40 20, t 60 190, o 170 -100, o 380 -170, s 350 40, t 400 170, o 290 220',
    goal: 80, times: [135, 165, 215], lines: 4, trains: 5, crossings: 3, rate: 0.07,
    rivers: [{ w: 44, pts: [[-240, -700], [-210, -300], [-230, 0], [-200, 300], [-240, 700]] }, { w: 44, pts: [[260, -700], [270, -250], [250, 30], [220, 300], [260, 700]] }],
  },
];

export const PUZZLES: CityDef[] = SPECS.map((s, i) => ({
  id: `puzzle-${i + 1}`,
  name: s.name,
  country: '',
  tagline: s.hint,
  difficulty: 1,
  start: [0, 0],
  lines: s.lines,
  maxLines: s.lines,
  locos: s.trains,
  tunnels: s.crossings ?? 0,
  crossing: s.bridge ? 'bridge' : 'tunnel',
  paxRate: 1,
  stationPace: 1,
  palette: PALETTE,
  rivers: s.rivers ?? [],
  seas: s.seas ?? [],
  rule: s.rule,
  puzzle: {
    id: `puzzle-${i + 1}`,
    stations: s.map.split(', ').map((m) => {
      const [k, x, y] = m.split(' ');
      return [Number(x), Number(y), SHAPES[k]];
    }),
    goal: s.goal,
    gold: s.times[0],
    silver: s.times[1],
    limit: s.times[2],
    rate: s.rate ?? 0.055,
    cars: s.cars ?? 0,
    express: s.express ?? 0,
  },
}));

/** Every attempt at a puzzle sees the same passengers. */
export const PUZZLE_SEED = 20261230;
export type Medal = 'gold' | 'silver' | 'bronze';
export const puzzleMedal = (p: PuzzleDef, seconds: number): Medal => (seconds <= p.gold ? 'gold' : seconds <= p.silver ? 'silver' : 'bronze');
