// Run timeline: two small charts sharing one time axis (weeks).
//  1. Passengers delivered per week (bars)
//  2. Network pressure over time (line), with near-miss markers
// Two charts rather than one dual-axis chart: the measures have different scales.

import type { RunRecord } from '../storage';

const W = 520;
const PAD_L = 58;
const PAD_R = 10;
const BAR_H = 120;
const LINE_H = 92;
const WEEK = 13 * 7;

const UP_LABEL: Record<string, string> = {
  line: 'New line',
  carriage: 'Carriage',
  interchange: 'Interchange',
  tunnel: '+2 crossings',
  express: 'Express train',
};

export function timelineHTML(run: RunRecord): string {
  const hist = run.history.length ? run.history : [{ week: 0, delivered: run.score, pressure: 0, peak: 0, nearMisses: 0, stations: 0 }];
  const n = hist.length;
  const iw = W - PAD_L - PAD_R;
  const band = iw / n;
  const x = (weekF: number) => PAD_L + (weekF / n) * iw;

  // ---- bars
  const maxV = Math.max(1, ...hist.map((h) => h.delivered));
  const nice = niceMax(maxV);
  const y = (v: number) => 14 + (BAR_H - 14) * (1 - v / nice);
  const bw = Math.max(4, Math.min(34, band - 2));
  const best = hist.reduce((a, h, i) => (h.delivered > hist[a].delivered ? i : a), 0);
  const ticks = [0, nice / 2, nice];
  let bars = ticks
    .map((t) => `<line x1="${PAD_L}" x2="${W - PAD_R}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${PAD_L - 6}" y="${y(t) + 3}" class="tick" text-anchor="end">${fmt(t)}</text>`)
    .join('');
  hist.forEach((h, i) => {
    const cx = PAD_L + band * (i + 0.5);
    const top = y(h.delivered);
    const hgt = Math.max(0, y(0) - top);
    bars += `<path d="${roundTop(cx - bw / 2, top, bw, hgt, Math.min(4, bw / 2, hgt))}" class="bar"/>`;
    if (h.upgrade) bars += `<circle cx="${cx}" cy="${y(0) + 9}" r="2.5" class="up-dot"/>`;
    if (n <= 16 || i % Math.ceil(n / 12) === 0) bars += `<text x="${cx}" y="${BAR_H + 22}" class="tick" text-anchor="middle">${i + 1}</text>`;
  });
  const bh = hist[best];
  bars += `<text x="${PAD_L + band * (best + 0.5)}" y="${y(bh.delivered) - 5}" class="val" text-anchor="middle">${fmt(bh.delivered)}</text>`;
  hist.forEach((h, i) => {
    bars += `<rect x="${PAD_L + band * i}" y="0" width="${band}" height="${BAR_H + 26}" class="hit" data-i="${i}" data-kind="bar"/>`;
  });

  // ---- pressure line
  const ly = (p: number) => 8 + (LINE_H - 16) * (1 - p);
  const samples = run.samples.length ? run.samples : [{ t: 0, p: 0 }];
  const pts = samples.map((s) => `${x(s.t / WEEK).toFixed(1)},${ly(s.p).toFixed(1)}`);
  const area = `M${x(samples[0].t / WEEK)},${ly(0)}L${pts.join('L')}L${x(samples[samples.length - 1].t / WEEK)},${ly(0)}Z`;
  let line = [0, 0.5, 1]
    .map((p, i) => `<line x1="${PAD_L}" x2="${W - PAD_R}" y1="${ly(p)}" y2="${ly(p)}" class="grid"/><text x="${PAD_L - 6}" y="${ly(p) + 3}" class="tick" text-anchor="end">${['calm', '', 'strained'][i]}</text>`)
    .join('');
  line += `<path d="${area}" class="area"/><path d="M${pts.join('L')}" class="line"/>`;
  for (const t of run.nearMissTimes) {
    const s = nearest(samples, t);
    line += `<circle cx="${x(t / WEEK)}" cy="${ly(s.p)}" r="4" class="miss"/>`;
  }
  line += `<line class="xhair" x1="0" x2="0" y1="4" y2="${LINE_H - 4}" visibility="hidden"/><circle class="xdot" r="4" visibility="hidden"/>`;
  line += `<rect x="${PAD_L}" y="0" width="${iw}" height="${LINE_H}" class="hit" data-kind="line"/>`;

  const rows = hist
    .map(
      (h, i) =>
        `<tr><td>${i + 1}</td><td>${h.delivered}</td><td>${Math.round(h.pressure * 100)}%</td><td>${h.nearMisses}</td><td>${h.upgrade ? UP_LABEL[h.upgrade] : '—'}</td></tr>`,
    )
    .join('');

  return `
  <div class="timeline" data-run='${escapeAttr(JSON.stringify({ hist, samples, n }))}'>
    <div class="chart-head"><span>Passengers per week</span><span class="key"><i class="k-up"></i>upgrade taken</span></div>
    <svg viewBox="0 0 ${W} ${BAR_H + 28}" class="chart">${bars}</svg>
    <div class="chart-head"><span>Network pressure</span>${run.nearMissTimes.length ? '<span class="key"><i class="k-miss"></i>near miss</span>' : ''}</div>
    <svg viewBox="0 0 ${W} ${LINE_H}" class="chart">${line}</svg>
    <div class="tip" hidden></div>
    <details class="as-table"><summary>Show as table</summary>
      <table><thead><tr><th>Week</th><th>Passengers</th><th>Avg pressure</th><th>Near misses</th><th>Upgrade</th></tr></thead><tbody>${rows}</tbody></table>
    </details>
  </div>`;
}

/** Wire hover tooltips for a rendered timeline. */
export function bindTimeline(root: HTMLElement) {
  const el = root.querySelector<HTMLElement>('.timeline');
  if (!el) return;
  const data = JSON.parse(el.dataset.run!) as { hist: RunRecord['history']; samples: RunRecord['samples']; n: number };
  const tip = el.querySelector<HTMLElement>('.tip')!;
  const show = (html: string, e: PointerEvent) => {
    tip.innerHTML = html;
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const tx = Math.min(r.width - 190, Math.max(0, e.clientX - r.left + 12));
    tip.style.transform = `translate(${tx}px, ${e.clientY - r.top + 12}px)`;
  };
  const hide = () => (tip.hidden = true);

  el.querySelectorAll<SVGRectElement>('.hit[data-kind="bar"]').forEach((h) => {
    h.addEventListener('pointermove', (e) => {
      const i = Number(h.dataset.i);
      const w = data.hist[i];
      el.querySelectorAll('.bar').forEach((b, k) => b.classList.toggle('dim', k !== i));
      show(
        `<b>Week ${i + 1}</b><div>${w.delivered.toLocaleString()} passengers</div><div class="m">${w.stations} stations · avg pressure ${Math.round(w.pressure * 100)}%</div>${
          w.upgrade ? `<div class="m">Took: ${UP_LABEL[w.upgrade]}</div>` : ''
        }${w.nearMisses ? `<div class="m">${w.nearMisses} near miss${w.nearMisses > 1 ? 'es' : ''}</div>` : ''}`,
        e,
      );
    });
    h.addEventListener('pointerleave', () => {
      el.querySelectorAll('.bar').forEach((b) => b.classList.remove('dim'));
      hide();
    });
  });

  const lineHit = el.querySelector<SVGRectElement>('.hit[data-kind="line"]');
  const svg = lineHit?.ownerSVGElement;
  const xh = el.querySelector<SVGLineElement>('.xhair');
  const xd = el.querySelector<SVGCircleElement>('.xdot');
  if (lineHit && svg && xh && xd) {
    lineHit.addEventListener('pointermove', (e) => {
      const pt = svg.createSVGPoint();
      pt.x = e.clientX;
      pt.y = e.clientY;
      const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
      const iw = W - PAD_L - PAD_R;
      const weekF = ((p.x - PAD_L) / iw) * data.n;
      const s = nearest(data.samples, weekF * WEEK);
      const sx = PAD_L + (s.t / WEEK / data.n) * iw;
      const sy = 8 + (LINE_H - 16) * (1 - s.p);
      xh.setAttribute('x1', String(sx));
      xh.setAttribute('x2', String(sx));
      xh.setAttribute('visibility', 'visible');
      xd.setAttribute('cx', String(sx));
      xd.setAttribute('cy', String(sy));
      xd.setAttribute('visibility', 'visible');
      const label = s.p < 0.25 ? 'Calm' : s.p < 0.45 ? 'Busy' : s.p < 0.65 ? 'Stretched' : 'Strained';
      show(`<b>Week ${Math.floor(s.t / WEEK) + 1}, day ${Math.floor((s.t % WEEK) / 13) + 1}</b><div>${label} · ${Math.round(s.p * 100)}%</div>`, e);
    });
    lineHit.addEventListener('pointerleave', () => {
      xh.setAttribute('visibility', 'hidden');
      xd.setAttribute('visibility', 'hidden');
      hide();
    });
  }
}

function nearest(samples: { t: number; p: number }[], t: number) {
  let best = samples[0];
  for (const s of samples) if (Math.abs(s.t - t) < Math.abs(best.t - t)) best = s;
  return best;
}

function niceMax(v: number) {
  const pow = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= v) return m * pow;
  return 10 * pow;
}

function fmt(v: number) {
  return v >= 1000 ? `${(v / 1000).toFixed(v % 1000 ? 1 : 0)}k` : String(Math.round(v));
}

function roundTop(x: number, y: number, w: number, h: number, r: number) {
  if (h <= 0) return '';
  r = Math.max(0, Math.min(r, h));
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function escapeAttr(s: string) {
  return s.replace(/&/g, '&amp;').replace(/'/g, '&#39;');
}
