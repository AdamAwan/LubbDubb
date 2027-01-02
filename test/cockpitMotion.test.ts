import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { CDPSession, Page } from 'playwright';
import { ignoreLoopEvents } from '../web/src/cockpit/loopEvents.js';
import { trip } from '../web/src/console/goalLineComets.js';
import { COCKPIT_PAGES } from './support/cockpitPages.js';
import { onDrawnDemo } from './support/runDemo.js';

// → docs/spec/cockpit.md#motion

const RULE = 'move it with transform, or fade it with opacity, on an element of its own → docs/spec/cockpit.md#motion';
const FREE = new Set(['transform', 'translate', 'rotate', 'scale', 'opacity', 'animation-timing-function']);

const sheets = readdirSync('web/src', { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.css'))
  .map((file) => readFileSync(join('web/src', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''));

/** What an endless animation in these sheets changes beyond what the browser moves without repainting. */
function repainting(css: string): string[] {
  const endless = new Set(
    [...css.matchAll(/animation(?:-name)?\s*:([^;}]*)/g)]
      .filter(([rule]) => /infinite|animation-name/.test(rule))
      .flatMap(([, value = '']) => value.match(/[\w-]+/g) ?? []),
  );
  return [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)].flatMap(
    ([, name = '', body = '']) =>
      endless.has(name)
        ? [...new Set([...body.matchAll(/([\w-]+)\s*:/g)].map(([, property = '']) => property))]
            .filter((property) => !FREE.has(property))
            .map((property) => `${name} changes ${property}`)
        : [],
  );
}

test('an endless animation changes only transform and opacity', () => {
  assert.deepEqual(repainting(sheets.join('\n')), [], `this repaints the page on every frame: ${RULE}`);
  const ring = '.a { animation: ring 1s infinite; } @keyframes ring { to { box-shadow: none; opacity: 0; } }';
  assert.deepEqual(repainting(ring), ['ring changes box-shadow']);
  assert.deepEqual(repainting(ring.replace('infinite', 'ease-out')), [], 'one that plays once may');
});

test('nothing hears an animation loop, and everything else is still heard', () => {
  const target = new EventTarget();
  ignoreLoopEvents(target);
  const heard: string[] = [];
  const types = ['animationiteration', 'webkitAnimationIteration', 'animationend', 'click'];
  for (const type of types) target.addEventListener(type, (event) => heard.push(event.type));
  for (const type of types) target.dispatchEvent(new Event(type));
  assert.deepEqual(heard, ['animationend', 'click']);
});

test('the light on a track runs the length of it, round the bends of a part', () => {
  const own = trip({ from: 100, to: 500, leaves: 40, y: 40, rejoins: false }, 400);
  assert.deepEqual(
    own.map((step) => step.transform),
    ['translate(0.00%, 0.0px) rotate(0.000rad)', 'translate(100.00%, 0.0px) rotate(0.000rad)'],
  );
  const part = trip({ from: 100, to: 500, leaves: 40, y: 90, rejoins: true }, 400);
  const offsets = part.map((step) => Number(step.offset));
  assert.deepEqual(
    offsets,
    [...offsets].sort((a, b) => a - b),
  );
  assert.match(String(part[0]?.transform), /^translate\(0\.00%, -50\.0px\)/, 'it leaves the goal’s own track');
  assert.match(String(part[7]?.transform), /^translate\(90\.00%, 0\.0px\)/, 'runs along the part’s');
  assert.match(String(part.at(-1)?.transform), /^translate\(100\.00%, -50\.0px\)/, 'and comes back');
});

async function stylings(session: CDPSession): Promise<number> {
  const { metrics } = await session.send('Performance.getMetrics');
  return metrics.find(({ name }) => name === 'RecalcStyleCount')?.value ?? 0;
}

const WATCHED_S = 2;
/** An idle page is at one or two a second; one animation done wrongly is at ten to sixty. */
const MOST_A_SECOND = 8;
/** A page still loading goes quiet in the end. One with an animation done wrongly never does. */
const LOOKS = 5;

async function quietest(page: Page): Promise<number> {
  const session = await page.context().newCDPSession(page);
  await session.send('Performance.enable');
  let least = Infinity;
  for (let look = 0; look < LOOKS && least > MOST_A_SECOND; look += 1) {
    const before = await stylings(session);
    await page.waitForTimeout(WATCHED_S * 1000);
    least = Math.min(least, ((await stylings(session)) - before) / WATCHED_S);
  }
  return least;
}

test('no page redraws while nothing is happening on it', { timeout: 180_000 }, (t) =>
  onDrawnDemo(t, async (browser, url) => {
    const busy: string[] = [];
    const measure = async (query: string): Promise<void> => {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
      await page.goto(`${url}/${query}`);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(1000);
      const rate = await quietest(page);
      t.diagnostic(`${query}: ${rate.toFixed(1)} a second`);
      if (rate > MOST_A_SECOND) busy.push(`${query}: ${rate.toFixed(0)} times a second`);
      await page.close();
    };
    const queue = [...COCKPIT_PAGES];
    const next = async (): Promise<void> => {
      for (let query = queue.shift(); query !== undefined; query = queue.shift()) await measure(query);
    };
    await Promise.all([next(), next(), next()]);
    assert.deepEqual(busy, [], `a page works its styles out again while left alone: ${RULE}`);
  }),
);
