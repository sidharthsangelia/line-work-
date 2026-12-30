import './style.css';
import { inject } from '@vercel/analytics';
import { audio } from './audio';
import { CITIES, type CityDef } from './game/cities';
import { Input, type Resource } from './game/input';
import { Renderer } from './game/render';
import { shapeSVG } from './game/shapes';
import { DAY_SECONDS, Game, type Mode, type Shape, type Upgrade } from './game/sim';
import { bindTimeline, timelineHTML } from './ui/charts';
import { type RunRecord, getBest, getFlag, getLastRun, getLifetime, recordRun, saveBest, setFlag } from './storage';
import { ICONS } from './ui/icons';

inject({ mode: import.meta.env.DEV ? 'development' : 'production' });

const STEP = 1 / 60;
const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const MODES: { id: Mode; name: string; desc: string }[] = [
  { id: 'normal', name: 'Normal', desc: 'One overcrowded station ends the run.' },
  { id: 'endless', name: 'Endless', desc: 'No game over. Build at your own pace.' },
  { id: 'extreme', name: 'Extreme', desc: 'Track is permanent: once laid, it can’t be moved or removed.' },
];
const UPGRADES: Record<Upgrade, { name: string; desc: string; icon: string }> = {
  line: { name: 'New Line', desc: 'Another line colour to build with.', icon: ICONS.line },
  carriage: { name: 'Carriage', desc: 'Attach to a train for +6 capacity.', icon: ICONS.car },
  interchange: { name: 'Interchange', desc: 'Bigger station capacity and much faster transfers.', icon: ICONS.interchange },
  tunnel: { name: '+2 Crossings', desc: 'Two more ways across the water.', icon: ICONS.tunnel },
  express: { name: 'Express Train', desc: 'A locomotive that runs about 60% faster.', icon: ICONS.express },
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
      </div>
      <div class="hud-right">
        <div class="hud-score" title="Passengers delivered">${ICONS.passenger}<span id="hud-score">0</span></div>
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
    <div id="toast"></div>
    <div id="tips" class="tips hidden"></div>
  </div>

  <div id="menu" class="screen">
    <div class="menu-panel" id="menu-panel">
      <header class="masthead">
        <h1 class="wordmark">Linework</h1>
        <nav class="mode-tabs" id="modes" aria-label="Mode"></nav>
        <p class="mode-desc" id="mode-desc"></p>
      </header>
      <ol class="route" id="cities" aria-label="City"></ol>
      <footer class="menu-foot">
        <button class="go" id="btn-play"><span>Begin service</span><span class="go-arrow">→</span></button>
        <button class="textlink" id="btn-records">Records</button>
      </footer>
      <nav class="legal-links" aria-label="Legal">
        <a class="textlink" href="/privacy.html">Privacy</a>
        <a class="textlink" href="/terms.html">Terms</a>
        <a class="textlink" href="/copyright.html">Copyright</a>
      </nav>
    </div>
    <div class="menu-preview">
      <div class="preview-meta" id="preview-meta"></div>
    </div>
  </div>

  <div id="modal" class="modal hidden"><div class="modal-card" id="modal-card"></div></div>
`;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const hud = $('hud');
const menu = $('menu');
const modal = $('modal');
const modalCard = $('modal-card');

// ---- State -----------------------------------------------------------------

const renderer = new Renderer(canvas);
let game: Game | null = null;
let preview: Game | null = null;
let state: 'menu' | 'play' = 'menu';
let speed = 1; // 0 paused, 1 normal, 2 fast
let modalOpen = false;
let overShownAt = 0;
let selectedCity: CityDef = CITIES[0];
let selectedMode: Mode = 'normal';
try {
  selectedCity = CITIES.find((c) => c.id === localStorage.getItem('lw.city')) ?? CITIES[0];
  selectedMode = (localStorage.getItem('lw.mode') as Mode) || 'normal';
} catch {
  /* ignore */
}

const input = new Input(canvas, renderer, {
  game: () => (state === 'play' ? game : null),
  canInteract: () => state === 'play' && !!game && !game.over && !game.pendingUpgrade && !modalOpen,
  fit: () => renderer.fit(cameraBounds(game!)),
  warn: (m) => toast(m, true),
  changed: () => syncDock(true),
  click: () => audio.click(),
});

// ---- Menu ------------------------------------------------------------------

const STOP_SHAPES: Shape[] = ['circle', 'triangle', 'square', 'pentagon', 'diamond', 'circle', 'triangle', 'square', 'gem', 'star'];

function buildMenu() {
  $('menu-panel').style.setProperty('--route', selectedCity.palette[0]);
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
    const glyph = shapeSVG(STOP_SHAPES[i % STOP_SHAPES.length], 22, on ? 'var(--route)' : '#e9f1ff', on ? 'var(--route)' : '#061227', 2.6);
    return `<li><button class="stop ${on ? 'on' : ''}" data-city="${c.id}">
      <span class="node">${glyph}</span>
      <span class="stop-name">${c.name}</span>
      <span class="stop-zone" title="Difficulty">zone ${c.difficulty}</span>
      <span class="stop-best" title="Best (${selectedMode})">${best ? best.toLocaleString() : '·'}</span>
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
    <div class="pm-stats">
      <span>zone ${c.difficulty}</span>
      <span>${ICONS.line} ${c.lines} lines</span>
      <span>${ICONS.loco} ${c.locos} trains</span>
      <span>${c.crossing === 'bridge' ? ICONS.bridge : ICONS.tunnel} ${c.tunnels} ${crossing}</span>
    </div>`;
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
    hud.style.setProperty('--dock-top', `${renderer.padBottom}px`);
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
  state = 'menu';
  game = null;
  closeModal();
  hud.classList.add('hidden');
  menu.classList.remove('hidden');
  buildMenu();
  setPreview();
}

// ---- Game lifecycle ---------------------------------------------------------

function startGame(city = selectedCity, mode = selectedMode) {
  audio.unlock();
  game = new Game(city, mode, undefined, renderer.H > renderer.W);
  input.view = null;
  state = 'play';
  speed = 1;
  overShownAt = 0;
  closeModal();
  menu.classList.add('hidden');
  hud.classList.remove('hidden');
  $('hud-city').textContent = city.name;
  $('hud-mode').textContent = MODES.find((m) => m.id === mode)!.name;
  lastHud = {};
  syncDock(true);
  showTips();
  layout();
  renderer.cam = { ...renderer.fit(cameraBounds(game)) };
  syncSpeed();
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

function handleEvents(g: Game) {
  for (const e of g.drainEvents()) {
    switch (e.type) {
      case 'deliver':
        audio.deliver(e.line.slot);
        break;
      case 'station':
        audio.station();
        break;
      case 'connect':
        audio.connect(e.line.slot);
        break;
      case 'warn':
        toast(e.msg, true);
        break;
      case 'week':
        audio.week();
        showUpgrade(g, e.week, e.options);
        break;
      case 'gameover':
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
    <div class="bonus">${ICONS.loco}<span>+1 locomotive added</span></div>
    <div class="choices">
      ${options
        .map((u) => {
          const meta = UPGRADES[u];
          const icon = u === 'tunnel' && g.city.crossing === 'bridge' ? ICONS.bridge : meta.icon;
          const name = u === 'tunnel' ? (g.city.crossing === 'bridge' ? '+2 Bridges' : '+2 Tunnels') : meta.name;
          return `<button class="choice" data-up="${u}"><div class="choice-icon">${icon}</div><div class="choice-name">${name}</div><div class="choice-desc">${meta.desc}</div></button>`;
        })
        .join('')}
    </div>`);
  modalCard.querySelectorAll<HTMLButtonElement>('[data-up]').forEach((b) =>
    b.addEventListener('click', () => {
      g.chooseUpgrade(b.dataset.up as Upgrade);
      audio.click();
      closeModal();
      syncDock(true);
    }),
  );
}

/** Snapshot a run for stats (once per game). */
function finishRun(g: Game): RunRecord | null {
  if (g.recorded || g.t < 20) return null;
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
  if (g.score) saveBest(g.city.id, g.mode, g.score);
  recordRun(run, g.stations.length);
  return run;
}

function showGameOver(g: Game) {
  const prevBest = getBest(g.city.id, g.mode);
  const run = finishRun(g);
  const isBest = g.score > prevBest;
  const nearMisses = g.director.nearMissTimes.length;
  const trains = g.lines.reduce((a, l) => a + l.trains.length, 0);
  openModal(
    `
    <div class="eyebrow danger">A station overflowed</div>
    <h2>${g.city.name} has ground to a halt</h2>
    <div class="final-row">
      <div>
        <div class="final-score">${g.score.toLocaleString()}</div>
        <div class="dim">passengers delivered</div>
      </div>
      <div class="final-side">
        ${isBest ? '<div class="badge">New best</div>' : `<div class="dim small">Best ${prevBest.toLocaleString()}</div>`}
      </div>
    </div>
    <dl class="facts">
      <div><dt>Weeks</dt><dd>${g.week + 1}</dd></div>
      <div><dt>Stations</dt><dd>${g.stations.length}</dd></div>
      <div><dt>Lines</dt><dd>${g.lines.length}</dd></div>
      <div><dt>Trains</dt><dd>${trains}</dd></div>
      <div><dt>Near misses</dt><dd>${nearMisses}</dd></div>
    </dl>
    ${run ? timelineHTML(run) : ''}
    <div class="actions">
      <button class="ghost" id="go-endless">Keep playing (Endless)</button>
      <button class="ghost" id="go-menu">Change city</button>
      <button class="primary" id="go-retry">Play again</button>
    </div>`,
    true,
  );
  bindTimeline(modalCard);
  $('go-retry').addEventListener('click', () => startGame(g.city, g.mode));
  $('go-menu').addEventListener('click', () => showMenu());
  $('go-endless').addEventListener('click', () => {
    g.mode = 'endless';
    g.over = false;
    g.overStation = null;
    for (const s of g.stations) s.crowd = Math.min(s.crowd, 0.5);
    $('hud-mode').textContent = 'Endless';
    closeModal();
  });
}

const UP_NAMES: Record<string, string> = { line: 'New line', carriage: 'Carriage', interchange: 'Interchange', tunnel: 'Crossings', express: 'Express' };

function showRecords() {
  const life = getLifetime();
  const last = getLastRun();
  const hours = life.seconds / 3600;
  const time = hours >= 1 ? `${hours.toFixed(1)}h` : `${Math.round(life.seconds / 60)}m`;
  const fav = Object.entries(life.cities).sort((a, b) => b[1].runs - a[1].runs)[0];
  const topUp = Object.entries(life.upgrades).sort((a, b) => b[1] - a[1])[0];
  const rows = CITIES.map((c) => {
    const cl = life.cities[c.id];
    const cells = MODES.map((m) => {
      const b = getBest(c.id, m.id);
      return `<td class="num">${b ? b.toLocaleString() : '<span class="dim">·</span>'}</td>`;
    }).join('');
    return `<tr><td><span class="swatch" style="background:${c.palette[0]}"></span>${c.name}</td><td class="num">${cl?.runs ?? '<span class="dim">·</span>'}</td>${cells}</tr>`;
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
    <p class="aside">${fav ? `Most played: <b>${CITIES.find((c) => c.id === fav[0])?.name ?? fav[0]}</b> (${fav[1].runs} runs).` : ''} ${
      topUp ? `Favourite upgrade: <b>${UP_NAMES[topUp[0]] ?? topUp[0]}</b>, taken ${topUp[1]} times.` : ''
    }</p>`
        : '<p class="aside">No finished runs yet. Your history shows up here after your first game.</p>'
    }
    <table class="records">
      <thead><tr><th>City</th><th class="num">Runs</th>${MODES.map((m) => `<th class="num">${m.name}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
    ${
      last && lastCity
        ? `<div class="section-label">Last run · ${lastCity.name}, ${last.mode} · ${last.score.toLocaleString()} passengers</div>${timelineHTML(last)}`
        : ''
    }
    <div class="actions"><button class="primary" id="rec-close">Done</button></div>`,
    true,
  );
  bindTimeline(modalCard);
  $('rec-close').addEventListener('click', closeModal);
}

function showPause() {
  if (!game || game.over || game.pendingUpgrade) return;
  input.cancel();
  openModal(`
    <div class="eyebrow">Paused</div>
    <h2>${game.city.name}</h2>
    <div class="help-grid">
      <div><b>Draw a line</b><span>Drag from one station to another.</span></div>
      <div><b>Extend</b><span>Drag the ⊤ handle at a line’s end. Drag back over a station to shorten the line.</span></div>
      <div><b>Make a loop</b><span>Extend a line back onto its first station.</span></div>
      <div><b>Insert a stop</b><span>Drag the middle of a line onto a station.</span></div>
      <div><b>Remove a stop</b><span>Right-click a station, or hold it on a touch screen.</span></div>
      <div><b>Trains</b><span>Drag a train, carriage or interchange from the dock onto the map. Drag a train off its line to take it back.</span></div>
      <div><b>Delete a line</b><span>Click its colour in the dock twice.</span></div>
      <div class="touch-only"><b>Zoom</b><span>Pinch to zoom in, then drag empty space to look around. Pinch all the way out to see everything.</span></div>
      <div class="keys"><b>Keys</b><span>Space pause · 1 play · 2 fast · M mute · Esc menu</span></div>
    </div>
    <div class="actions">
      <button class="ghost" id="p-menu">Quit to menu</button>
      <button class="ghost" id="p-restart">Restart</button>
      <button class="primary" id="p-resume">Resume</button>
    </div>`);
  $('p-resume').addEventListener('click', closeModal);
  $('p-restart').addEventListener('click', () => {
    if (!game) return;
    game.director.closeWeek(game, game.week);
    finishRun(game);
    startGame(game.city, game.mode);
  });
  $('p-menu').addEventListener('click', () => {
    if (game) {
      game.director.closeWeek(game, game.week);
      finishRun(game);
    }
    showMenu();
  });
}

function openModal(html: string, wide = false) {
  modalCard.innerHTML = html;
  modalCard.classList.toggle('wide', wide);
  modal.classList.remove('hidden');
  modalOpen = true;
}
function closeModal() {
  modal.classList.add('hidden');
  modalOpen = false;
}

// ---- HUD ---------------------------------------------------------------------

let toastTimer = 0;
function toast(msg: string, warn = false) {
  const el = $('toast');
  el.textContent = msg;
  el.className = `show ${warn ? 'warn' : ''}`;
  if (warn) audio.warn();
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.className = ''), 2600);
}

let lastHud: Record<string, string | number> = {};
function setText(id: string, v: string | number) {
  if (lastHud[id] === v) return;
  lastHud[id] = v;
  $(id).textContent = String(v);
}

function syncHud(g: Game) {
  setText('hud-score', g.score.toLocaleString());
  setText('hud-day', DAYS[g.day]);
  setText('hud-week', `WEEK ${g.week + 1}`);
  const circ = 2 * Math.PI * 16;
  const weekProg = (((g.t % (DAY_SECONDS * 7)) / (DAY_SECONDS * 7)) * circ).toFixed(1);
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
  const key = JSON.stringify([inv, g.tunnelsUsed, g.lines.map((l) => [l.slot, l.trains.length, l.stations.length]), armedSlot, g.mode]);
  if (!force && key === dockKey) return;
  dockKey = key;

  const lines = $('dock-lines');
  const slots: string[] = [];
  for (let i = 0; i < g.city.maxLines; i++) {
    const color = g.city.palette[i % g.city.palette.length];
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
    ['interchange', ICONS.interchange, inv.interchanges, 'Interchange: drag onto a station'],
    ['tunnel', g.city.crossing === 'bridge' ? ICONS.bridge : ICONS.tunnel, g.tunnelsFree, `${crossName} available for crossing water`],
  ];
  const dock = $('dock-inv');
  dock.innerHTML = items
    .filter(([id, , n]) => n > 0 || id === 'loco' || id === 'tunnel')
    .map(
      ([id, icon, n, title]) =>
        `<div class="res ${n > 0 ? '' : 'empty'} ${id === 'tunnel' ? 'static' : ''}" data-res="${id}" title="${title}">${icon}<span class="count">${n}</span></div>`,
    )
    .join('');
  dock.querySelectorAll<HTMLElement>('.res:not(.static)').forEach((el) =>
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (el.classList.contains('empty')) return;
      audio.click();
      input.startResource(el.dataset.res as Resource, e);
    }),
  );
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
$('btn-menu').addEventListener('click', () => (modalOpen ? closeModal() : showPause()));

// ---- Tips --------------------------------------------------------------------

const TIPS = [
  'Drag from one station to another to build your first line.',
  'Passengers want to reach a station of the shape they show. Connect every shape.',
  'Drag a line’s ⊤ end to extend it, or drag its middle onto a station to add a stop.',
  'If a station stays overcrowded too long, the run ends. Watch for the ring.',
];
function showTips() {
  const el = $('tips');
  if (getFlag('tips-done')) {
    el.classList.add('hidden');
    return;
  }
  let i = 0;
  const render = () => {
    el.innerHTML = `<div class="tip-step">${i + 1}/${TIPS.length}</div><div class="tip-text">${TIPS[i]}</div><button class="tip-next">${i < TIPS.length - 1 ? 'Next' : 'Got it'}</button>`;
    el.querySelector('.tip-next')!.addEventListener('click', () => {
      i++;
      if (i >= TIPS.length) {
        setFlag('tips-done');
        el.classList.add('hidden');
      } else render();
      layout();
    });
  };
  el.classList.remove('hidden');
  render();
}

// ---- Keyboard ----------------------------------------------------------------

window.addEventListener('keydown', (e) => {
  if (state === 'menu') {
    if (modalOpen) {
      if (e.key === 'Escape') closeModal();
    } else if (e.key === 'Enter' && !(e.target instanceof HTMLAnchorElement)) startGame();
    return;
  }
  if (e.key === 'Escape') {
    if (modalOpen && game && !game.pendingUpgrade && !game.over) closeModal();
    else showPause();
  } else if (e.key === ' ') {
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
  if (document.hidden && state === 'play' && speed !== 0) {
    speed = 0;
    syncSpeed();
  }
});

// ---- Loop --------------------------------------------------------------------

let last = performance.now();
let acc = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  if (state === 'play' && game) {
    const g = game;
    if (!modalOpen && speed > 0 && !g.over && !g.pendingUpgrade) {
      acc += dt * (speed === 2 ? 2.5 : 1);
      let n = 0;
      while (acc >= STEP && n++ < 12) {
        g.step(STEP);
        acc -= STEP;
      }
      if (acc > STEP) acc = 0;
    }
    handleEvents(g);
    if (g.over && g.overStation) {
      if (!overShownAt && !modalOpen && !g.recorded) overShownAt = now + 1600;
      const s = g.overStation.pos;
      renderer.follow({ x: s.x, y: s.y, s: Math.min(1.6, Math.max(renderer.cam.s, 1.1)) }, dt * 0.6);
      if (overShownAt && now >= overShownAt) {
        overShownAt = 0;
        showGameOver(g);
      }
    } else {
      renderer.follow(input.view ?? renderer.fit(cameraBounds(g)), dt);
    }
    syncHud(g);
    if (!g.over) audio.setMusic({ active: true, lines: g.lines.length, pressure: g.director.pressure });
    renderer.draw(g, input.drag, now, input.hover);
  } else if (preview) {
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

showMenu();
requestAnimationFrame(frame);

// Dev-only hook for automated play-testing.
if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__lw = { get game() { return game; }, renderer };
}
