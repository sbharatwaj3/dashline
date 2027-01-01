import type { World } from '../core/types.ts';
import { paletteFor, type Look } from '../render/look.ts';
import { hexA, strokeTrail } from '../render/renderer.ts';

/** Fit the arena into a small canvas and draw its floor and walls. Returns null without a 2D context. */
function floor(cv: HTMLCanvasElement, w: World, look: Look): CanvasRenderingContext2D | null {
  const c = cv.getContext('2d');
  if (!c) return null;
  const a = w.cfg.arena;
  const width = cv.clientWidth || 600;
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  cv.width = Math.round(width * dpr);
  cv.height = Math.round(((width * a.h) / a.w) * dpr);
  const k = cv.width / a.w;
  c.setTransform(k, 0, 0, k, 0, 0);
  const pal = paletteFor(look);
  c.fillStyle = look.contrast ? '#000' : '#0b1138';
  c.fillRect(0, 0, a.w, a.h);
  c.strokeStyle = pal.wall;
  c.fillStyle = '#1d2a73';
  c.lineWidth = 4;
  for (const r of a.walls) { c.beginPath(); c.roundRect(r.x, r.y, r.w, r.h, 7); c.fill(); c.stroke(); }
  c.strokeStyle = pal.pad;
  for (const p of a.pads) { c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.stroke(); }
  return c;
}

/** Every dash of the run, drawn in order. `part` from 0 to 1 draws the run up to that point. */
export function drawLines(cv: HTMLCanvasElement, w: World, look: Look, part = 1): void {
  const c = floor(cv, w, look);
  if (!c) return;
  const pal = paletteFor(look);
  const n = Math.ceil(w.lines.length * part);
  // Long runs fade their older lines so the map stays readable.
  const from = Math.max(0, n - 400);
  c.lineCap = c.lineJoin = 'round';
  c.globalCompositeOperation = look.contrast ? 'source-over' : 'lighter';
  for (let i = from; i < n; i++) {
    const l = w.lines[i];
    const hit = l.kills > 0;
    const age = 0.3 + (0.7 * (i - from + 1)) / (n - from);
    if (hit) strokeTrail(c, l.pts, l.player ? '#ffc857' : look.trail, 'beam', 0.35 + 0.35 * age, l.kills > 1);
    else {
      c.globalAlpha = 0.5 * age;
      c.strokeStyle = '#8a94c8';
      c.lineWidth = 2;
      c.setLineDash([8, 8]);
      c.beginPath();
      for (let j = 0; j < l.pts.length; j += 2) c[j ? 'lineTo' : 'moveTo'](l.pts[j], l.pts[j + 1]);
      c.stroke();
      c.setLineDash([]);
    }
  }
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
  for (const m of w.marks.slice(0, Math.ceil(w.marks.length * part)).slice(-400)) {
    c.fillStyle = m.kind === 'boss' ? pal.weak : pal[m.kind];
    c.beginPath();
    c.arc(m.x, m.y, 5, 0, Math.PI * 2);
    c.fill();
  }
  const p = w.players[0];
  if (part >= 1) {
    c.strokeStyle = '#ffffff';
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(p.x - 11, p.y - 11); c.lineTo(p.x + 11, p.y + 11);
    c.moveTo(p.x + 11, p.y - 11); c.lineTo(p.x - 11, p.y + 11);
    if (w.over !== 'dead') { c.beginPath(); c.arc(p.x, p.y, 12, 0, Math.PI * 2); }
    c.stroke();
  }
}

/** Where kills happened: one colour that gets brighter with more kills. */
export function drawHeat(cv: HTMLCanvasElement, w: World, look: Look): void {
  const c = floor(cv, w, look);
  if (!c) return;
  const a = w.cfg.arena, size = 50;
  const cols = Math.ceil(a.w / size), rows = Math.ceil(a.h / size);
  const grid = new Float32Array(cols * rows);
  for (const m of w.marks) {
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const d2 = ((x + 0.5) * size - m.x) ** 2 + ((y + 0.5) * size - m.y) ** 2;
      if (d2 < 22500) grid[y * cols + x] += Math.exp(-d2 / 4200);
    }
  }
  const max = Math.max(0.001, ...grid);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const v = grid[y * cols + x] / max;
    if (v < 0.04) continue;
    // Slanted cells, sized and lit by heat.
    const s = size * (0.25 + 0.68 * v), cx = (x + 0.5) * size, cy = (y + 0.5) * size, k = s * 0.18;
    c.fillStyle = v > 0.86 ? '#ffffff' : hexA(look.trail, 0.15 + v * 0.8);
    c.beginPath();
    c.moveTo(cx - s / 2 + k, cy - s / 2); c.lineTo(cx + s / 2 + k, cy - s / 2); c.lineTo(cx + s / 2 - k, cy + s / 2); c.lineTo(cx - s / 2 - k, cy + s / 2);
    c.fill();
  }
}
