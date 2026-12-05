#!/usr/bin/env node
// Starts the app from this checkout on a free port, drives pages in a recorded browser, and prints
// one JSON object: { verdict, seen, summary, rows, video, screenshot }.
// Needs Node 18+ and Playwright in the project (npm i -D playwright). Without it the verdict is unknown.

import { spawn, execSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';

const args = { visit: [], contains: [] };
for (let i = 2; i < process.argv.length; i += 1) {
  const key = process.argv[i].replace(/^--/, '');
  const value = process.argv[i + 1];
  i += 1;
  if (key === 'visit' || key === 'contains') args[key].push(value);
  else args[key] = value;
}

const start = args.start ?? process.env.LOCAL_START;
const portEnv = args['port-env'] ?? 'PORT';
const ready = args.ready ?? '/';
const out = resolve(args.out ?? 'local-test');
const timeoutMs = Number(args.timeout ?? 120) * 1000;
const visits = args.visit.length > 0 ? args.visit : ['/'];

function report(verdict, seen, summary, rows, extra = {}) {
  process.stdout.write(
    `${JSON.stringify({ verdict: seen === 0 && verdict === 'pass' ? 'unknown' : verdict, seen, summary, rows, ...extra })}\n`,
  );
}

if (!start) {
  process.stderr.write('record.mjs: --start "<command that starts the app>" is required\n');
  process.exit(2);
}

function freePort() {
  return new Promise((ok, fail) => {
    const server = createServer();
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => ok(port));
    });
  });
}

async function waitFor(url, until, child) {
  while (Date.now() < until && child.exitCode === null) {
    try {
      const res = await globalThis.fetch(url);
      if (res.status < 500) return true;
    } catch {
      // not listening yet
    }
    await sleep(1000);
  }
  return false;
}

function stop(child) {
  try {
    if (process.platform === 'win32') execSync(`taskkill /pid ${child.pid} /t /f`, { stdio: 'ignore' });
    else process.kill(-child.pid, 'SIGTERM');
  } catch {
    // already gone
  }
}

let playwright;
try {
  const fromProject = createRequire(join(process.cwd(), 'package.json')).resolve('playwright');
  const loaded = await import(pathToFileURL(fromProject).href);
  playwright = loaded.chromium ? loaded : loaded.default;
} catch {
  report('unknown', 0, 'Playwright is not installed in this project, so nothing was driven', []);
  process.exit(0);
}

mkdirSync(out, { recursive: true });
const port = await freePort();
const base = `http://127.0.0.1:${port}`;
let appLog = '';
const app = spawn(start, {
  shell: true,
  detached: process.platform !== 'win32',
  env: { ...process.env, [portEnv]: String(port) },
});
const keepTail = (d) => {
  appLog = (appLog + String(d)).slice(-4000);
};
app.stdout.on('data', keepTail);
app.stderr.on('data', keepTail);

const rows = [];
let seen = 0;
let video = null;
let screenshot = null;
try {
  if (!(await waitFor(base + ready, Date.now() + timeoutMs, app))) {
    const why = app.exitCode === null ? `within ${timeoutMs / 1000}s` : `before it exited with ${app.exitCode}`;
    report('unknown', 0, `the app did not answer on ${base}${ready} ${why}`, [], {
      appLog,
    });
    stop(app);
    process.exit(0);
  }
  const executablePath = args.browser ?? process.env.CHROMIUM_PATH;
  const browser = await playwright.chromium.launch(executablePath ? { executablePath } : {});
  const context = await browser.newContext({ recordVideo: { dir: out } });
  const page = await context.newPage();
  const found = new Set();
  for (const path of visits) {
    const res = await page.goto(base + path, { waitUntil: 'load' }).catch((err) => ({ err }));
    const status = res?.status?.() ?? null;
    const ok = status !== null && status < 400;
    if (ok) seen += 1;
    rows.push({ path, status, ok, error: res?.err ? String(res.err.message) : null });
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    const text = await page.content();
    for (const needle of args.contains) if (text.includes(needle)) found.add(needle);
  }
  for (const needle of args.contains) rows.push({ contains: needle, found: found.has(needle) });
  screenshot = join(out, 'final.png');
  await page.screenshot({ path: screenshot, fullPage: true });
  const recorded = page.video();
  await context.close();
  await browser.close();
  const saved = recorded ? await recorded.path().catch(() => null) : null;
  if (saved && existsSync(saved)) {
    video = join(out, 'recording.webm');
    renameSync(saved, video);
  }
} catch (err) {
  stop(app);
  report('unknown', seen, `the browser run broke: ${String(err.message).split('\n')[0]}`, rows, { video, screenshot });
  process.exit(0);
}
stop(app);

const failed = rows.filter((r) => r.ok === false || r.found === false);
const verdict = failed.length === 0 ? 'pass' : 'fail';
const summary =
  failed.length === 0
    ? `${seen} page${seen === 1 ? '' : 's'} loaded${args.contains.length > 0 ? ', every expected text found' : ''}`
    : `${failed.length} check${failed.length === 1 ? '' : 's'} failed: ${failed.map((r) => r.path ?? `"${r.contains}"`).join(', ')}`;
report(verdict, seen, summary, rows, { video, screenshot });
process.exit(0);
