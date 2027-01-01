// Plays the built game in a real browser, like a brand new player, with real mouse, keys, touch and a pretend gamepad.
// Needs Playwright (not installed by default):  node scripts/ship-check.mjs [address]
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { console.error('This check needs Playwright: npm install --no-save playwright'); process.exit(1); }

let url = process.argv[2], server = null;
if (!url) {
  server = spawn(process.execPath, [join(root, 'bin/dashline.mjs'), '--no-open'], { stdio: ['ignore', 'pipe', 'inherit'] });
  url = await new Promise((ok, no) => {
    let out = '';
    server.stdout.on('data', (d) => { out += d; const m = /http:\/\/localhost:\d+\//.exec(out); if (m) ok(m[0]); });
    server.on('exit', () => no(new Error(`The launcher stopped early: ${out}`)));
  });
}
const shots = join(root, 'shots');
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch();
const problems = [];
let passed = 0;

async function player(name, opt, run, init) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['clipboard-read', 'clipboard-write'], ...opt });
  const p = await ctx.newPage();
  p.setDefaultTimeout(9000);
  const bad = (m) => problems.push(`${name}: ${m}`);
  p.on('pageerror', (e) => bad(`error ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') bad(`console ${m.text()}`); });
  p.on('request', (r) => { if (!r.url().startsWith(url) && !/^(data|blob):/.test(r.url())) bad(`asked the outside world for ${r.url()}`); });
  if (init) await p.addInitScript(init);
  const t = {
    p,
    ok: (what, good) => { if (good) passed++; else bad(`failed: ${what}`); },
    top: () => p.evaluate(() => window.dashline.top.name),
    at: async (what, want) => { try { await p.waitForFunction((n) => window.dashline.top.name === n, want, { timeout: 6000 }); passed++; } catch { bad(`${what}: expected ${want}, got ${await t.top()}`); } },
    act: (a) => p.click(`[data-act=${a}]:visible`),
    shot: (n) => p.screenshot({ path: join(shots, `ship-${n}.png`) }),
    begin: async () => { await p.waitForSelector('.overlay.brief [data-first]'); await p.click('.overlay.brief [data-first]'); await p.waitForSelector('.overlay', { state: 'hidden' }); },
    /** Where the spark and the best target are on screen. */
    look: () => p.evaluate(() => {
      const a = window.dashline, s = a.top.session?.();
      if (!s || s.paused || s.world.over) return null;
      const w = s.world, me = w.players[0];
      const cost = (e) => Math.hypot(e.x - me.x, e.y - me.y) + (e.kind === 'shield' || e.kind === 'elite' || e.kind === 'boss' ? 5000 : 0);
      const e = [...w.enemies].sort((x, y) => cost(x) - cost(y))[0];
      const spark = a.renderer.toScreen(me.x, me.y);
      return { spark, target: e ? a.renderer.toScreen(e.x, e.y) : { x: spark.x + 120, y: spark.y } };
    }),
    /** Play with a given hand until `until` is true or time is up. */
    play: async (hand, ms, until = async () => false) => {
      const end = Date.now() + ms;
      while (Date.now() < end && !(await until())) {
        const l = await t.look();
        if (l) await hand(l);
        await p.waitForTimeout(90);
      }
    },
  };
  try { await p.goto(url); await p.waitForSelector('.title'); await run(t, ctx); console.log(`  done  ${name}`); } catch (e) { bad(`stopped: ${String(e.message).split('\n').slice(0, 3).join(' | ')} (on ${await t.top().catch(() => '?')})`); await t.shot(`fail-${name.replace(/\W+/g, '-')}`).catch(() => {}); }
  await ctx.close();
}

const mouse = (p) => async (l) => { await p.mouse.move(l.target.x, l.target.y); await p.mouse.down(); await p.mouse.up(); };
const drag = (p) => async (l) => {
  // Real touch events, sent the way a phone sends them.
  const c = p.cdp ??= await p.context().newCDPSession(p);
  const d = Math.hypot(l.target.x - l.spark.x, l.target.y - l.spark.y) || 1;
  const at = (k) => [{ x: l.spark.x + ((l.target.x - l.spark.x) / d) * k, y: l.spark.y + ((l.target.y - l.spark.y) / d) * k }];
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (const k of [15, 30, 45, 60]) await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(k) });
  await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};
const skipLessons = async (t) => { await t.p.click('[data-act=play]'); await t.at('first Play opens the tutorial', 'game'); await t.begin(); await t.p.click('.lesson [data-act=skip]'); await t.at('Skip leaves the tutorial', 'title'); };
const endRun = (t) => t.p.evaluate(() => { window.dashline.top.session().speed = 6; });

const jobs = [];

jobs.push(player('new player on a laptop', {}, async (t, ctx) => {
  const { p } = t;
  await t.p.click('[data-act=play]');
  await t.begin();
  await t.play(mouse(p), 45000, async () => (await t.top()) === 'tutorial-done');
  await t.at('mouse player finishes all four lessons', 'tutorial-done');
  await t.shot('tutorial-done');
  // From here on the network is gone: the game must not notice.
  await ctx.setOffline(true);
  await p.click('.card [data-first]');
  await t.act('start');
  await t.begin();
  await t.play(mouse(p), 2500);
  await p.keyboard.press('p');
  await p.waitForSelector('[data-act=resume]');
  await p.click('.overlay >> text=Settings');
  await t.at('settings open from pause', 'settings');
  await p.keyboard.press('Escape');
  await t.at('Escape goes back to the run', 'game');
  await p.click('.overlay >> text=Help');
  await t.at('help opens from pause', 'help');
  await p.keyboard.press('Escape');
  await t.act('resume');
  await p.waitForSelector('.count-num');
  await t.shot('countdown');
  await p.waitForSelector('.overlay', { state: 'hidden' });
  await endRun(t);
  await p.waitForSelector('.results', { timeout: 60000 });
  await p.waitForTimeout(1600);
  for (const tab of ['heat', 'best', 'lines']) { const b = p.locator(`[data-tab=${tab}]`); if (await b.isEnabled()) { await b.click(); await p.waitForTimeout(400); } }
  await t.shot('results');
  await t.act('share');
  await p.waitForTimeout(200);
  const text = await p.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  t.ok(`share text (${text})`, /^Dashline Day \d+: .*[\d,]+, chain \d+$/.test(text));
  await t.act('again');
  t.ok('another try starts at once', await p.evaluate(() => !window.dashline.top.session().paused));
  await p.keyboard.press('Escape');
  await p.click('.overlay [data-nav=menu]');
  await t.at('Menu from pause', 'title');
  await ctx.setOffline(false);
  await p.reload();
  await p.waitForSelector('.title');
  t.ok('run survives a reload', await p.evaluate(() => window.dashline.save.stats.runs === 1 && window.dashline.save.tutorialDone));
  await p.click('[data-go=stats]');
  t.ok('history lists the run', (await p.locator('.history li').count()) === 1);
}));

jobs.push(player('phone with touch', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, async (t) => {
  const { p } = t;
  await p.tap('[data-act=play]');
  await t.begin();
  await t.play(drag(p), 5000);
  await t.shot('phone-tutorial');
  t.ok('touch drags pass the first lesson', !(await p.locator('.lesson').innerText()).startsWith('1 of'));
  await p.tap('.lesson [data-act=skip]');
  await p.tap('[data-go=campaign]');
  await p.tap('[data-act=start]');
  await t.begin();
  await t.play(drag(p), 6000, async () => p.evaluate(() => !!window.dashline.top.session?.().world.over));
  t.ok('touch drags slice enemies', await p.evaluate(() => { const s = window.dashline.top.session?.(); return !s || s.world.players[0].kills > 0; }));
  await t.shot('phone-campaign');
  if ((await t.top()) === 'game') await endRun(t);
  await p.waitForSelector('.results', { timeout: 30000 });
  await p.waitForTimeout(1500);
  await t.shot('phone-results');
  await p.tap('.results [data-act=menu]');
  await p.tap('[data-go=archive]');
  await p.locator('[data-day]').first().tap();
  await t.begin();
  await p.setViewportSize({ width: 844, height: 390 });
  await t.play(drag(p), 1500);
  await t.shot('phone-sideways');
  const wide = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  t.ok('nothing spills sideways', wide);
}));

jobs.push(player('keyboard only', {}, async (t) => {
  const { p } = t;
  const key = (...k) => k.reduce((a, c) => a.then(() => p.keyboard.press(c)).then(() => p.waitForTimeout(40)), Promise.resolve());
  await key('Enter');
  await t.at('Enter on Play', 'game');
  await p.waitForTimeout(100);
  await key('Space');
  await p.waitForSelector('.overlay', { state: 'hidden' });
  await p.keyboard.down('ArrowRight'); await p.waitForTimeout(150); await key('Space'); await p.keyboard.up('ArrowRight');
  await p.waitForTimeout(900);
  await p.keyboard.down('a'); await p.waitForTimeout(150); await key('Space'); await p.keyboard.up('a');
  await p.waitForTimeout(900);
  t.ok('two keyboard dashes pass the first lesson', (await p.locator('.lesson').innerText()).startsWith('2 of'));
  await key('Escape');
  await p.waitForTimeout(100);
  await p.click('.overlay [data-nav=menu]');
  await t.at('Skip tutorial from pause', 'title');
  await p.click('[data-go=settings]');
  await p.click('[data-key=dash]');
  await key('k');
  t.ok('dash key remapped', (await p.locator('[data-key=dash]').innerText()).startsWith('K'));
  for (const s of ['contrast', 'colorBlind', 'reducedMotion', 'shake']) await p.click(`[data-set=${s}]`);
  await p.locator('#set-music').fill('0');
  await t.shot('settings-contrast');
  await p.reload();
  await p.waitForSelector('.title');
  t.ok('settings survive a reload', await p.evaluate(() => { const s = window.dashline.save.settings; return s.contrast && s.colorBlind && s.reducedMotion && !s.shake && s.music === 0 && s.keys.dash[0] === 'KeyK'; }));
  await p.click('[data-go=endless]');
  await t.act('start');
  await p.waitForTimeout(150);
  await key('k');
  await p.waitForSelector('.overlay', { state: 'hidden' });
  await key('k');
  await p.waitForTimeout(200);
  t.ok('the new key dashes', await p.evaluate(() => window.dashline.top.session().world.players[0].dashes > 0));
  await endRun(t);
  await p.waitForSelector('.results', { timeout: 30000 });
  await key('Escape');
  await t.at('Escape leaves results', 'title');
  await p.click('[data-go=settings]');
  await t.act('reset');
  await t.act('reset-no');
  await t.act('reset');
  await t.act('reset-yes');
  t.ok('reset erases everything', await p.evaluate(() => window.dashline.save.stats.runs === 0 && !window.dashline.save.settings.contrast && !window.dashline.save.tutorialDone));
  // A damaged save is caught, explained and replaceable.
  await p.evaluate(() => localStorage.setItem('dashline.save', '{"version":3,oops'));
  await p.reload();
  await p.waitForSelector('[data-act=reset-save]');
  await t.shot('bad-save');
  await t.act('reset-save');
  await t.at('fresh start after a broken save', 'title');
}));

jobs.push(player('every other mode', {}, async (t) => {
  const { p } = t;
  await skipLessons(t);
  for (const id of ['weekly', 'bossrush', 'versus', 'practice']) {
    await p.click(`[data-go=${id}]`);
    if (id === 'practice') { await p.click('[data-kind=shield]'); await p.click('[data-value="0.5"]'); await t.shot('practice'); }
    await t.act('start');
    await t.at(`${id} starts`, 'game');
    await t.begin();
    await t.play(mouse(p), 2500);
    if (id === 'versus') { await p.keyboard.down('ArrowLeft'); await p.waitForTimeout(150); await p.keyboard.press('Enter'); await p.waitForTimeout(150); await p.keyboard.up('ArrowLeft'); t.ok('player 2 dashes with Enter', await p.evaluate(() => window.dashline.top.session().world.players[1].dashes > 0)); }
    await t.shot(id);
    if (id === 'versus') { await endRun(t); await p.waitForSelector('.duel', { timeout: 30000 }); await p.click('[data-nav=back]:visible'); } else { await p.click('.hud-right >> text=Pause'); await p.click('.overlay [data-nav=menu]'); }
    await t.at(`${id} back to menu`, 'title');
  }
}));

jobs.push(player('every screen has a way out and Help', {}, async (t) => {
  const { p } = t;
  await skipLessons(t);
  for (const id of ['daily', 'campaign', 'endless', 'weekly', 'bossrush', 'versus', 'practice', 'archive', 'stats', 'profile', 'settings']) {
    await p.click(`[data-go=${id}]`);
    await p.click('[data-nav=help]:visible');
    await t.at(`help from ${id}`, 'help');
    await p.click('[data-nav=back]:visible');
    await p.click('[data-nav=back]:visible');
    await t.at(`back from ${id}`, 'title');
  }
  await p.click('[data-go=profile]');
  await p.fill('#name', 'Nova');
  await p.press('#name', 'Enter');
  await p.locator('[data-color]').nth(2).click();
  await p.reload();
  await p.waitForSelector('.title');
  t.ok('name and color survive a reload', await p.evaluate(() => window.dashline.save.profile.name === 'Nova' && window.dashline.save.profile.color !== 'cyan'));
  await p.click('[data-nav=help]:visible');
  await t.act('tutorial');
  await t.at('tutorial replays from Help', 'game');
}));

jobs.push(player('gamepad', {}, async (t) => {
  const { p } = t;
  const press = async (b) => { await p.evaluate((i) => { window.pad.buttons[i].pressed = true; }, b); await p.waitForTimeout(90); await p.evaluate((i) => { window.pad.buttons[i].pressed = false; }, b); await p.waitForTimeout(90); };
  // A browser's very first second is spent warming up; a 90 ms tap can fall between two frames there.
  await p.waitForTimeout(1800);
  await press(0);
  if ((await t.top()) === 'title') await press(0);
  await t.at('A opens Play', 'game');
  await press(0);
  await p.waitForSelector('.overlay', { state: 'hidden' });
  for (const x of [1, -1, 1]) { await p.evaluate((v) => { window.pad.axes[0] = v; }, x); await p.waitForTimeout(60); await press(0); await p.waitForTimeout(900); }
  t.ok('stick and A dash', await p.evaluate(() => window.dashline.top.session().world.players[0].dashes >= 2));
  await p.evaluate(() => { window.pad.axes[0] = 0; });
  await press(9);
  t.ok('Start pauses', await p.locator('[data-act=resume]').isVisible());
  await press(9);
  await p.waitForSelector('.count-num');
  passed++;
}, () => {
  window.pad = { id: 'test', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  navigator.getGamepads = () => [window.pad];
}));

await Promise.all(jobs);
await browser.close();
server?.kill();
for (const m of problems) console.log(`  PROBLEM  ${m}`);
console.log(`${passed} checks passed, ${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
