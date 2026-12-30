// Watch a network grow from its first line, and save it as a video.

import { Renderer } from '../game/render';
import { type Game, WEEK_SECONDS } from '../game/sim';
import { C, tint } from '../game/themes';
import { pack, unpack } from '../save';
import { shareFile } from './files';
import { $, openModal } from './modal';

const W = 720;
const H = 900;
const SECONDS = 12;
const HOLD = 1.5;

export function openTimelapse(g: Game, back: () => void) {
  const canRecord = typeof MediaRecorder !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype;
  openModal(`
    <div class="eyebrow">Timelapse</div>
    <h2>${g.city.name}, week by week</h2>
    <canvas id="lapse" class="lapse" width="${W}" height="${H}"></canvas>
    <div class="actions">
      ${canRecord ? '<button class="ghost" id="lapse-save">Save video</button>' : ''}
      <button class="primary" id="lapse-back">Back</button>
    </div>`);
  const canvas = $<HTMLCanvasElement>('lapse');
  const frame = replayer(g, canvas);
  let start = performance.now();
  const loop = () => {
    if (!canvas.isConnected) return;
    const k = (performance.now() - start) / 1000;
    frame(Math.min(1, k / SECONDS));
    if (k > SECONDS + HOLD && !recording) start = performance.now();
    requestAnimationFrame(loop);
  };
  let recording = false;
  loop();
  $('lapse-back').addEventListener('click', back);
  if (canRecord)
    $('lapse-save').addEventListener('click', (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      const type = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
      btn.textContent = 'Recording…';
      void shareFile(btn, `linework-${g.city.id}.${type?.includes('mp4') ? 'mp4' : 'webm'}`, () => {
        recording = true;
        start = performance.now();
        const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 5_000_000 });
        const parts: Blob[] = [];
        rec.ondataavailable = (ev) => parts.push(ev.data);
        rec.start();
        return new Promise<Blob>((resolve, reject) => {
          rec.onerror = () => reject(new Error('Recording failed'));
          rec.onstop = () => (canvas.isConnected ? resolve(new Blob(parts, { type: type?.split(';')[0] })) : reject(new DOMException('Closed', 'AbortError')));
          setTimeout(() => rec.stop(), (SECONDS + HOLD) * 1000);
        });
      }).then(() => {
        recording = false;
        btn.textContent = 'Save video';
      });
    });
}

/** Draws the network as it stood at a fraction (0 to 1) of the run. */
export function replayer(g: Game, canvas: HTMLCanvasElement) {
  const past = unpack(structuredClone(pack(g)))!;
  const all = past.stations;
  const log = g.log;
  past.buses = [];
  past.event = null;
  past.lines = [];
  const r = new Renderer(canvas);
  r.resize(W, H, 1);
  r.padTop = 130;
  r.padBottom = 80;
  const xs = all.map((s) => s.pos.x);
  const ys = all.map((s) => s.pos.y);
  r.cam = r.fit({ minX: Math.min(...xs) - 60, maxX: Math.max(...xs) + 60, minY: Math.min(...ys) - 50, maxY: Math.max(...ys) + 50 });
  let shown = -1;
  return (k: number) => {
    const t = g.t * k;
    past.t = t;
    past.week = Math.floor(t / WEEK_SECONDS);
    past.stations = all.filter((s) => s.born <= t);
    let i = shown < log.length && shown >= 0 && log[shown].t <= t ? shown : 0;
    while (i + 1 < log.length && log[i + 1].t <= t) i++;
    if (i !== shown) {
      shown = i;
      past.restoreNetwork(log[i].lines.map(([id, slot, st, loop]) => [id, slot, st, loop, 0]));
    }
    r.drawPoster(past);
    const ctx = r.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = C.stationStroke;
    ctx.font = '700 48px "Space Grotesk", sans-serif';
    ctx.fillText(g.city.name, 40, 80);
    ctx.font = '600 18px "JetBrains Mono", monospace';
    ctx.fillStyle = tint(g.city.palette[0]);
    const score = k >= 1 ? g.score : (g.director.samples.filter((s) => s.t <= t).pop()?.score ?? 0);
    ctx.fillText(`Week ${past.week + 1} · ${score.toLocaleString()} passengers`, 40, 112);
    ctx.fillStyle = C.pax;
    ctx.fillText(`Linework · ${location.host}`, 40, H - 36);
    if (g.city.credit) ctx.fillText(g.city.credit, 40, H - 12);
  };
}
