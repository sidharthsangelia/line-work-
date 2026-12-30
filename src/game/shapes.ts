import type { Shape } from './sim';

/** Trace a station / passenger glyph path (does not fill or stroke). */
export function shapePath(ctx: CanvasRenderingContext2D | Path2D, shape: Shape, x: number, y: number, r: number) {
  switch (shape) {
    case 'circle':
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
      break;
    case 'triangle': {
      const R = r * 1.3;
      poly(ctx, x, y + r * 0.18, R, 3, -Math.PI / 2);
      break;
    }
    case 'square': {
      const h = r * 0.9;
      ctx.moveTo(x - h, y - h);
      ctx.lineTo(x + h, y - h);
      ctx.lineTo(x + h, y + h);
      ctx.lineTo(x - h, y + h);
      ctx.closePath();
      break;
    }
    case 'pentagon':
      poly(ctx, x, y + r * 0.06, r * 1.12, 5, -Math.PI / 2);
      break;
    case 'gem':
      poly(ctx, x, y, r * 1.08, 6, 0);
      break;
    case 'diamond':
      poly(ctx, x, y, r * 1.3, 4, -Math.PI / 2);
      break;
    case 'star': {
      const R = r * 1.35;
      const ir = R * 0.47;
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rr = i % 2 ? ir : R;
        const px = x + Math.cos(a) * rr;
        const py = y + Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    }
    case 'cross': {
      const a = r * 1.05;
      const b = r * 0.38;
      const pts = [
        [-b, -a], [b, -a], [b, -b], [a, -b], [a, b], [b, b], [b, a], [-b, a], [-b, b], [-a, b], [-a, -b], [-b, -b],
      ];
      pts.forEach(([px, py], i) => (i ? ctx.lineTo(x + px, y + py) : ctx.moveTo(x + px, y + py)));
      ctx.closePath();
      break;
    }
    case 'wedge': {
      // A quarter-pie slice.
      const R = r * 1.75;
      const cx = x - R * 0.42;
      const cy = y + R * 0.42;
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy - R);
      ctx.arc(cx, cy, R, -Math.PI / 2, 0);
      ctx.closePath();
      break;
    }
  }
}

function poly(ctx: CanvasRenderingContext2D | Path2D, x: number, y: number, R: number, n: number, rot: number) {
  for (let i = 0; i < n; i++) {
    const a = rot + (i * Math.PI * 2) / n;
    const px = x + Math.cos(a) * R;
    const py = y + Math.sin(a) * R;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/** SVG markup for a shape glyph, for DOM UI. */
export function shapeSVG(shape: Shape, size = 18, stroke = 'currentColor', fill = 'none', sw = 2) {
  const p = new SVGPathBuilder();
  shapePath(p as unknown as Path2D, shape, 12, 12, 7);
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24"><path d="${p.d}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/></svg>`;
}

class SVGPathBuilder {
  d = '';
  moveTo(x: number, y: number) {
    this.d += `M${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  lineTo(x: number, y: number) {
    this.d += `L${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  closePath() {
    this.d += 'Z';
  }
  arc(cx: number, cy: number, r: number, a0: number, a1: number) {
    const full = Math.abs(a1 - a0) >= Math.PI * 2 - 1e-6;
    if (full) {
      this.d += `M${cx + r} ${cy}A${r} ${r} 0 1 1 ${cx - r} ${cy}A${r} ${r} 0 1 1 ${cx + r} ${cy}`;
      return;
    }
    const x1 = cx + Math.cos(a1) * r;
    const y1 = cy + Math.sin(a1) * r;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    this.d += `A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }
}
