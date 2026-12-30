import type { PuzzleDef } from './puzzles';
import type { RuleId } from './twists';

// City definitions. Geography is a loose, stylised sketch of each real city's
// waterways in a shared world frame: x ∈ [-1000, 1000], y ∈ [-650, 650].

export type P = [number, number];

export interface River {
  pts: P[];
  w: number;
}

export interface CityDef {
  id: string;
  name: string;
  country: string;
  tagline: string;
  difficulty: 1 | 2 | 3;
  start: P; // centre of the opening view
  lines: number; // lines available at start
  maxLines: number;
  locos: number;
  tunnels: number;
  crossing: 'tunnel' | 'bridge';
  paxRate: number; // passenger spawn multiplier
  stationPace: number; // station spawn multiplier
  palette: string[];
  rivers: River[];
  seas: P[][];
  /** What makes this city play differently. */
  rule?: RuleId;
  /** Shown wherever the map is, when its data asks for credit. */
  credit?: string;
  /** For player-made maps: the map packed for a link. */
  code?: string;
  /** A fixed map with a goal, instead of a growing city. */
  puzzle?: PuzzleDef;
}

const NEON = ['#2ee6ff', '#ff4fa3', '#b6ff3b', '#ffb72e', '#9d7bff', '#ff6b4a', '#3dffb4', '#f2f5ff'];

export const CITIES: CityDef[] = [
  {
    id: 'london',
    rule: 'nights',
    name: 'London',
    country: 'United Kingdom',
    tagline: 'A winding river cuts the city in two.',
    difficulty: 1,
    start: [0, 0],
    lines: 3,
    maxLines: 7,
    locos: 3,
    tunnels: 3,
    crossing: 'tunnel',
    paxRate: 1,
    stationPace: 1,
    palette: NEON,
    rivers: [
      {
        w: 44,
        pts: [
          [-1060, -90], [-820, 10], [-640, -60], [-470, 70], [-300, 80], [-150, -10], [0, 40],
          [130, 10], [230, 90], [300, 200], [400, 110], [470, 170], [620, 80], [800, 140], [1060, 90],
        ],
      },
      { w: 20, pts: [[-470, 70], [-520, 260], [-600, 420], [-560, 700]] },
    ],
    seas: [],
  },
  {
    id: 'paris',
    rule: 'cafes',
    name: 'Paris',
    country: 'France',
    tagline: 'One long arc of river, loops to the west.',
    difficulty: 1,
    start: [60, 0],
    lines: 3,
    maxLines: 7,
    locos: 3,
    tunnels: 3,
    crossing: 'bridge',
    paxRate: 1,
    stationPace: 1.05,
    palette: ['#ff4fa3', '#2ee6ff', '#ffb72e', '#b6ff3b', '#9d7bff', '#3dffb4', '#ff6b4a', '#f2f5ff'],
    rivers: [
      {
        w: 36,
        pts: [
          [1060, 420], [760, 300], [480, 170], [250, 60], [40, -20], [-160, 10], [-340, 120],
          [-430, 300], [-560, 420], [-740, 380], [-820, 180], [-760, -40], [-860, -260], [-1060, -330],
        ],
      },
      { w: 18, pts: [[480, 170], [560, -60], [640, -300], [700, -700]] },
    ],
    seas: [],
  },
  {
    id: 'newyork',
    rule: 'express',
    name: 'New York',
    country: 'United States',
    tagline: 'Islands, rivers and a harbour. Tunnels are precious.',
    difficulty: 2,
    start: [-40, -40],
    lines: 3,
    maxLines: 7,
    locos: 3,
    tunnels: 3,
    crossing: 'tunnel',
    paxRate: 1.1,
    stationPace: 1.05,
    palette: ['#ffb72e', '#2ee6ff', '#ff4fa3', '#b6ff3b', '#ff6b4a', '#9d7bff', '#3dffb4', '#f2f5ff'],
    rivers: [
      { w: 78, pts: [[-380, -700], [-330, -300], [-280, 50], [-250, 300], [-260, 420]] },
      { w: 52, pts: [[1060, -420], [700, -330], [420, -240], [230, -120], [130, 60], [60, 250], [-10, 420]] },
      { w: 26, pts: [[230, -120], [180, -330], [20, -500], [-340, -560]] },
    ],
    seas: [
      [[-760, 380], [-420, 360], [-160, 380], [140, 420], [380, 520], [560, 700], [-1060, 700], [-1060, 520]],
    ],
  },
  {
    id: 'tokyo',
    rule: 'crush',
    name: 'Tokyo',
    country: 'Japan',
    tagline: 'A great bay to the south-east and busy rivers.',
    difficulty: 2,
    start: [-80, -40],
    lines: 3,
    maxLines: 7,
    locos: 3,
    tunnels: 3,
    crossing: 'tunnel',
    paxRate: 1.2,
    stationPace: 1.1,
    palette: ['#3dffb4', '#ff4fa3', '#2ee6ff', '#ffb72e', '#9d7bff', '#b6ff3b', '#ff6b4a', '#f2f5ff'],
    rivers: [
      { w: 28, pts: [[120, -700], [100, -380], [60, -100], [110, 120], [190, 300]] },
      { w: 36, pts: [[420, -700], [400, -320], [360, 0], [420, 230]] },
      { w: 30, pts: [[-1060, 300], [-720, 360], [-440, 450], [-200, 560], [-120, 700]] },
    ],
    seas: [
      [[40, 360], [220, 260], [430, 220], [620, 250], [820, 140], [1060, 170], [1060, 700], [-80, 700], [-40, 520]],
    ],
  },
  {
    id: 'mumbai',
    rule: 'monsoon',
    name: 'Mumbai',
    country: 'India',
    tagline: 'A narrow peninsula between sea and harbour. Crowds build fast.',
    difficulty: 3,
    start: [-60, -20],
    lines: 3,
    maxLines: 7,
    locos: 3,
    tunnels: 2,
    crossing: 'bridge',
    paxRate: 1.35,
    stationPace: 1.1,
    palette: ['#ffb72e', '#ff4fa3', '#2ee6ff', '#b6ff3b', '#ff6b4a', '#3dffb4', '#9d7bff', '#f2f5ff'],
    rivers: [
      { w: 56, pts: [[380, -250], [330, -480], [400, -700]] },
      { w: 24, pts: [[-400, -140], [-240, -90], [-90, -130]] },
    ],
    seas: [
      [[-1060, -700], [-420, -700], [-360, -380], [-440, -60], [-380, 240], [-250, 470], [-200, 700], [-1060, 700]],
      [[250, -200], [390, -260], [540, -130], [600, 180], [480, 700], [60, 700], [130, 420], [170, 120]],
    ],
  },
  {
    id: 'cairo',
    rule: 'heat',
    name: 'Cairo',
    country: 'Egypt',
    tagline: 'A wide river runs north through the middle, around its islands.',
    difficulty: 1,
    start: [0, 0],
    lines: 3,
    maxLines: 7,
    locos: 3,
    tunnels: 3,
    crossing: 'bridge',
    paxRate: 1,
    stationPace: 1,
    palette: ['#ffb72e', '#2ee6ff', '#ff6b4a', '#b6ff3b', '#ff4fa3', '#9d7bff', '#3dffb4', '#f2f5ff'],
    rivers: [
      { w: 58, pts: [[60, -700], [30, -380], [-30, -100], [-10, 180], [40, 420], [-20, 700]] },
      { w: 22, pts: [[30, -380], [110, -230], [70, -60], [-20, 60]] },
    ],
    seas: [],
  },
  {
    id: 'istanbul',
    rule: 'ferries',
    name: 'Istanbul',
    country: 'Türkiye',
    tagline: 'Two continents, a strait and a sea to the south.',
    difficulty: 3,
    start: [60, 40],
    lines: 3,
    maxLines: 7,
    locos: 3,
    tunnels: 2,
    crossing: 'bridge',
    paxRate: 1.15,
    stationPace: 1.05,
    palette: ['#ff6b4a', '#2ee6ff', '#ffb72e', '#9d7bff', '#b6ff3b', '#ff4fa3', '#3dffb4', '#f2f5ff'],
    rivers: [
      { w: 62, pts: [[720, -700], [520, -380], [360, -120], [230, 120], [160, 340]] },
      { w: 34, pts: [[190, 230], [20, 140], [-180, 50], [-380, -40]] },
    ],
    seas: [
      [[-1060, 380], [-420, 330], [-60, 360], [260, 330], [560, 310], [1060, 420], [1060, 700], [-1060, 700]],
    ],
  },
  {
    id: 'hongkong',
    rule: 'vertical',
    name: 'Hong Kong',
    country: 'China',
    tagline: 'A wide harbour splits the city between island and peninsula.',
    difficulty: 3,
    start: [0, -40],
    lines: 3,
    maxLines: 7,
    locos: 3,
    tunnels: 3,
    crossing: 'tunnel',
    paxRate: 1.2,
    stationPace: 1.1,
    palette: ['#ff4fa3', '#2ee6ff', '#b6ff3b', '#ffb72e', '#ff6b4a', '#9d7bff', '#3dffb4', '#f2f5ff'],
    rivers: [{ w: 90, pts: [[-1060, -40], [-560, 10], [-160, -10], [200, -40], [560, 20], [1060, -60]] }],
    seas: [
      [[-1060, 300], [-460, 250], [-120, 320], [300, 260], [700, 340], [1060, 260], [1060, 700], [-1060, 700]],
    ],
  },
  {
    id: 'sanfrancisco',
    rule: 'hills',
    name: 'San Francisco',
    country: 'United States',
    tagline: 'Ocean to the west, bay to the north and east. The city has to reach across.',
    difficulty: 2,
    start: [-60, 0],
    lines: 3,
    maxLines: 7,
    locos: 3,
    tunnels: 3,
    crossing: 'bridge',
    paxRate: 1.05,
    stationPace: 1,
    palette: ['#2ee6ff', '#ffb72e', '#ff4fa3', '#3dffb4', '#9d7bff', '#ff6b4a', '#b6ff3b', '#f2f5ff'],
    rivers: [],
    seas: [
      [[-1060, -700], [-480, -700], [-440, -300], [-500, 100], [-450, 700], [-1060, 700]],
      [[-480, -700], [1060, -700], [1060, -380], [400, -330], [120, -370], [-200, -330], [-440, -360]],
      [[470, -360], [1060, -380], [1060, 700], [680, 700], [560, 320], [400, 60]],
    ],
  },
  {
    id: 'berlin',
    rule: 'wall',
    name: 'Berlin',
    country: 'Germany',
    tagline: 'A small river and lakes to the west. A gentle start.',
    difficulty: 1,
    start: [40, 0],
    lines: 3,
    maxLines: 7,
    locos: 3,
    tunnels: 2,
    crossing: 'bridge',
    paxRate: 0.95,
    stationPace: 1,
    palette: ['#b6ff3b', '#ff4fa3', '#2ee6ff', '#ffb72e', '#9d7bff', '#ff6b4a', '#3dffb4', '#f2f5ff'],
    rivers: [
      { w: 22, pts: [[1060, 200], [700, 130], [360, 60], [100, -20], [-120, -60], [-360, -20], [-560, 40]] },
      { w: 40, pts: [[-560, -700], [-600, -300], [-560, 40], [-640, 360], [-600, 700]] },
    ],
    seas: [[[-900, 420], [-700, 380], [-640, 520], [-760, 640], [-920, 600]]],
  },
];
