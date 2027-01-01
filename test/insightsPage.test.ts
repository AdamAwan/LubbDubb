import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { InsightsPage } from '../src/types.js';
import type { InsightsKind, InsightsQuestion } from '../web/src/cockpit/place.js';
import { demoAutonomy } from './support/demoAutonomy.js';
import { demoInsightsPage } from './support/demoInsights.js';

(globalThis as { React?: typeof React }).React = React;

const { InsightsReading } = await import('../web/src/components/InsightsPage.js');
const { RefLinks } = await import('../web/src/components/refs.js');
const { toCsv } = await import('../web/src/components/csv.js');

// → docs/spec/insights.md#the-page

const NOW = Date.parse('2026-12-04T12:00:00.000Z');

interface Where {
  question?: InsightsQuestion;
  kind?: InsightsKind;
  autonomy?: ReturnType<typeof demoAutonomy> | null;
}

const opened: string[] = [];
const nav = {
  openQuestion: (q: InsightsQuestion | null) => opened.push(`q:${q}`),
  openKind: (k: InsightsKind | null) => opened.push(`kind:${k}`),
};
const handlers = { setSwitch: async () => {}, spotChecked: async () => {}, sendBack: async () => {} };

function draw(mutate: (page: InsightsPage) => void = () => {}, where: Where = {}): string {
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
        question: where.question ?? null,
        kind: where.kind ?? null,
        autonomy: where.autonomy === undefined ? demoAutonomy(NOW) : where.autonomy,
        nav,
        handlers,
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

const CAPACITY: Where = { question: 'capacity' };
const DONE: Where = { question: 'done_right' };
const TIME: Where = { question: 'time' };
const RIGHT: Where = { question: 'right_work' };

function groups(html: string): string[] {
  return [...html.matchAll(/<h2 class="cn-ins-gh">([^<]+)<\/h2>/g)].map((m) => m[1]!);
}

test('the landing asks four questions, each tile with its number, its pill and its findings', () => {
  const html = draw();
  assert.match(html, /<h1 class="pg-title">What should you change\?<\/h1>/);
  assert.match(html, /counted 2m ago/);
  assert.deepEqual(groups(html), ['Four questions', 'Kinds of work', 'What to change', 'Nothing to do here']);
  assert.equal((html.match(/class="cn-ins-gwhy"/g) ?? []).length, 4, 'every group says why');
  const tiles = [...html.matchAll(/<span class="cn-ins-lb"><span>([^<]+)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(tiles, ['Right work?', 'Done right?', 'Your time well spent?', 'Capacity going far?']);
  assert.match(html, /62%<\/span><span class="cn-ins-was">of agent time on goals that trace to an opportunity/);
  assert.match(html, /64%<\/span><span class="cn-ins-was">merged without a send-back/);
  assert.match(html, /5 of 8 shipped with proof/);
  assert.match(html, /3h 10m<\/span><span class="cn-ins-was">median wait of an ask on you/);
  assert.match(html, /\$11<\/span><span class="cn-ins-was">cost per shipped goal/);
  assert.equal(
    html.match(/t-amber tag-quiet[^>]*><span[^>]*>Worse</g)?.length,
    3,
    'done right, your time and capacity slipped',
  );
  assert.match(html, /t-green tag-quiet[^>]*><span[^>]*>Fine</, 'right work has no vital that slipped');
  assert.doesNotMatch(html, /cn-ins-vitals/, 'the vitals are on the drill-downs');
});

test('right work never reads 0% when the tree is off or unread: it falls back to the ranking and says why', () => {
  for (const trace of ['off', 'no_reading'] as const) {
    const landing = draw((page) => {
      page.rightWork = { ...page.rightWork, trace, readAt: null, traced: null, untraced: [] };
    });
    assert.match(landing, /52%<\/span><span class="cn-ins-was">of agent time on the top five ranked goals/);
    assert.match(landing, trace === 'off' ? /Outcomes is off/ : /no reading of the Outcomes page yet/);
    const drill = draw((page) => {
      page.rightWork = { ...page.rightWork, trace, readAt: null, traced: null, untraced: [] };
    }, RIGHT);
    assert.match(drill, trace === 'off' ? /cn-ins-vl">Off</ : /cn-ins-vl">No reading</);
    assert.doesNotMatch(drill, /No why/);
  }
  const read = draw(() => {}, RIGHT);
  assert.match(read, /No why/);
  assert.match(read, /Tidy the job runner/);
});

test('the kinds of work table: a row per kind, what it ships and holds, and its sign-offs', () => {
  const html = draw();
  const table = html.slice(html.indexOf('cn-ins-kinds'), html.indexOf('What to change'));
  for (const kind of ['New features ›', 'Bug fixes ›', 'Tech debt ›']) assert.ok(table.includes(kind), kind);
  assert.match(table, /75% \(3 of 4\)/, 'bug fixes held the first time');
  assert.match(table, /6 · 100% as suggested/);
  assert.match(table, /Let go: proof plan/, 'tech debt let its proof plan go');
  assert.match(table, /Earned: proof plan/, 'bug fixes earned their proof plan and still ask');
  const unread = draw(() => {}, { autonomy: null });
  assert.match(unread.slice(unread.indexOf('cn-ins-kinds')), /not read/);
});

test('the landing draws the top three findings, ranked, each tagged with its question', () => {
  const html = draw();
  const findings = html.slice(html.indexOf('cn-ins-findings'), html.indexOf('Nothing to do here'));
  const order = ['The weekly allowance runs out', 'Asks wait on you 1.9 times', 'Holds 31% of agent time'];
  const at = order.map((sentence) => findings.indexOf(sentence));
  assert.ok(
    at.every((n, i) => n > 0 && (i === 0 || n > at[i - 1]!)),
    `ranked by agent time: ${at.join(', ')}`,
  );
  assert.doesNotMatch(findings, /Bug fixes in billing/, 'only three');
  const tags = [...findings.matchAll(/<span class="cn-ins-qtag">([^<]+)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(tags, ['Capacity going far?', 'Your time well spent?', 'Right work?']);
  assert.match(findings, /43h at risk/);
  assert.match(findings, /9h parked<\/div><div class="cn-ins-cost-m">5 asks open/);
  assert.match(findings, /9h agent time<\/div><div class="cn-ins-cost-m">\$58/);
  assert.equal(
    findings.match(/data-variant="filled"/g)?.length,
    1,
    'only the first finding leads with a filled button',
  );
  assert.match(findings, /Answer 5 asks(?:<\/span>)*<\/button>/);
  assert.equal(findings.match(/filed by LubbDubb/g)?.length, 3);
  assert.doesNotMatch(findings, /class="btn btn[^"]*">[^<]*#\d/, 'no reference inside an action button');
  assert.match(
    findings,
    />Put first(?:<\/span>)*<\/button><span class="cn-refs"><button[^>]*>#405</,
    'the reference beside it',
  );
});

test('a drill-down shares the tab bar, draws its own vitals and only its own findings', () => {
  const html = draw(() => {}, DONE);
  const tabs = html.slice(html.indexOf('cn-ins-tabs'), html.indexOf('</nav>'));
  for (const tab of ['← Insights', 'Right work?', 'Done right?', 'Your time well spent?', 'Capacity going far?'])
    assert.ok(tabs.includes(tab), tab);
  assert.match(tabs, /aria-current="page" class="cn-ins-tab is-on">Done right\?/);
  assert.deepEqual(groups(html), ['Done right?']);
  const vitals = html.slice(html.indexOf('cn-ins-vitals'), html.indexOf('cn-ins-findings'));
  assert.ok(vitals.includes('Merged without a send-back') && vitals.includes('Shipped with proof'));
  assert.doesNotMatch(vitals, /Asks wait on you/);
  assert.equal(vitals.match(/>Worse</g)?.length, 1, 'shipped with proof slipped');
  assert.match(html, /Bug fixes in billing/);
  assert.match(html, /3 shipped goals have nothing to show they work/);
  assert.doesNotMatch(html, /The weekly allowance runs out/);
  assert.match(html, /Held the first time, by kind/);
});

test('a vital with nothing to count says so rather than drawing a zero', () => {
  const html = draw((page) => {
    page.vitals.mergedClean = { now: null, before: null, worse: false, clean: 0, merged: 0 };
    page.vitals.agentMsPerShippedGoal = { now: null, before: null, worse: false, costUsd: null, shipped: 0 };
  });
  assert.equal(html.match(/Nothing merged/g)?.length, 2, 'done right and capacity');
  const done = draw((page) => {
    page.vitals.mergedClean = { now: null, before: null, worse: false, clean: 0, merged: 0 };
  }, DONE);
  assert.match(done.slice(done.indexOf('cn-ins-vitals')), /Nothing merged/);
});

test('effort by goal carries rank and flag, the rest as one row, and agent time before cost', () => {
  const html = draw(() => {}, CAPACITY);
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
  }, RIGHT);
  assert.doesNotMatch(html, /By module/);
  assert.match(html, /By goal/);
  assert.match(html, /By kind of work/);
});

test('a week with too little to count breaks the line rather than drawing a zero', () => {
  const merged = card(
    draw(() => {}, DONE),
    'Merged without a send-back',
  );
  assert.equal(merged.match(/<polyline/g)?.length, 2, 'the gap at the fifth week splits the line in two');
  assert.match(
    draw(() => {}, DONE),
    /Counted since/,
  );
});

test('a trend with too few weeks reads too early to say', () => {
  const html = draw((page) => {
    page.trends.askWaitMs.verdict = 'too_early';
  }, TIME);
  assert.match(card(html, 'Asks wait on you'), /Too early to say/);
  assert.match(
    card(
      draw(() => {}, CAPACITY),
      'Agent time per shipped goal',
    ),
    /Better · converging/,
  );
});

test('each question draws its own trend', () => {
  assert.ok(draw(() => {}, RIGHT).includes('<span>Effort by kind of work</span>'));
  assert.ok(draw(() => {}, DONE).includes('<span>Merged without a send-back</span>'));
  assert.ok(draw(() => {}, TIME).includes('<span>Asks wait on you</span>'));
  assert.ok(draw(() => {}, CAPACITY).includes('<span>Agent time per shipped goal</span>'));
});

test('the records are folded shut, under checked and fine', () => {
  const html = draw();
  assert.match(html, /Records/);
  assert.doesNotMatch(html, /cn-ins-rec-head/);
  assert.match(html, /A tool the fleet calls being refused more than half the time\./);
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
  assert.match(html, /No finding ›/);
});

test('a finding acted on says when', () => {
  const html = draw((page) => {
    page.findings[0]!.acted = { action: 'setup:values', at: new Date(NOW - 3 * 3_600_000).toISOString() };
  });
  assert.match(html, /acted 3h ago · filed by LubbDubb/);
});

test('labels to decide sit on your time: approve or fold a provisional one, remove one unused', () => {
  const html = draw(() => {}, TIME);
  const labels = html.indexOf('Labels to decide');
  assert.ok(html.indexOf('By kind of ask') < labels, 'after the asks');
  assert.match(html, /copy-text<\/code> proposed, used 4 times\. Would fold into <code>incomplete/);
  assert.match(html, />Approve(?:<\/span>)*<\/button>/);
  assert.match(html, />Reject, fold into incomplete(?:<\/span>)*<\/button>/);
  assert.match(html, /Fold elsewhere…/);
  assert.match(html, /pricing<\/code> not used for 41 days; proposed for removal/);
  assert.match(html, />Remove, fold into other(?:<\/span>)*<\/button>/);
});

test('with no label to decide and nothing asking, the section is not drawn', () => {
  const html = draw((page) => {
    page.labels = [];
  }, TIME);
  assert.doesNotMatch(html, /Labels to decide/);
});

test('where the time goes: one bar for a goal, who held it, the slowest stages and twelve weeks', () => {
  const html = draw(() => {}, CAPACITY);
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
  }, CAPACITY);
  assert.match(html, /No goal merged this week, so there is no clock to split\./);
  assert.doesNotMatch(html, /cn-ins-tl-part/);
});

test('the advice and the triage aim are drawn, and not at all when there is nothing to draw', () => {
  const time = draw(() => {}, TIME);
  assert.match(time, /Is the advice any good\?/);
  assert.match(time, /Story changes<\/span>/);
  assert.match(time, /week before 60% of 10 accepted/);
  const done = draw(() => {}, DONE);
  assert.match(done, /Did review triage point the right way\?/);
  assert.match(done, /8 of 14/);
  assert.match(done, /3 more on pull requests whose answers named nowhere to look/);

  const empty = (page: InsightsPage): void => {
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
  };
  assert.doesNotMatch(draw(empty, TIME), /Is the advice any good\?/);
  assert.doesNotMatch(draw(empty, DONE), /Did review triage point/);
});

test('your time: the asks by kind, the longest waits, and what the feature layer caught', () => {
  const html = draw(() => {}, TIME);
  const asks = html.slice(html.indexOf('By kind of ask'), html.indexOf('Labels to decide'));
  assert.match(asks, /Maybe stop asking/);
  assert.match(asks, /Worth asking/);
  assert.match(asks, /suggests nothing/);
  assert.match(asks, /5 other asks open/);
  assert.match(asks, /No recommendation/);
  assert.match(asks, /620 words to read/);
  const owners = html.slice(html.indexOf('What the feature layer adds'), html.indexOf('Is the advice any good?'));
  assert.match(owners, /4 of 6 goals worked under a feature supervisor/);
  assert.match(owners, /5 of 8/, 'questions answered by the feature');
  assert.match(owners, /2 passed on to you/);
  assert.match(owners, /1 hidden doubt found/);
  assert.match(owners, /Is the feature layer worth it\?/);

  const none = draw((p) => {
    p.owners.now.underFeature = 0;
    p.owners.before.underFeature = 0;
  }, TIME);
  assert.match(none, /No goal worked under a feature supervisor in either week/);
});

test('every section on a drill-down says how to read it', () => {
  for (const where of [RIGHT, DONE, TIME, CAPACITY]) {
    const html = draw(() => {}, where);
    const sections = (html.match(/cn-ins-sec[ "]/g) ?? []).length;
    const reads = (html.match(/class="cn-ins-read"/g) ?? []).length;
    assert.ok(reads >= sections - 1, `${where.question}: ${reads} how-to-reads for ${sections} sections`);
  }
});

test('a kind page: its week, its switches with their state, and the spot-check since the last one', () => {
  const html = draw(() => {}, { kind: 'tech_debt' });
  assert.deepEqual(groups(html), ['Tech debt']);
  assert.match(html, /← Insights/);
  assert.match(html, /<td>Held first time<\/td><td class="num">100% \(1 of 1\)<\/td><td class="num">100% \(2 of 2\)/);
  assert.match(html, /Let go since \d+ \w+, by you/);
  assert.match(html, />Ask me again(?:<\/span>)*<\/button>/);
  assert.equal(html.match(/>Let it go(?:<\/span>)*<\/button>/g)?.length, 2, 'merge and verdict still ask');
  assert.match(
    html,
    /<button(?=[^>]*title="Merge lets nothing through without a release-gate script)(?=[^>]*disabled="")/,
  );
  assert.match(html, /Not earned: Needs a release-gate script\./);
  const spot = html.slice(html.indexOf('Spot-check now'));
  assert.equal(spot.match(/>Send back(?:<\/span>)*<\/button>/g)?.length, 3, 'a row per pass of this kind');
  assert.match(spot, /#421/);
  assert.match(spot, />Mark checked(?:<\/span>)*<\/button>/);
  assert.doesNotMatch(spot, /class="btn btn[^"]*">[^<]*#\d/, 'no reference inside a button');

  const bug = draw(() => {}, { kind: 'bug' });
  assert.match(bug, /Asks you since \d+ \w+, taken back by LubbDubb: #410 was sent back after it merged\./);
  assert.match(bug, /Earned: 18 of 19 as suggested over six weeks\./);
  assert.match(bug.slice(bug.indexOf('Spot-check now')), /Nothing went through without a click\./);
});

test('a kind page whose sign-offs could not be read says so, and draws no spot-check', () => {
  const html = draw(() => {}, { kind: 'feature', autonomy: null });
  assert.match(html, /The sign-offs could not be read\./);
  assert.doesNotMatch(html, /Spot-check now/);
});
