// Dev helper: node scripts/shot.mjs <url> <out-prefix> <w> <h> <ms,ms,...>
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [url, out, w, h, times] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: +w, height: +h } });
p.on('pageerror', (e) => console.log('ERR', e.message));
p.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()));
await p.goto(url);
let at = 0;
for (const t of times.split(',').map(Number)) { await p.waitForTimeout(t - at); at = t; await p.screenshot({ path: `${out}-${t}.png` }); }
await b.close();
