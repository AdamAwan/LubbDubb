import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onDrawnDemo } from './support/runDemo.js';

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
  'town',
  'config',
  'feed',
].map((tab) => `?tab=${tab}`);
const GOAL_PAGES = ['?tab=home&goal=issue:364', '?goal=issue:333', '?goal=issue:390'];

test('on a phone no cockpit page is wider than the screen', { timeout: 180_000 }, (t) =>
  onDrawnDemo(t, async (browser, url) => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const wider: string[] = [];
    const cut: string[] = [];
    for (const query of [...PAGES, ...GOAL_PAGES]) {
      await page.goto(`${url}/${query}`);
      await page.waitForLoadState('networkidle');
      const { scroll, screen } = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        screen: window.innerWidth,
      }));
      if (scroll > screen) wider.push(`${query}: ${scroll}px`);
      const more = page.locator('.cn-ctlbar button', { hasText: 'More' });
      if (await more.count()) await more.first().click();
      cut.push(
        ...(
          await page.evaluate(() => {
            const scrolls = (el: Element | null): boolean =>
              el !== null && (/auto|scroll/.test(getComputedStyle(el).overflowX) || scrolls(el.parentElement));
            return [...document.querySelectorAll('.cn button, .cn a, .cn select, .cn .tag, .cn span')]
              .filter((el) => {
                const box = el.getBoundingClientRect();
                const squeezed = box.width < 16 && box.height > 80 && (el.textContent ?? '').trim().length > 6;
                return box.width > 0 && (squeezed || (box.right > window.innerWidth + 1 && !scrolls(el.parentElement)));
              })
              .map((el) => `${el.className}: ${(el.textContent ?? '').slice(0, 30)}`);
          })
        ).map((what) => `${query} ${what}`),
      );
    }
    assert.deepEqual(wider, [], 'every page fits a 390px screen');
    assert.deepEqual(cut, [], 'nothing is cut off at the edge or squeezed to a letter a line');
  }),
);
