import { BOSSES } from '../core/bosses.ts';
import { STAGES } from '../core/campaign.ts';
import { dayNumber } from '../core/dates.ts';
import { applyRun, dayRecord, liveStreak, triesLeft, type RunResult } from '../core/save.ts';
import { labelFor, medalRank, MEDAL_NAME, MEDAL_SCORE, MEDALS, toScore, UNBROKEN_CHAIN } from '../core/scoring.ts';
import { shareText } from '../core/share.ts';
import { createWorld, replayStep } from '../core/sim.ts';
import { isUnlocked, STYLES } from '../core/unlocks.ts';
import type { World } from '../core/types.ts';
import { Renderer } from '../render/renderer.ts';
import { helpButton, type App, type Make } from './app.ts';
import { clock, h, medalIcon, num, setText } from './dom.ts';
import { gameScreen, stageSpec, type RunSpec } from './game.ts';
import { drawHeat, drawLines } from './maps.ts';
import { Session } from './session.ts';
import { stageConfig } from '../core/campaign.ts';
import { endless } from '../core/modes.ts';

interface Args { world: World; result: RunResult; again: Make }

/** Share through the phone's share sheet, else the clipboard, else a box to copy from. */
export async function share(app: App, text: string): Promise<void> {
  try {
    if (navigator.share && globalThis.matchMedia?.('(pointer: coarse)').matches) { await navigator.share({ text }); return; }
  } catch (e) { if ((e as Error).name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text); app.toast('Copied. Paste it anywhere.'); } catch {
    const box = h('input', { class: 'field', readonly: true, value: text, 'aria-label': 'Share text' });
    app.toast('Copy this line:');
    app.root.querySelector('.toast:last-child')?.append(box);
    box.select();
  }
}

function headline(r: RunResult): string {
  if (r.mode === 'campaign') return r.stars ? 'Stage sewn up' : 'Needle broken';
  if (r.mode === 'bossrush') return r.reason === 'goal' ? 'All four sewn up' : 'Needle broken';
  if (r.mode === 'practice') return 'Practice over';
  return labelFor(r.medal);
}

/** One short, useful line about what to try next. */
function advice(r: RunResult, w: World): string {
  const p = w.players[0];
  if (r.mode === 'campaign' && r.stage) {
    const s = STAGES[r.stage - 1];
    if (!r.stars) return s.boss ? 'Use the small ones to stay in the air, then hit the bright number.' : s.tip;
    return r.stars === 3 ? 'All three stars. Nothing left to prove here.' : r.chain < s.star ? `Reach a ${s.star} chain for another star.` : 'Clear it without breaking a needle for another star.';
  }
  if (r.medal === 'unbroken') return 'The rarest medal there is.';
  if (p.dashes > 6 && p.misses / p.dashes > 0.4) return 'Lots of dashes hit nothing. Wait for the white marks before you go.';
  if (r.medal === 'none') return `Bronze starts at ${num(MEDAL_SCORE.bronze)}. Longer chains are worth far more than single buttons.`;
  if (r.medal === 'bronze') return `Silver starts at ${num(MEDAL_SCORE.silver)}. Lines of buttons are worth waiting for.`;
  if (r.medal === 'silver') return `Gold starts at ${num(MEDAL_SCORE.gold)}. Plan the next line while time is slow.`;
  if (r.score >= MEDAL_SCORE.unbroken && p.torn && r.chain >= UNBROKEN_CHAIN) return 'So close. Unbroken means not one broken needle.';
  return `Unbroken needs ${num(MEDAL_SCORE.unbroken)}, a ${UNBROKEN_CHAIN} chain and no broken needles.`;
}

const BROKE: Record<NonNullable<World['brokenBy']>, string> = {
  drifter: 'A button rolled into you.', shard: 'Half a popper got you.', splitter: 'A popper got you.', shield: 'A thimble ran you down.', charger: 'A pin ran you through.', turret: 'You drifted into a pincushion.', magnet: 'A magnet got hold of you.', elite: 'A buckle caught you.', orb: 'A bead hit you.', boss: 'You touched the big one.',
};
const lost = (r: RunResult, w: World): string => (r.reason === 'dead' && w.brokenBy ? `${BROKE[w.brokenBy]} ` : '');

/** How close you came to the next thing worth having: the words, and how full the tape is. */
export function chase(r: RunResult, w: World): { text: string; fill: number } | null {
  const p = w.players[0];
  const to = (have: number, want: number, text: (left: number) => string): { text: string; fill: number } => ({ text: text(Math.max(0, want - have)), fill: Math.min(1, have / want) });
  if (r.mode === 'campaign' && r.stage && !r.stars) {
    const g = STAGES[r.stage - 1].goal;
    if (g.type === 'kills') return to(p.kills, g.n, (n) => `${n} short of clearing it`);
    if (g.type === 'chain') return to(p.bestChain, g.n, (n) => `${n} short of a ${g.n} chain`);
    if (g.type === 'survive') return to(w.time, g.n, (n) => `${Math.ceil(n)} seconds short`);
  }
  if (w.boss && !r.stars && r.reason === 'dead') {
    const b = w.boss, all = b.rounds * b.weak.length;
    return to(b.round * b.weak.length + b.next, all, (n) => `${BOSSES[b.kind].name} had ${n} of ${all} points left`);
  }
  if (r.mode === 'campaign' && r.stage && r.chain < STAGES[r.stage - 1].star) return to(r.chain, STAGES[r.stage - 1].star, (n) => `${n} short of the chain star`);
  if (r.mode === 'campaign' || r.mode === 'bossrush' || r.mode === 'practice' || r.medal === 'unbroken') return null;
  const next = MEDALS[medalRank(r.medal) + 1] as 'bronze' | 'silver' | 'gold' | 'unbroken';
  if (next === 'unbroken' && r.score >= MEDAL_SCORE.unbroken) return r.chain < UNBROKEN_CHAIN ? to(r.chain, UNBROKEN_CHAIN, (n) => `${n} links short of Unbroken`) : { text: 'One broken needle short of Unbroken', fill: 0.99 };
  return to(r.score, MEDAL_SCORE[next], (n) => `${num(n)} short of ${MEDAL_NAME[next].toLowerCase()}`);
}

export function resultsScreen({ world, result: r, again }: Args): Make {
  return (app) => {
    const before = app.save;
    const after = applyRun(before, r, app.today);
    app.update(after);
    const calm = after.settings.reducedMotion;
    const isNew = r.mode !== 'practice' && r.score > 0 && r.score > before.stats.bestScore;
    const fresh = STYLES.filter((s) => s.needs && !isUnlocked(s, before.stats.medals) && isUnlocked(s, after.stats.medals));
    const scored = r.mode !== 'campaign' && r.mode !== 'bossrush' && r.mode !== 'practice';

    const big = h('div', { class: 'big-score', 'data-score': r.score }, calm ? num(r.score) : '0');
    const tries = r.mode === 'daily' && r.key ? triesLeft(after, r.key) : null;
    const canAgain = tries === null || tries > 0;
    const nextStage = r.mode === 'campaign' && r.stars > 0 && r.stage! < STAGES.length ? r.stage! + 1 : null;

    const facts: [string, string][] = [['Best chain', num(r.chain)], ['Stitched down', num(r.kills)], ['Most in one dash', num(r.multi)], ['Doubles or more', num(world.players[0].multis)], ['Beads caught', num(r.slices)], ['Time', clock(r.seconds)]];
    const notes: string[] = [];
    if (isNew) notes.push('New best score');
    if (r.chain > before.stats.bestChain && r.chain > 1 && r.mode !== 'practice') notes.push('New best chain');
    if (r.mode === 'daily' && r.key) {
      const d = dayRecord(after, r.key);
      if (r.score < d.best) notes.push(`Today\u2019s best is still ${num(d.best)}`);
      const s = liveStreak(after.streak, r.key);
      if (s > 1) notes.push(`${s} day streak`);
    }
    for (const s of fresh) notes.push(`New stitch: ${s.name}`);

    const goal = chase(r, world);
    const view = replayView(app, world);
    const badge = r.mode === 'campaign'
      ? h('div', { class: 'stars', 'aria-label': `${r.stars} of 3 stars` }, ...[1, 2, 3].map((i) => h('i', { class: i <= r.stars ? 'on' : '', style: `--d:${i}` })))
      : scored ? h('div', { class: 'medal-slot', 'aria-label': MEDAL_NAME[r.medal] }, medalIcon(r.medal)) : null;

    const el = h('main', { class: `screen page results tier-${r.medal}`, 'aria-label': 'Results' },
      h('header', { class: 'bar' }, h('button', { class: 'btn ghost', 'data-nav': 'back', onclick: () => app.goHome() }, 'Menu'), h('h1', { class: 'small' }, r.note), helpButton(app)),
      h('div', { class: 'body results-grid' },
        h('section', { class: 'verdict' },
          h('div', { class: 'verdict-top' }, badge, h('div', {}, h('h2', { class: 'label' }, headline(r)), big)),
          notes.length ? h('ul', { class: 'notes' }, ...notes.map((n) => h('li', {}, n))) : null,
          goal ? h('div', { class: `chase${goal.fill >= 0.8 && goal.fill < 1 ? ' near' : ''}`, style: `--fill:${goal.fill}` }, h('b', {}, goal.text), h('div', { class: 'tape' }, h('i'))) : null,
          h('p', { class: 'advice' }, lost(r, world), advice(r, world)),
          h('dl', { class: 'facts' }, ...facts.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))),
          h('div', { class: 'row' },
            nextStage ? h('button', { class: 'btn primary', 'data-first': true, 'data-act': 'next', onclick: () => app.replace(gameScreen(stageSpec(nextStage, () => stageConfig(STAGES[nextStage - 1])))) }, 'Next stage') : null,
            h('button', { class: `btn${nextStage ? '' : ' primary'}`, 'data-first': !nextStage && canAgain, 'data-act': 'again', disabled: !canAgain, onclick: () => app.replace(again) }, 'Play again'),
            !canAgain ? h('button', { class: 'btn primary', 'data-first': true, 'data-act': 'endless', onclick: () => app.replace(gameScreen(endlessSpec(app))) }, 'Play Endless') : null,
            h('button', { class: 'btn', 'data-act': 'menu', onclick: () => app.goHome() }, 'Menu'),
            r.mode !== 'practice' ? h('button', { class: 'btn', 'data-act': 'share', onclick: () => void share(app, shareText(r)) }, 'Share') : null),
          tries !== null ? h('p', { class: 'note' }, tries ? `${tries} ${tries === 1 ? 'try' : 'tries'} left on Day ${dayNumber(r.key!)}. Your best counts.` : `That was your last try for Day ${dayNumber(r.key!)}. A new arena opens at midnight.`) : null),
        view.el));

    let t = 0, rang = false;
    return {
      name: 'results', el,
      dispose: () => view.dispose(),
      frame: (dt) => {
        t += dt;
        if (!calm && t < 1.4) setText(big, num(r.score * (1 - (1 - Math.min(1, t / 1.1)) ** 3)));
        else if (big.textContent !== num(r.score)) setText(big, num(r.score));
        if (!rang && t > (calm ? 0.1 : 1)) {
          rang = true;
          el.classList.add('revealed');
          if (medalRank(r.medal) > 0 && scored) app.audio.medal(r.medal);
          else if (r.stars) app.audio.medal(r.stars === 3 ? 'gold' : 'silver');
        }
        view.frame(dt);
      },
    };
  };
}

export const endlessSpec = (app: App): RunSpec => ({ cfg: () => endless(app.randomSeed()), title: 'Endless', brief: ['The buttons never stop coming. How long can you keep the thread going?'] });

type Tab = 'lines' | 'heat' | 'best';

/** The picture of the run: dash lines, kill heatmap, and a live replay of the best chain. */
function replayView(app: App, w: World): { el: HTMLElement; frame: (dt: number) => void; dispose: () => void } {
  const cv = h('canvas', { class: 'map', role: 'img' });
  const live = h('canvas', { class: 'map', role: 'img', 'aria-label': 'Replay of your best chain', hidden: true });
  const caption = h('p', { class: 'note' });
  const p = w.players[0];
  let tab: Tab = 'lines';
  let grow = app.save.settings.reducedMotion ? 1 : 0;
  let drawn = false;
  let show: { session: Session; i: number; hold: number } | null = null;
  let load: { world: World; i: number; to: number } | null = null;
  let mini: Renderer | null = null;

  const names: [Tab, string][] = [['lines', 'Your stitching'], ['heat', 'Cross stitch'], ['best', 'Best chain']];
  const buttons = names.map(([id, name]) => h('button', { class: 'tab', role: 'tab', 'data-tab': id, 'aria-selected': id === 'lines' ? 'true' : 'false', disabled: id === 'best' && p.bestChain < 2, onclick: () => pick(id) }, name));
  const pick = (id: Tab): void => {
    tab = id;
    drawn = false;
    grow = id === 'lines' && !app.save.settings.reducedMotion ? 0 : 1;
    buttons.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === id)));
    cv.hidden = id === 'best';
    live.hidden = id !== 'best';
    if (id === 'best') startReplay();
    else show = load = null;
    setText(caption, id === 'lines' ? 'Bold stitches caught something. Thin ones missed.' : id === 'heat' ? 'Bigger crosses mean more buttons caught there.' : 'Loading replay');
  };

  /** Re-run the recorded dashes up to just before the best chain, then play it back at normal speed. */
  const startReplay = (): void => {
    show = null;
    load = { world: createWorld(w.cfg), i: 0, to: Math.max(0, p.bestFrom - 70) };
  };
  const ready = (from: World, i: number): void => {
    mini ??= new Renderer(live);
    mini.fitAll = true;
    mini.setLook(app.look());
    const session = new Session({ cfg: w.cfg, renderer: mini, audio: app.audio, input: null, assist: 'off', mute: true, driver: (x) => {
      const cmd: (number | null)[] = [null, null];
      while (show && show.i < w.log.length && w.log[show.i] === x.tick + 1) { cmd[w.log[show.i + 1]] = w.log[show.i + 2]; show.i += 3; }
      return cmd;
    } });
    Object.assign(session.world, from);
    show = { session, i, hold: 0 };
    setText(caption, `Your ${p.bestChain} chain, exactly as you played it.`);
  };

  const el = h('section', { class: 'replay', 'aria-label': 'Replay' }, h('div', { class: 'tabs', role: 'tablist' }, ...buttons), h('div', { class: 'map-box' }, cv, live), caption);
  pick('lines');
  return {
    el,
    dispose: () => { show = load = null; },
    frame: (dt) => {
      if (tab === 'lines') {
        if (grow < 1) { grow = Math.min(1, grow + dt / 1.6); drawLines(cv, w, app.look(), grow); drawn = grow >= 1; }
        else if (!drawn) { drawn = true; drawLines(cv, w, app.look()); }
      } else if (tab === 'heat') {
        if (!drawn) { drawn = true; drawHeat(cv, w, app.look()); }
      } else if (load) {
        // Long runs load in slices so the page never freezes.
        for (let n = 0; n < 2500 && load.world.tick < load.to && !load.world.over; n++) load.i = replayStep(load.world, w.log, load.i);
        if (load.world.tick >= load.to || load.world.over) { const l = load; load = null; ready(l.world, l.i); }
      } else if (show && mini) {
        const width = live.clientWidth || 600;
        mini.resize(width, (width * w.cfg.arena.h) / w.cfg.arena.w, globalThis.devicePixelRatio || 1);
        show.session.frame(dt);
        if (show.session.world.tick > p.bestTo + 90 || show.session.world.over) { show.hold += dt; show.session.paused = true; if (show.hold > 1.2) startReplay(); }
      }
    },
  };
}

export function versusResults(w: World, again: Make): Make {
  return (app) => {
    const [a, b] = w.players;
    app.update(applyRun(app.save, { mode: 'versus', key: null, stage: null, stars: 0, score: toScore(a.raw), chain: a.bestChain, kills: a.kills, multi: a.bestMulti, dashes: a.dashes, slices: a.slices, medal: 'none', reason: 'time', seconds: w.time, note: 'Versus', ghost: null }, app.today));
    const won = a.raw === b.raw ? 'A perfect tie' : a.raw > b.raw ? 'Player 1 wins' : 'Player 2 wins';
    const row = (k: string, f: (p: typeof a) => number): HTMLElement => h('tr', {}, h('td', {}, num(f(a))), h('th', { scope: 'row' }, k), h('td', {}, num(f(b))));
    const el = h('main', { class: 'screen center', 'aria-label': 'Versus results' }, h('div', { class: 'card wide' },
      h('h1', {}, won),
      h('table', { class: 'duel' }, h('thead', {}, h('tr', {}, h('th', { class: 'p1' }, 'Player 1'), h('th', {}, ''), h('th', { class: 'p2' }, 'Player 2'))),
        h('tbody', {}, row('Points', (p) => p.raw), row('Stitched down', (p) => p.kills), row('Best chain', (p) => p.bestChain), row('Tags', (p) => p.tags), row('Broken needles', (p) => p.deaths))),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', 'data-first': true, 'data-act': 'again', onclick: () => app.replace(again) }, 'Play again'),
        h('button', { class: 'btn', 'data-nav': 'back', onclick: () => app.goHome() }, 'Menu'),
        h('button', { class: 'btn ghost', 'data-nav': 'help', onclick: () => app.openHelp() }, 'Help'))));
    return { name: 'results', el };
  };
}
