import { type V, clamp } from './geom';
import type { Camera, Renderer } from './render';
import { type Game, type Line, type Shape, type Station, type Train, type TrainKind, COMMON, RARE, TRAINS } from './sim';
import { WORLD } from './world';

const HOLD_MS = 600;
const MAX_ZOOM = 2.5;

export type Resource = TrainKind | 'car' | 'interchange' | 'bus' | 'relief';
const ON_STATION: Resource[] = ['interchange', 'bus', 'relief'];

export type Drag =
  | { kind: 'newline'; from: Station; slot: number; cursor: V; last: Station | null }
  | { kind: 'extend'; line: Line; end: 'head' | 'tail'; cursor: V; last: Station | null }
  | { kind: 'segment'; line: Line; seg: number; cursor: V; last: Station | null }
  | { kind: 'train'; train: Train; cursor: V }
  | { kind: 'resource'; res: Resource; cursor: V; target: V | null };

export interface InputHooks {
  game(): Game | null;
  canInteract(): boolean;
  /** Camera that shows the whole network. */
  fit(): Camera;
  warn(msg: string): void;
  changed(): void;
  click(): void;
  /** Read out what the keyboard cursor is on. */
  say(msg: string): void;
}

export class Input {
  drag: Drag | null = null;
  hover: V | null = null;
  /** Camera chosen by pinching; null means follow the network automatically. */
  view: Camera | null = null;
  private prev: V | null = null;
  private dragId = -1;
  /** Pointers held down on the canvas, in screen coordinates. */
  private touches = new Map<number, V>();
  private panning = false;
  private holdTimer = 0;
  private holdFrom: V = { x: 0, y: 0 };

  constructor(
    private canvas: HTMLCanvasElement,
    private r: Renderer,
    private hooks: InputHooks,
  ) {
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => {
      if (!this.release(e) && e.pointerId === this.dragId) this.cancel();
    });
    canvas.addEventListener('dblclick', (e) => this.sketch(e));
    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      // A long press also fires this on Android; touch has its own hold handling.
      if ((e as PointerEvent).pointerType !== 'touch') this.rightClick(e);
    });
  }

  /** Hit radius in world units for a given on-screen pixel radius. */
  private px(n: number) {
    return n / this.r.cam.s;
  }

  private screen(e: PointerEvent | MouseEvent): V {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private world(e: PointerEvent | MouseEvent): V {
    const p = this.screen(e);
    return this.r.toWorld(p.x, p.y);
  }

  /** Move the camera so the world points under the fingers stay under them. */
  private pan(e: PointerEvent) {
    const measure = () => {
      const [a, b = a] = [...this.touches.values()];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
    };
    const from = measure();
    this.touches.set(e.pointerId, this.screen(e));
    const to = measure();
    const s = clamp((this.r.cam.s * to.d) / from.d, this.hooks.fit().s, MAX_ZOOM);
    const w = this.r.toWorld(from.x, from.y);
    this.view = {
      x: clamp(w.x - (to.x - this.r.W / 2) / s, WORLD.minX, WORLD.maxX),
      y: clamp(w.y - (to.y - this.r.H / 2) / s, WORLD.minY, WORLD.maxY),
      s,
    };
    this.r.cam = { ...this.view };
  }

  /** Forget a lifted pointer. True if it was part of a pan or pinch. */
  private release(e: PointerEvent): boolean {
    const wasPanning = this.panning && this.touches.has(e.pointerId);
    this.touches.delete(e.pointerId);
    if (wasPanning && !this.touches.size) {
      this.panning = false;
      // Pinched all the way out: hand the camera back to auto-follow.
      if (this.view && this.view.s <= this.hooks.fit().s * 1.05) this.view = null;
    }
    return wasPanning;
  }

  /** Touch equivalent of right-click: hold a station to take it off its lines. */
  private hold(s: Station) {
    const g = this.hooks.game();
    if (!g || !this.drag || !this.hooks.canInteract()) return;
    if (g.removeStation(s)) {
      this.hooks.changed();
      this.finish();
    }
  }

  private down(e: PointerEvent) {
    const g = this.hooks.game();
    if (!g || e.button !== 0 || !this.hooks.canInteract()) return;
    const touch = e.pointerType === 'touch';
    if (this.drag?.kind === 'resource') return;
    this.touches.set(e.pointerId, this.screen(e));
    if (this.touches.size > 1) {
      this.finish();
      this.panning = true;
      return;
    }
    const p = this.world(e);
    this.prev = p;
    this.holdFrom = this.screen(e);
    this.r.focus = this.r.picked = null;

    const s = g.stationAt(p, Math.max(24, this.px(22)));
    if (touch && s && !g.locked) {
      this.holdTimer = window.setTimeout(() => this.hold(s), HOLD_MS);
    }
    // A fingertip covers a station and whatever is next to it, so the station wins.
    const train = touch && s ? null : g.trainAt(p, Math.max(16, this.px(14)));
    if (train) {
      this.drag = { kind: 'train', train, cursor: p };
      return this.begin(e);
    }
    const h = g.handleAt(p, Math.max(20, this.px(20)));
    const near = (q: V) => Math.hypot(p.x - q.x, p.y - q.y);
    if (h && !(touch && s && g.canStartLine && near(s.pos) < near(h.line[h.end]!.pos))) {
      const st = h.line.stations;
      this.drag = { kind: 'extend', line: h.line, end: h.end, cursor: p, last: h.end === 'tail' ? st[st.length - 1] : st[0] };
      return this.begin(e);
    }
    if (s) {
      // Grabbing a terminal station of a line extends it, like the handle.
      const term = g.lines.find((l) => !l.loop && (l.stations[0] === s || l.stations[l.stations.length - 1] === s));
      if (!g.canStartLine && term) {
        const end = term.stations[0] === s ? 'head' : 'tail';
        this.drag = { kind: 'extend', line: term, end, cursor: p, last: s };
        return this.begin(e);
      }
      if (g.canStartLine) {
        this.drag = { kind: 'newline', from: s, slot: g.freeSlot(), cursor: p, last: s };
        return this.begin(e);
      }
      this.hooks.warn('All lines are in use. Extend a line from its end, or wait for a new line.');
      return;
    }
    const seg = g.segmentAt(p, Math.max(12, this.px(12)));
    if (seg && !g.locked) {
      this.drag = { kind: 'segment', line: seg.line, seg: seg.seg, cursor: p, last: null };
      return this.begin(e);
    }
    this.panning = !!this.view;
  }

  private begin(e: PointerEvent) {
    this.dragId = e.pointerId;
    this.canvas.setPointerCapture?.(e.pointerId);
    this.canvas.style.cursor = 'grabbing';
    this.hooks.click();
  }

  startResource(res: Resource, e: PointerEvent) {
    if (!this.hooks.canInteract() || this.drag || this.touches.size) return;
    const p = this.world(e);
    this.drag = { kind: 'resource', res, cursor: p, target: null };
    this.dragId = e.pointerId;
    // The dock is rebuilt while dragging; a removed element would lose the touch.
    this.canvas.setPointerCapture?.(e.pointerId);
    this.canvas.style.cursor = 'grabbing';
  }

  private move(e: PointerEvent) {
    const g = this.hooks.game();
    if (!g) return;
    if (this.panning) {
      if (this.touches.has(e.pointerId)) this.pan(e);
      return;
    }
    const p = this.world(e);
    this.hover = e.pointerType === 'touch' ? null : p;
    const d = this.drag;
    if (d && e.pointerId !== this.dragId) return;
    const at = this.screen(e);
    if (Math.hypot(at.x - this.holdFrom.x, at.y - this.holdFrom.y) > 10) clearTimeout(this.holdTimer);
    if (!d) {
      this.updateCursor(g, p);
      return;
    }
    if (!this.hooks.canInteract()) return this.cancel();
    const from = this.prev ?? p;
    d.cursor = p;
    this.prev = p;
    if (d.kind === 'newline' || d.kind === 'extend' || d.kind === 'segment') {
      // Sample along the pointer's path so quick flicks don't skip stations.
      const steps = Math.max(1, Math.ceil(Math.hypot(p.x - from.x, p.y - from.y) / 6));
      for (let i = 1; i <= steps; i++) {
        const q = { x: from.x + ((p.x - from.x) * i) / steps, y: from.y + ((p.y - from.y) * i) / steps };
        const s = g.stationAt(q, Math.max(20, this.px(18)));
        const cur = this.drag;
        if (!cur || (cur.kind !== 'newline' && cur.kind !== 'extend' && cur.kind !== 'segment')) break;
        if (s && s !== cur.last) this.enter(g, s);
        const after = this.drag;
        if (after && (after.kind === 'newline' || after.kind === 'extend' || after.kind === 'segment')) after.last = s ?? null;
      }
    } else if (d.kind === 'resource') {
      d.target = this.resourceTarget(g, d.res, p);
    }
  }

  private enter(g: Game, s: Station) {
    const d = this.drag;
    if (!d) return;
    if (d.kind === 'newline') {
      if (s === d.from) return;
      const line = g.createLine(d.from, s);
      if (line) {
        this.drag = { kind: 'extend', line, end: 'tail', cursor: d.cursor, last: s };
        this.hooks.changed();
      }
      return;
    }
    if (d.kind === 'extend') {
      const st = d.line.stations;
      const n = st.length;
      const endSt = d.end === 'tail' ? st[n - 1] : st[0];
      if (s === endSt) return;
      const prev = n >= 2 ? (d.end === 'tail' ? st[n - 2] : st[1]) : null;
      if (s === prev) {
        if (g.retractLine(d.line, d.end)) this.hooks.changed();
        return;
      }
      const other = d.end === 'tail' ? st[0] : st[n - 1];
      if (s === other && n >= 3) {
        if (g.closeLoop(d.line)) {
          this.hooks.changed();
          this.finish();
        }
        return;
      }
      if (!st.includes(s) && g.extendLine(d.line, d.end, s)) this.hooks.changed();
      return;
    }
    if (d.kind === 'segment') {
      if (d.line.stations.includes(s)) return;
      if (g.insertStation(d.line, d.seg, s)) {
        d.seg = d.seg + 1;
        this.hooks.changed();
      }
    }
  }

  private resourceTarget(g: Game, res: Resource, p: V): V | null {
    if (ON_STATION.includes(res)) return g.stationAt(p, Math.max(26, this.px(24)))?.pos ?? null;
    if (res === 'car') {
      const t = g.trainAt(p, Math.max(22, this.px(22)));
      if (t) return t.pos;
    }
    const seg = g.segmentAt(p, Math.max(26, this.px(22)));
    return seg?.pt ?? null;
  }

  private up(e: PointerEvent) {
    if (this.release(e)) return;
    const g = this.hooks.game();
    const d = this.drag;
    if (!g || !d || e.pointerId !== this.dragId) return;
    const p = d.cursor;
    const at = this.screen(e);
    if (d.kind === 'train' && Math.hypot(at.x - this.holdFrom.x, at.y - this.holdFrom.y) < 6) {
      d.train.held = !d.train.held;
      this.hooks.say(d.train.held ? 'Train will wait at its next stop.' : 'Train released.');
    } else if (d.kind === 'train') {
      const seg = g.segmentAt(p, Math.max(22, this.px(22)));
      if (seg) {
        if (seg.line !== d.train.line) g.moveTrain(d.train, seg.line, p);
      } else if (Math.hypot(p.x - d.train.pos.x, p.y - d.train.pos.y) > 30) {
        g.removeTrain(d.train);
      }
      this.hooks.changed();
    } else if (d.kind === 'resource') {
      this.dropResource(g, d.res, p);
    }
    this.finish();
  }

  private dropResource(g: Game, res: Resource, p: V) {
    if (res === 'interchange') {
      const s = g.stationAt(p, Math.max(26, this.px(24)));
      if (s) {
        if (!g.setInterchange(s)) this.hooks.warn(s.interchange ? 'That station is already an interchange.' : 'No interchanges available.');
        else this.hooks.changed();
      }
      return;
    }
    if (res === 'bus' || res === 'relief') {
      const s = g.stationAt(p, Math.max(26, this.px(24)));
      if (!s) return;
      if (res === 'bus' ? g.addBus(s) : g.relieve(s)) this.hooks.changed();
      else this.hooks.warn(res === 'bus' ? 'That station is already linked to every neighbour.' : 'Nobody is waiting there.');
      return;
    }
    if (res === 'car') {
      const t = g.trainAt(p, Math.max(22, this.px(22)));
      const ok = t ? g.addCarriage(t) : (() => {
        const seg = g.segmentAt(p, Math.max(26, this.px(22)));
        return seg ? g.addCarriageToLine(seg.line) : null;
      })();
      if (ok === false) this.hooks.warn(g.inv.cars <= 0 ? 'No carriages available.' : 'That train is at full length, or the line has no train.');
      else if (ok) this.hooks.changed();
      return;
    }
    const seg = g.segmentAt(p, Math.max(26, this.px(22)));
    if (seg) {
      if (g.addTrain(seg.line, res as TrainKind, p)) this.hooks.changed();
      else this.hooks.warn(`No ${res === 'loco' ? 'locomotives' : `${res} trains`} available.`);
    }
  }

  private rightClick(e: MouseEvent) {
    const g = this.hooks.game();
    if (!g || !this.hooks.canInteract()) return;
    if (g.locked) return this.hooks.warn('Extreme mode: lines can’t be changed once built.');
    const p = this.world(e);
    const t = g.trainAt(p, Math.max(16, this.px(14)));
    if (t) {
      g.removeTrain(t);
      this.hooks.changed();
      return;
    }
    const s = g.stationAt(p, Math.max(24, this.px(22)));
    if (s && g.removeStation(s)) this.hooks.changed();
  }

  /** Sandbox: double-click land for a new station, or a station to change its shape. */
  private sketch(e: MouseEvent) {
    const g = this.hooks.game();
    if (!g || g.mode !== 'sandbox' || !this.hooks.canInteract()) return;
    const p = this.world(e);
    const all: Shape[] = [...COMMON, ...RARE];
    const s = g.stationAt(p, Math.max(24, this.px(22)));
    if (s) {
      s.shape = all[(all.indexOf(s.shape) + 1) % all.length];
      g.recompute();
    } else if (g.water.inWater(p, 20)) this.hooks.warn('Stations need dry land.');
    else if (!g.segmentAt(p, 18)) {
      g.placeStation(p, all[g.stations.length % 3]);
    }
  }

  // ---- Keyboard play ---------------------------------------------------------

  /** Returns true if the key was used. */
  key(e: KeyboardEvent): boolean {
    const g = this.hooks.game();
    if (!g || !this.hooks.canInteract() || !g.stations.length) return false;
    const DIRS: Record<string, V> = { ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 }, ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 } };
    const dir = DIRS[e.key];
    const here = this.r.focus && g.stations.includes(this.r.focus) ? this.r.focus : null;
    if (dir) {
      const next = here ? this.neighbour(g, here, dir) : g.stations[0];
      this.r.focus = next ?? here;
      if (this.r.focus) this.describe(g, this.r.focus);
      return true;
    }
    if (!here) return false;
    const mine = g.lines.filter((l) => l.stations.includes(here));
    if (e.key === 'Enter') {
      const from = this.r.picked;
      if (!from) {
        this.r.picked = here;
        this.hooks.say('Line start chosen. Move to another station and press Enter.');
      } else if (from === here) this.r.picked = null;
      else if (this.join(g, from, here, e.shiftKey)) {
        this.r.picked = here;
        this.hooks.changed();
        this.describe(g, here);
      }
      return true;
    }
    if (e.key === 'Escape' && this.r.picked) {
      this.r.picked = null;
      return true;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (g.locked) this.hooks.warn('Extreme mode: lines can’t be changed once built.');
      else if (g.removeStation(here)) this.hooks.say('Station taken off its lines.');
    } else if (e.key === 't') {
      const l = mine.sort((a, b) => a.trains.length - b.trains.length)[0];
      const kind = (Object.keys(TRAINS) as TrainKind[]).find((k) => g.inv[TRAINS[k].stock] > 0);
      if (l && !(kind && g.addTrain(l, kind, here.pos))) this.hooks.warn('No trains available.');
    } else if (e.key === 'c') {
      if (mine[0] && !g.addCarriageToLine(mine[0])) this.hooks.warn('No carriages available.');
    } else if (e.key === 'i') g.setInterchange(here);
    else if (e.key === 'b') g.addBus(here);
    else if (e.key === 'r') g.relieve(here);
    else return false;
    this.hooks.changed();
    return true;
  }

  private neighbour(g: Game, from: Station, dir: V): Station | null {
    let best: Station | null = null;
    let bd = Infinity;
    for (const s of g.stations) {
      const dx = s.pos.x - from.pos.x;
      const dy = s.pos.y - from.pos.y;
      const along = dx * dir.x + dy * dir.y;
      if (along <= 1) continue;
      const cost = along + 2.2 * Math.abs(dx * dir.y - dy * dir.x);
      if (cost < bd) [best, bd] = [s, cost];
    }
    return best;
  }

  /** Extend a line that ends at `a`, close it into a loop, or start a new one. */
  private join(g: Game, a: Station, b: Station, fresh: boolean): boolean {
    const ends = fresh ? [] : g.lines.filter((l) => !l.loop && (l.stations[0] === a || l.stations[l.stations.length - 1] === a));
    for (const l of ends) {
      const end = l.stations[0] === a ? 'head' : 'tail';
      const other = end === 'head' ? l.stations[l.stations.length - 1] : l.stations[0];
      if (b === other && l.stations.length > 2) return g.closeLoop(l);
      if (!l.stations.includes(b)) return g.extendLine(l, end, b);
    }
    if (g.canStartLine) return !!g.createLine(a, b);
    this.hooks.warn('All lines are in use. Start from the end of a line.');
    return false;
  }

  private describe(g: Game, s: Station) {
    const lines = g.lines.filter((l) => l.stations.includes(s)).map((l) => l.slot + 1);
    this.hooks.say(`${s.shape} station, ${s.queue.length} waiting, ${lines.length ? `on line ${lines.join(' and ')}` : 'not connected'}${s.crowd > 0 ? ', overcrowded' : ''}.`);
  }

  cancel() {
    this.finish();
  }

  private finish() {
    const g = this.hooks.game();
    const d = this.drag;
    if (g && d && (d.kind === 'extend' || d.kind === 'segment') && d.line.stations.length < 2 && g.lines.includes(d.line)) {
      g.deleteLine(d.line);
      this.hooks.changed();
    }
    clearTimeout(this.holdTimer);
    this.drag = null;
    this.prev = null;
    this.canvas.style.cursor = '';
  }

  private updateCursor(g: Game, p: V) {
    const hit =
      g.trainAt(p, Math.max(16, this.px(14))) ||
      g.handleAt(p, Math.max(20, this.px(20))) ||
      g.stationAt(p, Math.max(24, this.px(22))) ||
      (!g.locked && g.segmentAt(p, Math.max(12, this.px(12))));
    this.canvas.style.cursor = hit ? 'grab' : '';
  }
}
