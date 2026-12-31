import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { repoText } from './support/paths.js';
import { startDemo } from './support/runDemo.js';

// → docs/spec/look.md#alignment

const GUTTER = 20;
const TABS = ['home', 'needs', 'tickets', 'features', 'errors', 'insights', 'watch', 'local', 'pets', 'config', 'feed'];

test('the console’s element reset has no weight, so a class always outranks it', () => {
  const css = repoText('web/src/console/console.css');
  assert.match(css, /\n:where\(\.cn button\) \{/);
  assert.match(css, /\n:where\(\.cn a\) \{/);
  assert.doesNotMatch(css, /(^|\n|, ?)\.cn (button|a)(,| \{)/, 'a weighted reset silently cancels class styles');
});

test('at 1440px the drawn cockpit lines up', { timeout: 180_000 }, async (t) => {
  const browser = await chromium.launch().catch((err: Error) => {
    if (!err.message.includes("Executable doesn't exist")) throw err;
    return null;
  });
  if (browser === null)
    return t.skip('no Chromium for Playwright here: `npx playwright install chromium-headless-shell`');
  const demo = await startDemo();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const off: string[] = [];
    for (const tab of TABS) {
      await page.goto(`${demo.url}/?tab=${tab}`);
      await page.waitForSelector('.pg-title');
      await page.waitForLoadState('networkidle');
      const { title, bar } = await page.evaluate(() => ({
        title: document.querySelector('.pg-title')?.getBoundingClientRect().left,
        bar: document.querySelector('.cn-bar')?.getBoundingClientRect().height ?? 0,
      }));
      if (title !== GUTTER) off.push(`${tab}: title at ${title}px`);
      if (bar > 60) off.push(`${tab}: top bar ${bar}px tall`);
    }
    assert.deepEqual(off, [], 'every full-width page starts at the gutter, under a one-line bar');

    await page.goto(`${demo.url}/?tab=prs`);
    await page.waitForSelector('.cn-prs-row');
    const columns = await page.evaluate(() =>
      ['.cn-prs-row-body', '.cn-prs-marks', '.cn-prs-acts'].map((part) => [
        part,
        new Set(
          [...document.querySelectorAll(`.cn-prs-sec > .cn-prs-row > ${part}`)].map((el) =>
            Math.round(el.getBoundingClientRect().left),
          ),
        ).size,
      ]),
    );
    assert.deepEqual(
      columns,
      [
        ['.cn-prs-row-body', 1],
        ['.cn-prs-marks', 1],
        ['.cn-prs-acts', 1],
      ],
      'each part of a pull request’s row starts at one place down the page',
    );
  } finally {
    await browser.close();
    demo.stop();
  }
});
