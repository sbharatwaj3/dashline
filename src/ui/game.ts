import { BOSSES } from '../core/bosses.ts';
import { goalText, STAGES, starsFor } from '../core/campaign.ts';
import { TUNE } from '../core/constants.ts';
import type { DayKey } from '../core/dates.ts';
import { dayRecord, triesLeft, useTry, type RunResult } from '../core/save.ts';
import { MEDAL_NAME, MEDAL_SCORE, MEDALS, medalFor, multiplier, toScore } from '../core/scoring.ts';
import { scoreOf } from '../core/sim.ts';
import { startTutorial, TUTORIAL, tutorialStep } from '../core/tutorial.ts';
import type { GameEvent, RunConfig, World } from '../core/types.ts';
import type { App, Make, Screen } from './app.ts';
import { clock, h, num, setText } from './dom.ts';
import { RunInput } from './input.ts';
import { resultsScreen, versusResults } from './results.ts';
import { Session } from './session.ts';
import { settingsScreen } from './screens-more.ts';

export interface RunSpec {
  /** Builds the config; called again on every restart. */
  cfg: () => RunConfig;
  title: string;
  /** Lines shown before the run starts. */
  brief: string[];
  key?: DayKey;
  stage?: number;
  speed?: number;
  /** Go straight in, without the opening card: used for another try. */
  quick?: boolean;
}

/** Start a run. Results, pause and restarts are all handled from here. */
export function gameScreen(spec: RunSpec): Make {
  return (app) => new GameScreen(app, spec).screen;
}

class GameScreen {
  readonly screen: Screen;
  private app: App;
  private spec: RunSpec;
  private input: RunInput;
  private session!: Session;
  private phase: 'ready' | 'play' | 'paused' | 'count' | 'ending' = 'ready';
  private timer = 0;
  private trySpent = false;
  private tut = startTutorial();
  private el: HTMLElement;
  private score = h('div', { class: 'hud-score' }, '0');
  private chainBox = h('div', { class: 'hud-chain' }, '');
  private mid = h('div', { class: 'hud-time' });
  private bar = h('div', { class: 'hud-bar' });
  private boss = h('div', { class: 'hud-boss', hidden: true });
  private goal = h('div', { class: 'hud-goal' });
  private chance = h('div', { class: 'hud-chance', role: 'img' });
  private overlay = h('div', { class: 'overlay' });
  private lesson = h('div', { class: 'lesson', hidden: true });
  private shown = 0;
  private pauseBtn: HTMLButtonElement;

  constructor(app: App, spec: RunSpec) {
    this.app = app;
    this.spec = spec;
    const two = spec.cfg().players === 2;
    this.pauseBtn = h('button', { class: 'btn ghost hud-btn', 'data-nav': 'pause', tabindex: '-1', onclick: () => this.pause() }, 'Pause');
    this.el = h('main', { class: `screen game${two ? ' two' : ''}`, 'aria-label': spec.title },
      h('div', { class: 'hud' },
        h('div', { class: 'hud-left' }, this.score, h('div', {}, this.chainBox, this.goal)),
        h('div', { class: 'hud-mid' }, this.mid, this.bar, this.boss),
        h('div', { class: 'hud-right' }, this.chance, this.pauseBtn, h('button', { class: 'btn ghost hud-btn', 'data-nav': 'help', tabindex: '-1', onclick: () => { if (this.phase !== 'paused') this.pause(); app.openHelp(); } }, 'Help'))),
      this.lesson, this.overlay);
    this.input = new RunInput(app.canvas, app.save.settings.keys, two ? 2 : 1, {
      spark: (i) => { const p = this.session.world.players[i]; return app.renderer.toScreen(p.x, p.y); },
      pause: () => this.pause(),
      restart: () => { if (this.phase === 'play' && this.canRestart()) this.again(); },
      wake: () => { if (this.phase === 'ready') this.launch(); },
    });
    const blur = (): void => { if (this.phase === 'play' || this.phase === 'count') this.pause(); };
    const hide = (): void => { if (document.hidden) blur(); };
    document.addEventListener('visibilitychange', hide);
    addEventListener('blur', blur);
    this.screen = {
      name: 'game', el: this.el, ownsCanvas: true, session: () => this.session,
      frame: (dt) => this.frame(dt),
      resume: () => { this.input.setKeys(app.save.settings.keys); this.applyLook(); },
      onBack: () => { this.pause(); return true; },
      dispose: () => { this.input.dispose(); document.removeEventListener('visibilitychange', hide); removeEventListener('blur', blur); app.audio.stopHum(); app.renderer.topInset = app.renderer.bottomInset = 0; },
    };
    this.begin();
    if (spec.quick) this.launch();
  }

  private applyLook(): void { this.session.speed = this.spec.speed ?? 1; }

  private canRestart(): boolean {
    const { cfg, key } = { cfg: this.session.world.cfg, key: this.spec.key };
    return cfg.mode !== 'daily' || !key || triesLeft(this.app.save, key) > 0;
  }

  /** Set up a fresh run and wait for the first press. */
  private begin(): void {
    const { app, spec } = this;
    const cfg = { ...spec.cfg() };
    cfg.bullet = cfg.players === 2 ? 0 : cfg.mode === 'tutorial' ? Math.max(0.6, app.save.settings.bullet) : app.save.settings.bullet;
    const ghost = cfg.mode === 'daily' && app.save.settings.ghost && spec.key ? app.save.ghosts[spec.key]?.path : null;
    this.trySpent = false;
    this.tut = startTutorial();
    this.shown = 0;
    app.renderer.topInset = 62;
    app.renderer.bottomInset = 0;
    this.session = new Session({
      cfg, renderer: app.renderer, audio: app.audio, input: this.input, assist: app.save.settings.assist, speed: spec.speed, ghost,
      onEvents: (e, w) => this.onEvents(e, w), onFrame: (w) => this.hud(w),
    });
    this.session.paused = true;
    this.input.active = true;
    this.input.clear();
    this.phase = 'ready';
    this.el.dataset.playing = '1';
    app.audio.stopHum();
    app.audio.play(cfg.bosses.length ? 'boss' : 'run');
    const tries = cfg.mode === 'daily' && spec.key ? triesLeft(app.save, spec.key) : null;
    this.overlay.className = 'overlay brief';
    this.overlay.hidden = false;
    this.overlay.replaceChildren(h('div', { class: 'card brief-card' },
      h('h2', {}, spec.title),
      ...spec.brief.map((t) => h('p', {}, t)),
      tries !== null ? h('p', { class: 'note' }, tries === 1 ? 'Last try today. It counts from your first dash.' : `${tries} tries left today. A try counts from your first dash.`) : null,
      h('button', { class: 'btn primary', 'data-first': true, onclick: () => this.launch() }, 'Start'),
      h('p', { class: 'note' }, 'or click, tap or press the dash button')));
    this.overlay.onpointerdown = (e) => { if (e.target === this.overlay) this.launch(); };
    this.lesson.hidden = true;
    this.hud(this.session.world);
  }

  private again(): void { this.begin(); this.launch(); }

  private launch(): void {
    if (this.phase !== 'ready') return;
    this.app.audio.unlock();
    this.app.audio.ui('go');
    this.input.clear();
    this.overlay.hidden = true;
    this.phase = 'play';
    this.session.paused = false;
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (this.session.world.cfg.mode === 'tutorial') this.showLesson();
  }

  private pause(): void {
    if (this.phase === 'ending') return;
    if (this.phase === 'paused') { if (this.app.top === this.screen) this.resume(); return; }
    const wasReady = this.phase === 'ready';
    this.phase = 'paused';
    this.session.paused = true;
    delete this.el.dataset.playing;
    this.input.active = false;
    this.input.clear();
    this.app.audio.stopHum();
    const tut = this.session.world.cfg.mode === 'tutorial';
    const again = this.canRestart();
    const daily = this.session.world.cfg.mode === 'daily';
    this.overlay.hidden = false;
    this.overlay.className = 'overlay';
    this.overlay.onpointerdown = null;
    this.overlay.replaceChildren(h('div', { class: 'card', role: 'dialog', 'aria-label': 'Paused' },
      h('h2', {}, 'Paused'),
      h('button', { class: 'btn primary', 'data-first': true, 'data-act': 'resume', onclick: () => (wasReady ? this.begin() : this.resume()) }, 'Resume'),
      h('button', { class: 'btn', 'data-act': 'restart', disabled: !again, onclick: () => this.again() }, daily ? 'Restart (new try)' : 'Restart'),
      h('button', { class: 'btn', onclick: () => this.app.push(settingsScreen) }, 'Settings'),
      h('button', { class: 'btn', onclick: () => this.app.openHelp() }, 'Help'),
      h('button', { class: 'btn', 'data-nav': 'menu', onclick: () => this.leave() }, tut ? 'Skip tutorial' : 'Menu'),
      daily && this.trySpent ? h('p', { class: 'note' }, 'This try is already used. Leaving ends it without a score.') : null));
    this.overlay.querySelector<HTMLElement>('[data-first]')?.focus();
  }

  private leave(): void {
    if (this.session.world.cfg.mode === 'tutorial') this.app.update({ ...this.app.save, tutorialDone: true });
    this.app.goHome();
  }

  /** Count 3-2-1 so nobody is dropped back into danger. */
  private resume(): void {
    if (this.phase !== 'paused') return;
    this.phase = 'count';
    this.timer = 3;
    this.el.dataset.playing = '1';
    this.overlay.className = 'overlay count';
    this.overlay.replaceChildren(h('div', { class: 'count-num', 'aria-live': 'assertive' }, '3'));
    this.app.audio.ui('count');
  }

  private frame(dt: number): void {
    if (this.phase === 'count') {
      const before = Math.ceil(this.timer);
      this.timer -= dt;
      const now = Math.ceil(this.timer);
      if (this.timer <= 0) {
        this.phase = 'play';
        this.overlay.hidden = true;
        this.input.active = true;
        this.input.clear();
        this.session.paused = false;
        this.app.audio.ui('go');
      } else if (now !== before) {
        this.overlay.replaceChildren(h('div', { class: 'count-num' }, String(now)));
        this.app.audio.ui('count');
      }
    }
    if (this.phase === 'ending') {
      this.timer -= dt;
      if (this.timer <= 0) { this.finish(); return; }
    }
    // The run reads the gamepad itself; on the start and pause cards it has to be read here.
    if (this.session.paused) this.input.poll(0);
    this.session.frame(dt);
  }

  private onEvents(events: readonly GameEvent[], w: World): void {
    const { app, spec } = this;
    if (w.cfg.mode === 'tutorial') {
      if (tutorialStep(this.tut, w, events, 0)) {
        app.audio.ui('good');
        if (this.tut.done) { this.phase = 'ending'; this.timer = 0.9; } else this.showLesson();
      } else this.showLesson();
    }
    for (const e of events) {
      if (e.type === 'dash' && !this.trySpent && w.cfg.mode === 'daily' && spec.key) {
        this.trySpent = true;
        app.update(useTry(app.save, spec.key));
      }
      if (e.type === 'over') {
        this.phase = 'ending';
        this.input.active = false;
        // Let the last moment land before the results.
        this.timer = e.reason === 'dead' ? 1.15 : 0.9;
      }
    }
  }

  private showLesson(): void {
    const s = TUTORIAL[this.tut.step];
    const text = s.text(this.input.players[0].device);
    const sig = `${this.tut.step}/${this.tut.count}/${text}`;
    if (this.lesson.dataset.sig === sig && !this.lesson.hidden) return;
    this.lesson.dataset.sig = sig;
    this.lesson.hidden = false;
    this.lesson.replaceChildren(
      h('div', { class: 'lesson-step' }, `${this.tut.step + 1} of ${TUTORIAL.length}`),
      h('h2', {}, s.title), h('p', {}, text),
      h('div', { class: 'pips' }, ...Array.from({ length: s.need }, (_, i) => h('i', { class: i < this.tut.count ? 'on' : '' }))),
      h('button', { class: 'btn ghost', 'data-act': 'skip', onclick: () => this.leave() }, 'Skip'));
  }

  /** Keep the arena clear of the lesson: it sits at the bottom, or in the top strip on sideways phones. */
  private clearLesson(): void {
    const r = this.app.renderer, box = this.lesson;
    const top = box.offsetTop < 40;
    r.topInset = top && !box.hidden ? Math.max(62, box.offsetTop + box.offsetHeight + 4) : 62;
    r.bottomInset = top || box.hidden ? 0 : innerHeight - box.offsetTop;
  }

  private hud(w: World): void {
    const p = w.players[0];
    const c = w.cfg;
    if (c.mode === 'tutorial') {
      tutorialStep(this.tut, w, [], this.session.paused ? 0 : 1 / 60);
      if (!this.session.paused && this.phase === 'play') this.showLesson();
      this.clearLesson();
      setText(this.score, '');
      setText(this.mid, '');
      return;
    }
    if (c.players === 2) {
      setText(this.score, `P1 ${num(w.players[0].raw)}`);
      setText(this.chainBox, `P2 ${num(w.players[1].raw)}`);
    } else {
      const s = scoreOf(w);
      // The number rolls up instead of jumping.
      this.shown = this.app.save.settings.reducedMotion ? s : this.shown + (s - this.shown) * 0.22;
      if (Math.abs(s - this.shown) < 12) this.shown = s;
      setText(this.score, num(this.shown));
      setText(this.chainBox, p.chain > 1 ? `chain ${p.chain}  x${multiplier(p.chain).toFixed(1)}` : p.bestChain ? `best chain ${p.bestChain}` : '');
      setText(this.goal, this.spec.stage || c.mode === 'practice' || c.mode === 'bossrush' ? '' : nextMedal(s));
      if (!c.invincible && this.chance.dataset.n !== String(p.spare)) {
        this.chance.dataset.n = String(p.spare);
        this.chance.setAttribute('aria-label', p.spare ? `${p.spare} spare ${p.spare === 1 ? 'needle' : 'needles'}` : 'Last needle');
        this.chance.replaceChildren(h('span', {}, p.spare ? 'Spares' : 'Last needle'), ...Array.from({ length: TUNE.spares }, (_, i) => h('i', { class: i < p.spare ? 'on' : '' })));
      }
    }
    const g = c.goal;
    let fill = 0;
    if (g?.type === 'kills') { setText(this.mid, `${Math.min(p.kills, g.n)} / ${g.n}`); fill = p.kills / g.n; }
    else if (g?.type === 'chain') { setText(this.mid, `chain ${p.bestChain} / ${g.n}`); fill = p.bestChain / g.n; }
    else if (g?.type === 'survive') { setText(this.mid, clock(Math.ceil(g.n - w.time))); fill = w.time / g.n; }
    else if (c.duration) { setText(this.mid, clock(Math.ceil(c.duration - w.time))); fill = w.time / c.duration; }
    else if (g?.type !== 'boss') setText(this.mid, clock(w.time));
    this.bar.style.setProperty('--fill', String(Math.min(1, fill)));
    this.bar.hidden = !fill;
    this.boss.hidden = !w.boss;
    if (w.boss) {
      const sig = `${w.boss.kind}${w.boss.round}${w.boss.next}`;
      if (this.boss.dataset.sig !== sig) {
        this.boss.dataset.sig = sig;
        this.boss.replaceChildren(h('b', {}, `${BOSSES[w.boss.kind].name} ${w.boss.round + 1}/${w.boss.rounds}`), h('span', { class: 'pips' }, ...w.boss.weak.map((_, i) => h('i', { class: i < w.boss!.next ? 'on' : '' }))));
        setText(this.mid, '');
      }
    }
  }

  private finish(): void {
    const { app, spec, session } = this;
    const w = session.world, c = w.cfg;
    if (c.mode === 'tutorial') {
      app.update({ ...app.save, tutorialDone: true });
      app.go(tutorialDone);
      return;
    }
    const again: Make = gameScreen({ ...spec, quick: true });
    if (c.players === 2) {
      app.replace(versusResults(w, again));
      return;
    }
    const p = w.players[0];
    const score = toScore(p.raw);
    const stage = spec.stage ? STAGES[spec.stage - 1] : null;
    const r: RunResult = {
      mode: c.mode, key: spec.key ?? null, stage: spec.stage ?? null,
      stars: stage ? starsFor(stage, w.over === 'goal', p.torn, p.bestChain) : 0,
      score, chain: p.bestChain, kills: p.kills, multi: p.bestMulti, dashes: p.dashes, slices: p.slices,
      medal: c.mode === 'campaign' || c.mode === 'practice' || c.mode === 'bossrush' ? 'none' : medalFor(score, p.bestChain, p.torn),
      reason: w.over ?? 'dead', seconds: Math.round(w.time * 10) / 10, note: spec.title, ghost: c.mode === 'daily' ? session.path : null,
    };
    app.replace(resultsScreen({ world: w, result: r, again }));
  }
}

/** What to reach for right now, so there is always a next goal on screen. */
function nextMedal(score: number): string {
  const m = MEDALS.find((x) => x !== 'none' && score < MEDAL_SCORE[x]);
  return m && m !== 'none' ? `${MEDAL_NAME[m]} at ${num(MEDAL_SCORE[m])}` : 'Top of the chart';
}

/** Shown once the four lessons are finished. */
const tutorialDone: Make = (app) => {
  const el = h('main', { class: 'screen center', 'aria-label': 'Tutorial complete' },
    h('div', { class: 'card' },
      h('h1', {}, 'You are ready'),
      h('p', {}, 'Aim, dash, stitch, keep the chain. Watch the ring around your needle: when it runs out, you touch the felt and the chain ends.'),
      h('button', { class: 'btn primary', 'data-first': true, onclick: () => { app.goHome(); app.push(dailyEntry.make); } }, 'Play today\u2019s hoop'),
      h('button', { class: 'btn', 'data-nav': 'back', onclick: () => app.goHome() }, 'Menu'),
      h('button', { class: 'btn ghost', 'data-nav': 'help', onclick: () => app.openHelp() }, 'Help')));
  return { name: 'tutorial-done', el };
};
/** Filled in by the daily screen, to avoid a circular import. */
export const dailyEntry: { make: Make } = { make: () => { throw new Error('daily screen not registered'); } };

export const stageSpec = (n: number, cfg: () => RunConfig): RunSpec => {
  const s = STAGES[n - 1];
  return { cfg, title: `Stage ${n}: ${s.name}`, brief: [s.tip, `Goal: ${goalText(s.goal)}.`], stage: n };
};
export const bestToday = (app: App, key: DayKey): number => dayRecord(app.save, key).best;
