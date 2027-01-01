import { AudioEngine } from '../audio/audio.ts';
import { botInput, makeBot, SKILLED } from '../core/bot.ts';
import { localDay, type DayKey } from '../core/dates.ts';
import { endless } from '../core/modes.ts';
import { newSave, type SaveData } from '../core/save.ts';
import { colorHex } from '../core/unlocks.ts';
import type { Look } from '../render/look.ts';
import { Renderer } from '../render/renderer.ts';
import { h } from './dom.ts';
import { focusables, moveFocus, type Dir } from './nav.ts';
import { Session } from './session.ts';
import { eraseAll, loadSave, setAside, writeSave } from './storage.ts';

export interface Screen {
  name: string;
  el: HTMLElement;
  /** Called when the screen is shown again after something above it closes. */
  resume?: () => void;
  dispose?: () => void;
  /** Called every frame while on top. */
  frame?: (dt: number) => void;
  /** Return true if the screen used the back request itself. */
  onBack?: () => boolean;
  /** The run on this screen, for tools and tests. */
  session?: () => Session;
  /** The screen draws the big canvas itself. */
  ownsCanvas?: boolean;
}
export type Make = (app: App) => Screen;

/** Holds the save, the sound, the canvas and the stack of screens. */
export class App {
  readonly root: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly renderer: Renderer;
  readonly audio = new AudioEngine();
  save: SaveData = newSave();
  stack: Screen[] = [];
  /** Swapped out by tests. */
  clock: () => Date = () => new Date();
  private backdrop: Session | null = null;
  private last = 0;
  private toastBox: HTMLElement;
  private warned = false;
  /** Set while an unreadable save is on disk: nothing may write over it until the player decides. */
  private locked: Make | null = null;
  private padWas: boolean[] = [];
  private life = new AbortController();
  private home: Make;
  private help: Make;

  constructor(root: HTMLElement, canvas: HTMLCanvasElement, screens: { home: Make; help: Make; badSave: (reason: 'broken' | 'newer') => Make }) {
    this.root = root;
    this.canvas = canvas;
    this.home = screens.home;
    this.help = screens.help;
    this.renderer = new Renderer(canvas);
    this.toastBox = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
    root.replaceChildren(this.toastBox);
    const { signal } = this.life;
    addEventListener('resize', () => this.resize(), { signal });
    addEventListener('pointerdown', () => this.audio.unlock(), { capture: true, signal });
    addEventListener('keydown', (e) => { this.audio.unlock(); this.menuKey(e); }, { signal });
    root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest?.('button');
      if (b && !b.hasAttribute('data-quiet')) this.audio.ui(b.dataset.nav === 'back' ? 'back' : 'tap');
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.audio.suspend(); else this.audio.resume(); }, { signal });
    this.resize();

    const l = loadSave();
    if (l.kind === 'bad') { this.locked = screens.badSave(l.reason); this.applySettings(); this.goHome(); return; }
    this.save = l.data;
    if (l.kind === 'ok' && l.fresh && globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) this.save.settings.reducedMotion = true;
    this.applySettings();
    this.go(this.home);
    if (l.kind === 'blocked') this.toast('This browser is blocking saves, so progress will be lost when you close the tab.');
  }

  /** Take everything down again (tests open many apps). */
  destroy(): void {
    for (const s of this.stack.splice(0).reverse()) this.drop(s);
    this.life.abort();
  }

  get today(): DayKey { return localDay(this.clock()); }
  get top(): Screen { return this.stack[this.stack.length - 1]; }
  /** A fresh seed for modes that should differ every time. */
  randomSeed(): number { return (Math.random() * 0xffffffff) >>> 0; }

  // ---------- save ----------

  update(next: SaveData): void {
    this.save = next;
    if (this.locked) return;
    if (!writeSave(next) && !this.warned) { this.warned = true; this.toast('Could not save. The browser storage is full or blocked.'); }
  }
  look(): Look {
    const s = this.save.settings, p = this.save.profile;
    return { trail: colorHex(p.color), style: p.style, colorBlind: s.colorBlind, contrast: s.contrast, shake: s.shake, calm: s.reducedMotion };
  }
  applySettings(): void {
    const s = this.save.settings, l = this.look();
    this.audio.setVolumes(s.sound, s.music);
    this.renderer.setLook(l);
    const c = document.documentElement;
    c.style.setProperty('--trail', l.trail);
    c.classList.toggle('calm', s.reducedMotion);
    c.classList.toggle('contrast', s.contrast);
  }
  resetAll(keepBackup = false): void {
    if (keepBackup) setAside(); else eraseAll();
    this.locked = null;
    this.update(newSave());
    this.applySettings();
    this.goHome();
  }

  // ---------- screens ----------

  /** Replace everything with one screen. */
  go(make: Make): void {
    for (const s of this.stack.splice(0).reverse()) this.drop(s);
    this.push(make);
  }
  goHome(): void { this.go(this.locked ?? this.home); }
  push(make: Make): void {
    const under = this.top as Screen | undefined;
    const s = make(this);
    if (under) under.el.hidden = true;
    s.el.dataset.screen = s.name;
    this.stack.push(s);
    this.root.insertBefore(s.el, this.toastBox);
    this.shown();
  }
  /** Swap the top screen for another, keeping what is below it. */
  replace(make: Make): void {
    const old = this.stack.pop();
    if (old) this.drop(old);
    this.push(make);
  }
  back(): void {
    const t = this.top;
    if (t.onBack?.()) return;
    if (this.stack.length <= 1) { if (t.name !== 'title') this.goHome(); return; }
    this.stack.pop();
    this.drop(t);
    this.top.el.hidden = false;
    this.top.resume?.();
    this.shown();
  }
  openHelp(): void { if (this.top.name !== 'help') this.push(this.help); }

  private drop(s: Screen): void { s.dispose?.(); s.el.remove(); }
  private shown(): void {
    const t = this.top;
    document.title = t.name === 'title' ? 'Dashline' : `Dashline: ${t.el.getAttribute('aria-label') ?? t.name}`;
    if (!t.ownsCanvas) this.audio.play('menu');
    this.canvas.classList.toggle('dimmed', !t.ownsCanvas && t.name !== 'title');
    const first = t.el.querySelector<HTMLElement>('[data-first]') ?? focusables(t.el)[0];
    first?.focus({ preventScroll: true });
  }

  toast(text: string): void {
    const t = h('div', { class: 'toast' }, text);
    this.toastBox.append(t);
    setTimeout(() => t.remove(), 3600);
  }

  // ---------- frame loop ----------

  start(): void {
    this.last = performance.now();
    const loop = (t: number): void => {
      const ms = t - this.last;
      this.last = t;
      this.frame(Math.max(0, ms) / 1000);
      this.renderer.watch(ms);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  frame(dt: number): void {
    const t = this.top;
    if (t.name !== 'title') this.renderer.lens = null;
    this.pollPad();
    if (t.ownsCanvas) this.backdrop = null;
    else if (this.stack.some((s) => s.ownsCanvas)) { /* a paused run stays visible underneath */ }
    else this.drawBackdrop(dt);
    t.frame?.(dt);
  }

  /** Behind the menus a bot plays the game. */
  private drawBackdrop(dt: number): void {
    const calm = this.save.settings.reducedMotion;
    if (!this.backdrop || this.backdrop.world.over || this.backdrop.world.tick > 120 * 80) {
      const cfg = endless(this.randomSeed());
      cfg.waves = { ...cfg.waves!, weights: { drifter: 6, splitter: 2, charger: 1 }, budget: 5 };
      cfg.arena.walls = [];
      cfg.invincible = true;
      const bot = makeBot(SKILLED, this.randomSeed());
      this.renderer.topInset = this.renderer.bottomInset = 0;
      this.backdrop = new Session({ cfg, renderer: this.renderer, audio: this.audio, input: null, assist: 'off', ambient: true, driver: (w) => [botInput(bot, w)] });
    }
    // Hurry through the first seconds so the hoop is soon full of work, a little each frame so the menu never stalls.
    for (let i = 0; i < 5 && this.backdrop.world.tick < 500; i++) this.backdrop.tick();
    this.backdrop.paused = calm;
    this.backdrop.frame(dt);
  }

  resize(): void {
    this.renderer.dprWanted = globalThis.devicePixelRatio || 1;
    this.renderer.resize(innerWidth, innerHeight, this.renderer.dprWanted);
  }

  // ---------- menus by keyboard and gamepad ----------

  private menuKey(e: KeyboardEvent): void {
    if (e.defaultPrevented || this.top.el.dataset.playing) return;
    const field = e.target instanceof HTMLInputElement && e.target.type === 'text';
    if (e.code === 'Escape') { e.preventDefault(); this.audio.ui('back'); this.back(); return; }
    if (field) return;
    const dir = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' } as Record<string, Dir>)[e.code];
    if (!dir) return;
    if (e.target instanceof HTMLInputElement && e.target.type === 'range' && (dir === 'left' || dir === 'right')) return;
    if (e.target instanceof HTMLSelectElement) return;
    if (moveFocus(this.top.el, dir)) { e.preventDefault(); this.audio.ui('move'); }
  }

  private pollPad(): void {
    const g = navigator.getGamepads ? [...navigator.getGamepads()].find((x) => x?.connected) : null;
    if (!g) return;
    const ax = g.axes[0] ?? 0, ay = g.axes[1] ?? 0;
    const b = (i: number): boolean => !!g.buttons[i]?.pressed;
    const now = [b(0), b(1), b(12) || ay < -0.6, b(13) || ay > 0.6, b(14) || ax < -0.6, b(15) || ax > 0.6];
    const was = this.padWas;
    this.padWas = now;
    if (this.top.el.dataset.playing) return;
    const hit = (i: number): boolean => now[i] && !was[i];
    if (hit(0)) (document.activeElement as HTMLElement | null)?.click();
    else if (hit(1)) { this.audio.ui('back'); this.back(); }
    else (['up', 'down', 'left', 'right'] as const).forEach((d, i) => {
      if (!hit(i + 2)) return;
      const a = document.activeElement;
      if (a instanceof HTMLInputElement && a.type === 'range' && i > 1) { if (d === 'left') a.stepDown(); else a.stepUp(); a.dispatchEvent(new Event('input', { bubbles: true })); } else if (moveFocus(this.top.el, d)) this.audio.ui('move');
    });
  }
}

/** The bar every menu screen starts with: back, name, help. */
export function page(app: App, name: string, title: string, sub: string | null, ...body: (Node | null)[]): Screen {
  const el = h('main', { class: 'screen page', 'aria-label': title },
    h('header', { class: 'bar' },
      h('button', { class: 'btn ghost', 'data-nav': 'back', onclick: () => app.back() }, 'Back'),
      h('h1', {}, title),
      name === 'help' ? h('span', { class: 'bar-gap' }) : helpButton(app)),
    h('div', { class: 'body' }, sub ? h('p', { class: 'lede' }, sub) : null, ...body));
  return { name, el };
}
export const helpButton = (app: App): HTMLElement => h('button', { class: 'btn ghost', 'data-nav': 'help', onclick: () => app.openHelp() }, 'Help');
