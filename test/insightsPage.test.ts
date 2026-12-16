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

// → docs/spec/insights.md#the-page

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
      children: createElement(InsightsReading, {
        page,
        now: NOW,
        onAct: async () => null,
        onDecide: async () => undefined,
      }),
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

test('the page asks its question over the window, and draws the five vitals', () => {
  const html = draw();
  assert.match(html, /<h1 class="pg-title">What should you change\?<\/h1>/);
  assert.match(html, /counted 2m ago/);
  for (const label of [
    'Asks wait on you',
    'Allowance runs out',
    'Merged without a send-back',
    'Agent time per shipped goal',
    'Shipped with proof',
  ])
    assert.ok(html.includes(label), label);
  assert.match(html, /7 of 11/);
  assert.match(html, /4h 20m/);
  const vitals = html.slice(html.indexOf('cn-ins-vitals'), html.indexOf('</section>', html.indexOf('cn-ins-vitals')));
  assert.equal(vitals.match(/class="cn-ins-worse"/g)?.length, 3, 'the three vitals that moved the wrong way say so');
  assert.match(vitals, /5 of 8/);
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
  assert.doesNotMatch(html, /cn-ins-rec-head/);
  assert.match(html, /A tool the fleet calls being refused more than half the time\./);
});

test('findings sit under the vitals, ranked, each with its cost, its actions and who filed it', () => {
  const html = draw();
  const vitals = html.indexOf('Agent time per shipped goal');
  const findings = html.indexOf('Findings <small>');
  const effort = html.indexOf('Where the effort went');
  assert.ok(vitals < findings && findings < effort, 'between the vitals and the effort');
  const order = [
    'The weekly allowance runs out',
    'Asks wait on you 1.9 times',
    'Holds 31% of agent time',
    'Bug fixes in billing',
  ];
  const at = order.map((sentence) => html.indexOf(sentence));
  assert.ok(
    at.every((n, i) => n > findings && (i === 0 || n > at[i - 1]!)),
    `ranked by agent time: ${at.join(', ')}`,
  );
  assert.match(html, /43h at risk/);
  assert.match(html, /9h parked<\/div><div class="cn-ins-cost-m">5 asks open/);
  assert.match(html, /9h agent time<\/div><div class="cn-ins-cost-m">\$58/);
  assert.match(html, /Answer 5 asks<\/button>/);
  assert.match(html, /Open a goal to clean up billing<\/button>/);
  assert.equal(html.match(/filed by LubbDubb/g)?.length, 7);
  assert.doesNotMatch(html, /class="btn btn[^"]*">[^<]*#\d/, 'no reference inside an action button');
  assert.match(html, />Put first<\/button><span class="cn-refs"><button[^>]*>#405</, 'the reference beside it');
});

test("a finding reads as the issue, then what we can do, with a supervisor's view under the second", () => {
  const html = draw((page) => {
    page.findings = [page.findings[0]!];
    page.findings[0]!.lines.push({
      check: page.findings[0]!.lines[0]!.check,
      filedBy: 'fleet',
      filer: { name: 'the fleet supervisor', goal: null },
      sentence: 'Hold the lowest rank until the reset.',
      detail: null,
      goals: [],
    });
  });
  const issue = html.indexOf('The issue');
  const fix = html.indexOf('What we can do');
  assert.ok(issue > 0 && fix > issue, 'the issue comes first');
  assert.ok(
    html.indexOf('The weekly allowance runs out') > issue && html.indexOf('The weekly allowance runs out') < fix,
  );
  assert.ok(html.indexOf('Hold the lowest rank until the reset.') > fix, "the supervisor's view is part of the remedy");
});

test('a week with nothing to change says so in one line', () => {
  const html = draw((page) => {
    page.findings = [];
  });
  assert.match(html, /Nothing to change this week\./);
});

test('a finding acted on says when', () => {
  const html = draw((page) => {
    page.findings[0]!.acted = { action: 'setup:values', at: new Date(NOW - 3 * 3_600_000).toISOString() };
  });
  assert.match(html, /acted 3h ago · filed by LubbDubb/);
});

test('labels to decide sit under the findings: approve or fold a provisional one, remove one unused', () => {
  const html = draw();
  const findings = html.indexOf('Findings <small>');
  const labels = html.indexOf('Labels to decide');
  const effort = html.indexOf('Where the effort went');
  assert.ok(findings < labels && labels < effort, 'between the findings and the effort');
  assert.match(html, /copy-text<\/span> proposed, used 4 times\. Would fold into <span class="cn-ins-tag">incomplete/);
  assert.match(html, />Approve<\/button>/);
  assert.match(html, />Reject, fold into incomplete<\/button>/);
  assert.match(html, /Fold elsewhere…/);
  assert.match(html, /pricing<\/span> not used for 41 days; proposed for removal/);
  assert.match(html, />Remove, fold into other<\/button>/);
});

test('with no label to decide and nothing asking, the section is not drawn', () => {
  const html = draw((page) => {
    page.labels = [];
  });
  assert.doesNotMatch(html, /Labels to decide/);
});

test('where the time goes: one bar for a goal, who held it, the slowest stages and twelve weeks', () => {
  const html = draw();
  assert.match(html, /Where the time goes/);
  assert.match(html, /average of 14 goals shipped/);
  assert.match(html, /Longest: <b>Merged, reaching an environment<\/b>, 9h 42m/);
  for (const holder of ['Waiting on you', 'Machines', 'Queued', 'Agents working'])
    assert.ok(html.includes(holder), holder);
  assert.equal(html.match(/class="cn-ins-tl-part /g)?.length, 9, 'a block per stage with time in it');
  assert.equal(html.match(/class="cn-ins-row cn-ins-stage"/g)?.length, 9);
  assert.equal(html.match(/<rect class="cn-ins-hf-/g)?.length, 44, 'four parts for each of the eleven counted weeks');
});

test('with nothing shipped, where the time goes says so rather than drawing a zero', () => {
  const html = draw((page) => {
    page.time = { ...page.time, goals: 0, totalMs: { now: null, before: null, worse: false } };
  });
  assert.match(html, /No goal merged this week, so there is no clock to split\./);
  assert.doesNotMatch(html, /cn-ins-tl-part/);
});

test('the advice and the triage aim are drawn, and not at all when there is nothing to draw', () => {
  const html = draw();
  assert.match(html, /Is the advice any good\?/);
  assert.match(html, /Story changes<\/span>/);
  assert.match(html, /week before 60% of 10 accepted/);
  assert.match(html, /Did review triage point the right way\?/);
  assert.match(html, /8 of 14/);
  assert.match(html, /3 more on pull requests whose answers named nowhere to look/);
  assert.ok(html.indexOf('Is the advice any good?') < html.indexOf('Did review triage point'), 'advice, then triage');

  const empty = draw((page) => {
    page.advice = {
      byKind: page.advice.byKind.map((k) => ({
        ...k,
        accepted: 0,
        declined: 0,
        stale: 0,
        before: { accepted: 0, declined: 0, stale: 0 },
      })),
      byLevel: [],
    };
    page.triage = {
      ...page.triage,
      inside: 0,
      outside: 0,
      unaimed: 0,
      before: { inside: 0, outside: 0 },
      outsideByArea: [],
    };
  });
  assert.doesNotMatch(empty, /Is the advice any good\?/);
  assert.doesNotMatch(empty, /Did review triage point/);
});

test('the page is grouped, each group says what it is for, and the feature layer says what it caught', () => {
  const html = draw();
  const groups = [...html.matchAll(/<h2 class="cn-ins-gh">([^<]+)<\/h2>/g)].map((m) => m[1]);
  assert.deepEqual(groups, [
    'This week at a glance',
    'What to change',
    'Are your asks worth your time?',
    'What keeps going wrong?',
    'What are you using?',
    'Where the time and money went',
    'Are the owners earning their keep?',
    'Is review looking in the right place?',
    'Is it getting better?',
    'Nothing to do here',
  ]);
  assert.equal((html.match(/class="cn-ins-gwhy"/g) ?? []).length, groups.length, 'every group says why');
  const asks = html.slice(html.indexOf('By kind of ask'), html.indexOf('Where the time and money went'));
  assert.match(asks, /Maybe stop asking/);
  assert.match(asks, /Worth asking/);
  assert.match(asks, /suggests nothing/);
  assert.match(asks, /5 other asks open/);
  assert.match(asks, /No recommendation/);
  assert.match(asks, /620 words to read/);
  const owners = html.slice(html.indexOf('What the feature layer adds'), html.indexOf('What the supervisors cost'));
  assert.match(owners, /4 of 6 goals worked under a feature supervisor/);
  assert.match(owners, /5 of 8/, 'questions answered by the feature');
  assert.match(owners, /2 passed on to you/);
  assert.match(owners, /1 hidden doubt found/);
  assert.match(owners, /Is the feature layer worth it\?/);
  assert.ok(html.indexOf('What the feature layer adds') < html.indexOf('What the supervisors cost'));

  const none = draw((p) => {
    p.owners.now.underFeature = 0;
    p.owners.before.underFeature = 0;
  });
  assert.match(none, /No goal worked under a feature supervisor in either week/);
});
