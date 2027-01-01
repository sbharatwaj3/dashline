import { CHARGE, RADIUS, TUNE } from '../core/constants.ts';
import { BOSSES, isAngry } from '../core/bosses.ts';
import { tracePath } from '../core/dash.ts';
import { clamp, lerp, TAU } from '../core/geom.ts';
import { multiplier } from '../core/scoring.ts';
import type { Boss, GameEvent, World } from '../core/types.ts';
import { DEFAULT_LOOK, paletteFor, type Look, type Palette, type TrailStyle } from './look.ts';
import { drawEnemy } from './shapes.ts';

type Ctx = CanvasRenderingContext2D;
interface Shard { x: number; y: number; vx: number; vy: number; a: number; va: number; size: number; life: number; max: number; color: string }
interface Trail { pts: number[]; t: number; color: string; style: TrailStyle; hot: boolean; live: boolean; player: number; seed: number }
interface Ring { x: number; y: number; t: number; max: number; from: number; to: number; color: string; width: number }
interface Floater { x: number; y: number; t: number; max: number; text: string; color: string; size: number }

export interface Aim { angle: number; show: boolean }
export interface DrawOptions {
  aims?: readonly Aim[];
  /** Ghost spark of a past run. */
  ghost?: { x: number; y: number } | null;
  alpha?: number;
  /** Hide numbers and aim lines (title screen). */
  ambient?: boolean;
}

const TRAIL_LIFE = 2.6;
const MAX_SHARDS = 420;
export const P2_COLOR = '#ffc857';

/** Draws the world. Reads game state and events; never changes them. */
export class Renderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: Ctx | null;
  private look: Look = DEFAULT_LOOK;
  private pal: Palette = paletteFor(DEFAULT_LOOK);
  private vw = 1;
  private vh = 1;
  private dpr = 1;
  scale = 1;
  camX = 600;
  camY = 400;
  private shards: Shard[] = [];
  private trails: Trail[] = [];
  private rings: Ring[] = [];
  private floaters: Floater[] = [];
  private shake = 0;
  private heat = 0;
  private slow = 0;
  private clock = 0;
  private chainPop = 0;
  private padHit: number[] = [];
  private sprites = new Map<string, HTMLCanvasElement>();
  private dark: HTMLCanvasElement | null = null;
  private edge: { key: string; cv: HTMLCanvasElement } | null = null;
  private floor: { key: string; cv: HTMLCanvasElement } | null = null;
  /** Lowered automatically when frames run long. */
  private quality = 1;
  private slowFrames = 0;
  /** Extra room kept for the HUD at the top, in CSS pixels. */
  topInset = 0;
  /** Room kept for a panel at the bottom, in CSS pixels. */
  bottomInset = 0;
  /** Always show the whole arena, however small (replay windows). */
  fitAll = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
  }

  setLook(l: Look): void {
    this.look = l;
    this.pal = paletteFor(l);
    this.edge = null;
    this.floor = null;
  }

  reset(): void {
    this.shards = [];
    this.trails = [];
    this.rings = [];
    this.floaters = [];
    this.padHit = [];
    this.shake = this.heat = this.slow = 0;
    this.camX = -1;
  }

  resize(w: number, h: number, dpr: number): void {
    this.vw = Math.max(1, w);
    this.vh = Math.max(1, h);
    this.dpr = Math.min(2, dpr) * this.quality;
    const pw = Math.round(this.vw * this.dpr), ph = Math.round(this.vh * this.dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
      this.edge = null;
      this.floor = null;
    }
  }

  /** Frame-time watchdog: drop resolution a little rather than drop frames. */
  watch(frameMs: number): void {
    if (frameMs > 21 && frameMs < 200) this.slowFrames++;
    else this.slowFrames = Math.max(0, this.slowFrames - 0.5);
    if (this.slowFrames > 45 && this.quality > 0.55) {
      this.quality -= 0.15;
      this.slowFrames = 0;
      this.resize(this.vw, this.vh, this.dprWanted);
    }
  }
  dprWanted = 1;

  toScreen(x: number, y: number): { x: number; y: number } {
    return { x: (x - this.camX) * this.scale + this.vw / 2, y: (y - this.camY) * this.scale + (this.vh + this.topInset - this.bottomInset) / 2 };
  }

  private trailColor(player: number): string {
    return player === 1 ? P2_COLOR : this.look.trail;
  }

  /** Turn game events into sparks, rings and shakes. */
  consume(events: readonly GameEvent[], w: World): void {
    const calm = this.look.calm;
    for (const e of events) {
      switch (e.type) {
        case 'dash':
          this.trails.push({ pts: [e.x, e.y], t: 0, color: this.trailColor(e.player), style: e.player ? 'beam' : this.look.style, hot: false, live: true, player: e.player, seed: w.tick });
          this.burst(e.x, e.y, this.trailColor(e.player), 5, 190, e.angle + Math.PI, 0.9, 5);
          break;
        case 'kill': {
          const color = this.pal[e.kind];
          this.burst(e.x, e.y, color, calm ? 8 : 15 + Math.min(10, e.multi * 3), 430, Math.atan2(e.dy, e.dx), 1.5, 10);
          this.burst(e.x, e.y, '#ffffff', calm ? 2 : 5, 560, Math.atan2(e.dy, e.dx), 0.5, 6);
          this.ring(e.x, e.y, 14, 62 + Math.min(40, e.chain), color, 0.35, 5);
          this.bump(3.5 + e.multi * 1.6);
          this.chainPop = 1;
          const t = this.lastTrail(e.player);
          if (t) t.hot = true;
          const note = e.close ? 'CLOSE! ' : '';
          this.float(e.x, e.y - 24, `${note}+${e.points.toLocaleString('en-US')}`, e.close ? '#ffffff' : color, e.close ? 21 : 16);
          break;
        }
        case 'weak':
          this.burst(e.x, e.y, this.pal.weak, calm ? 10 : 26, 520, 0, TAU, 11);
          this.ring(e.x, e.y, 10, 130, this.pal.weak, 0.5, 7);
          this.float(e.x, e.y - 30, `+${e.points.toLocaleString('en-US')}`, this.pal.weak, 22);
          this.bump(8);
          this.chainPop = 1;
          break;
        case 'bossRound':
          this.burst(e.x, e.y, this.pal.boss, calm ? 8 : 30, 560, 0, TAU, 14);
          this.ring(e.x, e.y, 50, 300, this.pal.boss, 0.7, 9);
          this.float(e.x, e.y - 90, `ROUND ${e.round + 1}`, '#ffffff', 30);
          this.bump(14);
          break;
        case 'bossDead':
          for (let i = 0; i < 4; i++) this.burst(e.x + (i % 2 ? 30 : -30), e.y + (i > 1 ? 30 : -30), i % 2 ? this.pal.boss : '#ffffff', calm ? 8 : 26, 640, 0, TAU, 20);
          for (let i = 0; i < 3; i++) this.ring(e.x, e.y, 20, 260 + i * 120, this.pal.boss, 0.7 + i * 0.2, 8);
          this.bump(22);
          break;
        case 'slice':
          this.burst(e.x, e.y, this.pal.orb, 8, 260, 0, TAU, 4);
          this.ring(e.x, e.y, 6, 40, this.pal.orb, 0.3, 3);
          this.float(e.x, e.y - 18, `+${e.points}`, this.pal.orb, 15);
          break;
        case 'multi':
          this.float(e.x, e.y - 48, `${e.n} IN ONE`, '#ffffff', 22 + Math.min(14, e.n * 2));
          break;
        case 'block':
          this.burst(e.x, e.y, '#cfe4ff', 10, 360, 0, TAU, 5);
          this.ring(e.x, e.y, 6, 46, this.pal.shield, 0.28, 6);
          this.float(e.x, e.y - 30, 'BLOCKED', this.pal.shield, 16);
          this.bump(6);
          break;
        case 'pad':
          this.padHit[e.pad] = 1;
          this.ring(e.x, e.y, 20, 90, this.pal.pad, 0.4, 6);
          this.bump(2);
          break;
        case 'land': {
          const t = this.lastTrail(e.player);
          const p = w.players[e.player];
          if (t) { t.live = false; t.pts.push(p.x, p.y); }
          this.ring(p.x, p.y, 8, e.hit ? 42 : 26, e.hit ? this.trailColor(e.player) : '#8a94c8', 0.3, 3);
          break;
        }
        case 'grounded':
          if (e.chain >= 5) { const p = w.players[e.player]; this.float(p.x, p.y - 52, `GROUNDED AT ${e.chain}`, '#aab4e6', 16); }
          break;
        case 'ready': {
          const p = w.players[e.player];
          this.ring(p.x, p.y, 34, 14, this.trailColor(e.player), 0.25, 3);
          break;
        }
        case 'shieldEarned': {
          const p = w.players[e.player];
          this.ring(p.x, p.y, 12, 120, '#ffffff', 0.7, 6);
          this.float(p.x, p.y - 64, 'SECOND CHANCE EARNED', '#ffffff', 20);
          break;
        }
        case 'shieldUsed':
          this.ring(e.x, e.y, 20, 290, '#ffffff', 0.6, 10);
          this.burst(e.x, e.y, '#ffffff', calm ? 8 : 24, 500, 0, TAU, 8);
          if (!w.cfg.invincible) this.float(e.x, e.y - 50, 'SAVED', '#ffffff', 26);
          this.bump(16);
          break;
        case 'tag':
          this.ring(e.x, e.y, 14, 120, this.trailColor(e.player), 0.5, 8);
          this.float(e.x, e.y - 30, 'TAGGED', this.trailColor(e.player), 24);
          this.bump(12);
          break;
        case 'death':
          this.burst(e.x, e.y, this.trailColor(e.player), calm ? 12 : 44, 560, 0, TAU, 9);
          this.ring(e.x, e.y, 8, 200, this.trailColor(e.player), 0.8, 9);
          this.bump(20);
          break;
        case 'spawn':
          this.ring(e.x, e.y, 34, 12, this.pal[e.kind], 0.25, 3);
          break;
        default:
          break;
      }
    }
  }

  private lastTrail(player: number): Trail | null {
    for (let i = this.trails.length - 1; i >= 0; i--) if (this.trails[i].player === player) return this.trails[i];
    return null;
  }
  private bump(n: number): void {
    if (this.look.shake && !this.look.calm) this.shake = Math.min(26, Math.max(this.shake, n));
  }
  private ring(x: number, y: number, from: number, to: number, color: string, max: number, width: number): void {
    if (this.rings.length < 80) this.rings.push({ x, y, t: 0, max, from, to, color, width });
  }
  private float(x: number, y: number, text: string, color: string, size: number): void {
    if (this.floaters.length > 24) this.floaters.shift();
    this.floaters.push({ x, y, t: 0, max: 0.9, text, color, size });
  }
  private burst(x: number, y: number, color: string, n: number, speed: number, dir: number, spread: number, size: number): void {
    for (let i = 0; i < n; i++) {
      if (this.shards.length >= MAX_SHARDS) this.shards.shift();
      const a = dir + (Math.random() - 0.5) * spread * 2;
      const s = speed * (0.25 + Math.random() * 0.85);
      const life = 0.35 + Math.random() * 0.55;
      this.shards.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, a: Math.random() * TAU, va: (Math.random() - 0.5) * 18, size: size * (0.5 + Math.random() * 0.8), life, max: life, color });
    }
  }

  /** Advance effects by real seconds. Shards slow down with the world so bullet time feels thick. */
  update(dt: number, w: World): void {
    this.clock += dt;
    const world = dt * (w.hitstop > 0 ? 0.12 : lerp(0.35, 1, w.scale));
    for (const s of this.shards) {
      s.life -= world;
      s.x += s.vx * world;
      s.y += s.vy * world;
      const f = Math.exp(-3.4 * world);
      s.vx *= f;
      s.vy *= f;
      s.a += s.va * world;
    }
    this.shards = this.shards.filter((s) => s.life > 0);
    for (const r of this.rings) r.t += dt;
    this.rings = this.rings.filter((r) => r.t < r.max);
    for (const f of this.floaters) { f.t += dt; f.y -= 34 * dt; }
    this.floaters = this.floaters.filter((f) => f.t < f.max);
    for (const t of this.trails) {
      if (t.live) { const p = w.players[t.player]; t.pts.push(p.x, p.y); if (!p.dashing) t.live = false; }
      else t.t += world;
    }
    this.trails = this.trails.filter((t) => t.t < TRAIL_LIFE);
    this.shake *= Math.exp(-11 * dt);
    this.chainPop *= Math.exp(-9 * dt);
    for (let i = 0; i < this.padHit.length; i++) this.padHit[i] = (this.padHit[i] ?? 0) * Math.exp(-6 * dt);
    const chain = Math.max(...w.players.map((p) => p.chain));
    this.heat += (clamp(chain / 30, 0, 1) - this.heat) * Math.min(1, dt * 7);
    this.slow += ((w.scale < 1 ? 1 : 0) - this.slow) * Math.min(1, dt * 16);
  }

  private glow(color: string): HTMLCanvasElement {
    let s = this.sprites.get(color);
    if (!s) {
      s = document.createElement('canvas');
      s.width = s.height = 64;
      const c = s.getContext('2d');
      if (c) {
        const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
        g.addColorStop(0, hexA(color, 0.85));
        g.addColorStop(0.3, hexA(color, 0.32));
        g.addColorStop(1, hexA(color, 0));
        c.fillStyle = g;
        c.fillRect(0, 0, 64, 64);
      }
      this.sprites.set(color, s);
    }
    return s;
  }
  private blob(c: Ctx, color: string, x: number, y: number, r: number, a: number): void {
    if (this.look.contrast) return;
    c.globalAlpha = a;
    c.drawImage(this.glow(color), x - r, y - r, r * 2, r * 2);
  }

  draw(w: World, o: DrawOptions = {}): void {
    const c = this.ctx;
    if (!c) return;
    const alpha = o.alpha ?? 1;
    const L = this.look;
    const p0 = w.players[0];
    // Camera: show the whole arena if it is big enough to read, otherwise follow the spark.
    const availH = this.vh - this.topInset - this.bottomInset;
    // Replay windows zoom in when the walls close.
    const show = this.fitAll ? w.bounds : w.cfg.arena;
    const fit = Math.min(this.vw / (show.w + 36), availH / (show.h + 36));
    this.scale = this.fitAll ? fit : Math.max(fit, Math.min(0.66, Math.max(this.vw, availH) / 900));
    const halfW = this.vw / 2 / this.scale, halfH = availH / 2 / this.scale;
    const px = lerp(p0.px, p0.x, alpha), py = lerp(p0.py, p0.y, alpha);
    const focusX = w.players.length === 2 ? (px + w.players[1].x) / 2 : px;
    const focusY = w.players.length === 2 ? (py + w.players[1].y) / 2 : py;
    const b = w.bounds;
    const tx = this.fitAll ? b.x + b.w / 2 : halfW * 2 >= w.cfg.arena.w + 30 ? w.cfg.arena.w / 2 : clamp(focusX, Math.min(b.x - 26 + halfW, w.cfg.arena.w / 2), Math.max(b.x + b.w + 26 - halfW, w.cfg.arena.w / 2));
    const ty = this.fitAll ? b.y + b.h / 2 : halfH * 2 >= w.cfg.arena.h + 30 ? w.cfg.arena.h / 2 : clamp(focusY, Math.min(b.y - 26 + halfH, w.cfg.arena.h / 2), Math.max(b.y + b.h + 26 - halfH, w.cfg.arena.h / 2));
    if (this.camX < 0) { this.camX = tx; this.camY = ty; }
    this.camX += (tx - this.camX) * 0.16;
    this.camY += (ty - this.camY) * 0.16;

    const k = this.scale * this.dpr;
    const sh = this.shake;
    const ox = (Math.random() - 0.5) * sh, oy = (Math.random() - 0.5) * sh;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.fillStyle = L.contrast ? '#000000' : '#050822';
    c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    c.setTransform(k, 0, 0, k, (this.vw / 2) * this.dpr - this.camX * k + ox * this.dpr, ((this.vh + this.topInset - this.bottomInset) / 2) * this.dpr - this.camY * k + oy * this.dpr);

    this.drawFloor(c, w, k);
    if (!o.ambient) this.drawChain(c, w);
    this.drawPads(c, w);
    this.drawTrails(c);
    this.drawPending(c, w);
    for (const r of this.rings) this.drawRing(c, r);

    const isDark = w.cfg.arena.twists.includes('dark');
    if (!isDark) this.drawActors(c, w, alpha);
    else {
      this.drawActors(c, w, alpha);
      this.drawDarkness(c, w, px, py);
      // Glints so nothing in the dark is unfair.
      c.globalCompositeOperation = 'lighter';
      for (const e of w.enemies) this.blob(c, this.pal[e.kind], lerp(e.px, e.x, alpha), lerp(e.py, e.y, alpha), e.r * 1.5, L.contrast ? 1 : 0.5);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
      for (const e of w.enemies) { c.fillStyle = this.pal[e.kind]; c.globalAlpha = 0.9; c.beginPath(); c.arc(lerp(e.px, e.x, alpha), lerp(e.py, e.y, alpha), 3.2, 0, TAU); c.fill(); }
    }
    this.drawShards(c);

    if (this.slow > 0.02) {
      // Bullet time: cool the world down, keep the spark hot.
      c.globalAlpha = this.slow * (L.contrast ? 0.15 : 0.3);
      c.fillStyle = '#1a2a8c';
      c.globalCompositeOperation = L.contrast ? 'source-over' : 'overlay';
      c.fillRect(b.x, b.y, b.w, b.h);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
    }

    if (o.ghost) this.drawGhost(c, o.ghost);
    if (!o.ambient) w.players.forEach((_, i) => { const a = o.aims?.[i]; if (a?.show) this.drawAim(c, w, i, a.angle); });
    w.players.forEach((_, i) => this.drawPlayer(c, w, i, alpha));
    if (!o.ambient) this.drawFloaters(c);
    c.globalAlpha = 1;

    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (!o.ambient) this.drawArrows(c, w);
    if (this.heat > 0.02) this.drawEdge(c);
  }

  private drawFloor(c: Ctx, w: World, k: number): void {
    const a = w.cfg.arena, b = w.bounds, L = this.look;
    const key = `${a.layout}${a.w}${a.walls.length}${a.walls[0]?.x}${L.contrast}${Math.min(2, Math.max(0.5, k)).toFixed(1)}`;
    if (this.floor?.key !== key) {
      const q = Math.min(1.4, Math.max(0.6, k));
      const cv = document.createElement('canvas');
      cv.width = Math.round(a.w * q);
      cv.height = Math.round(a.h * q);
      const f = cv.getContext('2d');
      if (f) {
        f.scale(q, q);
        if (L.contrast) { f.fillStyle = '#04061a'; f.fillRect(0, 0, a.w, a.h); }
        else {
          const g = f.createRadialGradient(a.w / 2, a.h / 2, 60, a.w / 2, a.h / 2, 720);
          g.addColorStop(0, '#131c52');
          g.addColorStop(1, '#090e30');
          f.fillStyle = g;
          f.fillRect(0, 0, a.w, a.h);
        }
        // Small slanted ticks instead of a grid: they read as speed, not as a spreadsheet.
        f.strokeStyle = L.contrast ? 'rgba(255,255,255,0.10)' : 'rgba(120,145,255,0.13)';
        f.lineWidth = 2;
        f.beginPath();
        for (let y = 50; y < a.h; y += 50) for (let x = (y / 50) % 2 ? 25 : 50; x < a.w; x += 50) { f.moveTo(x - 4, y + 4); f.lineTo(x + 4, y - 4); }
        f.stroke();
        for (const r of a.walls) {
          f.fillStyle = L.contrast ? '#2b3a86' : '#1d2a73';
          f.strokeStyle = L.contrast ? '#ffffff' : this.pal.wall;
          f.lineWidth = 3;
          f.beginPath();
          f.roundRect(r.x, r.y, r.w, r.h, 7);
          f.fill();
          f.stroke();
          f.save();
          f.clip();
          f.globalAlpha = 0.25;
          f.beginPath();
          for (let i = -r.h; i < r.w; i += 16) { f.moveTo(r.x + i, r.y + r.h); f.lineTo(r.x + i + r.h, r.y); }
          f.stroke();
          f.restore();
        }
      }
      this.floor = { key, cv };
    }
    const cv = this.floor.cv;
    if (cv.width) c.drawImage(cv, 0, 0, a.w, a.h);
    if (b.w < a.w - 0.5) {
      c.fillStyle = L.contrast ? '#000' : 'rgba(5,8,34,0.93)';
      c.fillRect(0, 0, a.w, b.y);
      c.fillRect(0, b.y + b.h, a.w, a.h - b.y - b.h);
      c.fillRect(0, b.y, b.x, b.h);
      c.fillRect(b.x + b.w, b.y, a.w - b.x - b.w, b.h);
    }
    const closing = a.twists.includes('shrink');
    c.strokeStyle = closing ? this.pal.drifter : L.contrast ? '#fff' : mix(this.pal.wall, this.look.trail, this.heat);
    c.globalAlpha = 0.25;
    c.lineWidth = 10;
    c.strokeRect(b.x, b.y, b.w, b.h);
    c.globalAlpha = 1;
    c.lineWidth = 3;
    c.strokeRect(b.x, b.y, b.w, b.h);
  }

  /** The chain count lives on the floor, so you never look away to read it. */
  private drawChain(c: Ctx, w: World): void {
    if (w.players.length === 2) return;
    const p = w.players[0];
    if (p.chain < 2) return;
    const b = w.bounds;
    // On followed cameras keep it in view.
    const x = clamp(w.cfg.arena.w / 2, this.camX - this.vw / 2 / this.scale + 150, this.camX + this.vw / 2 / this.scale - 150);
    const y = b.y + b.h / 2;
    const size = (210 + Math.min(70, p.chain * 2)) * (1 + this.chainPop * 0.14);
    c.save();
    c.translate(x, y);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `italic 800 ${size}px Kanit, sans-serif`;
    c.fillStyle = mix('#3a4db8', this.look.trail, 0.25 + this.heat * 0.75);
    c.globalAlpha = (this.look.contrast ? 0.3 : 0.17) + this.heat * 0.14 + this.chainPop * 0.14;
    c.fillText(String(p.chain), 0, 0);
    c.font = `italic 700 38px Kanit, sans-serif`;
    c.globalAlpha += 0.16;
    c.fillText(`x${multiplier(p.chain).toFixed(1)}`, 0, size * 0.46);
    c.restore();
  }

  private drawPads(c: Ctx, w: World): void {
    w.cfg.arena.pads.forEach((p, i) => {
      const hit = this.padHit[i] ?? 0;
      const r = p.r * (1 + hit * 0.28);
      c.globalCompositeOperation = 'lighter';
      this.blob(c, this.pal.pad, p.x, p.y, r * 2.3, 0.4 + hit * 0.6);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
      c.strokeStyle = this.pal.pad;
      c.fillStyle = '#0c2a3a';
      c.lineWidth = 4;
      c.beginPath();
      c.arc(p.x, p.y, r, 0, TAU);
      c.fill();
      c.stroke();
      // Chevrons pointing out on every side: "you will be thrown".
      c.lineWidth = 3;
      for (let j = 0; j < 4; j++) {
        const a = (j * TAU) / 4 + Math.PI / 4;
        const x = p.x + Math.cos(a) * r * 0.5, y = p.y + Math.sin(a) * r * 0.5;
        c.beginPath();
        c.moveTo(x + Math.cos(a + 2.4) * 8, y + Math.sin(a + 2.4) * 8);
        c.lineTo(x, y);
        c.lineTo(x + Math.cos(a - 2.4) * 8, y + Math.sin(a - 2.4) * 8);
        c.stroke();
      }
    });
  }

  private drawTrails(c: Ctx): void {
    if (!this.trails.length) return;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.globalCompositeOperation = this.look.contrast ? 'source-over' : 'lighter';
    for (const t of this.trails) {
      const life = 1 - t.t / TRAIL_LIFE;
      strokeTrail(c, t.pts, t.color, t.style, life, t.hot, t.seed + t.t * 30);
    }
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
  }

  private drawPending(c: Ctx, w: World): void {
    for (const s of w.pending) {
      const k = clamp(1 - s.t / TUNE.spawnWarn, 0, 1);
      if (k <= 0) continue;
      const r = RADIUS[s.kind];
      c.save();
      c.translate(s.x, s.y);
      c.globalAlpha = 0.2 + k * 0.5;
      drawEnemy(c, s.kind, r * (0.4 + k * 0.6), 0, this.pal[s.kind], this.clock, null, 2);
      c.strokeStyle = this.pal[s.kind];
      c.lineWidth = 2;
      c.setLineDash([7, 8]);
      c.lineDashOffset = this.clock * 30;
      c.beginPath();
      c.arc(0, 0, r + 30 * (1 - k) + 6, 0, TAU);
      c.stroke();
      c.restore();
    }
  }

  private drawRing(c: Ctx, r: Ring): void {
    const k = r.t / r.max;
    const e = 1 - (1 - k) ** 3;
    c.globalAlpha = (1 - k) * 0.9;
    c.strokeStyle = r.color;
    c.lineWidth = r.width * (1 - k) + 0.5;
    c.beginPath();
    c.arc(r.x, r.y, Math.max(0.1, lerp(r.from, r.to, e)), 0, TAU);
    c.stroke();
    c.globalAlpha = 1;
  }

  private drawActors(c: Ctx, w: World, alpha: number): void {
    // Warnings first, under the shapes.
    for (const e of w.enemies) {
      if (e.kind === 'charger' && e.state === 1) {
        const len = CHARGE.speed * CHARGE.rush;
        const k = 1 - e.timer / CHARGE.windup;
        c.save();
        c.translate(e.x, e.y);
        c.rotate(e.facing);
        c.globalAlpha = 0.14 + 0.16 * k;
        c.fillStyle = this.pal.charger;
        c.fillRect(0, -e.r, len * k, e.r * 2);
        c.globalAlpha = 0.8;
        c.strokeStyle = this.pal.charger;
        c.lineWidth = 2;
        c.setLineDash([14, 10]);
        c.strokeRect(0, -e.r, len, e.r * 2);
        c.restore();
      } else if (e.kind === 'magnet') {
        c.strokeStyle = this.pal.magnet;
        c.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          const k = 1 - ((this.clock * 0.45 + i / 3) % 1);
          c.globalAlpha = 0.3 * (1 - k) + 0.05;
          c.beginPath();
          c.arc(e.x, e.y, 24 + k * (TUNE.magnetRange - 24), 0, TAU);
          c.stroke();
        }
      }
    }
    c.globalCompositeOperation = 'lighter';
    for (const e of w.enemies) this.blob(c, this.pal[e.kind], lerp(e.px, e.x, alpha), lerp(e.py, e.y, alpha), e.r * 2.5, 0.42);
    for (const o of w.orbs) this.blob(c, this.pal.turret, lerp(o.px, o.x, alpha), lerp(o.py, o.y, alpha), 26, 0.8);
    c.globalCompositeOperation = 'source-over';
    for (const e of w.enemies) {
      c.save();
      c.translate(lerp(e.px, e.x, alpha), lerp(e.py, e.y, alpha));
      const pop = e.age < 0.2 ? 1 + (0.2 - e.age) * 1.6 : 1;
      if (pop !== 1) c.scale(pop, pop);
      c.globalAlpha = e.harmless > 0 ? 0.65 : 1;
      drawEnemy(c, e.kind, e.r, e.facing, this.pal[e.kind], this.clock, e, this.look.contrast ? 4 : 3);
      c.restore();
    }
    c.globalAlpha = 1;
    for (const o of w.orbs) {
      const x = lerp(o.px, o.x, alpha), y = lerp(o.py, o.y, alpha);
      c.fillStyle = this.pal.orb;
      c.beginPath();
      c.arc(x, y, TUNE.orbR, 0, TAU);
      c.fill();
      c.strokeStyle = '#1a1040';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(x, y, TUNE.orbR * 0.5, 0, TAU);
      c.stroke();
    }
    if (w.boss) this.drawBoss(c, w.boss, alpha);
  }

  private drawBoss(c: Ctx, b: Boss, alpha: number): void {
    const x = lerp(b.px, b.x, alpha), y = lerp(b.py, b.y, alpha);
    const color = this.pal.boss;
    const grow = b.intro > 0 && b.round === 0 ? clamp(1 - b.intro / 1.4, 0.05, 1) : 1;
    c.globalCompositeOperation = 'lighter';
    this.blob(c, color, x, y, b.r * 3 * grow, 0.5);
    c.globalCompositeOperation = 'source-over';
    c.save();
    c.translate(x, y);
    c.scale(grow, grow);
    c.globalAlpha = b.intro > 0 ? 0.55 : 1;
    if (b.kind === 'lodestone') {
      c.strokeStyle = this.pal.magnet;
      c.lineWidth = 2;
      for (let i = 0; i < 4; i++) { const k = 1 - ((this.clock * 0.35 + i / 4) % 1); c.globalAlpha = 0.25 * (1 - k); c.beginPath(); c.arc(0, 0, b.r + k * 270, 0, TAU); c.stroke(); }
      c.globalAlpha = 1;
    }
    if (b.state === 1) {
      c.save();
      c.rotate(Math.atan2(b.dirY, b.dirX));
      c.globalAlpha = 0.25;
      c.fillStyle = color;
      c.fillRect(0, -b.r, 330 * 0.7 + b.r, b.r * 2);
      c.restore();
    }
    c.rotate(b.angle);
    // Arms out to every weak point.
    c.strokeStyle = color;
    c.lineWidth = 5;
    c.globalAlpha *= 0.55;
    c.beginPath();
    b.weak.forEach((p, i) => { if (i >= b.next) { c.moveTo(Math.cos(p.a) * b.r * 0.8, Math.sin(p.a) * b.r * 0.8); c.lineTo(Math.cos(p.a) * (p.d - p.r), Math.sin(p.a) * (p.d - p.r)); } });
    c.stroke();
    c.globalAlpha = 1;
    const n = BOSSES[b.kind].points;
    const sides = b.kind === 'bulwark' ? 3 : b.kind === 'pinwheel' ? 5 : b.kind === 'lodestone' ? 0 : 8;
    c.fillStyle = '#120a30';
    c.lineWidth = 7;
    c.lineJoin = 'round';
    c.beginPath();
    if (!sides) c.arc(0, 0, b.r, 0, TAU);
    else for (let i = 0; i < sides * 2; i++) {
      const a = (i * Math.PI) / sides;
      const r = b.kind === 'pinwheel' ? (i % 2 ? b.r * 0.62 : b.r) : i % 2 ? b.r * Math.cos(Math.PI / sides) * 0.98 : b.r;
      c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
    }
    c.closePath();
    c.fill();
    c.stroke();
    c.lineWidth = 3;
    c.globalAlpha = 0.6;
    c.beginPath();
    c.arc(0, 0, b.r * 0.42, 0, TAU);
    c.stroke();
    c.globalAlpha = 1;
    c.fillStyle = isAngry(b) ? '#fff' : color;
    c.beginPath();
    c.arc(0, 0, b.r * (0.18 + 0.04 * Math.sin(this.clock * 5)), 0, TAU);
    c.fill();
    c.restore();
    // Weak points: the next one burns bright and shows its number; later ones wait dim.
    for (let i = b.next; i < n; i++) {
      const p = b.weak[i];
      const wx = x + Math.cos(b.angle + p.a) * p.d * grow, wy = y + Math.sin(b.angle + p.a) * p.d * grow;
      const live = i === b.next && b.intro <= 0;
      if (live) {
        c.globalCompositeOperation = 'lighter';
        this.blob(c, this.pal.weak, wx, wy, 62 + Math.sin(this.clock * 8) * 8, 0.95);
        c.globalCompositeOperation = 'source-over';
      }
      c.globalAlpha = live ? 1 : 0.6;
      c.fillStyle = live ? this.pal.weak : '#1b2258';
      c.strokeStyle = live ? '#ffffff' : '#6b78c4';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(wx, wy, p.r * (live ? 1 : 0.72), 0, TAU);
      c.fill();
      c.stroke();
      c.fillStyle = live ? '#1a1240' : '#aab4ee';
      c.font = `700 ${live ? 22 : 15}px Kanit, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(String(i + 1), wx, wy + 1);
    }
    c.globalAlpha = 1;
  }

  private drawDarkness(c: Ctx, w: World, px: number, py: number): void {
    const a = w.cfg.arena;
    const q = 0.25;
    if (!this.dark) { this.dark = document.createElement('canvas'); this.dark.width = a.w * q; this.dark.height = a.h * q; }
    const d = this.dark.getContext('2d');
    if (!d) return;
    d.setTransform(q, 0, 0, q, 0, 0);
    d.globalCompositeOperation = 'source-over';
    d.globalAlpha = 1;
    d.clearRect(0, 0, a.w, a.h);
    d.fillStyle = this.look.contrast ? 'rgba(0,0,0,0.6)' : 'rgba(3,5,24,0.95)';
    d.fillRect(0, 0, a.w, a.h);
    d.globalCompositeOperation = 'destination-out';
    const light = this.glow('#ffffff');
    const shine = (x: number, y: number, r: number, k: number): void => { d.globalAlpha = k; d.drawImage(light, x - r, y - r, r * 2, r * 2); };
    for (let i = 0; i < 2; i++) shine(px, py, 190, 1);
    for (const t of this.trails) {
      const life = 1 - t.t / TRAIL_LIFE;
      for (let i = 0; i < t.pts.length; i += 8) shine(t.pts[i], t.pts[i + 1], 120, life * 0.6);
    }
    for (const r of this.rings) shine(r.x, r.y, r.to * 1.4, 1 - r.t / r.max);
    for (const o of w.orbs) shine(o.x, o.y, 60, 0.9);
    for (const e of w.enemies) if (e.kind === 'charger' && (e.state === 1 || e.state === 2)) shine(e.x, e.y, 90, 1);
    c.globalAlpha = 1;
    c.drawImage(this.dark, 0, 0, a.w, a.h);
  }

  private drawShards(c: Ctx): void {
    c.globalCompositeOperation = this.look.contrast ? 'source-over' : 'lighter';
    for (const s of this.shards) {
      const k = s.life / s.max;
      c.globalAlpha = k;
      c.fillStyle = s.color;
      const cos = Math.cos(s.a) * s.size, sin = Math.sin(s.a) * s.size;
      // Thin triangles, like broken glass.
      c.beginPath();
      c.moveTo(s.x + cos, s.y + sin);
      c.lineTo(s.x - cos * 0.6 - sin * 0.45, s.y - sin * 0.6 + cos * 0.45);
      c.lineTo(s.x - cos * 0.5 + sin * 0.3, s.y - sin * 0.5 - cos * 0.3);
      c.fill();
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }

  private drawAim(c: Ctx, w: World, i: number, angle: number): void {
    const p = w.players[i];
    if (!p.alive || p.dashing || w.over) return;
    const color = this.trailColor(i);
    const ready = p.cooldown <= 0 && p.stun <= 0;
    const pts = tracePath(w, p.x, p.y, angle);
    const ex = pts[pts.length - 2], ey = pts[pts.length - 1];
    c.save();
    c.strokeStyle = ready ? color : '#7a86c2';
    c.globalAlpha = ready ? 0.9 : 0.35;
    c.lineWidth = 3;
    c.lineCap = 'round';
    c.setLineDash([2, 13]);
    c.lineDashOffset = -this.clock * (ready ? 60 : 0);
    c.beginPath();
    c.moveTo(pts[0], pts[1]);
    for (let j = 2; j < pts.length; j += 2) c.lineTo(pts[j], pts[j + 1]);
    c.stroke();
    c.setLineDash([]);
    c.lineWidth = 2.5;
    c.beginPath();
    c.arc(ex, ey, 13, 0, TAU);
    c.stroke();
    if (ready) {
      // Corner marks on everything this line would cut.
      for (const e of w.enemies) {
        for (let j = 0; j < pts.length; j += 4) {
          if (Math.hypot(pts[j] - e.x, pts[j + 1] - e.y) > e.r + TUNE.hitR) continue;
          const r = e.r + 9;
          c.strokeStyle = '#ffffff';
          c.globalAlpha = 0.85;
          c.beginPath();
          for (let q = 0; q < 4; q++) { const a = (q * TAU) / 4 + Math.PI / 4; c.moveTo(e.x + Math.cos(a - 0.3) * r, e.y + Math.sin(a - 0.3) * r); c.arc(e.x, e.y, r, a - 0.3, a + 0.3); }
          c.stroke();
          break;
        }
      }
    }
    c.restore();
  }

  private drawPlayer(c: Ctx, w: World, i: number, alpha: number): void {
    const p = w.players[i];
    if (!p.alive) return;
    const x = lerp(p.px, p.x, alpha), y = lerp(p.py, p.y, alpha);
    const color = this.trailColor(i);
    const blink = p.iframes > 0.2 && Math.sin(this.clock * 40) > 0.2;
    c.globalCompositeOperation = 'lighter';
    this.blob(c, color, x, y, 46 + this.heat * 30 + Math.sin(this.clock * 6) * 3, 0.95);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = p.stun > 0 ? 0.5 : blink ? 0.45 : 1;
    c.save();
    c.translate(x, y);
    if (p.dashing) { c.rotate(Math.atan2(p.dy, p.dx)); c.scale(1.9, 0.62); }
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(0, 0, TUNE.playerR, 0, TAU);
    c.fill();
    c.strokeStyle = color;
    c.lineWidth = 3.5;
    c.stroke();
    c.restore();
    c.globalAlpha = 1;
    if (p.shield) {
      c.strokeStyle = '#ffffff';
      c.lineWidth = 2.5;
      c.beginPath();
      for (let j = 0; j < 6; j++) { const a = this.clock * 0.9 + (j * TAU) / 6; c[j ? 'lineTo' : 'moveTo'](x + Math.cos(a) * 22, y + Math.sin(a) * 22); }
      c.closePath();
      c.stroke();
    }
    if (p.cooldown > 0 && !p.dashing) {
      // Recharge ring fills up.
      const k = 1 - p.cooldown / TUNE.recharge;
      c.lineWidth = 5;
      c.strokeStyle = 'rgba(140,155,230,0.35)';
      c.beginPath();
      c.arc(x, y, 27, 0, TAU);
      c.stroke();
      c.strokeStyle = '#ffffff';
      c.beginPath();
      c.arc(x, y, 27, -Math.PI / 2, -Math.PI / 2 + TAU * k);
      c.stroke();
    } else if (p.airborne && !p.dashing) {
      // Time left before you touch the ground: slow motion first, then the last float.
      const total = TUNE.bulletMax + TUNE.hover;
      const k = clamp((Math.max(0, p.bullet) + Math.max(0, p.hover)) / total, 0, 1);
      c.lineWidth = 4;
      c.strokeStyle = k < 0.35 ? this.pal.drifter : color;
      c.beginPath();
      c.arc(x, y, 30, -Math.PI / 2, -Math.PI / 2 + TAU * k);
      c.stroke();
    }
  }

  private drawGhost(c: Ctx, g: { x: number; y: number }): void {
    c.globalAlpha = 0.55;
    c.strokeStyle = '#c9d2ff';
    c.lineWidth = 2.5;
    c.setLineDash([5, 5]);
    c.beginPath();
    c.arc(g.x, g.y, TUNE.playerR + 3, 0, TAU);
    c.stroke();
    c.setLineDash([]);
    c.globalAlpha = 1;
  }

  private drawFloaters(c: Ctx): void {
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const up = clamp(0.9 / this.scale, 1, 1.5);
    for (const f of this.floaters) {
      const k = f.t / f.max;
      const pop = k < 0.12 ? 0.6 + (k / 0.12) * 0.55 : 1.15 - Math.min(0.15, (k - 0.12) * 0.6);
      c.globalAlpha = 1 - k ** 3;
      c.font = `italic 700 ${f.size * pop * up}px Kanit, sans-serif`;
      c.lineWidth = 5;
      c.strokeStyle = 'rgba(6,9,36,0.85)';
      c.strokeText(f.text, f.x, f.y);
      c.fillStyle = f.color;
      c.fillText(f.text, f.x, f.y);
    }
  }

  /** Little arrows at the screen edge for enemies you cannot see (small screens). */
  private drawArrows(c: Ctx, w: World): void {
    const m = 18;
    for (const e of w.enemies) {
      const s = this.toScreen(e.x, e.y);
      if (s.x > -6 && s.x < this.vw + 6 && s.y > this.topInset - 6 && s.y < this.vh - this.bottomInset + 6) continue;
      const x = clamp(s.x, m, this.vw - m), y = clamp(s.y, this.topInset + m, this.vh - this.bottomInset - m);
      const a = Math.atan2(s.y - y, s.x - x);
      c.save();
      c.translate(x, y);
      c.rotate(a);
      c.fillStyle = this.pal[e.kind];
      c.globalAlpha = 0.9;
      c.beginPath();
      c.moveTo(10, 0); c.lineTo(-6, -7); c.lineTo(-6, 7);
      c.fill();
      c.restore();
    }
  }

  private drawEdge(c: Ctx): void {
    const key = `${this.look.trail}${this.vw}x${this.vh}`;
    if (this.edge?.key !== key) {
      const cv = document.createElement('canvas');
      const w = (cv.width = Math.max(8, Math.round(this.vw / 6)));
      const h = (cv.height = Math.max(8, Math.round(this.vh / 6)));
      const g = cv.getContext('2d');
      if (g) {
        const d = Math.min(w, h) * 0.2;
        for (const [x0, y0, x1, y1] of [[0, 0, d, 0], [w, 0, w - d, 0], [0, 0, 0, d], [0, h, 0, h - d]] as const) {
          const gr = g.createLinearGradient(x0, y0, x1, y1);
          gr.addColorStop(0, hexA(this.look.trail, 0.75));
          gr.addColorStop(0.35, hexA(this.look.trail, 0.22));
          gr.addColorStop(1, hexA(this.look.trail, 0));
          g.fillStyle = gr;
          g.fillRect(0, 0, w, h);
        }
      }
      this.edge = { key, cv };
    }
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = clamp(this.heat * (0.75 + 0.25 * Math.sin(this.clock * 7) * (this.look.calm ? 0 : 1)) + this.chainPop * 0.12 * this.heat, 0, 1);
    c.drawImage(this.edge.cv, 0, 0, this.vw, this.vh);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
  }
}

/** One dash line in any of the trail styles. Shared by the game, the profile preview and the results map. */
export function strokeTrail(c: Ctx, pts: readonly number[], color: string, style: TrailStyle, life: number, hot: boolean, seed = 0): void {
  if (pts.length < 4) return;
  const path = (off = 0, zig = 0): void => {
    c.beginPath();
    for (let i = 0; i < pts.length; i += 2) {
      let x = pts[i], y = pts[i + 1];
      if (off || zig) {
        const j = Math.min(i, pts.length - 4);
        const dx = pts[j + 2] - pts[j], dy = pts[j + 3] - pts[j + 1];
        const d = Math.hypot(dx, dy) || 1;
        const o = off + (zig ? Math.sin(i * 1.7 + seed) * zig : 0);
        x += (-dy / d) * o;
        y += (dx / d) * o;
      }
      c[i ? 'lineTo' : 'moveTo'](x, y);
    }
  };
  const col = style === 'prism' ? `hsl(${(seed * 9) % 360} 95% 65%)` : color;
  const w = hot ? 1 : 0.6;
  c.strokeStyle = col;
  path();
  c.globalAlpha = life * life * 0.2 * w;
  c.lineWidth = 30 * life + 4;
  c.stroke();
  if (style === 'ribbon') {
    c.globalAlpha = life * 0.9 * w;
    c.lineWidth = 3 * life + 1;
    path(7 * life); c.stroke();
    path(-7 * life); c.stroke();
    return;
  }
  if (style === 'comet') c.setLineDash([1, 12]);
  c.globalAlpha = life * 0.75 * w;
  c.lineWidth = (style === 'comet' ? 11 : 9) * life + 1;
  if (style === 'zigzag') path(0, 9 * life);
  c.stroke();
  c.strokeStyle = '#ffffff';
  c.globalAlpha = life ** 1.5 * 0.9 * w;
  c.lineWidth = 3 * life + 0.5;
  c.stroke();
  c.setLineDash([]);
}

export function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function mix(a: string, b: string, t: number): string {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
  const ch = (s: number): number => Math.round(lerp((x >> s) & 255, (y >> s) & 255, t));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}
