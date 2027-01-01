import './style.css';
import { inject } from '@vercel/analytics';
import { audio } from './audio';
import { dailyFor, dayNumber, finishDay, liveStreak, twistFor, weekNumber } from './daily';
import { CITIES, type CityDef } from './game/cities';
import { Input, type Resource } from './game/input';
import { PUZZLE_SEED, PUZZLES, puzzleMedal } from './game/puzzles';
import { Renderer } from './game/render';
import { shapeSVG } from './game/shapes';
import { Game, LANDMARKS, type Mode, type NetLine, type RunTag, SCORED, type Shape, TOUR_LEGS, TOUR_WEEKS, type Upgrade, WEEK_SECONDS } from './game/sim';
import { C, applyTheme, tint } from './game/themes';
import { CITY_RULES, type CityEvent, EVENTS, MUTATORS, type Mutator } from './game/twists';
import { MEDALS, award, cityMedal } from './progress';
import { type Slot, loadRun, saveRun } from './save';
import { type Challenge, mapQuery, paceAt, paceOf, parseChallenge, resultText } from './share';
import { bindTimeline, timelineHTML } from './ui/charts';
import { openEditor } from './ui/editor';
import { shareFile, shareText } from './ui/files';
import { ICONS } from './ui/icons';
import { achievementsHTML, clock, medalDot, medalsHTML, showPuzzles, showSettings } from './ui/menus';
import { $, clearToast, closeModal, modal, openModal, toast } from './ui/modal';
import { posterPNG } from './ui/poster';
import { openTimelapse } from './ui/timelapse';
import { hideTutorial, startTutorial, tutorialHint } from './ui/tutorial';
import {
  type RunRecord,
  type Settings,
  getBest,
  getDaily,
  getLastRun,
  getLifetime,
  getPace,
  getSettings,
  getSolved,
  getWeekly,
  recordRun,
  saveBest,
  saveDaily,
  savePace,
  saveSolved,
  saveWeekly,
} from './storage';

inject({
  mode: import.meta.env.DEV ? 'development' : 'production',
  // Links carry scores and maps, which the privacy page promises not to send.
  beforeSend: (e) => ({ ...e, url: e.url.split('?')[0] }),
});

const REPO = 'https://github.com/sidharthsangelia/line-work-';

const STEP = 1 / 60;
const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const MODES: { id: Mode; name: string; desc: string }[] = [
  { id: 'normal', name: 'Normal', desc: 'One overcrowded station ends the run.' },
  { id: 'endless', name: 'Endless', desc: 'No game over. Build at your own pace.' },
  { id: 'extreme', name: 'Extreme', desc: 'Track is permanent: once laid, it can’t be moved or removed.' },
  { id: 'blitz', name: 'Blitz', desc: 'Six minutes on the clock and a city in a hurry. Deliver as many as you can.' },
  { id: 'brutal', name: 'Brutal', desc: 'Stations overflow twice as fast, no relief bus, and the city never goes easy on you.' },
  { id: 'fog', name: 'Fog', desc: 'You only see stations near your network. Build outwards to find the rest.' },
  { id: 'tour', name: 'World Tour', desc: `Survive ${TOUR_WEEKS} weeks in each of ${TOUR_LEGS} cities. Pick a perk between them; your score carries on.` },
  { id: 'chaos', name: 'Chaos', desc: 'A city event every couple of days: matches, storms, closures and power cuts.' },
  { id: 'sandbox', name: 'Sandbox', desc: 'Everything unlocked, no pressure. Double-click the map to add stations.' },
];
const RECORDED = MODES.filter((m) => m.id !== 'sandbox');
const UPGRADES: Record<Upgrade, { name: string; desc: string; icon: string }> = {
  line: { name: 'New Line', desc: 'Another line colour to build with.', icon: ICONS.line },
  carriage: { name: 'Carriage', desc: 'Attach to a train for +6 capacity.', icon: ICONS.car },
  interchange: { name: 'Interchange', desc: 'Bigger station capacity and much faster transfers.', icon: ICONS.interchange },
  tunnel: { name: '+2 Crossings', desc: 'Two more ways across the water.', icon: ICONS.tunnel },
  express: { name: 'Express Train', desc: 'A locomotive that runs about 60% faster.', icon: ICONS.express },
  bullet: { name: 'Bullet Train', desc: 'Twice as fast, but only stops at interchanges and the ends of its line.', icon: ICONS.bullet },
  double: { name: 'Double-decker', desc: 'Twice the seats, but slower and slow to board.', icon: ICONS.double },
  maglev: { name: 'Maglev', desc: 'A little faster, and rain, hills and water never slow it.', icon: ICONS.maglev },
  bus: { name: 'Minibus', desc: 'Drop on a station to link it to its nearest neighbour, no track needed.', icon: ICONS.bus },
  depot: { name: 'Better Engines', desc: 'Every train runs 12% faster.', icon: ICONS.depot },
  platform: { name: 'Longer Platforms', desc: 'Every station holds 2 more people.', icon: ICONS.platform },
  quick: { name: 'Quick Stops', desc: 'Trains don’t linger where nobody gets on or off.', icon: ICONS.quick },
};

// ---- DOM -------------------------------------------------------------------

const canvas = document.getElementById('game') as HTMLCanvasElement;
const app = document.getElementById('app')!;
app.innerHTML = `
  <div id="hud" class="hidden">
    <div class="hud-top">
      <div class="hud-city">
        <div class="hud-city-name" id="hud-city"></div>
        <div class="hud-city-mode" id="hud-mode"></div>
        <div class="hud-news" id="hud-news"></div>
      </div>
      <div class="hud-right">
        <div class="hud-score" title="Passengers delivered">${ICONS.passenger}<span id="hud-score">0</span><span class="hud-ghost" id="hud-ghost"></span></div>
        <div class="hud-clock" title="Week progress">
          <svg viewBox="0 0 40 40" width="40" height="40"><circle cx="20" cy="20" r="16" class="clock-bg"/><circle cx="20" cy="20" r="16" class="clock-fg" id="clock-arc"/></svg>
          <div class="clock-text"><div id="hud-day">MON</div><div id="hud-week" class="dim">WEEK 1</div></div>
        </div>
        <div class="hud-controls">
          <button class="ctl" data-speed="0" title="Pause (Space)">${ICONS.pause}</button>
          <button class="ctl" data-speed="1" title="Play (1)">${ICONS.play}</button>
          <button class="ctl" data-speed="2" title="Fast forward (2)">${ICONS.fast}</button>
          <span class="sep"></span>
          <button class="ctl" id="btn-music" title="Music (N)">${ICONS.music}</button>
          <button class="ctl" id="btn-mute" title="All sound (M)">${ICONS.sound}</button>
          <button class="ctl" id="btn-menu" title="Menu (Esc)">${ICONS.menu}</button>
        </div>
      </div>
    </div>
    <div class="hud-bottom">
      <div class="dock" id="dock-lines"></div>
      <div class="dock" id="dock-inv"></div>
    </div>
    <div id="tips" class="tips hidden"></div>
  </div>

  <div id="menu" class="screen">
    <div class="menu-panel" id="menu-panel">
      <header class="masthead">
        <h1 class="wordmark">Linework</h1>
        <nav class="mode-tabs" id="modes" aria-label="Mode"></nav>
        <p class="mode-desc" id="mode-desc"></p>
      </header>
      <div id="menu-runs"></div>
      <ol class="route" id="cities" aria-label="City"></ol>
      <footer class="menu-foot">
        <button class="go" id="btn-play"><span>Begin service</span><span class="go-arrow">→</span></button>
        <button class="textlink" id="btn-puzzles">Puzzles</button>
        <button class="textlink" id="btn-challenge" title="Play a map you can send to a friend">Challenge</button>
      </footer>
      <nav class="more-links" aria-label="More">
        <button class="textlink" id="btn-editor">Map maker</button>
        <button class="textlink" id="btn-records">Records</button>
        <button class="textlink" id="btn-settings">Settings</button>
      </nav>
      <p class="free-note">Free to play. No sign-up, no ads, no download.</p>
      <nav class="legal-links" aria-label="Legal">
        <a class="textlink" href="/privacy.html">Privacy</a>
        <a class="textlink" href="/terms.html">Terms</a>
        <a class="textlink" href="/copyright.html">Copyright</a>
        <a class="textlink" href="${REPO}" target="_blank" rel="noopener">GitHub</a>
      </nav>
    </div>
    <div class="menu-preview">
      <div class="preview-meta" id="preview-meta"></div>
    </div>
  </div>

  <div id="modal" class="modal hidden"><div class="modal-card" id="modal-card" role="dialog" aria-modal="true" tabindex="-1"></div></div>
  <div id="hover" class="hover-card hidden"></div>
  <div id="say" class="sr-only" aria-live="polite"></div>
  <div id="toast" role="status"></div>
`;

const hud = $('hud');
const menu = $('menu');
const modalCard = $('modal-card');

// ---- State -----------------------------------------------------------------

const renderer = new Renderer(canvas);
let game: Game | null = null;
let preview: Game | null = null;
let state: 'menu' | 'play' = 'menu';
let speed = 1; // 0 paused, 1 normal, 2 fast
let overShownAt = 0;
/** Unfinished runs. `game` is one of these while it is being played. */
const saved: Record<Slot, Game | null> = { run: null, daily: null };
let savedAt = 0;
let editing = false;
/** Earlier networks, newest last, for undo. */
let past: NetLine[][] = [];
let current: NetLine[] = [];
let selectedCity: CityDef = CITIES[0];
let selectedMode: Mode = 'normal';
try {
  selectedCity = CITIES.find((c) => c.id === localStorage.getItem('lw.city')) ?? CITIES[0];
  selectedMode = MODES.find((m) => m.id === localStorage.getItem('lw.mode'))?.id ?? 'normal';
} catch {
  /* ignore */
}

const input = new Input(canvas, renderer, {
  game: () => (state === 'play' ? game : null),
  canInteract: () => state === 'play' && !!game && !game.over && !game.pendingUpgrade && !modal.open,
  fit: () => renderer.fit(cameraBounds(game!)),
  warn: (m) => toast(m, true),
  changed: () => syncDock(true),
  click: () => audio.click(),
  say: (msg) => ($('say').textContent = msg),
});

function applySettings(s: Settings) {
  applyTheme(s.theme);
  renderer.skin = s.skin;
  renderer.effects = s.effects;
  renderer.repaint();
  if (state === 'play') syncDock(true);
  else if (preview) buildMenu();
}
applySettings(getSettings());

// ---- Menu ------------------------------------------------------------------

const STOP_SHAPES: Shape[] = ['circle', 'triangle', 'square', 'pentagon', 'diamond', 'circle', 'triangle', 'square', 'gem', 'star'];

function buildMenu() {
  buildRuns();
  $('menu-panel').style.setProperty('--route', tint(selectedCity.palette[0]));
  const modes = $('modes');
  modes.innerHTML = MODES.map((m) => `<button class="tab ${m.id === selectedMode ? 'on' : ''}" data-mode="${m.id}">${m.name.toLowerCase()}</button>`).join('');
  $('mode-desc').textContent = MODES.find((m) => m.id === selectedMode)!.desc;
  modes.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) =>
    b.addEventListener('click', () => {
      selectedMode = b.dataset.mode as Mode;
      persistSel();
      buildMenu();
    }),
  );

  const cities = $('cities');
  cities.innerHTML = CITIES.map((c, i) => {
    const best = getBest(c.id, selectedMode);
    const on = c.id === selectedCity.id;
    const glyph = shapeSVG(STOP_SHAPES[i % STOP_SHAPES.length], 22, on ? 'var(--route)' : C.stationStroke, on ? 'var(--route)' : C.bg, 2.6);
    return `<li><button class="stop ${on ? 'on' : ''}" data-city="${c.id}">
      <span class="node">${glyph}</span>
      <span class="stop-name">${c.name}</span>
      <span class="stop-zone" title="Difficulty">zone ${c.difficulty}</span>
      <span class="stop-best" title="Best (${selectedMode})">${medalDot(MEDALS[cityMedal(c)])}${best ? best.toLocaleString() : '·'}</span>
    </button></li>`;
  }).join('');
  cities.querySelectorAll<HTMLButtonElement>('[data-city]').forEach((b) => {
    b.addEventListener('click', () => {
      selectedCity = CITIES.find((c) => c.id === b.dataset.city)!;
      persistSel();
      buildMenu();
      setPreview();
    });
    b.addEventListener('dblclick', () => startGame());
  });
  const c = selectedCity;
  const crossing = c.crossing === 'bridge' ? 'bridges' : 'tunnels';
  $('preview-meta').innerHTML = `
    <div class="pm-name">${c.name}</div>
    <div class="pm-country dim">${c.country}</div>
    <div class="pm-tag">${c.tagline}</div>
    ${c.rule ? `<div class="pm-rule"><b>${CITY_RULES[c.rule].name}.</b> ${CITY_RULES[c.rule].desc}</div>` : ''}
    <div class="pm-stats">
      <span>zone ${c.difficulty}</span>
      <span>${ICONS.line} ${c.lines} lines</span>
      <span>${ICONS.loco} ${c.locos} trains</span>
      ${c.rule === 'ferries' ? '' : `<span>${c.crossing === 'bridge' ? ICONS.bridge : ICONS.tunnel} ${c.tunnels} ${crossing}</span>`}
    </div>`;
}

/** The Daily Line, plus any run waiting to be picked up again. */
function buildRuns() {
  const today = dayNumber();
  const { city } = dailyFor(today);
  const state = getDaily();
  const streak = liveStreak(state, today);
  const done = state.day === today;
  const status = done ? `${state.score.toLocaleString()} today · replay for practice` : saved.daily ? `In progress · ${saved.daily.score.toLocaleString()} so far` : 'One scored attempt, same map for everyone';
  const run = saved.run;
  const week = weekNumber(today);
  const twist = twistFor(week);
  const weekly = getWeekly(week);
  $('menu-runs').innerHTML = `
    <button class="runcard" id="btn-daily">
      <span class="runcard-title">Daily ${today}: ${city.name}</span>
      <span class="runcard-side">${streak ? `${streak} day streak` : ''}</span>
      <span class="runcard-sub">${status}</span>
    </button>
    <button class="runcard" id="btn-weekly" title="${MUTATORS[twist.mutator].desc}">
      <span class="runcard-title">Weekly twist: ${twist.city.name}</span>
      <span class="runcard-side">${weekly ? `best ${weekly.toLocaleString()}` : ''}</span>
      <span class="runcard-sub">${MUTATORS[twist.mutator].name}. Play as often as you like.</span>
    </button>
    ${
      run
        ? `<button class="runcard" id="btn-resume">
      <span class="runcard-title">Resume ${run.city.name}</span>
      <span class="runcard-side">week ${run.week + 1}</span>
      <span class="runcard-sub">${runLabel(run)} · ${run.score.toLocaleString()} passengers. Starting another run ends this one.</span>
    </button>`
        : ''
    }`;
  $('btn-daily').addEventListener('click', startDaily);
  $('btn-weekly').addEventListener('click', () => startGame(twist.city, 'normal', { seed: twist.seed, mutator: twist.mutator, tag: { weekly: week } }));
  if (run) $('btn-resume').addEventListener('click', () => enterGame(run, true));
}

function persistSel() {
  try {
    localStorage.setItem('lw.city', selectedCity.id);
    localStorage.setItem('lw.mode', selectedMode);
  } catch {
    /* ignore */
  }
}

function setPreview() {
  // A small self-running demo network for the menu backdrop.
  const g = new Game(selectedCity, 'endless', 7);
  for (let i = 0; i < 9; i++) g.spawnStation();
  const st = [...g.stations];
  const used = new Set<number>();
  for (let k = 0; k < 3; k++) {
    const pick = st.filter((s) => !used.has(s.id));
    if (pick.length < 2) break;
    let cur = pick[k % pick.length];
    let line = null as ReturnType<Game['createLine']>;
    for (let j = 0; j < 4; j++) {
      const next = st
        .filter((s) => s !== cur && s.shape !== cur.shape && !(line?.stations.includes(s)))
        .sort((a, b) => Math.hypot(a.pos.x - cur.pos.x, a.pos.y - cur.pos.y) - Math.hypot(b.pos.x - cur.pos.x, b.pos.y - cur.pos.y))[0];
      if (!next) break;
      if (!line) line = g.createLine(cur, next);
      else if (!g.extendLine(line, 'tail', next)) break;
      used.add(cur.id);
      cur = next;
    }
  }
  g.drainEvents();
  preview = g;
  layout();
  renderer.cam = { ...renderer.fit(cameraBounds(g), 1.25) };
}

$('btn-play').addEventListener('click', () => startGame());
$('btn-challenge').addEventListener('click', () => {
  // Endless has no final score to beat.
  startGame(selectedCity, SCORED.includes(selectedMode) ? selectedMode : 'normal', { seed: newSeed(), tag: {} });
});
$('btn-puzzles').addEventListener('click', () => showPuzzles(startPuzzle));
$('btn-settings').addEventListener('click', () => showSettings(applySettings));
$('btn-editor').addEventListener('click', () => {
  editing = true;
  openEditor({
    play: (city) => startGame(city, 'normal', { seed: newSeed(), tag: {} }),
    share: (city) => void shareText(`Play my Linework map, ${city.name}: ${location.origin}/${mapQuery(city, 'normal', newSeed())}`),
    closed: () => (editing = false),
  });
});
$('btn-records').addEventListener('click', () => {
  audio.unlock();
  showRecords();
});

/** Tell the camera which part of the screen the panels leave free. */
function layout() {
  if (state === 'play') {
    renderer.insetLeft = 0;
    renderer.padTop = hud.querySelector('.hud-top')!.getBoundingClientRect().bottom + 14;
    const dockTop = hud.querySelector('.hud-bottom')!.getBoundingClientRect().top;
    renderer.padBottom = renderer.H - dockTop + 16;
    document.body.style.setProperty('--dock-top', `${renderer.padBottom}px`);
    // On phones the tips sit above the dock, over the map; keep stations clear of them.
    const tips = $('tips').getBoundingClientRect();
    if (tips.height && tips.bottom <= dockTop) renderer.padBottom = renderer.H - tips.top + 8;
  } else {
    const panel = $('menu-panel').getBoundingClientRect();
    const stacked = panel.top > 0;
    renderer.insetLeft = stacked ? 0 : panel.right;
    renderer.padTop = stacked ? 10 : 40;
    renderer.padBottom = stacked ? renderer.H - panel.top + 10 : 40;
  }
}

function showMenu() {
  retireOldDaily();
  state = 'menu';
  game = null;
  closeModal();
  clearToast();
  hud.classList.add('hidden');
  $('hover').classList.add('hidden');
  menu.classList.remove('hidden');
  buildMenu();
  setPreview();
}

// ---- Game lifecycle ---------------------------------------------------------

/** Shared maps: the same seed plays the same for everyone. */
interface Shared {
  seed: number;
  tag: RunTag;
  mutator?: Mutator | null;
}
const newSeed = () => Math.floor(Math.random() * 2 ** 32);

type Tour = NonNullable<RunTag['tour']>;
const totalOf = (g: Game) => g.score + (g.tag.tour?.banked ?? 0);
/** A World Tour keeps one record, whichever city it starts in. */
const bestCity = (g: Game) => (g.mode === 'tour' ? 'tour' : g.city.id);

function startTour(tour: Tour) {
  const g = new Game(CITIES.find((c) => c.id === tour.cities[tour.leg])!, 'tour', undefined, renderer.H > renderer.W);
  g.tag = { tour };
  for (const u of tour.picks) g.chooseUpgrade(u);
  claimSlot(g);
  store(g);
  enterGame(g);
}

function newTour(first: CityDef): Tour {
  const rest = CITIES.filter((c) => c !== first).sort(() => Math.random() - 0.5);
  return { leg: 0, banked: 0, cities: [first, ...rest.slice(0, TOUR_LEGS - 1)].map((c) => c.id), picks: [] };
}

/** Between cities of a World Tour: bank the score and pick a perk to take along. */
function showLeg(g: Game) {
  const tour = g.tag.tour!;
  if (tour.leg + 1 >= TOUR_LEGS) return showGameOver(g);
  const next = CITIES.find((c) => c.id === tour.cities[tour.leg + 1])!;
  const pool: Upgrade[] = ['depot', 'platform', 'quick', 'line', 'carriage', 'interchange', 'express', 'tunnel', 'bullet', 'double', 'maglev'];
  const options = pool.sort(() => Math.random() - 0.5).slice(0, 3);
  openModal(`
    <div class="eyebrow">City ${tour.leg + 1} of ${TOUR_LEGS} cleared · ${totalOf(g).toLocaleString()} passengers so far</div>
    <h2>Next stop: ${next.name}</h2>
    <p class="aside">${next.rule ? `<b>${CITY_RULES[next.rule].name}.</b> ${CITY_RULES[next.rule].desc} ` : ''}Pick one perk to take with you. You keep every perk for the rest of the tour.</p>
    <div class="choices">
      ${options.map((u) => `<button class="choice" data-up="${u}"><div class="choice-icon">${UPGRADES[u].icon}</div><div class="choice-name">${UPGRADES[u].name}</div><div class="choice-desc">${UPGRADES[u].desc}</div></button>`).join('')}
    </div>`);
  modalCard.querySelectorAll<HTMLButtonElement>('[data-up]').forEach((b) =>
    b.addEventListener('click', () => {
      audio.click();
      startTour({ ...tour, leg: tour.leg + 1, banked: totalOf(g), picks: [...tour.picks, b.dataset.up as Upgrade] });
    }),
  );
}

function startGame(city = selectedCity, mode = selectedMode, shared?: Shared) {
  if (mode === 'tour') return startTour(newTour(city));
  const g = new Game(city, mode, shared?.seed, renderer.H > renderer.W, !!shared, shared?.mutator);
  g.tag = shared ? shared.tag : { pace: getPace(city.id, mode) };
  claimSlot(g);
  store(g);
  enterGame(g);
}

function startPuzzle(city: CityDef) {
  enterGame(new Game(city, 'puzzle', PUZZLE_SEED, false, true), true);
}

function startDaily() {
  const today = dayNumber();
  retireOldDaily();
  if (saved.daily) return enterGame(saved.daily, true);
  const { city, seed } = dailyFor(today);
  startGame(city, 'normal', { seed, tag: { daily: today, practice: getDaily().day >= today } });
}

function replay(g: Game) {
  if (g.city.puzzle) return startPuzzle(g.city);
  if (g.tag.tour) return startTour(newTour(CITIES.find((c) => c.id === g.tag.tour!.cities[0])!));
  const tag = g.tag.daily ? { ...g.tag, practice: true } : g.tag;
  startGame(g.city, g.mode, g.fair ? { seed: g.seed, tag, mutator: g.mutator } : undefined);
}

/** The scored daily has its own slot, so other runs can't displace it. */
const slotOf = (g: Game): Slot => (g.tag.daily && !g.tag.practice ? 'daily' : 'run');

/** Take over a slot, recording whichever run was waiting there. */
function claimSlot(g: Game) {
  const old = saved[slotOf(g)];
  if (old && old !== g) retire(old);
  saved[slotOf(g)] = g;
}

function store(g: Game) {
  // Puzzles are short, and always start over.
  if (g.city.puzzle) return;
  savedAt = performance.now();
  void saveRun(slotOf(g), g);
}

function clearSlot(g: Game) {
  const slot = slotOf(g);
  if (saved[slot] !== g) return;
  saved[slot] = null;
  void saveRun(slot, null);
}

/** End a run early and record it. */
function retire(g: Game) {
  if (!g.over && !g.pendingUpgrade) g.director.closeWeek(g, g.week);
  clearSlot(g);
  finishRun(g);
}

function retireOldDaily() {
  if (saved.daily && saved.daily.tag.daily !== dayNumber()) retire(saved.daily);
}

function runLabel(g: Game) {
  if (g.city.puzzle) return `Puzzle ${PUZZLES.indexOf(g.city) + 1}`;
  const mode = MODES.find((m) => m.id === g.mode)!.name;
  if (g.tag.tour) return `World Tour · city ${g.tag.tour.leg + 1} of ${TOUR_LEGS}`;
  if (g.tag.daily) return `Daily ${g.tag.daily}${g.tag.practice ? ' practice' : ''}`;
  if (g.tag.weekly) return `Weekly · ${MUTATORS[g.mutator!].name}`;
  if (g.tag.beat !== undefined) return `${mode} · beat ${g.tag.beat.toLocaleString()}`;
  return g.fair ? `${mode} challenge` : mode;
}

/** Put a run on screen. Resumed runs wait, paused, until the player is ready. */
function enterGame(g: Game, resumed = false) {
  audio.unlock();
  game = g;
  acc = 0;
  input.view = null;
  renderer.focus = renderer.picked = null;
  past = [];
  current = g.network();
  state = 'play';
  speed = resumed ? 0 : 1;
  overShownAt = 0;
  closeModal();
  menu.classList.add('hidden');
  hud.classList.remove('hidden');
  $('hud-city').textContent = g.city.name;
  $('hud-mode').textContent = runLabel(g);
  lastHud = {};
  syncDock(true);
  if (g.city.puzzle || g.mode === 'sandbox') hideTutorial();
  else startTutorial(layout);
  layout();
  renderer.cam = { ...renderer.fit(cameraBounds(g)) };
  syncSpeed();
  if (g.pendingUpgrade) showUpgrade(g, g.week, g.pendingUpgrade);
  else if (g.over && g.tag.tour && !g.overStation) showLeg(g);
  else if (g.city.puzzle) toast(`${g.city.tagline} Press play when you are ready.`);
  else if (resumed && !g.over) toast('Paused. Press play when you are ready.');
  else if (g.city.credit) toast(g.city.credit);
  else if (g.mutator) toast(MUTATORS[g.mutator].desc);
  else if (g.city.rule) toast(`${CITY_RULES[g.city.rule].name}: ${CITY_RULES[g.city.rule].desc}`);
}

function cameraBounds(g: Game) {
  const b = { ...g.bounds };
  for (const s of g.stations) {
    b.minX = Math.min(b.minX, s.pos.x - 60);
    b.maxX = Math.max(b.maxX, s.pos.x + 120);
    b.minY = Math.min(b.minY, s.pos.y - 60);
    b.maxY = Math.max(b.maxY, s.pos.y + 60);
  }
  return b;
}

let combo = 0;
let comboAt = 0;

function newsOf(g: Game, e: CityEvent) {
  const { name, soon, on } = EVENTS[e.kind];
  let text = e.phase === 'on' ? on : soon;
  if (e.kind === 'festival') text = `Most people ${e.phase === 'on' ? 'are heading' : 'will head'} for ${e.shape} stations.`;
  if (e.kind === 'powercut') text = `${g.lines.some((l) => l.slot === e.slot) ? `Line ${e.slot! + 1}` : 'An unused line'} ${e.phase === 'on' ? 'has lost' : 'will lose'} power.`;
  return `${name}. ${text}`;
}

function handleEvents(g: Game) {
  for (const e of g.drainEvents()) {
    switch (e.type) {
      case 'deliver':
        combo = performance.now() - comboAt < 1200 ? combo + 1 : 0;
        comboAt = performance.now();
        if (e.points > 1) audio.vip();
        else audio.deliver(e.slot, combo);
        renderer.pop(e.station.pos, e.points > 1 ? C.vip : tint(g.city.palette[e.slot % g.city.palette.length]), e.points > 1 ? `+${e.points}` : combo && combo % 5 === 0 ? `×${combo}` : '');
        break;
      case 'city':
        toast(e.event.phase === 'soon' ? `Tomorrow: ${newsOf(g, e.event)}` : newsOf(g, e.event), e.event.phase === 'on');
        break;
      case 'wall':
        toast('The wall has fallen. You can cross the city freely.');
        audio.week();
        break;
      case 'solved':
        audio.week();
        input.cancel();
        showPuzzleResult(g);
        break;
      case 'timeout':
        audio.gameOver();
        input.cancel();
        if (g.city.puzzle) showPuzzleResult(g);
        else {
          store(g);
          showGameOver(g);
        }
        break;
      case 'station':
        audio.station();
        if (e.station.landmark) toast(`New ${LANDMARKS[e.station.landmark].name.toLowerCase()}: ${LANDMARKS[e.station.landmark].desc}`);
        break;
      case 'leg':
        store(g);
        audio.week();
        input.cancel();
        showLeg(g);
        break;
      case 'connect':
        audio.connect(e.line.slot);
        break;
      case 'warn':
        toast(e.msg, true);
        break;
      case 'week':
        store(g);
        audio.week();
        showUpgrade(g, e.week, e.options);
        break;
      case 'gameover':
        // Kept until the result is recorded, so refreshing now can't undo the ending.
        store(g);
        audio.gameOver();
        input.cancel();
        overShownAt = performance.now() + 1600;
        break;
    }
  }
}

function showUpgrade(g: Game, week: number, options: Upgrade[]) {
  input.cancel();
  openModal(`
    <div class="eyebrow">Week ${week} complete</div>
    <h2>Choose an upgrade</h2>
    <div class="bonus">${ICONS.loco}<span>+${g.weeklyLocos === 2 ? '2 locomotives' : '1 locomotive'} added</span></div>
    <div class="choices">
      ${options
        .map((u) => {
          const meta = UPGRADES[u];
          const icon = u === 'tunnel' && g.city.crossing === 'bridge' ? ICONS.bridge : meta.icon;
          const name = u === 'tunnel' ? `+${g.city.rule === 'canals' ? 3 : 2} ${g.city.crossing === 'bridge' ? 'Bridges' : 'Tunnels'}` : meta.name;
          return `<button class="choice" data-up="${u}"><div class="choice-icon">${icon}</div><div class="choice-name">${name}</div><div class="choice-desc">${meta.desc}</div></button>`;
        })
        .join('')}
    </div>`);
  modalCard.querySelectorAll<HTMLButtonElement>('[data-up]').forEach((b) =>
    b.addEventListener('click', () => {
      g.chooseUpgrade(b.dataset.up as Upgrade);
      store(g);
      audio.click();
      closeModal();
      syncDock(true);
    }),
  );
}

let earned: ReturnType<typeof award> = [];

/** Snapshot a run for stats (once per game). */
function finishRun(g: Game): RunRecord | null {
  if (g.recorded || g.city.puzzle || g.mode === 'sandbox') return null;
  if (g.tag.weekly) saveWeekly(g.tag.weekly, g.score);
  if (g.tag.daily && !g.tag.practice) saveDaily(finishDay(getDaily(), g.tag.daily, g.score));
  if (g.t < 20) return null;
  g.recorded = true;
  const d = g.director;
  const run: RunRecord = {
    city: g.city.id,
    mode: g.mode,
    score: g.score,
    weeks: g.week + 1,
    seconds: Math.round(g.t),
    history: d.history.map((h) => ({ ...h })),
    samples: d.samples.map((x) => ({ t: Math.round(x.t), p: Math.round(x.p * 1000) / 1000 })),
    nearMissTimes: d.nearMissTimes.map(Math.round),
    at: Date.now(),
  };
  // Shared maps play by slightly different rules, so they keep out of the city records.
  if (g.score && !g.fair && saveBest(bestCity(g), g.mode, totalOf(g)) && !g.tag.tour) savePace(g.city.id, g.mode, paceOf(g));
  recordRun(run, g.stations.length);
  earned = award(g, liveStreak(getDaily(), dayNumber()));
  return run;
}

function showGameOver(g: Game) {
  if (g.city.puzzle) return showPuzzleResult(g);
  earned = [];
  const prevBest = getBest(bestCity(g), g.mode);
  clearSlot(g);
  const run = finishRun(g);
  const isBest = !g.fair && totalOf(g) > prevBest;
  const { beat, daily, practice, weekly } = g.tag;
  const badge = (t: string) => `<div class="badge">${t}</div>`;
  const note = (t: string) => `<div class="dim small">${t}</div>`;
  let side = isBest ? badge('New best') : note(`Best ${prevBest.toLocaleString()}`);
  if (g.fair) side = '';
  if (daily) side = practice ? note('Practice run') : badge(`${getDaily().streak} day streak`);
  if (weekly) side = g.score >= getWeekly(weekly) ? badge('Best this week') : note(`Best this week ${getWeekly(weekly).toLocaleString()}`);
  if (beat !== undefined) side = g.score > beat ? badge(`You beat ${beat.toLocaleString()}`) : note(`Score to beat: ${beat.toLocaleString()}`);
  const nearMisses = g.director.nearMissTimes.length;
  const trains = g.lines.reduce((a, l) => a + l.trains.length, 0);
  openModal(
    `
    ${g.overStation ? `<div class="eyebrow danger">A station overflowed</div>
    <h2>${g.city.name} has ground to a halt</h2>` : `<div class="eyebrow">${g.tag.tour ? `${TOUR_LEGS} cities, one score` : 'Time’s up'}</div>
    <h2>${g.tag.tour ? 'World Tour complete' : `${g.city.name} kept moving`}</h2>`}
    <div class="final-row">
      <div>
        <div class="final-score">${totalOf(g).toLocaleString()}</div>
        <div class="dim">passengers delivered</div>
      </div>
      <div class="final-side">
        ${side}
      </div>
    </div>
    <dl class="facts">
      <div><dt>Weeks</dt><dd>${g.week + 1}</dd></div>
      <div><dt>Stations</dt><dd>${g.stations.length}</dd></div>
      <div><dt>Lines</dt><dd>${g.lines.length}</dd></div>
      <div><dt>Trains</dt><dd>${trains}</dd></div>
      <div><dt>Near misses</dt><dd>${nearMisses}</dd></div>
    </dl>
    ${earned.map((a) => `<p class="earned"><b>${a.name}</b> ${a.desc}</p>`).join('')}
    ${run ? timelineHTML(run) : ''}
    ${isBest && prevBest ? `<p class="star">Enjoying it? <a href="${REPO}" target="_blank" rel="noopener">Star Linework on GitHub</a></p>` : ''}
    <div class="actions share">
      <button class="ghost" id="go-share">${g.fair ? 'Challenge a friend' : 'Share result'}</button>
      <button class="ghost" id="go-poster">Map poster</button>
      <button class="ghost" id="go-lapse">Timelapse</button>
    </div>
    <div class="actions">
      <button class="ghost" id="go-endless">Keep playing (Endless)</button>
      <button class="ghost" id="go-menu">Change city</button>
      <button class="primary" id="go-retry">${daily ? 'Practise this map' : 'Play again'}</button>
    </div>`,
    true,
  );
  const page = [...modalCard.childNodes];
  bindTimeline(modalCard);
  const text = resultText(g, g.director.history, location.origin);
  $('go-share').addEventListener('click', () => void shareText(text));
  $('go-poster').addEventListener('click', (e) => void sharePoster(g, e.currentTarget as HTMLButtonElement));
  $('go-lapse').addEventListener('click', () =>
    openTimelapse(g, () => {
      openModal('', true);
      modalCard.replaceChildren(...page);
    }),
  );
  $('go-retry').addEventListener('click', () => replay(g));
  $('go-menu').addEventListener('click', () => showMenu());
  $('go-endless').addEventListener('click', () => {
    g.mode = 'endless';
    g.tag = {};
    g.over = false;
    g.overStation = null;
    for (const s of g.stations) s.crowd = Math.min(s.crowd, 0.5);
    $('hud-mode').textContent = 'Endless';
    claimSlot(g);
    store(g);
    closeModal();
  });
}

const sharePoster = (g: Game, btn: HTMLButtonElement) => shareFile(btn, `linework-${g.city.id}-${g.score}.png`, () => posterPNG(g));

function showPuzzleResult(g: Game) {
  const p = g.city.puzzle!;
  const i = PUZZLES.indexOf(g.city);
  const next = PUZZLES[i + 1];
  const medal = puzzleMedal(p, g.t);
  const before = getSolved()[p.id];
  if (g.solved) {
    saveSolved(p.id, Math.round(g.t * 10) / 10);
    earned = award(g, 0);
  }
  openModal(`
    <div class="eyebrow ${g.solved ? '' : 'danger'}">Puzzle ${i + 1}: ${g.city.name}</div>
    <h2>${g.solved ? `Solved in ${clock(g.t)} ${medalDot(medal)}` : g.overStation ? 'A station overflowed' : 'Out of time'}</h2>
    <p class="aside">${
      g.solved
        ? medal === 'gold'
          ? 'Gold. That is close to the best network we know.'
          : `${medal === 'silver' ? `Gold needs ${clock(p.gold)}` : `Silver needs ${clock(p.silver)}, gold ${clock(p.gold)}`}.${before && before < g.t ? ` Your best is ${clock(before)}.` : ''}`
        : `${g.score} of ${p.goal} passengers delivered.`
    }</p>
    ${g.solved ? earned.map((a) => `<p class="earned"><b>${a.name}</b> ${a.desc}</p>`).join('') : ''}
    <div class="actions">
      <button class="ghost" id="pr-menu">Menu</button>
      <button class="ghost" id="pr-all">All puzzles</button>
      <button class="${g.solved && next ? 'ghost' : 'primary'}" id="pr-retry">Try again</button>
      ${g.solved && next ? '<button class="primary" id="pr-next">Next puzzle</button>' : ''}
    </div>`);
  $('pr-menu').addEventListener('click', showMenu);
  $('pr-all').addEventListener('click', () => {
    showMenu();
    showPuzzles(startPuzzle);
  });
  $('pr-retry').addEventListener('click', () => startPuzzle(g.city));
  if (g.solved && next) $('pr-next').addEventListener('click', () => startPuzzle(next));
}

function showChallenge(c: Challenge) {
  openModal(`
    <div class="eyebrow">Challenge</div>
    <h2>${c.city.name}${c.beat === undefined ? '' : `: beat ${c.beat.toLocaleString()}`}</h2>
    <p class="aside">You get the same stations and passengers as your friend. ${MODES.find((m) => m.id === c.mode)!.desc}</p>
    ${c.mutator ? `<p class="aside"><b>${MUTATORS[c.mutator].name}.</b> ${MUTATORS[c.mutator].desc}</p>` : ''}
    ${c.stale ? '<p class="aside">This link was made for a different version of the game, so the scores may not compare.</p>' : ''}
    ${saved.run ? `<p class="aside">Starting it ends your saved ${saved.run.city.name} run.</p>` : ''}
    <div class="actions">
      <button class="ghost" id="ch-no">Not now</button>
      <button class="primary" id="ch-yes">Accept</button>
    </div>`);
  $('ch-no').addEventListener('click', closeModal);
  $('ch-yes').addEventListener('click', () => startGame(c.city, c.mode, { seed: c.seed, tag: { beat: c.beat, pace: c.pace }, mutator: c.mutator }));
}

const UP_NAMES: Record<string, string> = { line: 'New line', carriage: 'Carriage', interchange: 'Interchange', tunnel: 'Crossings', express: 'Express', bus: 'Minibus', depot: 'Better engines', platform: 'Longer platforms', quick: 'Quick stops', bullet: 'Bullet train', double: 'Double-decker', maglev: 'Maglev' };

function showRecords() {
  const life = getLifetime();
  const last = getLastRun();
  const hours = life.seconds / 3600;
  const time = hours >= 1 ? `${hours.toFixed(1)}h` : `${Math.round(life.seconds / 60)}m`;
  const fav = Object.entries(life.cities).sort((a, b) => b[1].runs - a[1].runs)[0];
  const topUp = Object.entries(life.upgrades).sort((a, b) => b[1] - a[1])[0];
  const rows = CITIES.map((c) => {
    const cl = life.cities[c.id];
    const cells = RECORDED.map((m) => {
      const b = getBest(c.id, m.id);
      return `<td class="num">${b ? b.toLocaleString() : '<span class="dim">·</span>'}</td>`;
    }).join('');
    return `<tr><td><span class="swatch" style="background:${tint(c.palette[0])}"></span>${c.name}</td><td class="num">${cl?.runs ?? '<span class="dim">·</span>'}</td>${cells}</tr>`;
  }).join('');
  const lastCity = last ? CITIES.find((c) => c.id === last.city) : null;
  openModal(
    `
    <div class="eyebrow">Records</div>
    <h2>Service history</h2>
    ${
      life.runs
        ? `<dl class="facts big">
      <div><dt>Runs</dt><dd>${life.runs}</dd></div>
      <div><dt>Passengers</dt><dd>${life.passengers.toLocaleString()}</dd></div>
      <div><dt>Time planning</dt><dd>${time}</dd></div>
      <div><dt>Longest run</dt><dd>${life.longestWeeks} wk</dd></div>
    </dl>
    <p class="aside">${fav ? `Most played: <b>${CITIES.find((c) => c.id === fav[0])?.name ?? 'Player maps'}</b> (${fav[1].runs} runs).` : ''} ${
      topUp ? `Favourite upgrade: <b>${UP_NAMES[topUp[0]] ?? topUp[0]}</b>, taken ${topUp[1]} times.` : ''
    }</p>`
        : '<p class="aside">No finished runs yet. Your history shows up here after your first game.</p>'
    }
    <table class="records">
      <thead><tr><th>City</th><th class="num">Runs</th>${RECORDED.map((m) => `<th class="num">${m.name}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
    ${
      last && lastCity
        ? `<div class="section-label">Last run · ${lastCity.name}, ${last.mode} · ${last.score.toLocaleString()} passengers</div>${timelineHTML(last)}`
        : ''
    }
    ${medalsHTML()}
    ${achievementsHTML()}
    <div class="actions"><button class="primary" id="rec-close">Done</button></div>`,
    true,
  );
  bindTimeline(modalCard);
  $('rec-close').addEventListener('click', closeModal);
}

function showPause() {
  if (!game || game.over || game.pendingUpgrade) return;
  input.cancel();
  const g = game;
  const scoredDaily = slotOf(g) === 'daily';
  const rule = g.city.rule && CITY_RULES[g.city.rule];
  openModal(`
    <div class="eyebrow">Paused</div>
    <h2>${game.city.name}</h2>
    ${rule ? `<p class="aside"><b>${rule.name}.</b> ${rule.desc}</p>` : ''}
    ${g.city.credit ? `<p class="aside">${g.city.credit}</p>` : ''}
    <div class="help-grid">
      <div><b>Draw a line</b><span>Drag from one station to another.</span></div>
      <div><b>Extend</b><span>Drag the ⊤ handle at a line’s end. Drag back over a station to shorten the line.</span></div>
      <div><b>Make a loop</b><span>Extend a line back onto its first station.</span></div>
      <div><b>Insert a stop</b><span>Drag the middle of a line onto a station.</span></div>
      <div><b>Remove a stop</b><span>Right-click a station, or hold it on a touch screen.</span></div>
      <div><b>Trains</b><span>Drag a train, carriage or interchange from the dock onto the map. Drag a train off its line to take it back.</span></div>
      <div><b>Delete a line</b><span>Click its colour in the dock twice.</span></div>
      <div class="touch-only"><b>Zoom</b><span>Pinch to zoom in, then drag empty space to look around. Pinch all the way out to see everything.</span></div>
      <div><b>Hold a train</b><span>Click or tap a train to make it wait at its next stop. Do it again to send it on.</span></div>
      <div><b>Clear a platform</b><span>Once a week, drag the relief bus onto a station. Those people don’t count as delivered.</span></div>
      <div><b>Special passengers</b><span>Gold VIPs count as 5 if they arrive in time. Purple tour groups travel in fours. Hollow shapes have no route yet.</span></div>
      <div class="keys"><b>Keys</b><span>Space pause · 1 play · 2 fast · Z undo · M mute · Esc menu</span></div>
      <div class="keys"><b>Play by keyboard</b><span>Arrows choose a station, Enter starts and extends a line, Shift+Enter starts a new one. T train, C carriage, I interchange, B minibus, R relief, Delete removes a stop.</span></div>
    </div>
    <div class="actions">
      <button class="ghost" id="p-poster">Map poster</button>
      <button class="ghost" id="p-menu">${g.city.puzzle ? 'Quit' : 'Save and quit'}</button>
      ${scoredDaily ? '' : '<button class="ghost" id="p-restart">Restart</button>'}
      <button class="primary" id="p-resume">Resume</button>
    </div>`);
  $('p-resume').addEventListener('click', closeModal);
  $('p-poster').addEventListener('click', (e) => void sharePoster(g, e.currentTarget as HTMLButtonElement));
  if (!scoredDaily) $('p-restart').addEventListener('click', () => replay(g));
  $('p-menu').addEventListener('click', () => {
    store(g);
    showMenu();
  });
}

// ---- HUD ---------------------------------------------------------------------

let lastHud: Record<string, string | number> = {};
function setText(id: string, v: string | number) {
  if (lastHud[id] === v) return;
  lastHud[id] = v;
  $(id).textContent = String(v);
}

function syncHud(g: Game) {
  const p = g.city.puzzle;
  setText('hud-score', p ? `${g.score}/${p.goal}` : totalOf(g).toLocaleString());
  const limit = g.timeLimit;
  setText('hud-day', limit !== null ? clock(Math.max(0, limit - g.t)) : DAYS[g.day]);
  setText('hud-week', limit !== null ? 'LEFT' : `WEEK ${g.week + 1}`);
  const lead = g.tag.pace?.length && g.t > 20 ? g.score - paceAt(g.tag.pace, g.t) : null;
  setText('hud-ghost', lead === null ? '' : `${lead < 0 ? '−' : '+'}${Math.abs(lead)}`);
  $('hud-ghost').title = g.fair ? 'Against your friend’s pace' : 'Against your best run';
  $('hud-ghost').classList.toggle('behind', !!lead && lead < 0);
  const e = g.event;
  setText('hud-news', e && e.phase !== 'planned' ? `${e.phase === 'on' ? 'Now' : 'Soon'}: ${EVENTS[e.kind].name}` : g.monsoon ? 'Now: Monsoon' : g.tide ? 'Now: High tide' : g.shower ? 'Now: Shower' : '');
  $('hud-news').classList.toggle('on', e?.phase === 'on' || g.monsoon || g.tide || g.shower);
  const circ = 2 * Math.PI * 16;
  const weekProg = ((limit !== null ? g.t / limit : (g.t % WEEK_SECONDS) / WEEK_SECONDS) * circ).toFixed(1);
  if (lastHud.arc !== weekProg) {
    lastHud.arc = weekProg;
    $('clock-arc').style.strokeDasharray = `${weekProg} ${circ}`;
  }
  syncDock(false);
}

let dockKey = '';
let armedSlot = -1;
let armedTimer = 0;
function syncDock(force: boolean) {
  const g = game;
  if (!g) return;
  const inv = g.inv;
  const key = JSON.stringify([inv, g.tunnelsUsed, g.lines.map((l) => [l.slot, l.trains.length, l.stations.length]), armedSlot, g.mode, past.length > 0]);
  if (!force && key === dockKey) return;
  dockKey = key;

  const lines = $('dock-lines');
  const slots: string[] = [];
  for (let i = 0; i < g.maxLines; i++) {
    const color = tint(g.city.palette[i % g.city.palette.length]);
    const line = g.lines.find((l) => l.slot === i);
    const unlocked = i < inv.linesUnlocked;
    const cls = line ? 'used' : unlocked ? 'free' : 'locked';
    const title = line
      ? `${line.stations.length} stations · ${line.trains.length} train${line.trains.length === 1 ? '' : 's'}${g.locked ? '' : ' · click twice to delete'}`
      : unlocked
        ? 'Available: drag between stations to build'
        : 'Locked: earn it with a weekly upgrade';
    slots.push(
      `<button class="slot ${cls} ${armedSlot === i ? 'armed' : ''}" data-slot="${i}" style="--c:${color}" title="${title}">${armedSlot === i ? '×' : ''}</button>`,
    );
  }
  lines.innerHTML = slots.join('');
  lines.querySelectorAll<HTMLButtonElement>('.slot.used').forEach((b) =>
    b.addEventListener('click', () => {
      if (!game || game.locked) return;
      const slot = Number(b.dataset.slot);
      if (armedSlot === slot) {
        const l = game.lines.find((x) => x.slot === slot);
        if (l) game.deleteLine(l);
        armedSlot = -1;
      } else {
        armedSlot = slot;
        clearTimeout(armedTimer);
        armedTimer = window.setTimeout(() => {
          armedSlot = -1;
          syncDock(true);
        }, 2200);
      }
      audio.click();
      syncDock(true);
    }),
  );

  const crossName = g.city.crossing === 'bridge' ? 'Bridges' : 'Tunnels';
  const items: [Resource | 'tunnel', string, number, string][] = [
    ['loco', ICONS.loco, inv.locos, 'Locomotive: drag onto a line'],
    ['car', ICONS.car, inv.cars, 'Carriage: drag onto a train'],
    ['express', ICONS.express, inv.express, 'Express train: drag onto a line'],
    ['bullet', ICONS.bullet, inv.bullets, 'Bullet train: drag onto a line. Stops only at interchanges and line ends'],
    ['double', ICONS.double, inv.doubles, 'Double-decker: drag onto a line. Twice the seats, slower'],
    ['maglev', ICONS.maglev, inv.maglevs, 'Maglev: drag onto a line. Weather and terrain never slow it'],
    ['interchange', ICONS.interchange, inv.interchanges, 'Interchange: drag onto a station'],
    ['bus', ICONS.bus, inv.buses, 'Minibus: drag onto a station'],
    ['relief', ICONS.relief, inv.relief, 'Relief bus: drag onto a station to clear its platform. One a week.'],
    ['tunnel', g.city.crossing === 'bridge' ? ICONS.bridge : ICONS.tunnel, g.tunnelsFree, `${crossName} available for crossing water`],
  ];
  const dock = $('dock-inv');
  dock.innerHTML = items
    .filter(([id, , n]) => (n > 0 || id === 'loco' || id === 'tunnel') && !(id === 'tunnel' && g.city.rule === 'ferries'))
    .map(
      ([id, icon, n, title]) =>
        `<div class="res ${n > 0 ? '' : 'empty'} ${id === 'tunnel' ? 'static' : ''}" data-res="${id}" title="${title}">${icon}<span class="count">${n}</span></div>`,
    )
    .join('');
  if (past.length) {
    dock.insertAdjacentHTML('beforeend', `<button class="res undo" title="Undo track change (Z)">${ICONS.undo}</button>`);
    dock.querySelector('.undo')!.addEventListener('click', undo);
  }
  dock.querySelectorAll<HTMLElement>('.res[data-res]:not(.static)').forEach((el) =>
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (el.classList.contains('empty')) return;
      audio.click();
      input.startResource(el.dataset.res as Resource, e);
    }),
  );
}

/** Note each finished track change, so it can be undone. */
function trackChanges(g: Game) {
  if (input.drag) return;
  const now = g.network();
  const key = (n: NetLine[]) => JSON.stringify(n.map(([id, , st, loop]) => [id, st, loop]));
  if (key(now) === key(current)) {
    current = now;
    return;
  }
  if (!g.locked) past = [...past.slice(-29), current];
  current = now;
}

function undo() {
  const g = game;
  if (!g || !input || input.drag || modal.open || g.over || g.pendingUpgrade) return;
  const net = past.pop();
  if (!net) return;
  g.restoreNetwork(net);
  current = g.network();
  audio.click();
  syncDock(true);
}

function syncHover(g: Game) {
  const el = $('hover');
  const p = input.hover;
  let text = '';
  if (p && !input.drag && !modal.open) {
    const reach = 18 / Math.min(1, renderer.cam.s);
    const s = g.stationAt(p, reach);
    const line = s ? null : g.segmentAt(p, 12 / Math.min(1, renderer.cam.s))?.line;
    if (s) {
      const stuck = s.queue.filter((x) => !g.canTravel(x, s)).length;
      text = `${s.landmark ? `${LANDMARKS[s.landmark].name} · ` : ''}${s.queue.length} of ${g.capacity(s)} waiting${stuck ? ` · ${stuck} with no route` : ''}`;
    } else if (line) {
      const aboard = line.trains.reduce((n, t) => n + t.pax.length, 0);
      const seats = line.trains.reduce((n, t) => n + g.trainCap(t), 0);
      text = `Line ${line.slot + 1} · ${line.stations.length} stops · ${line.trains.length} train${line.trains.length === 1 ? '' : 's'} · ${aboard}/${seats} aboard`;
    }
    const at = renderer.toScreen(p);
    el.style.transform = `translate(${Math.min(at.x + 16, renderer.W - 250)}px, ${at.y + 20}px)`;
  }
  if (el.textContent !== text) el.textContent = text;
  el.classList.toggle('hidden', !text);
}

function syncSpeed() {
  hud.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => b.classList.toggle('on', Number(b.dataset.speed) === speed));
}
hud.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) =>
  b.addEventListener('click', () => {
    speed = Number(b.dataset.speed);
    audio.click();
    syncSpeed();
  }),
);
const musicBtn = $('btn-music');
const syncMusic = () => {
  musicBtn.innerHTML = audio.musicOn ? ICONS.music : ICONS.musicOff;
  musicBtn.classList.toggle('off', !audio.musicOn);
};
syncMusic();
musicBtn.addEventListener('click', () => {
  audio.unlock();
  audio.toggleMusic();
  syncMusic();
});
const muteBtn = $('btn-mute');
const syncMute = () => (muteBtn.innerHTML = audio.muted ? ICONS.mute : ICONS.sound);
syncMute();
muteBtn.addEventListener('click', () => {
  audio.unlock();
  audio.toggleMute();
  syncMute();
});
$('btn-menu').addEventListener('click', () => (modal.open ? closeModal() : showPause()));

// ---- Keyboard ----------------------------------------------------------------

window.addEventListener('keydown', (e) => {
  if (editing) return;
  if (state === 'menu') {
    if (modal.open) {
      if (e.key === 'Escape') closeModal();
    } else if (e.key === 'Enter' && !(e.target as HTMLElement).closest('a, button')) {
      if (saved.run) enterGame(saved.run, true);
      else startGame();
    }
    return;
  }
  // A focused button keeps its own keys.
  const onButton = !!(e.target as HTMLElement).closest('button, a, input, select');
  if (e.key !== ' ' && !onButton && !e.metaKey && !e.ctrlKey && input.key(e)) {
    e.preventDefault();
  } else if (e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undo();
  } else if (e.key === 'Escape') {
    if (modal.open && game && !game.pendingUpgrade && !game.over) closeModal();
    else showPause();
  } else if (e.key === ' ' && !(modal.open && onButton)) {
    e.preventDefault();
    speed = speed === 0 ? 1 : 0;
    syncSpeed();
  } else if (e.key === '1') {
    speed = 1;
    syncSpeed();
  } else if (e.key === '2') {
    speed = 2;
    syncSpeed();
  } else if (e.key.toLowerCase() === 'n') {
    audio.toggleMusic();
    syncMusic();
  } else if (e.key.toLowerCase() === 'm') {
    audio.toggleMute();
    syncMute();
  }
});

window.addEventListener('resize', () => {
  renderer.resize();
  layout();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) audio.sleep();
  else audio.unlock();
  if (document.hidden) storeCurrent();
  if (document.hidden && state === 'play' && speed !== 0) {
    speed = 0;
    syncSpeed();
  }
});

/** Save the run on screen, unless its result is already recorded and shown. */
function storeCurrent() {
  if (state === 'play' && game && saved[slotOf(game)] === game) store(game);
}
window.addEventListener('pagehide', storeCurrent);

// ---- Loop --------------------------------------------------------------------

let last = performance.now();
let acc = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  if (state === 'play' && game) {
    const g = game;
    if (!modal.open && speed > 0 && !g.over && !g.pendingUpgrade) {
      // Time stretches while a station is on the brink.
      const brink = renderer.effects && g.mode !== 'endless' && g.stations.some((s) => s.crowd > 0.88);
      acc += dt * (speed === 2 ? 2.5 : 1) * (brink ? 0.5 : 1);
      let n = 0;
      while (acc >= STEP && n++ < 12) {
        g.step(STEP);
        acc -= STEP;
      }
      if (acc > STEP) acc = 0;
    }
    handleEvents(g);
    if (g.over && g.overStation) {
      if (!overShownAt && !modal.open && !g.recorded && !g.city.puzzle) overShownAt = now + 1600;
      const s = g.overStation.pos;
      renderer.follow({ x: s.x, y: s.y, s: Math.min(1.6, Math.max(renderer.cam.s, 1.1)) }, dt * 0.6);
      if (overShownAt && now >= overShownAt) {
        overShownAt = 0;
        showGameOver(g);
      }
    } else {
      renderer.follow(input.view ?? renderer.fit(cameraBounds(g)), dt);
    }
    trackChanges(g);
    syncHud(g);
    syncHover(g);
    if (speed > 0 && now - savedAt > 3000) storeCurrent();
    if (!g.over) audio.setMusic({ active: true, lines: g.lines.length, pressure: g.director.pressure });
    renderer.draw(g, input.drag, now, input.hover);
    const hint = input.drag ? null : tutorialHint(g);
    if (hint) renderer.drawHint(hint[0].pos, hint[1].pos, now);
  } else if (preview && !editing) {
    audio.setMusic({ active: false, lines: 1, pressure: 0.05 });
    preview.step(dt);
    preview.drainEvents();
    for (const s of preview.stations) if (s.queue.length > 4) s.queue.length = 4;
    renderer.follow(renderer.fit(cameraBounds(preview), 1.25), dt);
    renderer.draw(preview, null, now, null);
  }
  requestAnimationFrame(frame);
}

// Audio can only start after a user gesture. Phones may also stop it (calls, lock screen), so every tap resumes it.
window.addEventListener('pointerup', () => audio.unlock());
window.addEventListener('keydown', () => audio.unlock(), { once: true });

async function boot() {
  // Storage that never answers must not keep anyone from playing.
  const load = Promise.all([loadRun('run'), loadRun('daily')]);
  const [run, daily] = await Promise.race([load, new Promise<[null, null]>((r) => setTimeout(() => r([null, null]), 1500))]);
  saved.run = run;
  saved.daily = daily;
  showMenu();
  const challenge = parseChallenge(location.search);
  if (challenge) history.replaceState(null, '', location.pathname);
  if (challenge === 'bad') {
    openModal(`
      <div class="eyebrow danger">Challenge</div>
      <h2>That link doesn’t work</h2>
      <p class="aside">It may have been cut short. Ask your friend to send it again.</p>
      <div class="actions"><button class="primary" id="bad-ok">Go to the menu</button></div>`);
    $('bad-ok').addEventListener('click', closeModal);
  } else if (challenge) showChallenge(challenge);
  requestAnimationFrame(frame);
}
void boot();

if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => {});

// Dev-only hook for automated play-testing.
if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__lw = { get game() { return game; }, renderer, input };
}
