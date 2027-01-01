import { LAYOUTS, TWIST_INFO, type Layout } from '../core/arena.ts';
import { BOSSES } from '../core/bosses.ts';
import { goalText, STAGES, stageConfig } from '../core/campaign.ts';
import { dayNumber, keyOfDayNumber, prettyDay, WEEKDAYS, weekday } from '../core/dates.ts';
import { bossRush, daily, practice, tutorial, versus, weekly, type DailyInfo, type PracticeOptions } from '../core/modes.ts';
import { dayRecord, liveStreak, stageOpen, stagesCleared, triesLeft } from '../core/save.ts';
import { MEDAL_NAME } from '../core/scoring.ts';
import { SPAWN_KINDS, type SpawnKind, type Twist } from '../core/types.ts';
import { helpButton, page, type App, type Make } from './app.ts';
import { clock, h, medalIcon, num, svg } from './dom.ts';
import { dailyEntry, gameScreen, stageSpec, type RunSpec } from './game.ts';
import { endlessSpec } from './results.ts';
import { enemyIcon, profileScreen, settingsScreen, statsScreen } from './screens-more.ts';

const KIND_NAME: Record<SpawnKind, string> = { drifter: 'Buttons', splitter: 'Poppers', charger: 'Pins', shield: 'Thimbles', turret: 'Pincushions', magnet: 'Magnets', elite: 'Buckles' };

// ---------- Title ----------

export const titleScreen: Make = (app) => {
  const el = h('main', { class: 'screen title', 'aria-label': 'Dashline' });
  const hoop = h('div', { class: 'hoop', 'aria-hidden': 'true' }, h('i'));
  const draw = (): void => {
    const s = app.save, today = app.today, left = triesLeft(s, today), info = daily(today);
    const streak = liveStreak(s.streak, today);
    const firstTime = !s.tutorialDone;
    const sub = firstTime ? 'Learn the dash in one minute' : left > 0 ? `Day ${info.day}: ${TWIST_INFO[info.twist].name}, ${left} ${left === 1 ? 'try' : 'tries'} left` : 'Endless. Today\u2019s three tries are used';
    const play = (): void => { if (firstTime) app.go(tutorialRun); else if (left > 0) app.push(gameScreen(dailySpec(info))); else app.push(gameScreen(endlessSpec(app))); };
    const item = (name: string, hint: string, make: Make, id: string): HTMLElement => h('button', { class: 'mode', 'data-go': id, onclick: () => app.push(make) }, h('i', { class: 'bobbin' }), h('b', {}, name), h('span', {}, hint));
    const medal = dayRecord(s, today).medal;
    el.replaceChildren(hoop,
      h('header', { class: 'patch' },
        h('h1', { class: 'logo' }, 'Dashline'),
        svg('<svg viewBox="0 0 600 40" preserveAspectRatio="xMinYMid meet"><path class="seam" d="M6 22C90 2 150 40 240 22S390 6 470 20" pathLength="100"/><path class="steel" d="M466 15c40-6 84-6 126 4-42 8-86 10-126 4a5 5 0 0 1 0-8Z"/><path class="eye" d="M474 19h14"/></svg>', 'thread'),
        h('p', { class: 'how' }, 'Loose buttons everywhere. Aim, dash, stitch, keep the chain.')),
      h('div', { class: 'go' },
        h('button', { class: 'play', 'data-first': true, 'data-act': 'play', onclick: play }, h('b', {}, 'Play')),
        h('div', {}, h('p', { class: 'next' }, sub),
          streak > 0 || medal !== 'none' ? h('p', { class: 'today' }, medal !== 'none' ? medalIcon(medal) : null, [medal !== 'none' ? `${MEDAL_NAME[medal]} today` : '', streak > 0 ? `${streak} day streak` : ''].filter(Boolean).join(', ')) : null)),
      h('nav', { class: 'modes', 'aria-label': 'Modes' },
        item('Daily', left ? `${left} of 3 tries left` : 'Done for today', dailyScreen, 'daily'),
        item('Campaign', `${stagesCleared(s)} of ${STAGES.length} stages`, campaignScreen, 'campaign'),
        item('Endless', s.endless.best ? `Best ${num(s.endless.best)}` : 'As long as you last', endlessScreen, 'endless'),
        item('Weekly', weekly(today).names[0], weeklyScreen, 'weekly'),
        item('Boss rush', s.bossRush.time ? `Best ${clock(s.bossRush.time)}` : 'Four in a row', bossRushScreen, 'bossrush'),
        item('Versus', 'Two players, one screen', versusScreen, 'versus'),
        item('Practice', 'Pick what you face', practiceScreen, 'practice'),
        item('Archive', 'Past days', archiveScreen, 'archive')),
      h('nav', { class: 'foot', 'aria-label': 'More' },
        ...([['Stats', statsScreen, 'stats'], ['Profile', profileScreen, 'profile'], ['Settings', settingsScreen, 'settings']] as const).map(([n, m, id]) => h('button', { class: 'btn ghost', 'data-go': id, onclick: () => app.push(m) }, n)),
        helpButton(app), h('span', { class: 'who' }, s.profile.name)));
  };
  draw();
  // A bot plays inside the hoop: the canvas shows through it.
  const frame = (): void => { const b = hoop.getBoundingClientRect(); app.renderer.lens = { x: b.x + b.width / 2, y: b.y + b.height / 2, r: b.width / 2 }; };
  return { name: 'title', el, resume: draw, frame };
};

export const tutorialRun: Make = (app) => gameScreen({ cfg: tutorial, title: 'Tutorial', brief: ['Four quick lessons, about a minute. Nothing can hurt you here.'] })(app);

// ---------- Daily ----------

export const dailySpec = (d: DailyInfo): RunSpec => ({ cfg: () => daily(d.key).config, title: `Day ${d.day}`, brief: [`${TWIST_INFO[d.twist].name}. ${TWIST_INFO[d.twist].tip}`, 'Stay up for 90 seconds.'], key: d.key });
export const archiveSpec = (d: DailyInfo): RunSpec => ({ cfg: () => daily(d.key, 'archive').config, title: `Day ${d.day}, from the archive`, brief: [`${TWIST_INFO[d.twist].name}. ${TWIST_INFO[d.twist].tip}`, 'Play it as often as you like.'], key: d.key });

const meter = (level: number): HTMLElement => h('div', { class: 'meter', 'aria-label': `Difficulty ${level} of 7` }, ...[1, 2, 3, 4, 5, 6, 7].map((i) => h('i', { class: i <= level ? 'on' : '' })));
const cast = (app: App, weights: Partial<Record<SpawnKind, number>>): HTMLElement => h('div', { class: 'cast' }, ...SPAWN_KINDS.filter((k) => (weights[k] ?? 0) > 0).map((k) => h('div', {}, enemyIcon(app, k, 46), h('span', {}, KIND_NAME[k]))));

const dailyScreen: Make = (app) => {
  const key = app.today, d = daily(key), r = dayRecord(app.save, key), left = triesLeft(app.save, key);
  return page(app, 'daily', `Day ${d.day}`, null, h('div', { class: 'panel' },
    h('h2', { class: 'twist' }, TWIST_INFO[d.twist].name), h('p', { class: 'lede' }, TWIST_INFO[d.twist].tip),
    h('div', { class: 'split' }, h('div', {}, h('span', { class: 'dim' }, WEEKDAYS[weekday(key)]), meter(d.level)), h('div', {}, h('span', { class: 'dim' }, 'Tries left'), h('b', { class: 'huge' }, `${left} / 3`)), h('div', {}, h('span', { class: 'dim' }, 'Your best'), h('b', { class: 'huge' }, r.best ? num(r.best) : 'None yet'))),
    cast(app, d.config.waves!.weights),
    left > 0
      ? h('button', { class: 'btn primary big', 'data-first': true, 'data-act': 'start', onclick: () => app.replace(gameScreen(dailySpec(d))) }, 'Start')
      : h('div', {}, h('p', {}, 'All three tries are used. A new arena opens at midnight.'), h('button', { class: 'btn primary big', 'data-first': true, 'data-act': 'start-endless', onclick: () => app.replace(gameScreen(endlessSpec(app))) }, 'Play Endless')),
    h('p', { class: 'note' }, 'Everyone gets the same arena today. It is easiest on Monday and hardest on Sunday. Your best of three counts.')));
};
dailyEntry.make = dailyScreen;

// ---------- Campaign ----------

const campaignScreen: Make = (app) => {
  const info = h('div', { class: 'panel stage-info' });
  const show = (n: number): void => {
    const s = STAGES[n - 1], rec = app.save.stages[n], open = stageOpen(app.save, n);
    grid.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.stage === String(n))));
    info.replaceChildren(h('span', { class: 'dim' }, s.boss ? `Boss ${n / 5}` : `Stage ${n}`), h('h2', {}, s.name), h('p', {}, s.tip),
      h('ul', { class: 'goals' }, h('li', { class: (rec?.stars ?? 0) > 0 ? 'on' : '' }, goalText(s.goal)), h('li', {}, 'Without breaking a needle'), h('li', {}, `With a chain of ${s.star}`)),
      h('p', { class: 'dim' }, rec?.best ? `Best ${num(rec.best)}, ${rec.stars} of 3 stars` : 'Not cleared yet'),
      h('button', { class: 'btn primary big', 'data-act': 'start', disabled: !open, onclick: () => app.replace(gameScreen(stageSpec(n, () => stageConfig(s)))) }, open ? 'Start' : `Clear stage ${n - 1} first`));
  };
  const next = Math.min(STAGES.length, 1 + STAGES.reduce((m, s) => ((app.save.stages[s.n]?.stars ?? 0) > 0 ? Math.max(m, s.n) : m), 0));
  const grid = h('div', { class: 'stages' }, ...STAGES.map((s) => {
    const stars = app.save.stages[s.n]?.stars ?? 0, open = stageOpen(app.save, s.n);
    return h('button', { class: `stage${s.boss ? ' boss' : ''}${open ? '' : ' locked'}`, 'data-stage': s.n, 'data-first': s.n === next, 'aria-label': `Stage ${s.n}, ${s.name}, ${open ? `${stars} stars` : 'locked'}`, onclick: () => show(s.n) }, h('b', {}, s.n), h('span', { class: 'dots' }, ...[1, 2, 3].map((i) => h('i', { class: i <= stars ? 'on' : '' }))));
  }));
  show(next);
  return page(app, 'campaign', 'Campaign', null, h('div', { class: 'campaign' }, grid, info));
};

// ---------- Endless, weekly, boss rush, versus ----------

const endlessScreen: Make = (app) => {
  const e = app.save.endless;
  return page(app, 'endless', 'Endless', null, h('div', { class: 'panel' },
    h('p', { class: 'lede' }, 'A new arena every time. Waves keep growing until they get you.'),
    h('div', { class: 'split' }, h('div', {}, h('span', { class: 'dim' }, 'Best score'), h('b', { class: 'huge' }, num(e.best))), h('div', {}, h('span', { class: 'dim' }, 'Best chain'), h('b', { class: 'huge' }, num(e.chain)))),
    h('button', { class: 'btn primary big', 'data-first': true, 'data-act': 'start', onclick: () => app.replace(gameScreen(endlessSpec(app))) }, 'Start')));
};

const weeklyScreen: Make = (app) => {
  const w = weekly(app.today), r = app.save.weeks[w.key];
  return page(app, 'weekly', `Week ${w.week}`, null, h('div', { class: 'panel' },
    h('p', { class: 'lede' }, 'Three rules at once. One arena all week, as many tries as you want.'),
    h('ul', { class: 'rules' }, ...w.names.map((n, i) => h('li', {}, h('b', {}, n), h('span', {}, w.tips[i])))),
    h('div', { class: 'split' }, h('div', {}, h('span', { class: 'dim' }, 'Best this week'), h('b', { class: 'huge' }, r ? num(r.best) : 'None yet')), r ? medalIcon(r.medal) : null),
    h('button', { class: 'btn primary big', 'data-first': true, 'data-act': 'start', onclick: () => app.replace(gameScreen({ cfg: () => weekly(w.key).config, title: `Week ${w.week}: ${w.names[0]}`, brief: w.tips, key: w.key })) }, 'Start')));
};

const bossRushScreen: Make = (app) => {
  const r = app.save.bossRush;
  return page(app, 'bossrush', 'Boss rush', null, h('div', { class: 'panel' },
    h('p', { class: 'lede' }, 'Bulwark, Pinwheel, Lodestone, Axiom. One needle case, no breaks.'),
    h('ul', { class: 'rules' }, ...Object.values(BOSSES).map((b) => h('li', {}, h('b', {}, b.name), h('span', {}, b.tip)))),
    h('div', { class: 'split' }, h('div', {}, h('span', { class: 'dim' }, 'Best time'), h('b', { class: 'huge' }, r.time ? clock(r.time) : 'None yet')), h('div', {}, h('span', { class: 'dim' }, 'Best score'), h('b', { class: 'huge' }, num(r.best)))),
    h('button', { class: 'btn primary big', 'data-first': true, 'data-act': 'start', onclick: () => app.replace(gameScreen({ cfg: () => bossRush(app.randomSeed()), title: 'Boss rush', brief: ['Hit the numbers in order. Small buttons keep your dash full.'] })) }, 'Start')));
};

const versusScreen: Make = (app) => page(app, 'versus', 'Versus', null, h('div', { class: 'panel' },
  h('p', { class: 'lede' }, 'Two needles, one hoop, 75 seconds. Most points wins.'),
  h('ul', { class: 'rules' }, h('li', {}, h('b', {}, 'Stitch'), h('span', {}, 'Buttons score as usual and chains multiply.')), h('li', {}, h('b', {}, 'Tag'), h('span', {}, 'Dash through the other needle while it is not dashing to stun it.')), h('li', {}, h('b', {}, 'Fall'), h('span', {}, 'Getting hit costs 400 points and a short wait.'))),
  h('div', { class: 'split' }, h('div', { class: 'p1' }, h('b', {}, 'Player 1'), h('p', {}, 'Mouse, or WASD and Space')), h('div', { class: 'p2' }, h('b', {}, 'Player 2'), h('p', {}, 'Arrow keys and Enter'))),
  h('p', { class: 'note' }, 'With gamepads, the first is player 1 and the second is player 2. On a touch screen, each player drags on their own half.'),
  h('button', { class: 'btn primary big', 'data-first': true, 'data-act': 'start', onclick: () => app.replace(gameScreen({ cfg: () => versus(app.randomSeed()), title: 'Versus', brief: ['Player 1 starts on the left, player 2 on the right.'] })) }, 'Start')));

// ---------- Practice ----------

let last: PracticeOptions & { speed: number } = { kinds: ['drifter', 'splitter'], twist: 'none', layout: 'open', size: 5, invincible: true, speed: 1 };

const practiceScreen: Make = (app) => {
  const o = structuredClone(last);
  const kinds = SPAWN_KINDS.map((k) => h('button', { class: 'pick', 'data-kind': k, 'aria-pressed': String(o.kinds.includes(k)), onclick: () => { o.kinds = o.kinds.includes(k) ? o.kinds.filter((x) => x !== k) : [...o.kinds, k]; kinds.forEach((b) => b.setAttribute('aria-pressed', String(o.kinds.includes(b.dataset.kind as SpawnKind)))); start.disabled = !o.kinds.length; start.textContent = o.kinds.length ? 'Start' : 'Pick at least one'; } }, enemyIcon(app, k, 50), KIND_NAME[k]));
  const choice = <T extends string | number>(label: string, list: readonly (readonly [T, string])[], get: () => T, set: (v: T) => void): HTMLElement => {
    const bs = list.map(([v, name]) => h('button', { class: 'seg', 'aria-pressed': String(get() === v), 'data-value': String(v), onclick: () => { set(v); bs.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === String(v)))); } }, name));
    return h('div', { class: 'choice' }, h('span', {}, label), h('div', { class: 'segs', role: 'group', 'aria-label': label }, ...bs));
  };
  const start = h('button', { class: 'btn primary big', 'data-act': 'start', 'data-first': true, disabled: !o.kinds.length, onclick: () => { last = structuredClone(o); app.replace(gameScreen({ cfg: () => practice(o, app.randomSeed()), title: 'Practice', brief: [o.invincible ? 'Nothing breaks your needle here. Pause when you are done.' : 'Three needles, like the real thing.'], speed: o.speed })); } }, 'Start');
  return page(app, 'practice', 'Practice', null, h('div', { class: 'panel' },
    h('h2', {}, 'What you face'), h('div', { class: 'picks' }, ...kinds),
    choice('Time', [[0.25, '25%'], [0.5, '50%'], [0.75, '75%'], [1, 'Full speed']], () => o.speed, (v) => { o.speed = v; }),
    choice('Wave size', [[3, 'Small'], [5, 'Medium'], [9, 'Large']], () => o.size, (v) => { o.size = v; }),
    choice<Layout>('Arena', LAYOUTS.map((l) => [l, l[0].toUpperCase() + l.slice(1)] as const), () => o.layout, (v) => { o.layout = v; }),
    choice<Twist>('Twist', (Object.keys(TWIST_INFO) as Twist[]).map((t) => [t, TWIST_INFO[t].name] as const), () => o.twist, (v) => { o.twist = v; }),
    choice('Hits', [[1, 'Unbreakable'], [0, 'Three needles']], () => (o.invincible ? 1 : 0), (v) => { o.invincible = !!v; }),
    start));
};

// ---------- Archive ----------

const archiveScreen: Make = (app) => {
  const today = dayNumber(app.today);
  const list = h('ol', { class: 'archive' });
  let next = today - 1;
  const more = h('button', { class: 'btn', 'data-act': 'more', onclick: () => add() }, 'Show older days');
  const add = (): void => {
    for (let i = 0; i < 28 && next >= 1; i++, next--) {
      const d = daily(keyOfDayNumber(next)), r = dayRecord(app.save, d.key);
      const best = Math.max(r.best, r.archive);
      list.append(h('li', {}, h('button', { class: 'day', 'data-day': d.day, onclick: () => app.push(gameScreen(archiveSpec(d))) },
        h('b', {}, `Day ${d.day}`), h('span', { class: 'dim' }, prettyDay(d.key)), h('span', {}, TWIST_INFO[d.twist].name), meter(d.level), medalIcon(r.medal !== 'none' ? r.medal : r.archiveMedal), h('span', { class: 'dim' }, best ? num(best) : 'Not played'))));
    }
    more.hidden = next < 1;
  };
  add();
  return page(app, 'archive', 'Archive', 'Play any past day as often as you like. Archive runs do not change your streak or your daily medals.',
    today > 1 ? list : h('p', { class: 'empty' }, 'Nothing here yet. Today is the first day, so come back tomorrow.'), more);
};

// ---------- Trouble ----------

export const badSaveScreen = (reason: 'broken' | 'newer'): Make => (app) => ({
  name: 'badsave',
  el: h('main', { class: 'screen center', 'aria-label': 'Save problem' }, h('div', { class: 'card' },
    h('h1', {}, reason === 'newer' ? 'This save is from a newer version' : 'Your save could not be read'),
    h('p', {}, reason === 'newer' ? 'Update Dashline and reload to keep your progress, or start fresh now.' : 'The saved data on this device is damaged. You can reload to try again, or start fresh. The damaged data is set aside, not deleted.'),
    h('button', { class: 'btn primary', 'data-first': true, 'data-act': 'reset-save', onclick: () => app.resetAll(true) }, 'Start fresh'),
    h('button', { class: 'btn', onclick: () => location.reload() }, 'Reload'),
    h('button', { class: 'btn ghost', 'data-nav': 'help', onclick: () => app.openHelp() }, 'Help'))),
  onBack: () => true,
});
