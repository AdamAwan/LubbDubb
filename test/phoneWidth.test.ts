import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startDemo } from './support/runDemo.js';

// → docs/spec/look.md#phone

const PAGES = [
  'home',
  'needs',
  'prs',
  'tickets',
  'features',
  'bots',
  'handled',
  'inbox',
  'errors',
  'insights',
  'pets',
  'config',
  'feed',
].map((tab) => `?tab=${tab}`);
const GOAL_PAGE = '?tab=home&goal=issue:364';

test('on a phone no cockpit page is wider than the screen', { timeout: 180_000 }, async (t) => {
  const browser = await chromium.launch().catch((err: Error) => {
    if (!err.message.includes("Executable doesn't exist")) throw err;
    return null;
  });
  if (browser === null)
    return t.skip('no Chromium for Playwright here: `npx playwright install chromium-headless-shell`');
  const demo = await startDemo();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const wider: string[] = [];
    for (const query of [...PAGES, GOAL_PAGE]) {
      await page.goto(`${demo.url}/${query}`);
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
    demo.stop();
  }
});
