#!/usr/bin/env node
// Dashline launcher: builds the game if needed, serves it on a free local port, opens the browser.
import { spawn, spawnSync } from 'node:child_process';
import { createReadStream, existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(realpathSync(fileURLToPath(import.meta.url))));
const dist = join(root, 'dist');
const args = process.argv.slice(2);
const win = process.platform === 'win32';

// Browsers keep saves per address, so the port must stay the same between launches.
const FIRST_PORT = 47470;
const TRIES = 20;

if (args.includes('--help') || args.includes('-h')) {
  console.log(`Dashline: aim, dash, stitch, keep the chain.

  dashline            build if needed, start the game and open the browser
  dashline --no-open  start without opening the browser
  dashline --build    rebuild first, even if nothing changed`);
  process.exit(0);
}
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 20 || major === 21 || (major === 20 && minor < 19) || (major === 22 && minor < 12)) {
  console.error(`Dashline needs Node 22.12 or newer. You have ${process.versions.node}. Get it from https://nodejs.org`);
  process.exit(1);
}

function newest(path) {
  if (!existsSync(path)) return 0;
  const s = statSync(path);
  if (!s.isDirectory()) return s.mtimeMs;
  return Math.max(0, ...readdirSync(path).map((f) => newest(join(path, f))));
}
function needsBuild() {
  const built = join(dist, 'index.html');
  if (!existsSync(built)) return true;
  if (args.includes('--build')) return true;
  const src = Math.max(...['src', 'public', 'index.html', 'vite.config.ts'].map((p) => newest(join(root, p))));
  return src > statSync(built).mtimeMs;
}
const npm = (...a) => spawnSync(win ? 'npm.cmd' : 'npm', a, { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], shell: win }).status === 0;

if (needsBuild()) {
  const had = existsSync(join(dist, 'index.html'));
  let ok = true;
  if (!existsSync(join(root, 'node_modules', 'vite'))) {
    console.log('First launch: getting the build tools. This happens once.');
    ok = npm('install', '--include=dev', '--no-audit', '--no-fund', '--loglevel=error');
  }
  if (ok) {
    console.log('Building Dashline...');
    ok = npm('run', 'build', '--silent', '--', '--logLevel', 'error');
  }
  if (!ok) {
    if (!had) { console.error('\nThe build failed, so there is nothing to play yet. Check your internet connection and try again.'); process.exit(1); }
    console.error('The build failed. Starting the last version that worked.');
  }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json', '.png': 'image/png' };

const server = createServer((req, res) => {
  let path;
  try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (path === '/__dashline') { res.writeHead(200, { 'content-type': 'text/plain' }).end(`dashline ${root}`); return; }
  const file = normalize(join(dist, path === '/' ? 'index.html' : path));
  if (!file.startsWith(dist + sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
  if (req.method === 'HEAD') res.end();
  else createReadStream(file).pipe(res);
});

function openBrowser(url) {
  if (args.includes('--no-open')) return;
  const [cmd, a] = process.platform === 'darwin' ? ['open', [url]] : win ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  const p = spawn(cmd, a, { stdio: 'ignore', detached: true });
  p.on('error', () => console.log('Could not open a browser by itself. Open the address above.'));
  p.unref();
}

const listen = (port) => new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', () => { server.removeAllListeners('error'); ok(port); }); });
async function isOurs(port) {
  try { return (await (await fetch(`http://127.0.0.1:${port}/__dashline`, { signal: AbortSignal.timeout(700) })).text()) === `dashline ${root}`; } catch { return false; }
}

// Look for a running game on every port first: the usual one may have been busy when it started.
const ports = Array.from({ length: TRIES }, (_, i) => FIRST_PORT + i);
const mine = (await Promise.all(ports.map(isOurs))).indexOf(true);
if (mine >= 0) {
  const url = `http://localhost:${ports[mine]}/`;
  console.log(`Dashline is already running at ${url}`);
  openBrowser(url);
  process.exit(0);
}

for (let i = 0; i < TRIES; i++) {
  const port = FIRST_PORT + i, url = `http://localhost:${port}/`;
  try {
    await listen(port);
  } catch (e) {
    if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e;
    continue;
  }
  console.log(`Dashline is running at ${url}\nPress Ctrl+C to stop.`);
  if (i > 0) console.log('The usual port was busy, so saves from other launches may not show up this time.');
  openBrowser(url);
  break;
}
if (!server.listening) { console.error(`No free port between ${FIRST_PORT} and ${FIRST_PORT + TRIES - 1}.`); process.exit(1); }
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { server.close(); server.closeAllConnections(); process.exit(0); });
