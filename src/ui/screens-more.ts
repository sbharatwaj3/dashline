import { TUNE } from '../core/constants.ts';
import { prettyDay } from '../core/dates.ts';
import { STAGES } from '../core/campaign.ts';
import { ACTIONS, cleanName, DEFAULT_KEYS, liveStreak, stagesCleared, type Action, type Settings } from '../core/save.ts';
import { MEDAL_NAME, MEDAL_SCORE, MEDALS, UNBROKEN_CHAIN, type Medal } from '../core/scoring.ts';
import type { EnemyKind } from '../core/types.ts';
import { COLORS, colorHex, isUnlocked, STYLES } from '../core/unlocks.ts';
import { paletteFor } from '../render/look.ts';
import { strokeTrail } from '../render/renderer.ts';
import { drawEnemy } from '../render/shapes.ts';
import { page, type App, type Make } from './app.ts';
import { h, medalIcon, num } from './dom.ts';
import { tutorialRun } from './screens.ts';

// ---------- Settings ----------

export const KEY_NAMES: Record<Action, string> = { up: 'Aim up', down: 'Aim down', left: 'Aim left', right: 'Aim right', dash: 'Dash', pause: 'Pause', restart: 'Restart' };
export const keyLabel = (code: string): string => ({ Space: 'Space', Escape: 'Esc', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' } as Record<string, string>)[code] ?? code.replace(/^Key|^Digit/, '').replace(/([a-z])([A-Z])/g, '$1 $2');

/** Give `code` to an action. If another action had it, the two swap so nothing is left without a key. */
export function remap(keys: Settings['keys'], a: Action, code: string): Settings['keys'] {
  const next = structuredClone(keys);
  const old = next[a][0];
  for (const b of ACTIONS) {
    if (b === a || !next[b].includes(code)) continue;
    next[b] = next[b].filter((k) => k !== code);
    if (!next[b].length) next[b] = [old];
  }
  next[a] = [code, ...next[a].slice(1).filter((k) => k !== code)];
  return next;
}

export const settingsScreen: Make = (app) => {
  const set = (patch: Partial<Settings>): void => { app.update({ ...app.save, settings: { ...app.save.settings, ...patch } }); app.applySettings(); };
  const s = (): Settings => app.save.settings;
  const slider = (label: string, key: 'sound' | 'music' | 'bullet', hint: string): HTMLElement => {
    const out = h('output', {}, `${Math.round(s()[key] * 100)}%`);
    const id = `set-${key}`;
    return h('div', { class: 'setting' }, h('label', { for: id }, label, h('small', {}, hint)),
      h('input', { id, type: 'range', min: 0, max: 100, step: 5, value: Math.round(s()[key] * 100), oninput: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); out.textContent = `${v}%`; set({ [key]: v / 100 }); if (key === 'sound') app.audio.ui('tap'); } }), out);
  };
  const toggle = (label: string, key: 'shake' | 'reducedMotion' | 'contrast' | 'colorBlind' | 'ghost', hint: string): HTMLElement => {
    const b = h('button', { class: 'switch', role: 'switch', 'aria-checked': String(s()[key]), 'aria-label': label, 'data-set': key, onclick: () => { set({ [key]: !s()[key] }); b.setAttribute('aria-checked', String(s()[key])); } });
    return h('div', { class: 'setting' }, h('span', {}, label, h('small', {}, hint)), b);
  };
  const assist = h('button', { class: 'btn', 'data-set': 'assist', 'aria-label': 'Aim assist', onclick: () => { set({ assist: s().assist === 'off' ? 'light' : 'off' }); assist.textContent = s().assist === 'off' ? 'Off' : 'Light'; } }, s().assist === 'off' ? 'Off' : 'Light');

  const keyList = h('div', { class: 'keys' });
  let stop: (() => void) | null = null;
  const drawKeys = (): void => {
    keyList.replaceChildren(...ACTIONS.map((a) => {
      const b = h('button', { class: 'btn key', 'data-key': a, onclick: () => listen(a, b) }, s().keys[a].map(keyLabel).join(' or '));
      return h('div', { class: 'setting' }, h('span', {}, KEY_NAMES[a]), b);
    }));
  };
  const listen = (a: Action, b: HTMLElement): void => {
    stop?.();
    b.textContent = 'Press a key';
    b.classList.add('listening');
    const on = (e: KeyboardEvent): void => {
      e.preventDefault();
      e.stopImmediatePropagation();
      stop?.();
      if (e.code !== 'Escape' && e.code) set({ keys: remap(s().keys, a, e.code) });
      drawKeys();
      keyList.querySelector<HTMLElement>(`[data-key="${a}"]`)?.focus();
    };
    addEventListener('keydown', on, { capture: true });
    stop = () => { removeEventListener('keydown', on, { capture: true }); stop = null; };
  };
  drawKeys();

  const danger = h('div', { class: 'danger' });
  const askReset = (): void => {
    danger.replaceChildren(h('p', {}, 'This erases your scores, medals, streak, campaign and settings on this device.'),
      h('div', { class: 'row' }, h('button', { class: 'btn', 'data-act': 'reset-no', onclick: calmDown }, 'Keep everything'), h('button', { class: 'btn warn', 'data-act': 'reset-yes', onclick: () => { app.resetAll(); app.toast('All data reset.'); } }, 'Erase all data')));
    danger.querySelector<HTMLElement>('button')?.focus();
  };
  const calmDown = (): void => { danger.replaceChildren(h('button', { class: 'btn warn', 'data-act': 'reset', onclick: askReset }, 'Reset data')); };
  calmDown();

  const scr = page(app, 'settings', 'Settings', null,
    h('div', { class: 'cols' },
      h('section', {}, h('h2', {}, 'Sound'), slider('Sound effects', 'sound', 'Dashes, stitches and menus'), slider('Music', 'music', 'The track builds with your chain'),
        h('h2', {}, 'Play'),
        h('div', { class: 'setting' }, h('span', {}, 'Aim assist', h('small', {}, 'Light nudges your line onto a close target. It helps more on keys')), assist),
        slider('Bullet time', 'bullet', 'How slow time gets after a stitch. 0% turns it off'),
        toggle('Ghost of your best daily run', 'ghost', 'A faint ring shows where you were')),
      h('section', {}, h('h2', {}, 'Comfort'),
        toggle('Screen shake', 'shake', 'Small shake on every stitch'), toggle('Reduced motion', 'reducedMotion', 'Fewer snips, no shake, still menus'),
        toggle('High contrast', 'contrast', 'Black felt, white edges, no texture'), toggle('Color-blind friendly', 'colorBlind', 'Safer colors. Everything also has its own shape')),
      h('section', {}, h('h2', {}, 'Keys'), keyList, h('button', { class: 'btn ghost', 'data-act': 'keys-default', onclick: () => { set({ keys: structuredClone(DEFAULT_KEYS) }); drawKeys(); } }, 'Use default keys')),
      h('section', {}, h('h2', {}, 'Data'), danger)));
  scr.dispose = () => stop?.();
  return scr;
};

// ---------- Help ----------

const ZOO: [EnemyKind, string, string][] = [
  ['drifter', 'Button', 'Rolls toward you. Stitch it from any side.'],
  ['splitter', 'Popper', 'Has a seam. Comes apart into two quick halves.'],
  ['charger', 'Pin', 'Flashes, then rushes down the marked lane.'],
  ['shield', 'Thimble', 'The steel front blocks you. Dash past, then stitch the soft back.'],
  ['turret', 'Pincushion', 'Stays put and shoots slow beads. Dash through beads for points.'],
  ['magnet', 'Magnet', 'Its rings bend your dash. The dashed line shows the curve.'],
  ['elite', 'Buckle', 'Brass all round except one open side, which turns.'],
];

export function enemyIcon(app: App, kind: EnemyKind, size = 56): HTMLCanvasElement {
  const cv = h('canvas', { class: 'zoo', width: size * 2, height: size * 2, 'aria-hidden': 'true' });
  const c = cv.getContext('2d');
  if (c) { c.scale(2, 2); c.translate(size / 2, size / 2); drawEnemy(c, kind, size * (kind === 'turret' ? 0.29 : 0.33), kind === 'elite' ? -0.7 : -0.35, paletteFor(app.look())[kind], 0.4, null, 2.6); }
  return cv;
}

export const helpScreen: Make = (app) => page(app, 'help', 'Help', null,
  h('div', { class: 'cols' },
    h('section', {}, h('h2', {}, 'The idea'),
      h('p', {}, 'You are a needle. Loose buttons are rolling about, and your only move is a dash that stitches down everything it goes through.'),
      h('p', {}, `Hit something and your dash comes back at once. Miss and you wait ${TUNE.recharge} seconds on the felt while they close in.`),
      h('p', {}, 'After a stitch, time slows for a moment. The ring around your needle shows how long you have to pick the next line. When it empties, you touch the felt and the chain is over.'),
      h('p', {}, `A touch from a button or a bead breaks your needle. You carry ${TUNE.spares} spares, and every ${TUNE.mendChain} in a chain wins one back. When the last one breaks, the run is over.`),
      h('button', { class: 'btn primary', 'data-act': 'tutorial', onclick: () => app.go(tutorialRun) }, app.stack.some((x) => x.name === 'game') ? 'Leave this run and replay the tutorial' : 'Replay the tutorial')),
    h('section', {}, h('h2', {}, 'Controls'),
      h('dl', { class: 'controls' },
        h('div', {}, h('dt', {}, 'Trackpad'), h('dd', {}, `Slide to point, then click or press ${app.save.settings.keys.dash.map(keyLabel).join(' or ')}. No need to press hard or drag`)), h('div', {}, h('dt', {}, 'Mouse'), h('dd', {}, 'Point and click')),
        h('div', {}, h('dt', {}, 'Keyboard'), h('dd', {}, `Arrows or WASD aim, ${app.save.settings.keys.dash.map(keyLabel).join(' or ')} dashes`)),
        h('div', {}, h('dt', {}, 'Touch'), h('dd', {}, 'Drag from the needle, let go to dash. Drags that start elsewhere work like a thumb stick')),
        h('div', {}, h('dt', {}, 'Gamepad'), h('dd', {}, 'Stick aims, A dashes, Start pauses')),
        h('div', {}, h('dt', {}, 'Pause'), h('dd', {}, `${app.save.settings.keys.pause.map(keyLabel).join(' or ')}, or the Pause button`)))),
    h('section', { class: 'span' }, h('h2', {}, 'Who is who'), h('div', { class: 'zoo-list' }, ...ZOO.map(([k, n, t]) => h('div', { class: 'zoo-item' }, enemyIcon(app, k), h('div', {}, h('b', {}, n), h('p', {}, t)))))),
    h('section', {}, h('h2', {}, 'Scoring'),
      h('p', {}, 'Each stitch is multiplied by your chain, from x1 up to x5 at a 40 chain. Several in one dash add more. So do stitches made during bullet time, and last-instant saves marked Close.'),
      h('p', {}, 'Scores run from 0 to 1,000,000. The last stretch is the hardest.')),
    h('section', {}, h('h2', {}, 'Medals'),
      h('div', { class: 'medal-list' }, ...MEDALS.filter((m): m is Exclude<Medal, 'none'> => m !== 'none').map((m) => h('div', {}, medalIcon(m), h('b', {}, MEDAL_NAME[m]), h('span', {}, m === 'unbroken' ? `${num(MEDAL_SCORE[m])}, a ${UNBROKEN_CHAIN}+ chain, no broken needles` : `${num(MEDAL_SCORE[m])} or more`)))))));

// ---------- Stats ----------

export const statsScreen: Make = (app) => {
  const s = app.save, t = s.stats;
  const tile = (k: string, v: string): HTMLElement => h('div', { class: 'tile' }, h('b', {}, v), h('span', {}, k));
  return page(app, 'stats', 'Stats', null,
    h('div', { class: 'tiles' }, tile('Best score', num(t.bestScore)), tile('Best chain', num(t.bestChain)), tile('Stitched down', num(t.kills)), tile('Most in one dash', num(t.bestMulti)),
      tile('Day streak', num(liveStreak(s.streak, app.today))), tile('Best streak', num(s.streak.best)), tile('Campaign', `${stagesCleared(s)} / ${STAGES.length}`), tile('Runs', num(t.runs))),
    h('section', {}, h('h2', {}, 'Daily medals'), h('div', { class: 'medal-row' }, ...(['bronze', 'silver', 'gold', 'unbroken'] as const).map((m) => h('div', { 'data-medal': m }, medalIcon(m), h('b', {}, num(t.medals[m])), h('span', {}, MEDAL_NAME[m]))))),
    h('section', {}, h('h2', {}, 'Recent runs'),
      s.history.length
        ? h('ol', { class: 'history' }, ...s.history.map((r) => h('li', {}, medalIcon(r.medal), h('span', { class: 'what' }, r.note || r.mode, h('small', {}, prettyDay(r.day))), h('b', {}, num(r.score)), h('span', { class: 'dim' }, `chain ${r.chain}`))))
        : h('p', { class: 'empty' }, 'No runs yet. Your first one will show up here.')));
};

// ---------- Profile ----------

export const profileScreen: Make = (app) => {
  const preview = h('canvas', { class: 'trail-preview', width: 1040, height: 260, 'aria-hidden': 'true' });
  const draw = (): void => {
    const c = preview.getContext('2d');
    if (!c) return;
    const p = app.save.profile;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, 1040, 260);
    c.scale(2, 2);
    const pts = [[30, 105], [150, 30], [260, 95], [380, 28], [486, 72]];
    for (let i = 0; i < 4; i++) {
      const line: number[] = [];
      for (let j = 0; j <= 16; j++) line.push(pts[i][0] + ((pts[i + 1][0] - pts[i][0]) * j) / 16, pts[i][1] + ((pts[i + 1][1] - pts[i][1]) * j) / 16);
      strokeTrail(c, line, colorHex(p.color), p.style, 0.45 + i * 0.18, true, i * 8);
    }
    c.globalAlpha = 1;
    c.fillStyle = '#fff';
    c.strokeStyle = '#3a0c22';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(512, 84);
    c.quadraticCurveTo(486, 66, 466, 62);
    c.quadraticCurveTo(462, 70, 466, 74);
    c.quadraticCurveTo(486, 82, 512, 84);
    c.closePath();
    c.stroke();
    c.fill();
  };
  const set = (p: Partial<typeof app.save.profile>): void => { app.update({ ...app.save, profile: { ...app.save.profile, ...p } }); app.applySettings(); mark(); draw(); };
  const colors = COLORS.map((c) => h('button', { class: 'swatch', 'data-color': c.id, style: `--c:${c.hex}`, onclick: () => set({ color: c.id }) }, h('i'), c.name));
  const styles = STYLES.map((s) => { const open = isUnlocked(s, app.save.stats.medals); return h('button', { class: 'swatch style', 'data-style': s.id, disabled: !open, onclick: () => set({ style: s.id }) }, s.name, h('small', {}, s.how)); });
  const mark = (): void => {
    for (const b of colors) b.setAttribute('aria-pressed', String(b.dataset.color === app.save.profile.color));
    for (const b of styles) b.setAttribute('aria-pressed', String(b.dataset.style === app.save.profile.style));
  };
  const name = h('input', { class: 'field', id: 'name', maxlength: 16, autocomplete: 'off', spellcheck: 'false', value: app.save.profile.name, onchange: () => { set({ name: cleanName(name.value) }); name.value = app.save.profile.name; }, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') name.blur(); } });
  mark();
  draw();
  return page(app, 'profile', 'Profile', null,
    preview,
    h('div', { class: 'cols' },
      h('section', {}, h('h2', {}, h('label', { for: 'name' }, 'Name')), name, h('p', { class: 'note' }, 'Changes save by themselves, on this device only.')),
      h('section', {}, h('h2', {}, 'Thread'), h('div', { class: 'swatches' }, ...colors)),
      h('section', { class: 'span' }, h('h2', {}, 'Stitch'), h('div', { class: 'swatches' }, ...styles))));
};
