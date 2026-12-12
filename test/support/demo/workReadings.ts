import type { AppState } from '../../../web/src/types.js';
import type {
  PlanHistory,
  PlanPartView,
  PrDescriptionDraft,
  PrDescriptionVersion,
  PrPerson,
  RetrospectivePayload,
  ScratchEntry,
  ScratchpadPayload,
  TenantCommandOutput,
} from '../../../src/wire.js';
import { latestPlanDiff } from '../../../src/plans/planDiff.js';
import { at, HOUR, MINUTE } from './workShared.js';

type PlanRevision = PlanHistory['revisions'][number];

function goalOfPlan(state: AppState, planId: string): number | null {
  const ref = state.plans.find((p) => p.id === planId)?.originRef ?? '';
  const m = /^issue:(\d+)$/.exec(ref);
  return m ? Number(m[1]) : null;
}

function undescribed(state: AppState, prNumber: number): boolean {
  return state.undescribedParts.some((u) => u.prNumber === prNumber);
}

function describedText(part: PlanPartView): string {
  return [
    `## What this does\n\n${part.title}. ${part.rationale ?? ''}`.trim(),
    `## How to tell it works\n\n${part.acceptance ?? 'The suite covers it.'}`,
    `## What it leaves alone\n\nEverything outside \`${part.scope}\`.`,
  ].join('\n\n');
}

function versionsOf(now: number, part: PlanPartView, goal: number): PrDescriptionVersion[] {
  const originRef = `issue:${goal}:part:${part.slug}`;
  const base = 3 * HOUR - part.seq * 20 * MINUTE;
  const first: PrDescriptionVersion = {
    id: `desc-${part.id}-1`,
    originRef,
    version: 1,
    supersedes: null,
    text: describedText(part),
    author: 'Sam',
    authoredAt: at(now, base),
    via: 'cockpit',
    checkedAt: at(now, base - 6 * MINUTE),
    findings: [],
    dismissedAt: null,
  };
  if (part.slug === 'payment')
    return [
      {
        ...first,
        findings: [
          {
            kind: 'contradicted',
            note: 'Says refunds are untouched, but the diff renames `legacyGateway.refund`.',
            question: 'undone',
          },
          {
            kind: 'gap',
            note: 'The 3DS redirect is new and the description does not mention it.',
            question: 'missing',
          },
        ],
      },
      {
        ...first,
        id: `desc-${part.id}-2`,
        version: 2,
        supersedes: first.id,
        text: `${describedText(part)}\n\nRenames the old gateway's refund call so the next part can replace it; behaviour is unchanged. Card payments needing 3-D Secure now redirect to the provider's challenge page.`,
        authoredAt: at(now, base - 30 * MINUTE),
        checkedAt: at(now, base - 36 * MINUTE),
        findings: [
          { kind: 'gap', note: 'Does not say what happens to a payment started before the deploy.', question: 'reach' },
        ],
      },
    ];
  return [first];
}

function partOfPr(state: AppState, prNumber: number): { part: PlanPartView; goal: number } | null {
  const part = state.planParts.find((p) => p.prNumber === prNumber);
  if (part === undefined) return null;
  const goal = goalOfPlan(state, part.planId);
  return goal === null ? null : { part, goal };
}

export function goalDescriptionsReading(
  now: number,
  state: AppState,
  goal: number,
): { parts: Record<string, PrDescriptionVersion> } {
  const parts: Record<string, PrDescriptionVersion> = {};
  for (const part of state.planParts) {
    if (part.prNumber === null || goalOfPlan(state, part.planId) !== goal || undescribed(state, part.prNumber))
      continue;
    const newest = versionsOf(now, part, goal).at(-1);
    if (newest !== undefined) parts[part.slug] = newest;
  }
  return { parts };
}

export function prDescriptionReading(
  now: number,
  state: AppState,
  prNumber: number,
): {
  originRef: string | null;
  current: PrDescriptionVersion | null;
  versions: PrDescriptionVersion[];
  draft: PrDescriptionDraft | null;
} {
  const found = partOfPr(state, prNumber);
  if (found === null) return { originRef: null, current: null, versions: [], draft: null };
  const originRef = `issue:${found.goal}:part:${found.part.slug}`;
  const draft: PrDescriptionDraft = {
    originRef,
    prNumber,
    text: `Agent's draft: ${found.part.title}.\n\n${found.part.acceptance ?? ''}`.trim(),
    writtenAt: at(now, 25 * MINUTE),
    handedBy: null,
    handedAt: null,
    pushedAt: null,
  };
  if (undescribed(state, prNumber)) return { originRef, current: null, versions: [], draft };
  const versions = versionsOf(now, found.part, found.goal);
  return { originRef, current: versions.at(-1) ?? null, versions, draft: null };
}

const RETRO_364 = `# Retrospective — #364 Order the homepage shelves by last week’s sales

## What happened
The ranking itself took one agent forty minutes and landed as #410. Before that, two agents were dispatched onto a base whose CI was red for a reason that had nothing to do with shelves — a flaky courier-rate test on main.

## What it cost
$6.14 in all; $2.40 of it was the two agents that spent their runs re-running the courier test.

## What to change
- Check main's own CI before dispatching onto it, and say so on the goal when it is red.
- The weekly rollup query belongs in the analytics package, not the home page; a follow-up is filed.`;

export function retrospectiveReading(now: number, state: AppState, ref: string): RetrospectivePayload {
  const n = /^issue:(\d+)$/.exec(ref)?.[1];
  const issue = state.world.issues.find((i) => `${i.number}` === n);
  if (issue?.retrospective == null) return { retrospective: null };
  return {
    retrospective: {
      originRef: ref,
      summary: issue.retrospective.summary,
      document: issue.retrospective.hasDocument ? RETRO_364 : '',
      agentId: 'agent-h364-1',
      taskId: 'task-agent-h364-1',
      createdAt: at(now, 70 * MINUTE),
      updatedAt: issue.retrospective.updatedAt,
    },
  };
}

const PADS: Record<string, Omit<ScratchEntry, 'id' | 'padRef' | 'createdAt'>[]> = {
  'issue:364': [
    {
      authorOriginRef: 'issue:364',
      agentId: 'agent-a0',
      taskId: 'task-a0',
      topic: 'base',
      note: 'main is red on courier-rate.test.ts — not ours. Rebasing will not help.',
      decision: null,
    },
    {
      authorOriginRef: 'issue:364',
      agentId: 'agent-a0',
      taskId: 'task-a0',
      topic: 'rollup',
      note: 'The weekly sales rollup already exists as a materialised view, refreshed Mondays at 02:00.',
      decision: null,
    },
    {
      authorOriginRef: 'issue:364',
      agentId: 'agent-a0',
      taskId: 'task-a0',
      topic: 'ranking',
      note: 'Rank on the rollup rather than live order rows.',
      decision: {
        chose: 'Read the weekly rollup view',
        because: 'It is already indexed by book and the shelves only change weekly.',
        rejected: [
          { alternative: 'Aggregate order_lines on each request', because: 'A full scan on every homepage view.' },
        ],
        paths: ['src/home/shelves.ts', 'src/home/salesRollup.ts'],
      },
    },
    {
      authorOriginRef: 'issue:364:assess',
      agentId: 'agent-h364-2',
      taskId: 'task-agent-h364-2',
      topic: 'delivered',
      note: 'Checked against staging: every shelf reorders after the Monday refresh.',
      decision: null,
    },
  ],
  'issue:390': [
    {
      authorOriginRef: 'issue:390:plan',
      agentId: 'agent-h390-1',
      taskId: 'task-agent-h390-1',
      topic: 'order',
      note: 'Payment before refunds: a refund needs a charge taken on the new provider to refund against.',
      decision: null,
    },
    {
      authorOriginRef: 'issue:390:part:payment',
      agentId: 'agent-h390-3',
      taskId: 'task-agent-h390-3',
      topic: '3ds',
      note: 'The provider returns a challenge URL for 3-D Secure; the old gateway handled it in an iframe.',
      decision: null,
    },
    {
      authorOriginRef: 'issue:390:part:refunds',
      agentId: 'agent-a6',
      taskId: 'task-agent-a6',
      topic: 'ledger',
      note: 'The ledger writer from #395 is provider-agnostic — nothing to change there.',
      decision: null,
    },
  ],
};

export function scratchpadReading(now: number, ref: string): ScratchpadPayload | undefined {
  const m = /^(issue|pr):(\d+)(?::.+)?$/.exec(ref);
  if (!m) return undefined;
  const padRef = `${m[1]}:${m[2]}`;
  const entries: ScratchEntry[] = (PADS[padRef] ?? []).map((e, i, all) => ({
    ...e,
    id: `${padRef}-pad-${i + 1}`,
    padRef,
    createdAt: at(now, (all.length - i) * 35 * MINUTE),
  }));
  return { padRef, entries };
}

function inputOf(part: PlanPartView): PlanRevision['parts'][number] {
  return {
    slug: part.slug,
    seq: part.seq,
    title: part.title,
    scope: part.scope,
    touches: part.touches,
    atoms: part.atoms ?? [],
    dependsOn: part.dependsOn,
    rationale: part.rationale,
    acceptance: part.acceptance,
    size: part.size,
    expectedKind: part.expectedKind,
    profile: part.profile ?? null,
    coverage: part.coverage ?? null,
  };
}

export function planHistoryReading(now: number, state: AppState, planId: string): PlanHistory | undefined {
  const plan = state.plans.find((p) => p.id === planId);
  if (plan === undefined) return undefined;
  const parts = state.planParts.filter((p) => p.planId === planId).map(inputOf);
  const narrative: PlanRevision['narrative'] = {
    reason: plan.reason,
    diagnosis: plan.diagnosis,
    approach: plan.approach,
    risks: plan.risks,
    outOfScope: plan.outOfScope,
    alternatives: plan.alternatives,
    openQuestions: plan.openQuestions,
    verification: plan.verification,
    document: plan.document,
    evidence: plan.evidence,
  };
  const current: PlanRevision = { id: `${planId}-rev-2`, planId, seq: 2, narrative, parts, at: plan.updatedAt };
  const firstParts = parts
    .filter((p) => p.slug !== 'soak' && p.slug !== 'account')
    .map((p) =>
      p.seq === 1 ? { ...p, acceptance: p.acceptance === null ? null : `${p.acceptance.split('.')[0]}.` } : p,
    );
  const first: PlanRevision = {
    id: `${planId}-rev-1`,
    planId,
    seq: 1,
    narrative: { ...narrative, risks: null },
    parts: firstParts,
    at: plan.createdAt,
  };
  const revisions = parts.length > 1 ? [first, current] : [{ ...current, seq: 1 }];
  const pending =
    planId === 'plan-390'
      ? {
          id: 'amend-390-1',
          note: 'Fold the soak into the cutover part: a week of watching is a check on cutover, not work of its own.',
          author: 'agent' as const,
          createdAt: at(now, 35 * MINUTE),
          diff: null,
          warnings: [
            'The cutover part is blocked; folding the soak into it leaves nothing of #390 runnable until it clears.',
          ],
        }
      : null;
  return { revisions, diff: latestPlanDiff(revisions), pending };
}

const PEOPLE: PrPerson[] = [
  { id: 'u-sam', name: 'Sam Okafor' },
  { id: 'u-priya', name: 'Priya Natarajan' },
  { id: 'u-jo', name: 'Jo Lindqvist' },
  { id: 'u-marta', name: 'Marta Ferreira' },
  { id: 'u-dev', name: 'Dev Chaudhry' },
  { id: 'u-hannah', name: 'Hannah Brooks' },
];

export function assigneesReading(url: URL): PrPerson[] {
  const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
  return PEOPLE.filter((p) => q === '' || p.name.toLowerCase().includes(q) || p.id.includes(q));
}

export function tenantOutputReading(now: number, environment: string): TenantCommandOutput {
  return {
    lines: [
      `$ ./scripts/reseed-validation-tenant.sh ${environment}`,
      `Reseeding tenant validation-customer-1 on ${environment}`,
      'Dropping orders, baskets, refunds … done (4.2s)',
      'Loading catalogue sample: 1,204 books, 312 authors',
      'Loading customers: 40 accounts, 6 with saved cards',
      'Loading orders: 180 orders across 90 days',
      'Rebuilding search index … done (38.1s)',
      `Tenant validation-customer-1 ready on ${environment}`,
    ],
    lastOutputAt: at(now, 2 * HOUR),
  };
}

export function localRunOutputReading(): { lines: string[] } {
  return {
    lines: [
      '> inkwell-books@3.14.0 dev',
      '> concurrently "npm:dev:*"',
      '[db] postgres listening on 5432',
      '[api] migrations: 47 applied, 0 pending',
      '[api] seeded sample catalogue (1,204 books)',
      '[api] listening on http://localhost:3000',
      '[web] VITE v6.2.0  ready in 812 ms',
      '[web] ➜  Local:   http://localhost:5173/',
      '[api] POST /api/checkout/payment 200 184ms (provider: new)',
      '[api] GET /api/orders/48213 200 12ms',
    ],
  };
}
