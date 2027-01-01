import { CHARGE, RADIUS, TUNE } from '../core/constants.ts';
import { BOSSES, isAngry } from '../core/bosses.ts';
import { tracePath } from '../core/dash.ts';
import { clamp, lerp, TAU } from '../core/geom.ts';
import { multiplier } from '../core/scoring.ts';
import type { Boss, EnemyKind, GameEvent, World } from '../core/types.ts';
import { CREAM, DEFAULT_LOOK, FELT, FELT_DEEP, INK, MAT, paletteFor, type Look, type Palette, type TrailStyle } from './look.ts';
import { drawEnemy } from './shapes.ts';

type Ctx = CanvasRenderingContext2D;
interface Shard { x: number; y: number; vx: number; vy: number; a: number; va: number; size: number; life: number; max: number; color: string }
interface Trail { pts: number[]; t: number; color: string; style: TrailStyle; hot: boolean; live: boolean; player: number; seed: number }
interface Ring { x: number; y: number; t: number; max: number; from: number; to: number; color: string; width: number }
interface Floater { x: number; y: number; t: number; max: number; text: string; color: string; size: number }

export interface Aim { angle: number; show: boolean }
export interface DrawOptions {
  aims?: readonly Aim[];
  /** Ghost needle of a past run. */
  ghost?: { x: number; y: number } | null;
  alpha?: number;
  /** Hide numbers and aim lines (title screen). */
  ambient?: boolean;
}

const TRAIL_LIFE = 2.6;
const FONT = 'Chango, Impact, sans-serif';
const WOOD_EDGE = '#8a5a2c';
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
  /** Everything stitched down so far this run: it stays in the felt. */
  private sewn: HTMLCanvasElement | null = null;
  private facing = [0, 0];
  private floor: { key: string; cv: HTMLCanvasElement } | null = null;
  /** Lowered automatically when frames run long. */
  private quality = 1;
  private slowFrames = 0;
  /** Extra room kept for the HUD at the top, in CSS pixels. */
  topInset = 0;
  /** Room kept for a panel at the bottom, in CSS pixels. */
  bottomInset = 0;
  /** Show the middle of the arena inside this circle on screen (the title's hoop). */
  lens: { x: number; y: number; r: number } | null = null;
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
    this.sewn?.getContext('2d')?.clearRect(0, 0, this.sewn.width, this.sewn.height);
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
          this.sew(e.x, e.y, e.kind, w);
          const note = e.close ? 'Close! ' : '';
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
          this.float(e.x, e.y - 90, `Round ${e.round + 1}`, '#ffffff', 30);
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
          this.float(e.x, e.y - 48, `${e.n} in one!`, '#ffffff', 22 + Math.min(14, e.n * 2));
          break;
        case 'block':
          this.burst(e.x, e.y, '#eef2f6', 10, 360, 0, TAU, 5);
          this.ring(e.x, e.y, 6, 46, this.pal.shield, 0.28, 6);
          this.float(e.x, e.y - 30, 'Blocked', this.pal.shield, 16);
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
          if (t) { t.live = false; t.pts.push(p.x, p.y); if (e.hit) this.bake(t, w); }
          this.ring(p.x, p.y, 8, e.hit ? 42 : 26, e.hit ? this.trailColor(e.player) : CREAM, 0.3, 3);
          break;
        }
        case 'grounded':
          if (e.chain >= 5) { const p = w.players[e.player]; this.float(p.x, p.y - 52, `Thread cut at ${e.chain}`, CREAM, 16); }
          break;
        case 'ready': {
          const p = w.players[e.player];
          this.ring(p.x, p.y, 34, 14, this.trailColor(e.player), 0.25, 3);
          break;
        }
        case 'mended': {
          const p = w.players[e.player];
          this.ring(p.x, p.y, 12, 120, '#ffffff', 0.7, 6);
          this.float(p.x, p.y - 64, 'Spare won back', '#ffffff', 20);
          break;
        }
        case 'torn':
          this.ring(e.x, e.y, 20, 290, '#ffffff', 0.6, 10);
          this.burst(e.x, e.y, '#ffffff', calm ? 8 : 24, 500, 0, TAU, 8);
          if (!w.cfg.invincible) this.float(e.x, e.y - 50, w.players[0].spare ? `${w.players[0].spare} spare left` : 'Last needle!', '#ffffff', 26);
          this.bump(16);
          break;
        case 'tag':
          this.ring(e.x, e.y, 14, 120, this.trailColor(e.player), 0.5, 8);
          this.float(e.x, e.y - 30, 'Tagged', this.trailColor(e.player), 24);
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

  /** The felt's own canvas of finished work, in arena units. Older work slowly fades so long runs stay readable. */
  private work(w: World, fade: number): Ctx | null {
    const a = w.cfg.arena;
    if (this.look.contrast) return null;
    if (!this.sewn || this.sewn.width !== a.w || this.sewn.height !== a.h) { this.sewn = document.createElement('canvas'); this.sewn.width = a.w; this.sewn.height = a.h; }
    const c = this.sewn.getContext('2d');
    if (!c) return null;
    c.globalCompositeOperation = 'destination-out';
    c.globalAlpha = fade;
    c.fillRect(0, 0, a.w, a.h);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    return c;
  }
  private bake(t: Trail, w: World): void {
    const c = this.work(w, 0);
    if (!c) return;
    c.lineCap = c.lineJoin = 'round';
    strokeTrail(c, t.pts, t.color, t.style, 1, false, t.seed, 0.34);
    c.globalAlpha = 1;
  }
  /** A button that was caught stays sewn to the felt, flat and quiet, with a cross of thread. */
  private sew(x: number, y: number, kind: EnemyKind, w: World): void {
    const c = this.work(w, 0.02);
    if (!c) return;
    const r = RADIUS[kind] * 0.8;
    c.save();
    c.translate(x, y);
    c.globalAlpha = 0.75;
    c.fillStyle = FELT_DEEP;
    c.strokeStyle = '#5f0e30';
    c.lineWidth = 2.5;
    c.beginPath();
    c.arc(0, 0, r, 0, TAU);
    c.fill();
    c.stroke();
    c.rotate(w.tick);
    c.globalAlpha = 0.6;
    c.strokeStyle = this.look.trail;
    c.lineWidth = 3;
    c.lineCap = 'round';
    c.beginPath();
    for (const s of [-1, 1]) { c.moveTo(-r * 0.36, -s * r * 0.36); c.lineTo(r * 0.36, s * r * 0.36); }
    c.stroke();
    c.restore();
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
    const lens = this.lens;
    this.scale = lens ? (lens.r * 2) / (w.cfg.arena.h + 20) : this.fitAll ? fit : Math.max(fit, Math.min(0.66, Math.max(this.vw, availH) / 900));
    const halfW = this.vw / 2 / this.scale, halfH = availH / 2 / this.scale;
    const px = lerp(p0.px, p0.x, alpha), py = lerp(p0.py, p0.y, alpha);
    const focusX = w.players.length === 2 ? (px + w.players[1].x) / 2 : px;
    const focusY = w.players.length === 2 ? (py + w.players[1].y) / 2 : py;
    const b = w.bounds;
    const tx = this.fitAll ? b.x + b.w / 2 : halfW * 2 >= w.cfg.arena.w + 30 ? w.cfg.arena.w / 2 : clamp(focusX, Math.min(b.x - 26 + halfW, w.cfg.arena.w / 2), Math.max(b.x + b.w + 26 - halfW, w.cfg.arena.w / 2));
    const ty = this.fitAll ? b.y + b.h / 2 : halfH * 2 >= w.cfg.arena.h + 30 ? w.cfg.arena.h / 2 : clamp(focusY, Math.min(b.y - 26 + halfH, w.cfg.arena.h / 2), Math.max(b.y + b.h + 26 - halfH, w.cfg.arena.h / 2));
    if (lens) {
      this.camX = w.cfg.arena.w / 2 - (lens.x - this.vw / 2) / this.scale;
      this.camY = w.cfg.arena.h / 2 - (lens.y - (this.vh + this.topInset - this.bottomInset) / 2) / this.scale;
    } else if (this.camX < 0) { this.camX = tx; this.camY = ty; }
    if (!lens) {
      this.camX += (tx - this.camX) * 0.16;
      this.camY += (ty - this.camY) * 0.16;
    }

    const k = this.scale * this.dpr;
    const sh = this.shake;
    const ox = (Math.random() - 0.5) * sh, oy = (Math.random() - 0.5) * sh;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.fillStyle = L.contrast ? '#000000' : lens ? FELT : MAT;
    c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    c.setTransform(k, 0, 0, k, (this.vw / 2) * this.dpr - this.camX * k + ox * this.dpr, ((this.vh + this.topInset - this.bottomInset) / 2) * this.dpr - this.camY * k + oy * this.dpr);

    if (!L.contrast && !lens) this.drawMat(c);
    this.drawFloor(c, w, k);
    if (this.sewn && !L.contrast) c.drawImage(this.sewn, 0, 0);
    if (!lens) this.drawHoop(c, w);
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
      for (const e of w.enemies) { c.fillStyle = this.pal[e.kind]; c.globalAlpha = 0.9; c.beginPath(); c.arc(lerp(e.px, e.x, alpha), lerp(e.py, e.y, alpha), 5, 0, TAU); c.fill(); }
    }
    this.drawShards(c);

    if (this.slow > 0.02) {
      // Bullet time: dim the cloth, keep the needle bright.
      c.globalAlpha = this.slow * (L.contrast ? 0.15 : 0.2);
      c.fillStyle = L.contrast ? '#1a2a8c' : '#2a0620';
      c.fillRect(b.x, b.y, b.w, b.h);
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

  /** The cutting mat the hoop lies on. */
  private drawMat(c: Ctx): void {
    const hw = this.vw / 2 / this.scale + 40, hh = (this.vh + Math.abs(this.topInset - this.bottomInset)) / 2 / this.scale + 40, g = 40;
    c.strokeStyle = 'rgba(190,240,225,0.16)';
    c.lineWidth = 1.5;
    c.beginPath();
    for (let x = Math.floor((this.camX - hw) / g) * g; x < this.camX + hw; x += g) { c.moveTo(x, this.camY - hh); c.lineTo(x, this.camY + hh); }
    for (let y = Math.floor((this.camY - hh) / g) * g; y < this.camY + hh; y += g) { c.moveTo(this.camX - hw, y); c.lineTo(this.camX + hw, y); }
    c.stroke();
  }

  private drawFloor(c: Ctx, w: World, k: number): void {
    const a = w.cfg.arena, L = this.look;
    const key = `${a.layout}${a.w}${a.walls.length}${a.walls[0]?.x}${L.contrast}${Math.min(2, Math.max(0.5, k)).toFixed(1)}`;
    if (this.floor?.key !== key) {
      const q = Math.min(1.4, Math.max(0.6, k));
      const cv = document.createElement('canvas');
      cv.width = Math.round(a.w * q);
      cv.height = Math.round(a.h * q);
      const f = cv.getContext('2d');
      if (f) {
        f.scale(q, q);
        f.fillStyle = L.contrast ? '#0a0208' : FELT;
        f.fillRect(0, 0, a.w, a.h);
        if (!L.contrast) drawFibres(f, a.w, a.h);
        // Wooden rulers, with their marks.
        for (const r of a.walls) {
          if (!L.contrast) { f.fillStyle = 'rgba(58,12,34,0.35)'; f.beginPath(); f.roundRect(r.x + 4, r.y + 6, r.w, r.h, 7); f.fill(); }
          f.fillStyle = L.contrast ? '#2b3a86' : this.pal.wall;
          f.strokeStyle = L.contrast ? '#ffffff' : INK;
          f.lineWidth = 3;
          f.beginPath();
          f.roundRect(r.x, r.y, r.w, r.h, 7);
          f.fill();
          f.stroke();
          f.lineWidth = 2;
          f.beginPath();
          const wide = r.w >= r.h, len = wide ? r.w : r.h;
          for (let i = 12, n = 0; i < len - 8; i += 10, n++) {
            const m = n % 5 ? 6 : 12;
            if (wide) { f.moveTo(r.x + i, r.y + 2); f.lineTo(r.x + i, r.y + m); } else { f.moveTo(r.x + 2, r.y + i); f.lineTo(r.x + m, r.y + i); }
          }
          f.stroke();
        }
      }
      this.floor = { key, cv };
    }
    const cv = this.floor.cv;
    if (cv.width) c.drawImage(cv, 0, 0, a.w, a.h);
  }

  /** The birch hoop around the felt. When the walls close in, the hoop is what moves. */
  private drawHoop(c: Ctx, w: World): void {
    const a = w.cfg.arena, b = w.bounds, L = this.look;
    if (b.w < a.w - 0.5) {
      c.fillStyle = L.contrast ? '#000' : MAT;
      c.fillRect(-20, -20, a.w + 40, b.y + 20);
      c.fillRect(-20, b.y + b.h, a.w + 40, a.h - b.y - b.h + 20);
      c.fillRect(-20, b.y, b.x + 20, b.h);
      c.fillRect(b.x + b.w, b.y, a.w - b.x - b.w + 20, b.h);
    }
    const frame = (o: number, width: number, color: string): void => {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      c.roundRect(b.x - o, b.y - o, b.w + o * 2, b.h + o * 2, 10 + o);
      c.stroke();
    };
    if (L.contrast) { frame(1, 4, '#ffffff'); return; }
    frame(7, 19, INK);
    frame(7, 14, a.twists.includes('shrink') ? '#ffa02e' : mix(this.pal.wall, '#ffe9a8', this.heat));
    frame(8.5, 1.5, WOOD_EDGE);
    // The brass screw that holds it shut.
    c.fillStyle = '#d99a2b';
    c.strokeStyle = INK;
    c.lineWidth = 2.5;
    for (const [x, y, ww, h] of [[-26, -19, 52, 12], [-7, -25, 14, 24]]) { c.beginPath(); c.roundRect(b.x + b.w / 2 + x, b.y + y, ww, h, 4); c.fill(); c.stroke(); }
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
    c.font = `${size}px ${FONT}`;
    c.fillStyle = this.look.contrast ? this.look.trail : FELT_DEEP;
    c.globalAlpha = this.look.contrast ? 0.3 : 0.6 + this.chainPop * 0.3;
    c.fillText(String(p.chain), 0, 0);
    // An outline in running stitch, brighter as the chain grows.
    c.strokeStyle = this.look.trail;
    c.globalAlpha = 0.16 + this.heat * 0.4 + this.chainPop * 0.3;
    c.lineWidth = 4;
    c.lineJoin = c.lineCap = 'round';
    c.setLineDash([13, 11]);
    c.strokeText(String(p.chain), 0, 0);
    c.setLineDash([]);
    c.font = `38px ${FONT}`;
    c.fillStyle = '#e58aa9';
    c.globalAlpha = 0.9;
    c.fillText(`x${multiplier(p.chain).toFixed(1)}`, 0, size * 0.56);
    c.restore();
  }

  private drawPads(c: Ctx, w: World): void {
    w.cfg.arena.pads.forEach((p, i) => {
      const hit = this.padHit[i] ?? 0;
      const r = p.r * (1 + hit * 0.28);
      // A coil of elastic.
      c.globalAlpha = 1;
      c.strokeStyle = this.look.contrast ? '#ffffff' : INK;
      c.fillStyle = this.pal.pad;
      c.lineWidth = 3;
      c.beginPath();
      c.arc(p.x, p.y, r, 0, TAU);
      c.fill();
      c.stroke();
      c.strokeStyle = INK;
      c.globalAlpha = 0.35;
      for (const q of [0.82, 0.3]) { c.beginPath(); c.arc(p.x, p.y, r * q, 0, TAU); c.stroke(); }
      c.globalAlpha = 1;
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
    for (const t of this.trails) {
      const life = 1 - t.t / TRAIL_LIFE;
      strokeTrail(c, t.pts, t.color, t.style, life, t.hot || t.live, t.seed);
    }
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
    c.lineWidth = r.width * (1 - k) + 1;
    c.lineCap = 'round';
    c.setLineDash([11, 10]);
    c.beginPath();
    c.arc(r.x, r.y, Math.max(0.1, lerp(r.from, r.to, e)), 0, TAU);
    c.stroke();
    c.setLineDash([]);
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
    // Soft shadows lift live things off the felt; whatever is sewn down has none.
    if (!this.look.contrast) {
      c.fillStyle = 'rgba(58,12,34,0.38)';
      c.beginPath();
      for (const e of w.enemies) { const x = lerp(e.px, e.x, alpha) + 4, y = lerp(e.py, e.y, alpha) + 7; c.moveTo(x + e.r, y); c.arc(x, y, e.r * 1.04, 0, TAU); }
      for (const o of w.orbs) { const x = lerp(o.px, o.x, alpha) + 3, y = lerp(o.py, o.y, alpha) + 5; c.moveTo(x + TUNE.orbR, y); c.arc(x, y, TUNE.orbR, 0, TAU); }
      c.fill();
    }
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
      c.strokeStyle = this.pal.charger;
      c.lineWidth = 3.5;
      c.stroke();
      c.strokeStyle = INK;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(x, y, TUNE.orbR + 2.5, 0, TAU);
      c.stroke();
    }
    if (w.boss) this.drawBoss(c, w.boss, alpha);
  }

  private drawBoss(c: Ctx, b: Boss, alpha: number): void {
    const x = lerp(b.px, b.x, alpha), y = lerp(b.py, b.y, alpha);
    const color = this.pal.boss;
    const grow = b.intro > 0 && b.round === 0 ? clamp(1 - b.intro / 1.4, 0.05, 1) : 1;
    if (!this.look.contrast) { c.fillStyle = 'rgba(58,12,34,0.38)'; c.beginPath(); c.arc(x + 7, y + 12, b.r * 1.02 * grow, 0, TAU); c.fill(); }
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
    c.strokeStyle = CREAM;
    c.lineWidth = 5;
    c.lineCap = 'round';
    c.setLineDash([9, 10]);
    c.globalAlpha *= 0.8;
    c.beginPath();
    b.weak.forEach((p, i) => { if (i >= b.next) { c.moveTo(Math.cos(p.a) * b.r * 0.8, Math.sin(p.a) * b.r * 0.8); c.lineTo(Math.cos(p.a) * (p.d - p.r), Math.sin(p.a) * (p.d - p.r)); } });
    c.stroke();
    c.setLineDash([]);
    c.globalAlpha = 1;
    const n = BOSSES[b.kind].points;
    const sides = b.kind === 'bulwark' ? 3 : b.kind === 'pinwheel' ? 5 : b.kind === 'lodestone' ? 0 : 8;
    c.fillStyle = color;
    c.strokeStyle = INK;
    c.lineWidth = 6;
    c.lineJoin = 'round';
    const patch = (k: number): void => {
      c.beginPath();
      if (!sides) c.arc(0, 0, b.r * k, 0, TAU);
      else for (let i = 0; i < sides * 2; i++) {
        const a = (i * Math.PI) / sides;
        const r = b.kind === 'pinwheel' ? (i % 2 ? b.r * 0.62 : b.r) : i % 2 ? b.r * Math.cos(Math.PI / sides) * 0.98 : b.r;
        c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r * k, Math.sin(a) * r * k);
      }
      c.closePath();
    };
    // A denim patch, top-stitched round the edge.
    patch(1);
    c.fill();
    c.stroke();
    c.strokeStyle = CREAM;
    c.lineWidth = 2.5;
    c.setLineDash([7, 6]);
    patch(0.82);
    c.stroke();
    c.setLineDash([]);
    c.strokeStyle = INK;
    // Held by a brass button with four holes. They go red when it is angry.
    c.lineWidth = 3;
    c.fillStyle = '#ffc93c';
    c.beginPath();
    c.arc(0, 0, b.r * 0.4, 0, TAU);
    c.fill();
    c.stroke();
    c.fillStyle = isAngry(b) ? '#e0123f' : INK;
    const hole = b.r * (0.065 + 0.01 * Math.sin(this.clock * 5));
    c.beginPath();
    for (let j = 0; j < 4; j++) { const q = (j * TAU) / 4 + Math.PI / 4, hx = Math.cos(q) * b.r * 0.16, hy = Math.sin(q) * b.r * 0.16; c.moveTo(hx + hole, hy); c.arc(hx, hy, hole, 0, TAU); }
    c.fill();
    c.restore();
    // Weak points: the next one burns bright and shows its number; later ones wait dim.
    for (let i = b.next; i < n; i++) {
      const p = b.weak[i];
      const wx = x + Math.cos(b.angle + p.a) * p.d * grow, wy = y + Math.sin(b.angle + p.a) * p.d * grow;
      const live = i === b.next && b.intro <= 0;
      if (live) {
        c.globalAlpha = 0.9;
        c.strokeStyle = this.pal.weak;
        c.lineWidth = 4;
        c.setLineDash([10, 8]);
        c.lineDashOffset = -this.clock * 40;
        c.beginPath();
        c.arc(wx, wy, p.r + 11 + Math.sin(this.clock * 8) * 3, 0, TAU);
        c.stroke();
        c.setLineDash([]);
      }
      c.globalAlpha = live ? 1 : 0.6;
      c.fillStyle = live ? this.pal.weak : FELT_DEEP;
      c.strokeStyle = live ? INK : '#f2b8cb';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(wx, wy, p.r * (live ? 1 : 0.72), 0, TAU);
      c.fill();
      c.stroke();
      c.fillStyle = live ? INK : CREAM;
      c.font = `${live ? 21 : 15}px ${FONT}`;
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
    d.fillStyle = this.look.contrast ? 'rgba(0,0,0,0.6)' : 'rgba(38,5,24,0.95)';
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

  /** Snips of thread, curling as they fly. */
  private drawShards(c: Ctx): void {
    c.lineCap = 'round';
    c.lineWidth = 3;
    for (const s of this.shards) {
      c.globalAlpha = Math.min(1, (s.life / s.max) * 1.6);
      c.strokeStyle = s.color;
      const cos = Math.cos(s.a) * s.size, sin = Math.sin(s.a) * s.size;
      c.beginPath();
      c.moveTo(s.x - cos, s.y - sin);
      c.quadraticCurveTo(s.x - sin * 0.9, s.y + cos * 0.9, s.x + cos, s.y + sin);
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  private drawAim(c: Ctx, w: World, i: number, angle: number): void {
    const p = w.players[i];
    this.facing[i] = angle;
    if (!p.alive || p.dashing || w.over) return;
    const color = this.trailColor(i);
    const ready = p.cooldown <= 0 && p.stun <= 0;
    const pts = tracePath(w, p.x, p.y, angle);
    const ex = pts[pts.length - 2], ey = pts[pts.length - 1];
    c.save();
    c.strokeStyle = ready ? color : CREAM;
    c.globalAlpha = ready ? 0.9 : 0.35;
    c.lineWidth = 4;
    c.lineCap = 'round';
    c.setLineDash([9, 12]);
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
    if (p.dashing) this.facing[i] = Math.atan2(p.dy, p.dx);
    const s = p.dashing ? 1.25 : 1;
    c.globalAlpha = p.stun > 0 ? 0.5 : blink ? 0.45 : 1;
    c.save();
    c.translate(x, y);
    if (!this.look.contrast) { c.fillStyle = 'rgba(58,12,34,0.38)'; c.beginPath(); c.arc(4, 7, TUNE.playerR + 1, 0, TAU); c.fill(); }
    c.rotate(this.facing[i]);
    // A steel needle through a bead of your thread. The bead is the part that can be hit.
    c.strokeStyle = INK;
    c.lineWidth = 3;
    c.lineJoin = 'round';
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.moveTo(34 * s, 0);
    c.quadraticCurveTo(8, -6, -20, -6);
    c.arc(-20, 0, 6, -Math.PI / 2, Math.PI / 2, true);
    c.quadraticCurveTo(8, 6, 34 * s, 0);
    c.closePath();
    c.stroke();
    c.fill();
    c.fillStyle = color;
    c.beginPath();
    c.arc(0, 0, TUNE.playerR, 0, TAU);
    c.stroke();
    c.fill();
    c.fillStyle = INK;
    c.beginPath();
    c.ellipse(-19, 0, 4.5, 2, 0, 0, TAU);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.8)';
    c.beginPath();
    c.arc(-3, -4, 2.6, 0, TAU);
    c.fill();
    c.restore();
    c.globalAlpha = 1;
    if (p.cooldown > 0 && !p.dashing) {
      // Recharge ring fills up.
      const k = 1 - p.cooldown / TUNE.recharge;
      c.lineWidth = 5;
      c.strokeStyle = 'rgba(58,12,34,0.45)';
      c.beginPath();
      c.arc(x, y, 31, 0, TAU);
      c.stroke();
      c.strokeStyle = '#ffffff';
      c.beginPath();
      c.arc(x, y, 31, -Math.PI / 2, -Math.PI / 2 + TAU * k);
      c.stroke();
    } else if (p.airborne && !p.dashing) {
      // Time left before you touch the ground: slow motion first, then the last float.
      const total = TUNE.bulletMax + TUNE.hover;
      const k = clamp((Math.max(0, p.bullet) + Math.max(0, p.hover)) / total, 0, 1);
      c.lineWidth = 5;
      c.strokeStyle = k < 0.35 ? '#ffffff' : color;
      c.beginPath();
      c.arc(x, y, 33, -Math.PI / 2, -Math.PI / 2 + TAU * k);
      c.stroke();
    }
  }

  private drawGhost(c: Ctx, g: { x: number; y: number }): void {
    c.globalAlpha = 0.55;
    c.strokeStyle = CREAM;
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
      c.font = `${f.size * pop * up}px ${FONT}`;
      c.lineWidth = 6;
      c.lineJoin = 'round';
      c.strokeStyle = INK;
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
    c.globalAlpha = 0.6 * clamp(this.heat * (0.75 + 0.25 * Math.sin(this.clock * 7) * (this.look.calm ? 0 : 1)) + this.chainPop * 0.12 * this.heat, 0, 1);
    c.drawImage(this.edge.cv, 0, 0, this.vw, this.vh);
    c.globalAlpha = 1;
  }
}

/** Points every `gap` units along a line, as flat [x, y, nx, ny, ...] with the side direction. */
function walk(pts: readonly number[], gap: number): number[] {
  const out: number[] = [];
  let left = 0;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const dx = pts[i + 2] - pts[i], dy = pts[i + 3] - pts[i + 1], d = Math.hypot(dx, dy);
    if (!d) continue;
    for (; left <= d; left += gap) out.push(pts[i] + (dx * left) / d, pts[i + 1] + (dy * left) / d, -dy / d, dx / d);
    left -= d;
  }
  return out;
}
const RAINBOW = ['#ff8676', '#ffd23f', '#8fd694', '#8fd3ff', '#d9b8ff'];

/** One line of stitches in any of the styles. Shared by the game, the profile preview and the results map. */
export function strokeTrail(c: Ctx, pts: readonly number[], color: string, style: TrailStyle, life: number, hot: boolean, seed = 0, strength = 1): void {
  if (pts.length < 4) return;
  const a = Math.min(1, life * 2.4) * (hot ? 1 : 0.75) * strength;
  const w = hot ? 1 : 0.65;
  const line = (dx: number, dy: number): void => {
    c.beginPath();
    for (let i = 0; i < pts.length; i += 2) c[i ? 'lineTo' : 'moveTo'](pts[i] + dx, pts[i + 1] + dy);
    c.stroke();
  };
  /** Shadow under, thread over. */
  const thread = (draw: (dx: number, dy: number) => void, width: number): void => {
    c.lineWidth = width;
    if (strength === 1) { c.strokeStyle = INK; c.globalAlpha = a * 0.45; draw(1.5, 3); }
    c.strokeStyle = color;
    c.globalAlpha = a;
    draw(0, 0);
  };
  if (style === 'zigzag') {
    const p = walk(pts, 11);
    thread((dx, dy) => {
      c.beginPath();
      for (let i = 0, s = 1; i < p.length; i += 4, s = -s) c[i ? 'lineTo' : 'moveTo'](p[i] + p[i + 2] * 9 * s * w + dx, p[i + 1] + p[i + 3] * 9 * s * w + dy);
      c.stroke();
    }, 5 * w);
  } else if (style === 'ribbon') {
    const p = walk(pts, 7);
    thread((dx, dy) => {
      c.beginPath();
      for (let i = 0; i < p.length; i += 4) { const k = 8 * w; c.moveTo(p[i] - p[i + 2] * k + dx, p[i + 1] - p[i + 3] * k + dy); c.lineTo(p[i] + p[i + 2] * k + dx, p[i + 1] + p[i + 3] * k + dy); }
      c.stroke();
    }, 4);
  } else {
    c.setLineDash(style === 'comet' ? [0.1, 15] : hot ? [17, 11] : [8, 10]);
    thread(line, (style === 'comet' ? 11 : 7) * w);
    if (style === 'prism') {
      // One thread, dyed in turns: each pass colours every fifth stitch.
      c.globalAlpha = a;
      const step = hot ? 28 : 18;
      for (let j = 0; j < 5; j++) { c.strokeStyle = RAINBOW[(j + Math.round(seed)) % 5]; c.setLineDash([step - (hot ? 11 : 10), step * 4 + (hot ? 11 : 10)]); c.lineDashOffset = -j * step; line(0, 0); }
      c.lineDashOffset = 0;
    }
  }
  c.setLineDash([]);
}

/** Wool: thousands of short, faint curls. Drawn once, then kept. */
function drawFibres(c: Ctx, w: number, h: number): void {
  let s = 7;
  const rnd = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
  for (const [color, n] of [['rgba(255,170,200,0.10)', 2600], ['rgba(70,0,32,0.16)', 2600]] as const) {
    c.strokeStyle = color;
    c.lineWidth = 1.4;
    for (let i = 0; i < n; i++) {
      const x = rnd() * w, y = rnd() * h, a = rnd() * TAU, d = 5 + rnd() * 11;
      // One stroke each: a single path of thousands of curls takes 20 times longer to draw.
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + Math.cos(a + 0.7) * d, y + Math.sin(a + 0.7) * d, x + Math.cos(a) * d * 1.7, y + Math.sin(a) * d * 1.7);
      c.stroke();
    }
  }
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
