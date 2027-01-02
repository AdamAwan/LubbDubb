import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repoText } from './support/paths.js';
import { onDrawnDemo } from './support/runDemo.js';

// → docs/spec/look.md#alignment

const GUTTER = 20;
const TABS = [
  'home',
  'needs',
  'tickets',
  'features',
  'errors',
  'insights',
  'watch',
  'local',
  'pets',
  'town',
  'config',
  'feed',
];

test('the console’s element reset has no weight, so a class always outranks it', () => {
  const css = repoText('web/src/console/console.css');
  assert.match(css, /\n:where\(\.cn button\) \{/);
  assert.match(css, /\n:where\(\.cn a\) \{/);
  assert.doesNotMatch(css, /(^|\n|, ?)\.cn (button|a)(,| \{)/, 'a weighted reset silently cancels class styles');
});

test('at 1440px the drawn cockpit lines up', { timeout: 180_000 }, (t) =>
  onDrawnDemo(t, async (browser, url) => {
    const width = { viewport: { width: 1440, height: 1000 } };
    const readings = await Promise.all(
      TABS.map(async (tab) => {
        const page = await browser.newPage(width);
        await page.goto(`${url}/?tab=${tab}`);
        await page.waitForSelector('.pg-title');
        await page.waitForLoadState('networkidle');
        const drawn = await page.evaluate(() => ({
          title: document.querySelector('.pg-title')?.getBoundingClientRect().left,
          bar: document.querySelector('.cn-bar')?.getBoundingClientRect().height ?? 0,
        }));
        await page.close();
        return { tab, ...drawn };
      }),
    );
    const off = readings.filter(({ title, bar }) => title !== GUTTER || bar === 0 || bar > 60);
    assert.deepEqual(off, [], 'every full-width page starts at the gutter, under a one-line bar');

    const page = await browser.newPage(width);
    await page.goto(`${url}/?tab=prs`);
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
    const [heading, row] = await page.evaluate(() =>
      ['.kit-head', '.cn-prs-row'].map((part) => {
        const el = document.querySelector(part)!;
        return el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft);
      }),
    );
    assert.equal(heading, row, 'a card’s heading and its rows start on one line');

    await page.goto(`${url}/?goal=issue:333`);
    await page.locator('.cn-ctlbar button', { hasText: 'More' }).click();
    await page.waitForSelector('.cn-ctlsel > select');
    const heights = await page.evaluate(() =>
      [...document.querySelectorAll('.cn-ctlbar :is(.cn-tgl, .cn-ctlseg, .cn-ctlsel > select)')].map(
        (el) => el.getBoundingClientRect().height,
      ),
    );
    assert.ok(heights.length > 5, 'the goal’s control bar is open');
    assert.deepEqual([...new Set(heights)], [28], 'every control in the bar is one height');
  }),
);
