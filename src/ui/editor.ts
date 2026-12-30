// Map maker: draw rivers and lakes with a finger or mouse, then play the map or send it.

import type { CityDef, P } from '../game/cities';
import { type CustomMap, cleanName, decodeMap, emptyMap, encodeMap, playable, simplify, toCity, trimMap } from '../game/custom';
import { Renderer } from '../game/render';
import { Game } from '../game/sim';
import { readJSON, writeJSON } from '../storage';
import { $, toast } from './modal';
import { loadPlace } from './place';

const DRAFT = 'lw.map.v1';

interface Hooks {
  play(city: CityDef): void;
  share(city: CityDef): void;
  closed(): void;
}

export function openEditor(hooks: Hooks) {
  let map: CustomMap = decodeMap(readJSON<string>(DRAFT, '')) ?? emptyMap();
  let tool: 'river' | 'lake' = 'river';
  let width = 40;
  let stroke: P[] | null = null;
  const undo: CustomMap[] = [];

  const root = document.createElement('div');
  root.id = 'editor';
  root.innerHTML = `
    <canvas id="ed-canvas" aria-label="Map. Drag to draw water."></canvas>
    <div class="ed-panel">
      <h2>Map maker</h2>
      <p class="dim small">Drag on the map to draw water. The city grows on what is left.</p>
      <div class="ed-row" role="group" aria-label="Tool">
        <button class="ghost" data-tool="river">River</button>
        <button class="ghost" data-tool="lake">Lake</button>
        <button class="ghost" id="ed-undo">Undo</button>
        <button class="ghost" id="ed-clear">Clear</button>
      </div>
      <label>River width <input type="range" id="ed-width" min="14" max="110" value="${width}"></label>
      <form class="ed-row" id="ed-place">
        <input type="text" id="ed-query" maxlength="80" placeholder="Or load a real place" aria-label="Place name">
        <button class="ghost">Load</button>
      </form>
      <p class="dim small">Loading sends the name to OpenStreetMap’s search and map services. Rivers and lakes only, no coastline.</p>
      <label>Name <input type="text" id="ed-name" maxlength="28"></label>
      <div class="ed-numbers">
        <label>Lines <input type="number" id="ed-lines" min="1" max="7"></label>
        <label>Trains <input type="number" id="ed-locos" min="1" max="8"></label>
        <label>Bridges <input type="number" id="ed-tunnels" min="0" max="20"></label>
        <label>Crowds <select id="ed-crowd"><option value="1">Quiet</option><option value="2">Normal</option><option value="3">Busy</option></select></label>
      </div>
      <div class="ed-row">
        <button class="ghost" id="ed-close">Close</button>
        <button class="ghost" id="ed-share">Share map</button>
        <button class="primary" id="ed-play">Play it</button>
      </div>
    </div>`;
  document.body.append(root);

  const canvas = $<HTMLCanvasElement>('ed-canvas');
  const view = new Renderer(canvas);
  const FRAME = { minX: -1000, maxX: 1000, minY: -650, maxY: 650 };
  const NUMBERS = ['lines', 'locos', 'tunnels', 'crowd'] as const;

  function draw() {
    const shown = { ...map, rivers: [...map.rivers], seas: [...map.seas] };
    if (stroke && stroke.length > 1) tool === 'river' ? shown.rivers.push({ w: width, pts: stroke }) : shown.seas.push(stroke);
    // Only the water matters here, so skip choosing where the city would open.
    const g = new Game({ ...BLANK, rivers: shown.rivers, seas: shown.seas }, 'sandbox', 1);
    g.stations = [];
    view.drawPoster(g);
  }
  function resize() {
    view.resize();
    view.padTop = view.padBottom = 16;
    view.cam = view.fit(FRAME, 1);
    draw();
  }
  function sync() {
    $<HTMLInputElement>('ed-name').value = map.name;
    for (const k of NUMBERS) $<HTMLInputElement>(`ed-${k}`).value = String(map[k]);
    root.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
    draw();
  }
  function change(next: CustomMap) {
    undo.push(map);
    map = trimMap(next);
    writeJSON(DRAFT, encodeMap(map));
    sync();
  }
  /** The finished map, or null if a city could not grow on it. */
  function finish(): CityDef | null {
    const city = toCity(map);
    if (playable(city)) return city;
    toast('Too much water. Leave more room for the city.', true);
    return null;
  }
  function close() {
    window.removeEventListener('resize', resize);
    root.remove();
    hooks.closed();
  }

  const at = (e: PointerEvent): P => {
    const box = canvas.getBoundingClientRect();
    const p = view.toWorld(e.clientX - box.left, e.clientY - box.top);
    return [Math.max(-1200, Math.min(1200, Math.round(p.x))), Math.max(-900, Math.min(900, Math.round(p.y)))];
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (stroke) return;
    canvas.setPointerCapture(e.pointerId);
    stroke = [at(e)];
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!stroke) return;
    stroke.push(at(e));
    draw();
  });
  const end = () => {
    if (!stroke) return;
    const pts = simplify(stroke);
    stroke = null;
    if (tool === 'river' && pts.length > 1) change({ ...map, rivers: [...map.rivers, { w: width, pts }] });
    else if (tool === 'lake' && pts.length > 2) change({ ...map, seas: [...map.seas, pts] });
    else draw();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', () => {
    stroke = null;
    draw();
  });

  root.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) =>
    b.addEventListener('click', () => {
      tool = b.dataset.tool as typeof tool;
      sync();
    }),
  );
  $('ed-width').addEventListener('input', (e) => (width = Number((e.target as HTMLInputElement).value)));
  $('ed-undo').addEventListener('click', () => {
    map = undo.pop() ?? map;
    writeJSON(DRAFT, encodeMap(map));
    sync();
  });
  $('ed-clear').addEventListener('click', () => change({ ...map, rivers: [], seas: [], osm: false }));
  $('ed-name').addEventListener('change', (e) => change({ ...map, name: cleanName((e.target as HTMLInputElement).value) }));
  for (const k of NUMBERS)
    $(`ed-${k}`).addEventListener('change', (e) => {
      const el = e.target as HTMLInputElement;
      const n = Math.round(Number(el.value));
      change({ ...map, [k]: k === 'crowd' ? n : Math.max(Number(el.min), Math.min(Number(el.max), n || 0)) });
    });
  $('ed-place').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = $<HTMLInputElement>('ed-query').value.trim();
    if (!q) return;
    const btn = root.querySelector<HTMLButtonElement>('#ed-place button')!;
    btn.disabled = true;
    btn.textContent = 'Loading';
    try {
      const { lines, locos, tunnels, crowd } = map;
      const place = await loadPlace(q);
      if (root.isConnected) change({ ...place, lines, locos, tunnels, crowd });
    } catch (err) {
      const known = err instanceof Error && !(err instanceof TypeError) && err.name === 'Error';
      toast(known ? (err as Error).message : 'Could not reach the map service. Check your connection.', true);
    }
    btn.disabled = false;
    btn.textContent = 'Load';
  });
  $('ed-close').addEventListener('click', close);
  $('ed-share').addEventListener('click', () => {
    const city = finish();
    if (city) hooks.share(city);
  });
  $('ed-play').addEventListener('click', () => {
    const city = finish();
    if (!city) return;
    close();
    hooks.play(city);
  });
  window.addEventListener('resize', resize);
  resize();
  sync();
}

const BLANK = toCity(emptyMap());
