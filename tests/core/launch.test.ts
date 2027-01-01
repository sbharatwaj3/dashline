import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, cpSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../..');
const read = (f: string): string => readFileSync(join(root, f), 'utf8');

describe('installing', () => {
  it('package.json offers the dashline command', () => {
    const p = JSON.parse(read('package.json'));
    expect(p.bin).toEqual({ dashline: 'bin/dashline.mjs' });
    expect(read('bin/dashline.mjs').startsWith('#!/usr/bin/env node\n')).toBe(true);
  });
  it('the README gives Windows its own line, without &&', () => {
    const win = /### Windows[^\n]*\n[\s\S]*?```powershell\n([\s\S]*?)```/.exec(read('README.md'));
    expect(win).not.toBeNull();
    expect(win![1].trim().length).toBeGreaterThan(10);
    expect(win![1]).not.toContain('&&');
  });
  it('the Windows script has no && either', () => { expect(read('install.ps1')).not.toContain('&&'); });
  it.each(['install.sh', 'install.ps1', 'Dashline.bat', 'Dashline.command', 'Dashline.desktop'])('%s is there', (f) => { expect(existsSync(join(root, f))).toBe(true); });
  it('the Mac and Linux launchers can be run', () => {
    if (process.platform === 'win32') return;
    for (const f of ['install.sh', 'Dashline.command', 'Dashline.desktop', 'bin/dashline.mjs']) expect(statSync(join(root, f)).mode & 0o111).toBeTruthy();
  });
});

describe('no outside calls', () => {
  it('the page and the game never name a remote address', () => {
    for (const f of ['index.html', 'src/main.ts', 'src/style.css']) expect(read(f)).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
  });
});

/** Runs the real launcher on a tiny pre-built copy. */
describe('the launcher', () => {
  let dir: string, proc: ChildProcess, url = '';
  const start = (): Promise<[ChildProcess, string]> => new Promise((ok, no) => {
    const p = spawn(process.execPath, [join(dir, 'bin/dashline.mjs'), '--no-open'], { cwd: tmpdir() });
    let out = '';
    p.stdout.on('data', (d: Buffer) => { out += String(d); if (/localhost:\d+\/\n/.test(out)) ok([p, out]); });
    p.on('exit', () => (out ? ok([p, out]) : no(new Error('no output'))));
  });
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'dashline-test-'));
    mkdirSync(join(dir, 'dist'));
    cpSync(join(root, 'bin'), join(dir, 'bin'), { recursive: true });
    writeFileSync(join(dir, 'dist/index.html'), '<title>Dashline</title>');
    writeFileSync(join(dir, 'secret.txt'), 'secret');
    const [p, out] = await start();
    proc = p;
    url = /http:\/\/localhost:\d+\//.exec(out)![0];
  });
  afterAll(() => { proc?.kill(); rmSync(dir, { recursive: true, force: true }); });
  it('serves the built game', async () => { expect(await (await fetch(url)).text()).toContain('Dashline'); });
  it('does not serve files outside the game', async () => {
    expect((await fetch(`${url}..%2fsecret.txt`)).status).toBe(404);
    expect((await fetch(`${url}nope.js`)).status).toBe(404);
  });
  it('a second launch reuses the first', async () => {
    const [, out] = await start();
    expect(out).toContain('already running');
    expect(out).toContain(url);
  });
  it('still finds the running game after the usual port becomes free', async () => {
    await new Promise<void>((ok) => { proc.once('exit', () => ok()); proc.kill(); });
    const other = createServer((s) => { s.on('error', () => undefined); s.destroy(); });
    await new Promise<void>((ok) => { other.once('error', () => ok()); other.listen(47470, '127.0.0.1', () => ok()); });
    const [p, out] = await start();
    proc = p;
    url = /http:\/\/localhost:\d+\//.exec(out)![0];
    expect(url).not.toContain(':47470/');
    await new Promise<void>((ok) => { other.close(() => ok()); });
    const [q, again] = await start();
    q.kill();
    expect(again).toContain('already running');
    expect(again).toContain(url);
  });
});
