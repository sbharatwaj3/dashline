import type { World } from '../core/types.ts';
import { CREAM, FELT, INK, paletteFor, type Look } from '../render/look.ts';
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
  c.fillStyle = look.contrast ? '#000' : FELT;
  c.fillRect(0, 0, a.w, a.h);
  c.strokeStyle = look.contrast ? '#fff' : INK;
  c.fillStyle = look.contrast ? '#2b3a86' : pal.wall;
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
  for (let i = from; i < n; i++) {
    const l = w.lines[i];
    const hit = l.kills > 0;
    const age = 0.3 + (0.7 * (i - from + 1)) / (n - from);
    if (hit) strokeTrail(c, l.pts, l.player ? '#ffc857' : look.trail, look.style, 0.3 + 0.4 * age, true, i);
    else {
      c.globalAlpha = 0.5 * age;
      c.strokeStyle = '#f2b8cb';
      c.lineWidth = 2;
      c.setLineDash([8, 8]);
      c.beginPath();
      for (let j = 0; j < l.pts.length; j += 2) c[j ? 'lineTo' : 'moveTo'](l.pts[j], l.pts[j + 1]);
      c.stroke();
      c.setLineDash([]);
    }
  }
  c.globalAlpha = 1;
  for (const m of w.marks.slice(0, Math.ceil(w.marks.length * part)).slice(-400)) {
    c.fillStyle = m.kind === 'boss' ? pal.weak : pal[m.kind];
    c.beginPath();
    c.arc(m.x, m.y, 10, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = INK;
    c.lineWidth = 2;
    c.stroke();
  }
  const p = w.players[0];
  if (part >= 1) {
    c.strokeStyle = CREAM;
    c.lineWidth = 6;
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
    // Cross stitches, bigger and brighter where more was caught.
    const s = size * (0.14 + 0.26 * v), cx = (x + 0.5) * size, cy = (y + 0.5) * size;
    c.strokeStyle = v > 0.86 ? '#ffffff' : hexA(look.trail, 0.2 + v * 0.8);
    c.lineWidth = 3 + 6 * v;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(cx - s, cy - s); c.lineTo(cx + s, cy + s);
    c.moveTo(cx + s, cy - s); c.lineTo(cx - s, cy + s);
    c.stroke();
  }
}
