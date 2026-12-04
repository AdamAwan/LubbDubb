import type { AppState } from '../../../web/src/types.js';
import type {
  Agent,
  AgentFile,
  AgentFilesPayload,
  AgentTranscript,
  GoalAgentsPayload,
  TaskSummary,
} from '../../../src/wire.js';
import { at, HOUR, MINUTE } from './workShared.js';

interface PastRun {
  suffix: string;
  title: string;
  status: 'done' | 'failed' | 'killed';
  hoursAgo: number;
  minutes: number;
  costUsd: number;
  branch: string | null;
  note: string;
}

const PAST: Record<number, PastRun[]> = {
  390: [
    {
      suffix: ':plan',
      title: 'Plan #390: move checkout to the new payment provider',
      status: 'done',
      hoursAgo: 5.2,
      minutes: 18,
      costUsd: 1.84,
      branch: null,
      note: 'Six parts, payment before refunds, cutover behind a flag',
    },
    {
      suffix: ':part:client',
      title: 'Add the new payment provider’s client (#390 · client)',
      status: 'done',
      hoursAgo: 4.6,
      minutes: 41,
      costUsd: 3.12,
      branch: 'issue/390/client',
      note: 'Client covers every gateway call; nothing calls it yet',
    },
    {
      suffix: ':part:payment',
      title: 'Take card payment through the new provider (#390 · payment)',
      status: 'done',
      hoursAgo: 2.9,
      minutes: 52,
      costUsd: 4.37,
      branch: 'issue/390/payment',
      note: 'PR #413 opened; 3DS challenge handled in the redirect',
    },
    {
      suffix: ':part:receipts',
      title: 'Email a receipt for every refund (#390 · receipts)',
      status: 'done',
      hoursAgo: 1.4,
      minutes: 27,
      costUsd: 2.06,
      branch: 'issue/390/receipts',
      note: 'PR #431 stacked on refunds',
    },
  ],
  364: [
    {
      suffix: ':retro',
      title: 'Retrospective for #364',
      status: 'done',
      hoursAgo: 1.1,
      minutes: 9,
      costUsd: 0.38,
      branch: null,
      note: 'Two agents lost to a red base that was never ours',
    },
    {
      suffix: ':assess',
      title: 'Assess whether #364 delivered',
      status: 'done',
      hoursAgo: 1.6,
      minutes: 6,
      costUsd: 0.22,
      branch: null,
      note: 'Delivered — #410 ranks every shelf on the weekly rollup',
    },
  ],
  395: [
    {
      suffix: ':plan',
      title: 'Plan #395: every refund writes a ledger entry',
      status: 'done',
      hoursAgo: 72,
      minutes: 14,
      costUsd: 1.21,
      branch: null,
      note: 'Four parts: writer, refund path, nightly job, end to end',
    },
    {
      suffix: ':part:writer',
      title: 'Add the refund ledger entry writer (#395 · writer)',
      status: 'done',
      hoursAgo: 60,
      minutes: 33,
      costUsd: 1.96,
      branch: 'issue/395/writer',
      note: 'PR #419 merged',
    },
    {
      suffix: ':part:refund-path',
      title: 'Write the ledger entry from the refund path (#395 · refund-path)',
      status: 'done',
      hoursAgo: 40,
      minutes: 47,
      costUsd: 2.64,
      branch: 'issue/395/refund-path',
      note: 'Same transaction as the refund row',
    },
    {
      suffix: ':part:e2e-refund',
      title: 'Assert the ledger entry beside the order (#395 · e2e-refund)',
      status: 'done',
      hoursAgo: 20,
      minutes: 22,
      costUsd: 1.18,
      branch: 'issue/395/e2e-refund',
      note: 'Partial refunds covered',
    },
  ],
  396: [
    {
      suffix: ':plan',
      title: 'Plan #396: rebuild the admin console header',
      status: 'done',
      hoursAgo: 0.7,
      minutes: 8,
      costUsd: 0.41,
      branch: null,
      note: 'One part — the header is one component',
    },
    {
      suffix: ':part:header',
      title: 'Fold the admin console header into one bar (#396 · header)',
      status: 'done',
      hoursAgo: 0.5,
      minutes: 24,
      costUsd: 0.71,
      branch: 'issue/396',
      note: 'PR #426 opened; no description written for it yet',
    },
  ],
  382: [
    {
      suffix: '',
      title: 'Let a customer cancel an order before it is dispatched (#382)',
      status: 'done',
      hoursAgo: 26,
      minutes: 58,
      costUsd: 3.51,
      branch: 'issue/382/cancel',
      note: 'Cancel button shipped on #405',
    },
    {
      suffix: ':assess',
      title: 'Assess whether #382 delivered',
      status: 'done',
      hoursAgo: 8,
      minutes: 7,
      costUsd: 0.27,
      branch: null,
      note: 'Fell short: nothing knows when an order stops being cancellable',
    },
  ],
  345: [
    {
      suffix: '',
      title: 'The stock sync drops its claim when the shop restarts mid-run (#345)',
      status: 'failed',
      hoursAgo: 11,
      minutes: 34,
      costUsd: 1.62,
      branch: 'issue/345',
      note: 'Could not reproduce the restart against the test container',
    },
    {
      suffix: '',
      title: 'The stock sync drops its claim when the shop restarts mid-run (#345)',
      status: 'killed',
      hoursAgo: 6,
      minutes: 21,
      costUsd: 1.46,
      branch: 'issue/345',
      note: 'Stopped by the operator — wandering into the scheduler',
    },
  ],
  359: [
    {
      suffix: '',
      title: 'Send order confirmations through the new email provider (#359)',
      status: 'done',
      hoursAgo: 4,
      minutes: 31,
      costUsd: 2.92,
      branch: 'issue/359',
      note: 'Asked which sending domain to verify',
    },
  ],
  368: [
    {
      suffix: ':plan',
      title: 'Plan #368: import the distributor’s nightly stock feed',
      status: 'done',
      hoursAgo: 3,
      minutes: 6,
      costUsd: 0.27,
      branch: null,
      note: 'Parse, then update',
    },
  ],
};

function pastId(issue: number, index: number): string {
  return `agent-h${issue}-${index + 1}`;
}

function pastFor(now: number, issue: number): { tasks: TaskSummary[]; agents: Agent[] } {
  const runs = PAST[issue] ?? [];
  const tasks: TaskSummary[] = [];
  const agents: Agent[] = [];
  runs.forEach((run, index) => {
    const id = pastId(issue, index);
    const started = at(now, run.hoursAgo * HOUR);
    const ended = at(now, run.hoursAgo * HOUR - run.minutes * MINUTE);
    tasks.push({
      id: `task-${id}`,
      kind: run.branch === null ? 'desk' : 'code',
      title: run.title,
      branch: run.branch,
      originRef: `issue:${issue}${run.suffix}`,
      originTitle: run.title,
      originSummary: null,
      dispatchReason:
        run.suffix === ''
          ? `#${issue} is watched and nothing is working on it.`
          : `#${issue} needed its ${run.suffix.split(':')[1] ?? 'work'} step.`,
      status: run.status === 'done' ? 'done' : run.status === 'killed' ? 'interrupted' : 'failed',
      agentId: id,
      createdAt: started,
      updatedAt: ended,
    });
    agents.push({
      id,
      taskId: `task-${id}`,
      status: run.status,
      cwd: `/work/inkwell-${issue}`,
      pid: null,
      waitingReason: null,
      sessionId: `sess-${id}`,
      startedAt: started,
      endedAt: ended,
      costUsd: run.costUsd,
      inputTokens: Math.round(run.costUsd * 180_000),
      outputTokens: Math.round(run.costUsd * 6_200),
      cacheReadTokens: Math.round(run.costUsd * 140_000),
      cacheCreationTokens: Math.round(run.costUsd * 11_000),
      numTurns: Math.max(2, Math.round(run.minutes / 4)),
      steps: Math.round(run.minutes * 1.6),
      note: run.note,
      notedAt: ended,
      resumedAt: null,
      resumeAttempts: 0,
    });
  });
  return { tasks, agents };
}

export function goalAgentsReading(now: number, state: AppState, issue: number, url: URL): GoalAgentsPayload {
  const ref = `issue:${issue}`;
  const prRefs = new Set(
    (url.searchParams.get('prs') ?? '')
      .split(',')
      .filter((s) => /^\d+$/.test(s))
      .map((s) => `pr:${s}`),
  );
  const mine = (origin: string | null): boolean =>
    origin !== null && (origin === ref || origin.startsWith(`${ref}:`) || prRefs.has(origin));
  const past = pastFor(now, issue);
  const live = state.tasks.filter((t) => mine(t.originRef));
  const tasks = [...live, ...past.tasks].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const ids = new Set(tasks.map((t) => t.id));
  return { ref, agents: [...state.agents.filter((a) => ids.has(a.taskId)), ...past.agents], tasks };
}

const ESC = '\x1b';
const DIM = `${ESC}[2m`;
const CYAN = `${ESC}[36m`;
const GRAY = `${ESC}[90m`;
const GREEN = `${ESC}[32m`;
const RESET = `${ESC}[0m`;

type Step =
  | { say: string }
  | { tool: string; input: string; result: string[] }
  | { asked: string }
  | { sent: string }
  | { done: true };

function clock(iso: string): string {
  return `[${iso.slice(11, 19)}]`;
}

function render(now: number, startAgo: number, steps: readonly Step[]): string {
  let out = '';
  steps.forEach((step, i) => {
    const when = `${DIM}${clock(at(now, startAgo - i * 40_000))}${RESET} `;
    if ('say' in step) out += `${out === '' ? '' : '\n'}${step.say}\n`;
    else if ('tool' in step) {
      out += `\n${when}${CYAN}⚙ ${step.tool}${RESET} ${DIM}${step.input}${RESET}\n`;
      const count = step.result.length > 1 ? `${DIM} · ${step.result.length} lines${RESET}` : '';
      out += `${GRAY}  ↳ result${RESET}${count}\n${step.result.map((l) => `  ${l}`).join('\n')}\n`;
    } else if ('asked' in step) out += `\n${when}${CYAN}⏸ asked for a person${RESET} ${DIM}${step.asked}${RESET}\n`;
    else if ('sent' in step) out += `\n${when}${GREEN}▸ sent${RESET}\n  ${step.sent}\n`;
    else out += `\n${when}${GREEN}✓ announced done${RESET}\n`;
  });
  return out;
}

const SCRIPTS: Record<string, Step[]> = {
  'agent-a1': [
    { say: 'CI on #412 fails in `search.rank.test.ts`. Reading the failure before touching anything.' },
    {
      tool: 'Bash',
      input: 'npm test -- search.rank',
      result: [
        'FAIL test/search.rank.test.ts',
        '  ✕ an exact author match outranks a title match (12 ms)',
        '    Expected: "Piranesi"',
        '    Received: "The Author’s Apprentice"',
        'Tests: 1 failed, 41 passed',
      ],
    },
    {
      tool: 'Read',
      input: 'src/search/rank.ts',
      result: [
        'export function rank(hits: Hit[], query: string): Hit[] {',
        '  return hits',
        '    .map((h) => ({ ...h, score: h.titleScore + h.authorScore }))',
        '    .sort((a, b) => b.score - a.score);',
        '}',
      ],
    },
    {
      say: 'The scores are summed, so a long title that mentions the author’s name beats an exact author hit. Weighting inside the sort would reorder ties unpredictably; I will lift exact author matches at the boundary instead.',
    },
    { tool: 'Edit', input: 'src/search/rank.ts', result: ['Applied 1 edit'] },
    {
      tool: 'Bash',
      input: 'npm test -- search',
      result: ['PASS test/search.rank.test.ts', 'PASS test/search.index.test.ts', 'Tests: 58 passed'],
    },
    { say: 'Green locally. Running the full suite before pushing.' },
  ],
  'agent-a2': [
    { say: 'Rebasing #409 (discount codes) onto main.' },
    {
      tool: 'Bash',
      input: 'git rebase origin/main',
      result: [
        'CONFLICT (content): Merge conflict in src/checkout/price.ts',
        'CONFLICT (content): Merge conflict in src/checkout/basket.ts',
        'CONFLICT (content): Merge conflict in test/checkout/price.test.ts',
      ],
    },
    {
      say: 'Three conflicts. main moved VAT rounding into `price.ts`; this branch applies the discount there too. Taking them in dependency order: price, basket, then the test.',
    },
    {
      tool: 'Read',
      input: 'src/checkout/price.ts',
      result: [
        '<<<<<<< HEAD',
        '  const net = roundVat(subtotal);',
        '=======',
        '  const net = subtotal - discount(code, subtotal);',
        '>>>>>>> Price the order with the discount code applied',
      ],
    },
    { say: 'The discount must apply before VAT is rounded, or a 10% code on £9.99 is off by a penny.' },
    { tool: 'Edit', input: 'src/checkout/price.ts', result: ['Applied 1 edit'] },
  ],
  'agent-a4': [
    { say: 'Parsing the distributor’s nightly CSV for #368.' },
    {
      tool: 'Bash',
      input: 'head -5 fixtures/distributor/stock-2026-12-03.csv',
      result: [
        'isbn,title,qty,warehouse',
        '9780571365210,Piranesi,14,BRS',
        '9780241988664,Klara and the Sun,0,BRS',
        ',Untitled proof — do not list,3,LDN',
        '9781526622426,The Bee Sting,7,LDN',
      ],
    },
    { tool: 'Bash', input: 'awk -F, \'$1==""\' fixtures/distributor/*.csv | wc -l', result: ['212'] },
    {
      say: '212 rows across the sample have no ISBN — proofs and bundles. Skipping them silently would make a partial import look whole.',
    },
    { asked: 'Some feed rows have no ISBN (212 in the sample). Skip and report them, or fail the import?' },
  ],
  'agent-a5': [
    { say: 'Anonymising customer emails in the analytics export (#399).' },
    {
      tool: 'Grep',
      input: 'warehouse',
      result: [
        'migrations/0042_export.sql:  warehouse varchar(64) NOT NULL',
        'src/analytics/export.ts:  row.warehouse = hashEmail(row.email)',
      ],
    },
    {
      say: 'The export reuses the `warehouse` column for the hashed email, and the migration declares it varchar(64). A SHA-256 hex digest fits exactly — but nobody has checked what is actually deployed.',
    },
    { asked: 'Is the deployed analytics `warehouse` column really varchar(64)?' },
  ],
  'agent-a0': [
    { say: 'Ordering the homepage shelves by last week’s sales (#364).' },
    {
      tool: 'Read',
      input: 'src/home/shelves.ts',
      result: [
        'export async function shelf(name: string) {',
        '  return db.books.where({ shelf: name }).orderBy("title");',
        '}',
      ],
    },
    { tool: 'Edit', input: 'src/home/shelves.ts', result: ['Applied 2 edits'] },
    { tool: 'Bash', input: 'npm test', result: ['Tests: 312 passed', 'Time: 41.2 s'] },
    {
      tool: 'mcp__lubbdubb__open_pr',
      input: 'Rank each homepage shelf on the weekly sales rollup',
      result: ['Opened #410'],
    },
    { done: true },
  ],
  'agent-a6': [
    { say: 'Moving refunds onto the new provider (#390 · refunds), stacked on the payment part.' },
    {
      tool: 'Read',
      input: 'packages/payments/src/refund.ts',
      result: [
        'export async function refund(order: Order, amount: Pence) {',
        '  return legacyGateway.refund(order.chargeId, amount);',
        '}',
      ],
    },
    { tool: 'Edit', input: 'packages/payments/src/refund.ts', result: ['Applied 1 edit'] },
    {
      tool: 'Bash',
      input: 'npm test -- refund',
      result: ['PASS test/refund.test.ts', 'PASS test/ledger.refund.test.ts', 'Tests: 23 passed'],
    },
    { say: 'Refunds go through the new client and still write their ledger entry. Pushing for CI.' },
  ],
};

function genericScript(title: string): Step[] {
  return [
    { say: `Picking up: ${title}.` },
    {
      tool: 'Bash',
      input: 'git log --oneline -5',
      result: [
        '8b052b9 Merge #410',
        'c41e2d7 Rank each homepage shelf on the weekly sales rollup',
        '19fa3c0 Retire ISBN-10 parsing in the catalogue importer',
      ],
    },
    {
      tool: 'Grep',
      input: 'TODO',
      result: ['src/checkout/basket.ts:88:  // TODO: drop once the provider cutover lands'],
    },
    {
      say: 'Read what the goal asks and what is already on main. The change is narrow; making it and running the suite.',
    },
    { tool: 'Bash', input: 'npm test', result: ['Tests: 318 passed', 'Time: 43.0 s'] },
    { done: true },
  ];
}

function knownTitle(state: AppState, agentId: string): string {
  const agent = state.agents.find((a) => a.id === agentId);
  const task = agent === undefined ? undefined : state.tasks.find((t) => t.id === agent.taskId);
  if (task !== undefined) return task.title;
  const past = /^agent-h(\d+)-(\d+)$/.exec(agentId);
  if (past) return PAST[Number(past[1])]?.[Number(past[2]) - 1]?.title ?? agentId;
  return 'the work it was handed';
}

export function transcriptReading(now: number, state: AppState, agentId: string, url: URL): AgentTranscript {
  const steps = SCRIPTS[agentId] ?? genericScript(knownTitle(state, agentId));
  const full = render(now, 25 * MINUTE, steps);
  const from = Math.min(Math.max(0, Number(url.searchParams.get('from') ?? 0) || 0), full.length);
  return { agentId, from, total: full.length, transcript: full.slice(from) };
}

const FILES: Record<string, { path: string; tool: string | null; promoted: boolean; minutesAgo: number }[]> = {
  'agent-a1': [
    { path: 'src/search/rank.ts', tool: 'Edit', promoted: false, minutesAgo: 4 },
    { path: 'test/search.rank.test.ts', tool: 'Edit', promoted: false, minutesAgo: 3 },
  ],
  'agent-a2': [
    { path: 'src/checkout/price.ts', tool: 'Edit', promoted: false, minutesAgo: 6 },
    { path: 'src/checkout/basket.ts', tool: 'Edit', promoted: false, minutesAgo: 5 },
  ],
  'agent-a4': [
    { path: 'src/stock/parseFeed.ts', tool: 'Write', promoted: false, minutesAgo: 14 },
    { path: 'notes/rows-without-isbn.md', tool: 'Write', promoted: true, minutesAgo: 9 },
  ],
  'agent-a5': [{ path: 'notes/export-column-widths.md', tool: 'Write', promoted: true, minutesAgo: 22 }],
  'agent-a0': [
    { path: 'src/home/shelves.ts', tool: 'Edit', promoted: false, minutesAgo: 70 },
    { path: 'src/home/salesRollup.ts', tool: 'Write', promoted: false, minutesAgo: 66 },
    { path: 'test/home/shelves.test.ts', tool: 'Write', promoted: false, minutesAgo: 62 },
  ],
  'agent-a6': [
    { path: 'packages/payments/src/refund.ts', tool: 'Edit', promoted: false, minutesAgo: 3 },
    { path: 'test/refund.test.ts', tool: 'Edit', promoted: false, minutesAgo: 2 },
  ],
};

export function filesReading(now: number, agentId: string): AgentFilesPayload {
  const files: AgentFile[] = (FILES[agentId] ?? []).map((f, i) => ({
    id: `${agentId}-file-${i + 1}`,
    agentId,
    path: f.path,
    tool: f.tool,
    promoted: f.promoted,
    createdAt: at(now, f.minutesAgo * MINUTE),
  }));
  return { agentId, files };
}
