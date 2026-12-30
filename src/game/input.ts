import type { V } from './geom';
import type { Renderer } from './render';
import type { Game, Line, Station, Train } from './sim';

export type Resource = 'loco' | 'express' | 'car' | 'interchange';

export type Drag =
  | { kind: 'newline'; from: Station; slot: number; cursor: V; last: Station | null }
  | { kind: 'extend'; line: Line; end: 'head' | 'tail'; cursor: V; last: Station | null }
  | { kind: 'segment'; line: Line; seg: number; cursor: V; last: Station | null }
  | { kind: 'train'; train: Train; cursor: V }
  | { kind: 'resource'; res: Resource; cursor: V; target: V | null };

export interface InputHooks {
  game(): Game | null;
  canInteract(): boolean;
  warn(msg: string): void;
  changed(): void;
  click(): void;
}

export class Input {
  drag: Drag | null = null;
  hover: V | null = null;
  private prev: V | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private r: Renderer,
    private hooks: InputHooks,
  ) {
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', () => this.cancel());
    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.rightClick(e);
    });
  }

  /** Hit radius in world units for a given on-screen pixel radius. */
  private px(n: number) {
    return n / this.r.cam.s;
  }

  private world(e: PointerEvent | MouseEvent): V {
    const rect = this.canvas.getBoundingClientRect();
    return this.r.toWorld(e.clientX - rect.left, e.clientY - rect.top);
  }

  private down(e: PointerEvent) {
    const g = this.hooks.game();
    if (!g || e.button !== 0 || !this.hooks.canInteract()) return;
    const p = this.world(e);
    this.prev = p;

    const train = g.trainAt(p, Math.max(16, this.px(14)));
    if (train) {
      this.drag = { kind: 'train', train, cursor: p };
      return this.begin(e);
    }
    const h = g.handleAt(p, Math.max(20, this.px(20)));
    if (h) {
      const st = h.line.stations;
      this.drag = { kind: 'extend', line: h.line, end: h.end, cursor: p, last: h.end === 'tail' ? st[st.length - 1] : st[0] };
      return this.begin(e);
    }
    const s = g.stationAt(p, Math.max(24, this.px(22)));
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
  }

  private begin(e: PointerEvent) {
    this.canvas.setPointerCapture?.(e.pointerId);
    this.canvas.style.cursor = 'grabbing';
    this.hooks.click();
  }

  startResource(res: Resource, e: PointerEvent) {
    if (!this.hooks.canInteract()) return;
    const rect = this.canvas.getBoundingClientRect();
    const p = this.r.toWorld(e.clientX - rect.left, e.clientY - rect.top);
    this.drag = { kind: 'resource', res, cursor: p, target: null };
    this.canvas.style.cursor = 'grabbing';
  }

  private move(e: PointerEvent) {
    const g = this.hooks.game();
    if (!g) return;
    const rect = this.canvas.getBoundingClientRect();
    const p = this.r.toWorld(e.clientX - rect.left, e.clientY - rect.top);
    this.hover = p;
    const d = this.drag;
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
    if (res === 'interchange') return g.stationAt(p, Math.max(26, this.px(24)))?.pos ?? null;
    if (res === 'car') {
      const t = g.trainAt(p, Math.max(22, this.px(22)));
      if (t) return t.pos;
    }
    const seg = g.segmentAt(p, Math.max(26, this.px(22)));
    return seg?.pt ?? null;
  }

  private up(_e: PointerEvent) {
    const g = this.hooks.game();
    const d = this.drag;
    if (!g || !d) return;
    const p = d.cursor;
    if (d.kind === 'train') {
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
      if (g.addTrain(seg.line, res === 'express', p)) this.hooks.changed();
      else this.hooks.warn(res === 'express' ? 'No express trains available.' : 'No locomotives available.');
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
