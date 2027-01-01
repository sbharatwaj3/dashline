import { clamp } from '../core/geom.ts';
import type { KeyMap } from '../core/save.ts';

export type Device = 'mouse' | 'keys' | 'touch' | 'pad';

/** What one player is pointing at and whether they want to dash. */
export interface Control {
  angle: number;
  /** When the dash was pressed (ms); it stays wanted for a moment so early presses still count. */
  wantAt: number;
  device: Device;
  /** Touch only: a drag is in progress. */
  dragging: boolean;
  stick: boolean;
}

const BUFFER_MS = 170;
const P2_KEYS: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
const P1_KEYS: Record<string, [number, number]> = { KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0] };

interface Hooks {
  /** Where player `i` is on screen, in the canvas's own pixels. */
  spark: (i: number) => { x: number; y: number };
  pause: () => void;
  restart: () => void;
  wake: () => void;
}

/** Mouse, keyboard, touch and gamepad for a run. Turns them all into an angle and a dash wish. */
export class RunInput {
  readonly players: Control[];
  private held = new Set<string>();
  private mouse: { x: number; y: number } | null = null;
  private touches = new Map<number, { player: number; x0: number; y0: number; x: number; y: number; near: boolean }>();
  private padDown: boolean[][] = [];
  private off: (() => void)[] = [];
  active = true;
  private el: HTMLElement;
  private keys: KeyMap;
  private hooks: Hooks;

  constructor(el: HTMLElement, keys: KeyMap, count: number, hooks: Hooks) {
    this.el = el;
    this.keys = keys;
    this.hooks = hooks;
    this.players = Array.from({ length: count }, (_, i) => ({ angle: i ? Math.PI : 0, wantAt: -1e9, device: i ? 'keys' : 'mouse', dragging: false, stick: false }));
    const on = <E extends Event>(t: EventTarget, name: string, fn: (e: E) => void, opt?: AddEventListenerOptions): void => {
      t.addEventListener(name, fn as EventListener, opt);
      this.off.push(() => t.removeEventListener(name, fn as EventListener, opt));
    };
    on<KeyboardEvent>(window, 'keydown', (e) => this.keyDown(e));
    on<KeyboardEvent>(window, 'keyup', (e) => this.held.delete(e.code));
    on(window, 'blur', () => { this.held.clear(); this.touches.clear(); for (const p of this.players) p.dragging = false; });
    on<PointerEvent>(el, 'pointerdown', (e) => this.down(e));
    on<PointerEvent>(el, 'pointermove', (e) => this.move(e));
    on<PointerEvent>(el, 'pointerup', (e) => this.up(e, true));
    on<PointerEvent>(el, 'pointercancel', (e) => this.up(e, false));
    on(el, 'contextmenu', (e) => e.preventDefault());
  }

  dispose(): void { for (const f of this.off) f(); this.off = []; }
  setKeys(k: KeyMap): void { this.keys = k; }
  clear(): void { for (const p of this.players) { p.wantAt = -1e9; p.dragging = false; } this.touches.clear(); this.held.clear(); }

  private want(i: number, now = performance.now()): void { this.players[i].wantAt = now; this.hooks.wake(); }

  private keyDown(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!this.active) {
      if (!e.repeat && e.code !== 'Escape' && this.keys.pause.includes(e.code)) this.hooks.pause();
      return;
    }
    const two = this.players.length === 2;
    const k = this.keys;
    if (k.pause.includes(e.code) || e.code === 'Escape') { e.preventDefault(); this.hooks.pause(); return; }
    if (e.repeat) { if (this.aimKey(e.code) || k.dash.includes(e.code)) e.preventDefault(); return; }
    if (k.restart.includes(e.code) && !two) { this.hooks.restart(); return; }
    if (two) {
      if (e.code === 'Space') { e.preventDefault(); this.want(0); }
      else if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'ShiftRight') { e.preventDefault(); this.want(1); }
      else if (P1_KEYS[e.code] || P2_KEYS[e.code]) { e.preventDefault(); this.held.add(e.code); this.players[P1_KEYS[e.code] ? 0 : 1].device = 'keys'; }
      return;
    }
    if (k.dash.includes(e.code)) { e.preventDefault(); this.want(0); }
    else if (this.aimKey(e.code)) { e.preventDefault(); this.held.add(e.code); this.players[0].device = 'keys'; }
  }
  private aimKey(code: string): boolean {
    const k = this.keys;
    return k.up.includes(code) || k.down.includes(code) || k.left.includes(code) || k.right.includes(code);
  }

  private at(e: PointerEvent): { x: number; y: number } {
    const r = this.el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  private down(e: PointerEvent): void {
    if (!this.active) return;
    const q = this.at(e);
    e.preventDefault();
    if (e.pointerType === 'mouse') {
      if (e.button !== 0) return;
      this.mouse = q;
      this.players[0].device = 'mouse';
      this.aimMouse();
      this.want(0);
      return;
    }
    const player = this.players.length === 2 && q.x > this.el.clientWidth / 2 ? 1 : 0;
    const s = this.hooks.spark(player);
    this.touches.set(e.pointerId, { player, x0: q.x, y0: q.y, x: q.x, y: q.y, near: Math.hypot(q.x - s.x, q.y - s.y) < 80 });
    this.players[player].device = 'touch';
    try { this.el.setPointerCapture(e.pointerId); } catch { /* the pointer may already be gone */ }
  }
  private move(e: PointerEvent): void {
    const q = this.at(e);
    if (e.pointerType === 'mouse') {
      if (this.mouse && Math.hypot(q.x - this.mouse.x, q.y - this.mouse.y) < 1) return;
      this.mouse = q;
      this.players[0].device = 'mouse';
      return;
    }
    const t = this.touches.get(e.pointerId);
    if (!t) return;
    t.x = q.x;
    t.y = q.y;
    this.aimTouch(t);
  }
  private aimTouch(t: { player: number; x0: number; y0: number; x: number; y: number; near: boolean }): boolean {
    const p = this.players[t.player];
    const pull = Math.hypot(t.x - t.x0, t.y - t.y0);
    if (pull < 14) { p.dragging = false; return false; }
    // Starting on the spark aims at your finger; starting anywhere else works like a thumb stick.
    const from = t.near ? this.hooks.spark(t.player) : { x: t.x0, y: t.y0 };
    p.angle = Math.atan2(t.y - from.y, t.x - from.x);
    p.dragging = true;
    return true;
  }
  private up(e: PointerEvent, ok: boolean): void {
    const t = this.touches.get(e.pointerId);
    if (!t) return;
    this.touches.delete(e.pointerId);
    if (ok && this.active && this.aimTouch(t)) this.want(t.player);
    this.players[t.player].dragging = false;
  }

  private aimMouse(): void {
    if (!this.mouse || this.players[0].device !== 'mouse') return;
    const s = this.hooks.spark(0);
    const dx = this.mouse.x - s.x, dy = this.mouse.y - s.y;
    if (Math.hypot(dx, dy) > 2) this.players[0].angle = Math.atan2(dy, dx);
  }

  private turnKeys(i: number, vx: number, vy: number, dt: number): void {
    if (!vx && !vy) return;
    const p = this.players[i];
    const goal = Math.atan2(vy, vx);
    let d = (goal - p.angle) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    // Swings round quickly, but a light tap can still fine-tune between the eight directions.
    const max = (Math.abs(d) > 1 ? 30 : 13) * dt;
    p.angle += clamp(d, -max, max);
  }

  /** Once per frame, before the game steps. */
  poll(dt: number): void {
    this.aimMouse();
    if (this.players.length === 2) {
      for (const [i, map] of [[0, P1_KEYS], [1, P2_KEYS]] as const) {
        let x = 0, y = 0;
        for (const [code, [dx, dy]] of Object.entries(map)) if (this.held.has(code)) { x += dx; y += dy; }
        this.turnKeys(i, x, y, dt);
      }
    } else {
      const has = (l: string[]): number => (l.some((c) => this.held.has(c)) ? 1 : 0);
      this.turnKeys(0, has(this.keys.right) - has(this.keys.left), has(this.keys.down) - has(this.keys.up), dt);
    }
    this.pollPads();
  }

  private pollPads(): void {
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter((g): g is Gamepad => !!g && g.connected) : [];
    pads.slice(0, this.players.length).forEach((g, i) => {
      const now = g.buttons.map((b) => b.pressed);
      // Buttons already held when the screen opened do not count as presses.
      const was = this.padDown[i] ?? now;
      this.padDown[i] = now;
      const hit = (b: number): boolean => !!now[b] && !was[b];
      if (!this.active) { if (hit(9)) this.hooks.pause(); return; }
      const p = this.players[i];
      let [x, y] = [g.axes[0] ?? 0, g.axes[1] ?? 0];
      if (Math.hypot(x, y) < 0.35) { x = g.axes[2] ?? 0; y = g.axes[3] ?? 0; }
      if (Math.hypot(x, y) < 0.35) { x = (now[15] ? 1 : 0) - (now[14] ? 1 : 0); y = (now[13] ? 1 : 0) - (now[12] ? 1 : 0); }
      if (Math.hypot(x, y) >= 0.35) { p.angle = Math.atan2(y, x); p.device = 'pad'; }
      if (hit(0) || hit(2) || hit(5) || hit(7)) { p.device = 'pad'; this.want(i); }
      if (hit(9)) this.hooks.pause();
    });
  }

  wants(i: number): boolean { return performance.now() - this.players[i].wantAt < BUFFER_MS; }
  spend(i: number): void { this.players[i].wantAt = -1e9; }
}
