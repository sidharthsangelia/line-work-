// Map and interface colours. Cities define their lines in the night palette; other themes translate them.

const NIGHT = {
  bg: '#061227',
  grid: '#4f8fff',
  waterFill: '#0c2a52',
  waterEdge: '#3f86e0',
  waterFlow: '#14396b',
  stationFill: '#061227',
  stationStroke: '#e9f1ff',
  pax: '#a8c6ff',
  warn: '#ffb72e',
  danger: '#ff4f5e',
  vip: '#ffd54a',
  group: '#c4a6ff',
  vignette: '#00040e',
  window: '#ffd98a',
};
export type Colours = typeof NIGHT;
export type ThemeId = 'night' | 'day' | 'paper' | 'clear';

const LINES = ['#2ee6ff', '#ff4fa3', '#b6ff3b', '#ffb72e', '#9d7bff', '#ff6b4a', '#3dffb4', '#f2f5ff'];

interface Theme {
  name: string;
  desc: string;
  map: Colours;
  /** Replacements for LINES, in the same order. */
  lines: string[];
}

export const THEMES: Record<ThemeId, Theme> = {
  night: { name: 'Blueprint', desc: 'Neon lines on midnight blue.', map: NIGHT, lines: LINES },
  day: {
    name: 'Daylight',
    desc: 'A bright printed map.',
    map: {
      bg: '#f4f7fb',
      grid: '#5d7fae',
      waterFill: '#cfe3f7',
      waterEdge: '#86b2de',
      waterFlow: '#b3d1ee',
      stationFill: '#ffffff',
      stationStroke: '#14233b',
      pax: '#465c7d',
      warn: '#b25a00',
      danger: '#cf1f36',
      vip: '#9a6a00',
      group: '#6b3fc4',
      vignette: '#8ba3c4',
      window: '#e08a00',
    },
    lines: ['#0086a8', '#cf1f7a', '#4e8a00', '#c47a00', '#6a45d6', '#d1451f', '#00875c', '#4a5568'],
  },
  paper: {
    name: 'Old paper',
    desc: 'Ink and sepia, like a map from a drawer.',
    map: {
      bg: '#efe5cf',
      grid: '#8a6f45',
      waterFill: '#c9d6cd',
      waterEdge: '#7f9a92',
      waterFlow: '#b2c4ba',
      stationFill: '#fbf5e6',
      stationStroke: '#33261a',
      pax: '#665039',
      warn: '#a34f00',
      danger: '#a8231d',
      vip: '#8a5a00',
      group: '#6a3d7d',
      vignette: '#a08457',
      window: '#c26a00',
    },
    lines: ['#1f6f8b', '#a63a62', '#5f7a1f', '#b8791a', '#5d4a94', '#b0482a', '#2f7d62', '#5b5048'],
  },
  clear: {
    name: 'Colour-blind friendly',
    desc: 'Line colours that stay distinct with most kinds of colour blindness.',
    map: NIGHT,
    lines: ['#56b4e9', '#cc79a7', '#f0e442', '#e69f00', '#0f7fd0', '#d55e00', '#00b386', '#ffffff'],
  },
};

/** The colours in use. Mutated in place so drawing code can hold on to it. */
export const C: Colours = { ...NIGHT };
let lines = LINES;

/** A line colour as the current theme shows it. */
export const tint = (color: string) => lines[LINES.indexOf(color)] ?? color;

export function applyTheme(id: ThemeId) {
  const t = THEMES[id];
  Object.assign(C, t.map);
  lines = t.lines;
  document.documentElement.dataset.theme = id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', C.bg);
}
