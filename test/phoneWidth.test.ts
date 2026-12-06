import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { chromium } from 'playwright';
import { repoPath } from './support/paths.js';

// → docs/spec/12-look.md#phone

const PAGES = [
  'overview',
  'needs',
  'prs',
  'inflight',
  'tickets',
  'features',
  'bots',
  'handled',
  'inbox',
  'reviewers',
  'errors',
  'insights',
  'pets',
  'config',
  'feed',
].map((tab) => `?tab=${tab}`);
const GOAL_PAGE = '?tab=overview&goal=issue:364';

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, () => {
      const address = server.address();
      server.close(() =>
        typeof address === 'object' && address ? resolve(address.port) : reject(new Error('no port')),
      );
    });
  });
}

test('on a phone no cockpit page is wider than the screen', { timeout: 180_000 }, async (t) => {
  const browser = await chromium.launch().catch((err: Error) => {
    if (!err.message.includes("Executable doesn't exist")) throw err;
    return null;
  });
  if (browser === null)
    return t.skip('no Chromium for Playwright here: `npx playwright install chromium-headless-shell`');
  const port = await freePort();
  const demo = spawn(process.execPath, ['--import', 'tsx', repoPath('scripts', 'demo.ts')], {
    cwd: repoPath(),
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  try {
    await new Promise<void>((resolve, reject) => {
      demo.stdout.on('data', (chunk: Buffer) => {
        if (chunk.toString().includes('[demo]')) resolve();
      });
      demo.on('exit', (code) => reject(new Error(`the demo exited with ${code}`)));
    });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const wider: string[] = [];
    for (const query of [...PAGES, GOAL_PAGE]) {
      await page.goto(`http://localhost:${port}/${query}`);
      await page.waitForLoadState('networkidle');
      const { scroll, screen } = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        screen: window.innerWidth,
      }));
      if (scroll > screen) wider.push(`${query}: ${scroll}px`);
    }
    assert.deepEqual(wider, [], 'every page fits a 390px screen');
  } finally {
    await browser.close();
    demo.kill();
  }
});
