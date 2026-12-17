import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildApp } from '../src/server/app.js';
import { parseResearchRows } from '../src/outcomes/rows.js';
import { drawOutcomes, tracedTickets } from '../src/outcomes/outline.js';
import type { MirroredTicket } from '../src/store/tickets.js';
import type { ReadRow, ResearchNode } from '../src/types.js';
import type { InsightsPagePayload, OutcomesPage } from '../src/wire.js';
import { FakeWorktreeManager } from '../src/worktree/fakeWorktreeManager.js';
import { loadConfig } from './support/config.js';
import { tmpDir } from './support/gitRepo.js';
import { buildSystem } from './support/system.js';

// → docs/spec/outcomes.md

function node(
  id: string,
  kind: ResearchNode['kind'],
  parents: string[] = [],
  extra: Partial<ResearchNode> = {},
): ResearchNode {
  return {
    id,
    kind,
    label: null,
    title: id,
    parents: parents.map((p) => ({ id: p, fit: null })),
    tickets: [],
    metric: null,
    status: null,
    link: null,
    updated: null,
    files: 1,
    ...extra,
  };
}

function item(number: number, extra: Partial<MirroredTicket> = {}): MirroredTicket {
  return {
    number,
    title: `Item ${String(number)}`,
    labels: [],
    state: 'open',
    workItemState: null,
    url: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    changedAt: '2026-12-01T00:00:00.000Z',
    firstSeenAt: '2026-12-01T00:00:00.000Z',
    tracking: 'live',
    issueType: 'Story',
    parent: null,
    lastReadAt: null,
    ...extra,
  };
}

test('a row without a known kind, an id or a title is dropped and counted; a repeated id is one node with its files added', () => {
  const rows = [
    { kind: 'Opportunity', id: 'o1', title: 'Agents miss decisions', label: 'pain point', files: 1 },
    { kind: 'opportunity', id: 'o1', title: 'Agents miss decisions (conflict copy)' },
    { kind: 'theme', id: 'x', title: 'Not a kind' },
    { kind: 'solution', title: 'No id' },
    { kind: 'solution', id: 's1', title: '  ' },
  ] as ReadRow[];
  const { nodes, dropped } = parseResearchRows(rows);
  assert.equal(dropped, 3);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0]!.kind, 'opportunity');
  assert.equal(nodes[0]!.label, 'pain point');
  assert.equal(nodes[0]!.files, 2, 'the conflict copy is counted once, as a second file');
});

test('list fields arrive as lists or as JSON text; a fit rides on the parent or in a map; a label that is only the kind is dropped', () => {
  const rows = [
    {
      kind: 'solution',
      id: 's1',
      title: 'Call notes reach the plan',
      label: 'Solution',
      parents: '["o1", {"id": "o2", "fit": "partial"}]',
      fit: '{"o1": "strong"}',
      tickets: '[1310, {"number": "#1402", "level": "Story"}, 1310, -4]',
    },
    {
      kind: 'outcome',
      id: 'out',
      title: 'Corrections fall',
      metric: { text: 'corrections given twice, a week', owner: 'Platform team', script: 'repeat-corrections' },
    },
    { kind: 'outcome', id: 'words', title: 'Operators trust what ships', metric: 'trust, as people say it' },
  ] as unknown as ReadRow[];
  const { nodes } = parseResearchRows(rows);
  const [s1, out, words] = nodes;
  assert.equal(s1!.label, null);
  assert.deepEqual(s1!.parents, [
    { id: 'o1', fit: 'strong' },
    { id: 'o2', fit: 'partial' },
  ]);
  assert.deepEqual(s1!.tickets, [
    { number: 1310, level: null },
    { number: 1402, level: 'Story' },
  ]);
  assert.deepEqual(out!.metric, {
    text: 'corrections given twice, a week',
    owner: 'Platform team',
    script: 'repeat-corrections',
  });
  assert.deepEqual(words!.metric, { text: 'trust, as people say it', owner: null, script: null });
});

test('the tree nests to any depth under its outcome, a group is drawn, and an empty layer is drawn as empty', () => {
  const nodes = [
    node('out', 'outcome', [], { metric: { text: 'x', owner: null, script: 'reads-it' } }),
    node('g', 'group', ['out'], { label: 'journey step' }),
    node('o1', 'opportunity', ['g']),
    node('o2', 'opportunity', ['o1']),
    node('s1', 'solution', ['o2'], { tickets: [{ number: 10, level: null }] }),
    node('a1', 'assumption', ['s1']),
  ];
  const drawn = drawOutcomes(nodes, { items: [], containerTypes: [] });
  const rows = drawn.trees[0]!.rows;
  assert.deepEqual(
    rows.map((r) => [r.depth, r.id ?? r.empty]),
    [
      [0, 'out'],
      [1, 'g'],
      [2, 'o1'],
      [3, 'o2'],
      [4, 's1'],
      [5, 'a1'],
      [6, 'No experiment yet. Not tested.'],
    ],
  );
  assert.deepEqual(drawn.loose, []);
  assert.deepEqual(drawn.gaps, []);
});

test('a node with no parent, or a parent the vault does not hold, is loose, never dropped; a second parent is named, not drawn twice', () => {
  const nodes = [
    node('out', 'outcome', [], { metric: { text: 'x', owner: null, script: 'reads-it' } }),
    node('o1', 'opportunity', ['out']),
    node('o2', 'opportunity', ['out']),
    node('s1', 'solution', ['o1', 'o2'], { tickets: [{ number: 1, level: null }] }),
    node('loose-opp', 'opportunity'),
    node('loose-sol', 'solution', ['missing-parent']),
  ];
  nodes[3]!.parents[1]!.fit = 'strong';
  const drawn = drawOutcomes(nodes, { items: [], containerTypes: [] });
  const drawnIds = drawn.trees[0]!.rows.map((r) => r.id).filter((id) => id !== null);
  assert.deepEqual(drawnIds, ['out', 'o1', 's1', 'o2']);
  assert.deepEqual(drawn.trees[0]!.rows.find((r) => r.id === 's1')!.alsoUnder, [
    { id: 'o2', title: 'o2', fit: 'strong' },
  ]);
  assert.deepEqual(
    drawn.loose.map((r) => r.id ?? r.empty),
    ['loose-opp', 'loose-sol', 'No assumptions or experiments written yet. Not tested.'],
  );
});

test('gaps: an outcome nothing reads, a solution that reaches no ticket, and an open Feature no node reaches through itself or its stories', () => {
  const nodes = [
    node('words', 'outcome', [], { metric: { text: 'trust', owner: null, script: null } }),
    node('none', 'outcome'),
    node('s-linked-below', 'solution', ['words']),
    node('e1', 'experiment', ['s-linked-below'], { tickets: [{ number: 21, level: null }] }),
    node('s-bare', 'solution', ['words']),
  ];
  const items = [
    item(20, { issueType: 'Feature' }),
    item(21, { parent: { number: 20, title: 'Item 20' } }),
    item(30, { issueType: 'feature' }),
    item(31, { issueType: 'Feature', state: 'closed' }),
  ];
  const drawn = drawOutcomes(nodes, { items, containerTypes: ['Feature'] });
  assert.deepEqual(
    drawn.gaps.map((g) => [g.kind, g.node ?? g.ticket]),
    [
      ['no-reading', 'words'],
      ['no-reading', 'none'],
      ['no-work', 's-bare'],
      ['no-why', 30],
    ],
  );
  const feature = drawOutcomes([node('s', 'solution', [], { tickets: [{ number: 20, level: 'Feature' }] })], {
    items,
    containerTypes: ['Feature'],
  }).nodes[0]!.tickets[0]!;
  assert.equal(feature.covers, 1, 'a link to a Feature covers the stories under it');
  assert.equal(feature.title, 'Item 20');
});

const SCRIPT = `
import { appendFileSync } from 'node:fs';
appendFileSync(process.env.RUNS_FILE, 'x');
console.log(JSON.stringify({
  callId: process.env.LUBBDUBB_CALL_ID,
  seen: 4,
  summary: '4 notes',
  rows: [
    { kind: 'outcome', id: 'out', title: 'Corrections fall', metric: JSON.stringify({ text: 'a week', script: 'reads-it' }) },
    { kind: 'opportunity', id: 'o1', title: 'Agents miss decisions', parents: 'out' },
    { kind: 'solution', id: 's1', title: 'Call notes', parents: 'o1', tickets: '[7, 8, 9]' },
    { kind: 'experiment', id: 'e1', title: 'Interviews', parents: 's1' },
  ],
}));
`;

const FAILING = `import { appendFileSync } from 'node:fs';\nappendFileSync(process.env.RUNS_FILE, 'x');\nprocess.exit(3);\n`;

function bench(opts: { on: boolean; script?: boolean; failing?: boolean }) {
  const dir = tmpDir('lubbdubb-outcomes-');
  const runs = join(dir, 'runs.txt');
  writeFileSync(runs, '');
  process.env.RUNS_FILE = runs;
  if (opts.script !== false) {
    const folder = join(dir, '.claude/skills/lubbdubb-sources');
    mkdirSync(join(folder, 'scripts'), { recursive: true });
    writeFileSync(join(folder, 'scripts/research-tree.mjs'), opts.failing === true ? FAILING : SCRIPT);
    writeFileSync(
      join(folder, 'sources.json'),
      JSON.stringify({
        scripts: [
          {
            name: 'research-tree',
            description: 'The research vault as rows',
            kind: 'lookup',
            args: [],
            freshMinutes: 60,
          },
        ],
      }),
    );
  }
  const sys = buildSystem(
    loadConfig({
      auth: { enabled: false } as never,
      selfUpdate: { enabled: false } as never,
      heartbeatIntervalMs: 999_999,
      dbPath: ':memory:',
      repoRoot: dir,
      deskRoot: join(dir, 'desk'),
      worktreeRoot: join(dir, 'wt'),
      outcomesPage: opts.on,
    }),
    { worktrees: new FakeWorktreeManager(), projectConfigFile: join(dir, 'absent.json'), errorMirror: () => {} },
  );
  return {
    sys,
    runs: () => readRuns(runs),
    close: () => {
      sys.store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function readRuns(path: string): number {
  return readFileSync(path, 'utf8').length;
}

test('with outcomesPage off the route answers 404 and the snapshot hides the tab', async () => {
  const b = bench({ on: false });
  const { app } = await buildApp(b.sys);
  try {
    assert.equal((await app.inject({ method: 'GET', url: '/api/outcomes' })).statusCode, 404);
    assert.equal((await app.inject({ method: 'POST', url: '/api/outcomes/read' })).statusCode, 404);
    assert.equal(b.runs(), 0, 'the script never runs while the tab is off');
    const state = (await app.inject({ method: 'GET', url: '/api/state' })).json<{ config: { outcomes: boolean } }>();
    assert.equal(state.config.outcomes, false);
  } finally {
    await app.close();
    b.close();
  }
});

test('with no research-tree script the page says so rather than drawing an empty tree', async () => {
  const b = bench({ on: true, script: false });
  const { app } = await buildApp(b.sys);
  try {
    const page = (await app.inject({ method: 'GET', url: '/api/outcomes' })).json<OutcomesPage>();
    assert.equal(page.status, 'missing');
    assert.match(page.detail ?? '', /research-tree/);
  } finally {
    await app.close();
    b.close();
  }
});

test('the script is read once per its freshMinutes and drawn; Read now runs it again', async () => {
  const b = bench({ on: true });
  b.sys.store.tickets.recordSweep('2026-12-01T00:00:00.000Z', [item(7, { title: 'Pull call notes in' })]);
  const { app } = await buildApp(b.sys);
  try {
    const page = (await app.inject({ method: 'GET', url: '/api/outcomes' })).json<OutcomesPage>();
    assert.equal(page.status, 'answered');
    assert.equal(page.seen, 4);
    assert.deepEqual(
      page.trees[0]!.rows.map((r) => r.id ?? r.empty),
      ['out', 'o1', 's1', 'e1'],
    );
    assert.equal(page.nodes.find((n) => n.id === 's1')!.tickets[0]!.title, 'Pull call notes in');
    assert.deepEqual(page.gaps, []);
    await app.inject({ method: 'GET', url: '/api/outcomes' });
    assert.equal(b.runs(), 1, 'a second view inside freshMinutes is drawn from the kept reading');
    await app.inject({ method: 'POST', url: '/api/outcomes/read' });
    assert.equal(b.runs(), 2);
  } finally {
    await app.close();
    b.close();
  }
});

test('each ticket shows the module the harness recorded, a story by its Feature’s; never placed is not known; off, none is drawn', async () => {
  const b = bench({ on: true });
  const { store } = b.sys;
  const fact = (number: number, issueType: string, parent: { number: number; title: string } | null = null) => ({
    number,
    labels: [],
    workItemState: null,
    issueType,
    parent,
  });
  store.tickets.recordSweep(
    '2026-12-01T00:00:00.000Z',
    [item(20), item(7), item(9)],
    [fact(20, 'Feature'), fact(7, 'Story', { number: 20, title: 'Item 20' }), fact(9, 'Feature')],
  );
  const { module } = store.modules.upsert('billing', 'docs/billing.md');
  store.modules.setModuleOf(20, module.id);
  store.modules.setModuleOf(9, null);
  const { app } = await buildApp(b.sys);
  try {
    const off = (await app.inject({ method: 'GET', url: '/api/outcomes' })).json<OutcomesPage>();
    assert.equal(off.trees[0]!.modules, null, 'with supervisor.moduleExtension off nothing module-related is drawn');
    assert.ok(off.nodes.every((n) => n.tickets.every((t) => t.module === null)));
    b.sys.config.supervisor = { ...b.sys.config.supervisor, moduleExtension: true };
    const on = (await app.inject({ method: 'POST', url: '/api/outcomes/read' })).json<OutcomesPage>();
    assert.deepEqual(
      on.nodes.find((n) => n.id === 's1')!.tickets.map((t) => [t.number, t.module]),
      [
        [7, { known: true, name: 'billing' }],
        [8, { known: false }],
        [9, { known: true, name: null }],
      ],
    );
    assert.deepEqual(on.trees[0]!.modules, { names: ['billing'], inNoModule: 1, notKnown: 1 });
  } finally {
    await app.close();
    b.close();
  }
});

test('a reading that did not answer is kept for freshMinutes too, so a failing script is not rerun on every view', async () => {
  const b = bench({ on: true, failing: true });
  const { app } = await buildApp(b.sys);
  try {
    const page = (await app.inject({ method: 'GET', url: '/api/outcomes' })).json<OutcomesPage>();
    assert.equal(page.status, 'unknown');
    await app.inject({ method: 'GET', url: '/api/outcomes' });
    assert.equal(b.runs(), 1);
  } finally {
    await app.close();
    b.close();
  }
});

test('a conflict copy keeps its links and parents; a link that is not a page or a note is dropped', () => {
  const rows = [
    { kind: 'opportunity', id: 'o1', title: 'A', parents: 'out', link: 'javascript:alert(1)' },
    { kind: 'opportunity', id: 'o1', title: 'A (copy)', parents: '["out2"]', tickets: '[42]' },
    { kind: 'opportunity', id: 'o2', title: 'B', link: 'obsidian://open?file=B' },
  ] as ReadRow[];
  const [o1, o2] = parseResearchRows(rows).nodes;
  assert.deepEqual(
    o1!.parents.map((p) => p.id),
    ['out', 'out2'],
  );
  assert.deepEqual(
    o1!.tickets.map((t) => t.number),
    [42],
  );
  assert.equal(o1!.link, null);
  assert.equal(o2!.link, 'obsidian://open?file=B');
});

test('work under a second parent counts for that parent; an Epic is reached through a story under its Feature', () => {
  const nodes = [
    node('s1', 'solution'),
    node('s2', 'solution'),
    node('a1', 'assumption', ['s1']),
    node('e1', 'experiment', ['a1', 's2'], { tickets: [{ number: 30, level: null }] }),
  ];
  const items = [
    item(10, { issueType: 'Epic' }),
    item(20, { issueType: 'Feature', parent: { number: 10, title: 'Item 10' } }),
    item(30, { parent: { number: 20, title: 'Item 20' } }),
  ];
  const drawn = drawOutcomes(nodes, { items, containerTypes: ['Epic', 'Feature'] });
  assert.deepEqual(drawn.gaps, []);
  assert.ok(!drawn.loose.some((r) => r.empty !== null && r.depth === 1), 's2 is tested through e1');
});

/* → docs/spec/outcomes.md#in-insights */
test('Insights reads the kept reading and never runs the script; off, it never asks', async () => {
  const off = bench({ on: false });
  const offApp = (await buildApp(off.sys)).app;
  try {
    const { page } = (await offApp.inject({ method: 'GET', url: '/api/insights' })).json<InsightsPagePayload>();
    assert.equal(page.rightWork.trace, 'off');
    assert.equal(off.runs(), 0);
  } finally {
    await offApp.close();
    off.close();
  }

  const b = bench({ on: true });
  const { app } = await buildApp(b.sys);
  try {
    const unread = (await app.inject({ method: 'GET', url: '/api/insights' })).json<InsightsPagePayload>().page;
    assert.equal(unread.rightWork.trace, 'no_reading');
    assert.equal(unread.rightWork.traced, null, 'unread is no reading, never 0%');
    assert.equal(b.runs(), 0, 'Insights never runs the script');
    await app.inject({ method: 'GET', url: '/api/outcomes' });
    const read = (await app.inject({ method: 'GET', url: '/api/insights' })).json<InsightsPagePayload>().page;
    assert.equal(read.rightWork.trace, 'read');
    assert.ok(read.rightWork.readAt !== null);
    assert.equal(b.runs(), 1, 'the one run is the Outcomes page’s');
  } finally {
    await app.close();
    b.close();
  }
});

test('an opportunity reaches the tickets at and under it, and the tracker items under those; an outcome alone reaches none', () => {
  const nodes = [
    node('out', 'outcome', [], { tickets: [{ number: 1, level: null }] }),
    node('o1', 'opportunity', ['out'], { tickets: [{ number: 2, level: null }] }),
    node('s1', 'solution', ['o1'], { tickets: [{ number: 3, level: null }] }),
    node('e1', 'experiment', ['s1', 'loose'], { tickets: [{ number: 4, level: null }] }),
    node('s2', 'solution', [], { tickets: [{ number: 5, level: null }] }),
  ];
  const items = [item(3, { issueType: 'Feature' }), item(30, { parent: { number: 3, title: 'Item 3' } }), item(31)];
  assert.deepEqual(
    [...tracedTickets(nodes, items)].sort((a, b) => a - b),
    [2, 3, 4, 30],
  );
});
