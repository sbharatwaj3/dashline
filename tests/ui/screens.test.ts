// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { botInput, makeBot, PERFECT } from '../../src/core/bot.ts';
import { newSave, parseSave, useTry, type SaveData } from '../../src/core/save.ts';
import { App } from '../../src/ui/app.ts';
import { crash } from '../../src/ui/crash.ts';
import { badSaveScreen, titleScreen } from '../../src/ui/screens.ts';
import { helpScreen, keyLabel, remap } from '../../src/ui/screens-more.ts';
import { BACKUP_KEY, SAVE_KEY } from '../../src/ui/storage.ts';

HTMLCanvasElement.prototype.getContext = (() => null) as never;
const NOW = new Date(2027, 0, 17, 12);
let app: App;

const $ = (q: string): HTMLElement => { const e = app.top.el.querySelector<HTMLElement>(q); if (!e) throw new Error(`no ${q} on ${app.top.name}`); return e; };
const click = (q: string): void => $(q).click();
const key = (code: string): void => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true, cancelable: true })); };
const store = (s: SaveData): void => localStorage.setItem(SAVE_KEY, JSON.stringify(s));
const stored = (): SaveData => { const r = parseSave(localStorage.getItem(SAVE_KEY)!); if (!r.ok) throw new Error('bad save'); return r.data; };
const open = (s?: SaveData): App => {
  app?.destroy();
  if (s) store(s);
  document.body.innerHTML = '<canvas id="game"></canvas><div id="app"></div>';
  app = new App(document.querySelector('#app')!, document.querySelector('#game')!, { home: titleScreen, help: helpScreen, badSave: badSaveScreen });
  app.clock = () => NOW;
  app.goHome();
  return app;
};
const veteran = (): SaveData => { const s = newSave(); s.tutorialDone = true; return s; };
const frames = (n: number, dt = 1 / 60): void => { for (let i = 0; i < n; i++) app.frame(dt); };
/** Let a bot play the current run until its results show. */
const finishRun = (): void => {
  const s = app.top.session!(), b = makeBot(PERFECT, 3);
  s.o.driver = (w) => { w.players[0].spare = 0; return [botInput(b, w), null]; };
  for (let i = 0; i < 4000 && app.top.name === 'game'; i++) app.frame(0.1);
};

beforeEach(() => { localStorage.clear(); });
afterEach(() => { app.destroy(); vi.restoreAllMocks(); });

const MENUS = ['daily', 'campaign', 'endless', 'weekly', 'bossrush', 'versus', 'practice', 'archive', 'stats', 'profile', 'settings'];

describe('title', () => {
  it('has one Play button, the how-to line and a way to every mode', () => {
    open(veteran());
    expect(app.top.el.querySelectorAll('[data-act="play"]')).toHaveLength(1);
    expect(app.top.el.textContent).toContain('Aim, dash, stitch, keep the chain.');
    for (const m of MENUS) expect($(`[data-go="${m}"]`)).toBeTruthy();
    expect($('[data-nav="help"]')).toBeTruthy();
  });
  it('sends a first-time player to the tutorial', () => {
    open();
    click('[data-act="play"]');
    expect(app.top.name).toBe('game');
    expect(app.top.el.textContent).toContain('Tutorial');
  });
  it('Play starts today\u2019s run for everyone else', () => {
    open(veteran());
    click('[data-act="play"]');
    expect(app.top.el.textContent).toContain('Day 42');
  });
  it('Play offers Endless once the tries are used', () => {
    let s = veteran();
    for (let i = 0; i < 3; i++) s = useTry(s, '2027-01-17');
    open(s);
    expect($('.go').textContent).toContain('Endless');
    click('[data-act="play"]');
    expect(app.top.session!().world.cfg.mode).toBe('endless');
  });
});

describe('every menu screen', () => {
  it.each(MENUS)('%s opens, has Back and Help, and leads home', (m) => {
    open(veteran());
    click(`[data-go="${m}"]`);
    expect(app.top.name).toBe(m);
    click('[data-nav="help"]');
    expect(app.top.name).toBe('help');
    click('[data-nav="back"]');
    expect(app.top.name).toBe(m);
    click('[data-nav="back"]');
    expect(app.top.name).toBe('title');
  });
  it.each(MENUS)('%s closes with Escape', (m) => {
    open(veteran());
    click(`[data-go="${m}"]`);
    key('Escape');
    expect(app.top.name).toBe('title');
  });
  it.each(['daily', 'campaign', 'endless', 'weekly', 'bossrush', 'versus', 'practice'])('%s starts a run that can be left through pause', (m) => {
    open(veteran());
    click(`[data-go="${m}"]`);
    click('[data-act="start"]');
    expect(app.top.name).toBe('game');
    click('.overlay [data-first]');
    frames(5);
    click('[data-nav="pause"]');
    click('[data-nav="menu"]');
    expect(app.top.name).toBe('title');
  });
  it('help goes back to where you were, also from the title', () => {
    open(veteran());
    click('[data-nav="help"]');
    expect(app.top.name).toBe('help');
    key('Escape');
    expect(app.top.name).toBe('title');
  });
  it('arrow keys move between buttons', () => {
    open(veteran());
    click('[data-go="settings"]');
    (document.activeElement as HTMLElement).blur();
    key('ArrowDown');
    expect(app.top.el.contains(document.activeElement)).toBe(true);
  });
});

describe('a run', () => {
  it('waits for you, then plays, and spends a try only on the first dash', () => {
    open(veteran());
    click('[data-act="play"]');
    frames(30);
    expect(app.top.session!().world.tick).toBe(0);
    expect(app.save.days['2027-01-17']).toBeUndefined();
    click('.overlay [data-first]');
    frames(10);
    expect(app.top.session!().world.tick).toBeGreaterThan(0);
    expect(app.save.days['2027-01-17']).toBeUndefined();
    app.top.session!().o.driver = () => [0];
    frames(3);
    expect(stored().days['2027-01-17'].tries).toBe(1);
  });
  it('pauses with Escape and with P, and counts 3-2-1 before going on', () => {
    for (const k of ['Escape', 'KeyP']) {
      open(veteran());
      click('[data-act="play"]');
      click('.overlay [data-first]');
      frames(5);
      key(k);
      expect(app.top.el.textContent).toContain('Paused');
      const t = app.top.session!().world.tick;
      frames(60);
      expect(app.top.session!().world.tick).toBe(t);
      click('[data-act="resume"]');
      const seen = new Set<string>();
      for (let i = 0; i < 170; i++) { seen.add($('.overlay').textContent!); app.frame(1 / 60); }
      expect([...seen]).toEqual(['3', '2', '1']);
      expect(app.top.session!().world.tick).toBe(t);
      frames(20);
      expect(app.top.session!().world.tick).toBeGreaterThan(t);
    }
  });
  it('pauses by itself when the window loses focus', () => {
    open(veteran());
    click('[data-act="play"]');
    click('.overlay [data-first]');
    window.dispatchEvent(new Event('blur'));
    expect(app.top.el.textContent).toContain('Paused');
  });
  it('help and settings from pause come back to the paused run', () => {
    open(veteran());
    click('[data-act="play"]');
    click('.overlay [data-first]');
    click('[data-nav="help"]');
    expect(app.top.name).toBe('help');
    key('KeyP');
    expect(app.top.name).toBe('help');
    click('[data-nav="back"]');
    expect(app.top.name).toBe('game');
    expect(app.top.el.textContent).toContain('Paused');
  });
  it('restart begins again from the first moment', () => {
    open(veteran());
    click('[data-go="endless"]');
    click('[data-act="start"]');
    click('.overlay [data-first]');
    frames(60);
    click('[data-nav="pause"]');
    click('[data-act="restart"]');
    expect(app.top.session!().world.tick).toBe(0);
  });
  it('a daily with no tries left cannot be restarted', () => {
    let s = veteran();
    s = useTry(useTry(s, '2027-01-17'), '2027-01-17');
    open(s);
    click('[data-act="play"]');
    click('.overlay [data-first]');
    app.top.session!().o.driver = () => [0];
    frames(3);
    click('[data-nav="pause"]');
    expect(($('[data-act="restart"]') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('results', () => {
  it('show score, medal, chain, multi-kills and the three buttons, and are saved', () => {
    open(veteran());
    click('[data-act="play"]');
    click('.overlay [data-first]');
    finishRun();
    expect(app.top.name).toBe('results');
    for (const q of ['.medal', '.label', '[data-act="again"]', '[data-act="menu"]', '[data-act="share"]', '[data-tab="lines"]', '[data-tab="heat"]', '[data-tab="best"]']) expect($(q)).toBeTruthy();
    for (const t of ['Best chain', 'Stitched down', 'Doubles or more']) expect(app.top.el.textContent).toContain(t);
    frames(120);
    const s = stored();
    expect($('.big-score').textContent).toBe(s.stats.bestScore.toLocaleString('en-US'));
    expect(s.streak).toMatchObject({ current: 1, last: '2027-01-17' });
    expect(s.history[0].note).toBe('Day 42');
    expect(s.ghosts['2027-01-17'].path.length).toBeGreaterThan(20);
  });
  it('the three replay tabs switch, and the best chain loads', () => {
    open(veteran());
    click('[data-go="endless"]');
    click('[data-act="start"]');
    click('.overlay [data-first]');
    finishRun();
    click('[data-tab="heat"]');
    frames(2);
    expect($('[data-tab="heat"]').getAttribute('aria-selected')).toBe('true');
    click('[data-tab="best"]');
    frames(200);
    expect(app.top.el.textContent).toContain('exactly as you played it');
  });
  it('Play again and Menu both work', () => {
    open(veteran());
    click('[data-go="endless"]');
    click('[data-act="start"]');
    click('.overlay [data-first]');
    finishRun();
    click('[data-act="again"]');
    expect(app.top.name).toBe('game');
    // Another try starts at once, with no card in the way.
    expect(app.top.session!().paused).toBe(false);
    finishRun();
    click('[data-act="menu"]');
    expect(app.top.name).toBe('title');
    expect($('[data-go="endless"]').textContent).toContain('Best');
  });
  it('Share copies the text', async () => {
    const write = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    open(veteran());
    click('[data-act="play"]');
    click('.overlay [data-first]');
    finishRun();
    click('[data-act="share"]');
    await Promise.resolve();
    expect(write).toHaveBeenCalledWith(expect.stringMatching(/^Dashline Day 42: .*[\d,]+, chain \d+$/));
  });
  it('after the last try, Play again is off and Endless is offered', () => {
    open(useTry(useTry(veteran(), '2027-01-17'), '2027-01-17'));
    click('[data-act="play"]');
    click('.overlay [data-first]');
    finishRun();
    expect(($('[data-act="again"]') as HTMLButtonElement).disabled).toBe(true);
    click('[data-act="endless"]');
    expect(app.top.name).toBe('game');
  });
  it('clearing a stage gives stars and a Next stage button', () => {
    open(veteran());
    click('[data-go="campaign"]');
    click('[data-act="start"]');
    click('.overlay [data-first]');
    finishRun();
    expect(stored().stages['1'].stars).toBeGreaterThan(0);
    click('[data-act="next"]');
    expect(app.top.el.textContent).toContain('Stage 2');
  });
  it('versus names a winner and leads back', () => {
    open(veteran());
    click('[data-go="versus"]');
    click('[data-act="start"]');
    click('.overlay [data-first]');
    finishRun();
    expect(app.top.el.textContent).toMatch(/Player \d wins|tie/);
    click('[data-nav="back"]');
    expect(app.top.name).toBe('title');
  });
});

describe('tutorial', () => {
  it('can be skipped from the first moment and is not forced again', () => {
    open();
    click('[data-act="play"]');
    click('.overlay [data-first]');
    frames(3);
    click('[data-act="skip"]');
    expect(app.top.name).toBe('title');
    expect(stored().tutorialDone).toBe(true);
  });
  it('can be finished, and then leads to today\u2019s arena', () => {
    open();
    click('[data-act="play"]');
    click('.overlay [data-first]');
    const s = app.top.session!(), b = makeBot(PERFECT, 2);
    let n = 0;
    s.o.driver = (w) => (w.enemies.length + w.pending.length === 0 ? [n++ % 200 === 0 ? 0 : null] : [botInput(b, w)]);
    for (let i = 0; i < 8000 && app.top.name === 'game'; i++) app.frame(1 / 60);
    expect(app.top.name).toBe('tutorial-done');
    click('[data-first]');
    expect(app.top.name).toBe('daily');
  });
  it('can be replayed from Help', () => {
    open(veteran());
    click('[data-nav="help"]');
    click('[data-act="tutorial"]');
    expect(app.top.el.textContent).toContain('Tutorial');
  });
});

describe('campaign and archive', () => {
  it('locked stages explain themselves and cannot start', () => {
    open(veteran());
    click('[data-go="campaign"]');
    click('[data-stage="5"]');
    expect(($('[data-act="start"]') as HTMLButtonElement).disabled).toBe(true);
    expect($('[data-act="start"]').textContent).toBe('Clear stage 4 first');
  });
  it('the archive lists past days, newest first, and pages back to day 1', () => {
    open(veteran());
    click('[data-go="archive"]');
    const days = (): number[] => [...app.top.el.querySelectorAll<HTMLElement>('[data-day]')].map((d) => Number(d.dataset.day));
    expect(days()[0]).toBe(41);
    click('[data-act="more"]');
    expect(days()).toHaveLength(41);
    expect(days()[40]).toBe(1);
    expect($('[data-act="more"]').hidden).toBe(true);
    click('[data-day="7"]');
    expect(app.top.session!().world.cfg.mode).toBe('archive');
  });
  it('the archive says so when there is nothing yet', () => {
    open(veteran());
    app.clock = () => new Date(2026, 11, 7, 9);
    click('[data-go="archive"]');
    expect(app.top.el.textContent).toContain('Nothing here yet');
  });
  it('practice needs at least one enemy', () => {
    open(veteran());
    click('[data-go="practice"]');
    for (const b of app.top.el.querySelectorAll<HTMLElement>('.pick[aria-pressed="true"]')) b.click();
    expect(($('[data-act="start"]') as HTMLButtonElement).disabled).toBe(true);
    click('[data-kind="elite"]');
    click('[data-value="0.25"]');
    click('[data-act="start"]');
    expect(app.top.session!().speed).toBe(0.25);
    expect(app.top.session!().world.cfg.waves!.weights).toEqual({ elite: 1 });
  });
});

describe('profile, stats and settings', () => {
  it('the name and color are saved and survive a reload', () => {
    open(veteran());
    click('[data-go="profile"]');
    const n = $('#name') as HTMLInputElement;
    n.value = '  Nova ';
    n.dispatchEvent(new Event('change'));
    click('[data-color="firefly"]');
    open();
    expect(app.save.profile).toMatchObject({ name: 'Nova', color: 'firefly' });
    expect(document.documentElement.style.getPropertyValue('--trail')).toBe('#d3f25b');
  });
  it('trails you have not earned are locked', () => {
    open(veteran());
    click('[data-go="profile"]');
    expect(($('[data-style="prism"]') as HTMLButtonElement).disabled).toBe(true);
  });
  it('stats show an empty state first', () => {
    open(veteran());
    click('[data-go="stats"]');
    expect(app.top.el.textContent).toContain('No runs yet');
  });
  it.each(['shake', 'reducedMotion', 'contrast', 'colorBlind', 'ghost'] as const)('the %s switch flips and is saved', (k) => {
    open(veteran());
    const was = app.save.settings[k];
    click('[data-go="settings"]');
    click(`[data-set="${k}"]`);
    expect($(`[data-set="${k}"]`).getAttribute('aria-checked')).toBe(String(!was));
    expect(stored().settings[k]).toBe(!was);
  });
  it.each(['sound', 'music', 'bullet'] as const)('the %s slider is saved', (k) => {
    open(veteran());
    click('[data-go="settings"]');
    const i = $(`#set-${k}`) as HTMLInputElement;
    i.value = '35';
    i.dispatchEvent(new Event('input', { bubbles: true }));
    expect(stored().settings[k]).toBe(0.35);
  });
  it('aim assist switches between light and off', () => {
    open(veteran());
    click('[data-go="settings"]');
    click('[data-set="assist"]');
    expect(stored().settings.assist).toBe('off');
  });
  it('keys can be changed, and the new key works in a run', () => {
    open(veteran());
    click('[data-go="settings"]');
    click('[data-key="dash"]');
    key('KeyJ');
    expect(stored().settings.keys.dash).toEqual(['KeyJ']);
    click('[data-nav="back"]');
    click('[data-go="endless"]');
    click('[data-act="start"]');
    click('.overlay [data-first]');
    frames(2);
    key('KeyJ');
    frames(2);
    expect(app.top.session!().world.players[0].dashes).toBe(1);
  });
  it('Escape cancels a key change without leaving the screen', () => {
    open(veteran());
    click('[data-go="settings"]');
    click('[data-key="dash"]');
    key('Escape');
    expect(app.top.name).toBe('settings');
    expect(app.save.settings.keys.dash).toEqual(['Space']);
  });
  it('taking a key from another action swaps instead of leaving it empty', () => {
    const k = newSave().settings.keys;
    const n = remap(k, 'dash', 'KeyR');
    expect(n.dash).toEqual(['KeyR']);
    expect(n.restart).toEqual(['Space']);
    expect(k.dash).toEqual(['Space']);
  });
  it('key names read well', () => {
    expect(['KeyW', 'Digit4', 'Space', 'ArrowUp', 'ShiftLeft'].map(keyLabel)).toEqual(['W', '4', 'Space', 'Up', 'Shift Left']);
  });
  it('reset asks first, can be refused, and then really clears', () => {
    const s = veteran();
    s.stats.bestScore = 5000;
    open(s);
    click('[data-go="settings"]');
    click('[data-act="reset"]');
    click('[data-act="reset-no"]');
    expect(stored().stats.bestScore).toBe(5000);
    click('[data-act="reset"]');
    click('[data-act="reset-yes"]');
    expect(app.top.name).toBe('title');
    expect(stored()).toEqual(newSave());
    expect(localStorage.getItem(BACKUP_KEY)).toBeNull();
  });
});

describe('when things go wrong', () => {
  it('a broken save offers a fresh start and is not overwritten before you choose', () => {
    localStorage.setItem(SAVE_KEY, '{broken');
    open();
    expect(app.top.name).toBe('badsave');
    app.update(newSave());
    expect(localStorage.getItem(SAVE_KEY)).toBe('{broken');
    click('[data-nav="help"]');
    click('[data-nav="back"]');
    expect(app.top.name).toBe('badsave');
    click('[data-act="reset-save"]');
    expect(app.top.name).toBe('title');
    expect(localStorage.getItem(BACKUP_KEY)).toBe('{broken');
    expect(stored()).toEqual(newSave());
  });
  it('a save from a newer version is explained', () => {
    localStorage.setItem(SAVE_KEY, '{"version":99}');
    open();
    expect(app.top.el.textContent).toContain('newer version');
  });
  it('an old save is upgraded and a copy kept', () => {
    localStorage.setItem(SAVE_KEY, '{"v":1,"name":"Ada","best":77000,"tut":true}');
    open();
    expect(app.save.stats.bestScore).toBe(77_000);
    expect(localStorage.getItem(BACKUP_KEY)).toContain('Ada');
  });
  it('still runs when storage is blocked, and says so', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    open();
    expect(app.top.name).toBe('title');
    expect(document.querySelector('.toast')!.textContent).toContain('blocking saves');
  });
  it('a crash shows a way out', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    open();
    crash(new Error('boom'));
    expect(document.querySelector('.crash')!.textContent).toMatch(/boom.*Reload/);
  });
});

describe('gamepad', () => {
  const pad = { connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
  const press = (i: number): void => { pad.buttons[i].pressed = true; frames(2); pad.buttons[i].pressed = false; frames(2); };
  beforeEach(() => { for (const b of pad.buttons) b.pressed = false; Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] }); });
  afterEach(() => { Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] }); });

  it('A starts the run and dashes, Start pauses and goes on', () => {
    open(veteran());
    click('[data-go="endless"]');
    click('[data-act="start"]');
    frames(2);
    expect($('.overlay').hidden).toBe(false);
    press(0);
    expect($('.overlay').hidden).toBe(true);
    frames(10);
    press(9);
    expect($('[data-act="resume"]')).toBeTruthy();
    press(9);
    expect($('.count-num').textContent).toBe('3');
  });
  it('a button still held from the menu does not start the run', () => {
    open(veteran());
    click('[data-go="endless"]');
    pad.buttons[0].pressed = true;
    click('[data-act="start"]');
    frames(5);
    expect($('.overlay').hidden).toBe(false);
  });
});
