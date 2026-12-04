import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { InsightsPage } from '../src/types.js';
import { demoInsightsPage } from './support/demoInsights.js';

(globalThis as { React?: typeof React }).React = React;

const { InsightsReading } = await import('../web/src/components/InsightsPage.js');
const { RefLinks } = await import('../web/src/components/refs.js');
const { toCsv } = await import('../web/src/components/csv.js');

// → docs/spec/25-insights.md#the-page

const NOW = Date.parse('2026-12-04T12:00:00.000Z');

function draw(mutate: (page: InsightsPage) => void = () => {}): string {
  const page = demoInsightsPage(NOW);
  mutate(page);
  return renderToStaticMarkup(
    createElement(RefLinks, {
      refUrls: {},
      openGoal: () => undefined,
      hasGoal: () => true,
      openPr: () => undefined,
      hasPr: () => false,
      children: createElement(InsightsReading, { page, now: NOW }),
    }),
  );
}

function card(html: string, title: string): string {
  const at = html.indexOf(`<span>${title}</span>`);
  assert.notEqual(at, -1, `no trend card titled ${title}`);
  const end = html.indexOf('</svg>', at);
  return html.slice(at, end);
}

test('a field is quoted when it must be, and left alone when it need not be', () => {
  assert.equal(toCsv([['plain', 1]]), 'plain,1');
  assert.equal(toCsv([['a,b']]), '"a,b"');
  assert.equal(toCsv([['say "hi"']]), '"say ""hi"""');
  assert.equal(toCsv([['two\nlines']]), '"two\nlines"');
  assert.equal(toCsv([[' padded ']]), '" padded "');
  assert.equal(toCsv([[null, 'x']]), ',x');
});

test('the page asks its question over the window, and draws the four vitals', () => {
  const html = draw();
  assert.match(html, /<h2>What should you change\?<\/h2>/);
  assert.match(html, /counted 2m ago/);
  for (const label of [
    'Asks wait on you',
    'Allowance runs out',
    'Merged without a send-back',
    'Agent time per shipped goal',
  ])
    assert.ok(html.includes(label), label);
  assert.match(html, /7 of 11/);
  assert.match(html, /4h 20m/);
  assert.equal(html.match(/class="cn-ins-worse"/g)?.length, 2, 'the two vitals that moved the wrong way say so');
});

test('a vital with nothing to count says so rather than drawing a zero', () => {
  const html = draw((page) => {
    page.vitals.mergedClean = { now: null, before: null, worse: false, clean: 0, merged: 0 };
    page.vitals.agentMsPerShippedGoal = { now: null, before: null, worse: false, costUsd: null, shipped: 0 };
  });
  assert.equal(html.match(/nothing merged/g)?.length, 2);
});

test('effort by goal carries rank and flag, the rest as one row, and agent time before cost', () => {
  const html = draw();
  assert.match(html, /6th<\/span>/);
  assert.match(html, /1st ★/);
  assert.match(html, /8 more/);
  assert.match(html, /14h<small>\$58<\/small>/);
  assert.match(html, /By module/);
  assert.match(html, /no module/);
});

test('without the module extension there is no split by module', () => {
  const html = draw((page) => {
    page.effort.byModule = null;
  });
  assert.doesNotMatch(html, /By module/);
  assert.match(html, /By goal/);
  assert.match(html, /By kind of work/);
});

test('a week with too little to count breaks the line rather than drawing a zero', () => {
  const merged = card(draw(), 'Merged without a send-back');
  assert.equal(merged.match(/<polyline/g)?.length, 2, 'the gap at the fifth week splits the line in two');
  assert.match(draw(), /Counted since/);
});

test('a trend with too few weeks reads too early to say', () => {
  const html = draw((page) => {
    page.trends.askWaitMs.verdict = 'too_early';
  });
  assert.match(card(html, 'Asks wait on you'), /too early to say/);
  assert.match(card(html, 'Agent time per shipped goal'), /better · converging/);
});

test('the records are folded shut', () => {
  const html = draw();
  assert.match(html, /Records/);
  assert.doesNotMatch(html, /<table/);
  assert.match(html, /A tool the fleet calls being refused more than half the time\./);
});
