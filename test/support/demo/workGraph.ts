import type { AppState } from '../../../web/src/types.js';
import type { PullRequest, WorkNode, WorkSubtreePayload } from '../../../src/wire.js';
import { at, HOUR, MINUTE, refUrlsFor } from './workShared.js';

const JOBS = [
  { id: 'job-stock-webhook', title: 'Spike: can the distributor push stock changes instead?', pr: 407, hoursAgo: 30 },
  {
    id: 'job-shipping-retry',
    title: 'Retry the shipping-rate lookup when the courier rate-limits us',
    pr: 415,
    hoursAgo: 9,
  },
  { id: 'job-vat-seed', title: 'Drop the retired VAT bands from the seed data', pr: 417, hoursAgo: 6 },
];

function node(
  now: number,
  fields: Omit<WorkNode, 'firstSeenAt' | 'lastSeenAt' | 'baseRef' | 'provenance'> &
    Partial<Pick<WorkNode, 'baseRef' | 'provenance'>>,
  hoursAgo: number,
  freshMinutes = 3,
): WorkNode {
  return {
    baseRef: null,
    provenance: null,
    ...fields,
    firstSeenAt: at(now, hoursAgo * HOUR),
    lastSeenAt: at(now, freshMinutes * MINUTE),
  };
}

function prParents(state: AppState): Map<number, string> {
  const parent = new Map<number, string>();
  for (const part of state.planParts) {
    const issue = /^issue:(\d+)$/.exec(state.plans.find((p) => p.id === part.planId)?.originRef ?? '')?.[1];
    if (issue !== undefined && part.prNumber !== null) parent.set(part.prNumber, `issue:${issue}:part:${part.slug}`);
  }
  for (const job of JOBS) parent.set(job.pr, `job:${job.id}`);
  for (const issue of state.world.issues) {
    if (issue.linkedPrNumber !== null && !parent.has(issue.linkedPrNumber))
      parent.set(issue.linkedPrNumber, `issue:${issue.number}`);
  }
  return parent;
}

function allNodes(now: number, state: AppState): WorkNode[] {
  const out: WorkNode[] = [];
  for (const issue of state.world.issues) {
    const closed = issue.state === 'closed';
    out.push(
      node(
        now,
        {
          ref: `issue:${issue.number}`,
          kind: 'issue',
          parentRef: null,
          title: issue.title,
          status: closed ? 'closed' : (issue.workItemState ?? 'open'),
          terminal: closed,
        },
        Math.max(2, 402 - issue.number) * 7,
        closed ? 2 * 24 * 60 : 3 + (issue.number % 40),
      ),
    );
    if (issue.delivery !== null || issue.shortfall !== null)
      out.push(
        node(
          now,
          {
            ref: `issue:${issue.number}:assess`,
            kind: 'assess',
            parentRef: `issue:${issue.number}`,
            title: `Assess whether #${issue.number} delivered what it asked`,
            status: 'done',
            terminal: false,
          },
          3,
          90,
        ),
      );
  }

  for (const plan of state.plans) {
    const n = /^issue:(\d+)$/.exec(plan.originRef)?.[1];
    if (n === undefined) continue;
    const planAgo = (now - Date.parse(plan.createdAt)) / HOUR;
    out.push(
      node(
        now,
        {
          ref: `issue:${n}:plan`,
          kind: 'plan',
          parentRef: `issue:${n}`,
          title: plan.title,
          status: plan.status,
          terminal: plan.status === 'complete' || plan.status === 'abandoned',
        },
        planAgo,
      ),
    );
    for (const part of state.planParts.filter((p) => p.planId === plan.id)) {
      out.push(
        node(
          now,
          {
            ref: `issue:${n}:part:${part.slug}`,
            kind: 'part',
            parentRef: `issue:${n}`,
            title: part.title,
            status: part.status,
            terminal: ['merged', 'concluded', 'retired'].includes(part.status),
          },
          planAgo - part.seq * 0.1,
        ),
      );
    }
  }

  for (const job of JOBS) {
    out.push(
      node(
        now,
        { ref: `job:${job.id}`, kind: 'job', parentRef: null, title: job.title, status: 'dispatched', terminal: false },
        job.hoursAgo,
        job.hoursAgo * 20,
      ),
    );
  }

  const parents = prParents(state);
  const open = state.world.pullRequests;
  const prAgo = (pr: PullRequest): number => Math.max(1, 440 - pr.number) * 1.5;
  for (const pr of open) {
    const base = open.find((b) => b.branch === pr.baseBranch);
    out.push(
      node(
        now,
        {
          ref: `pr:${pr.number}`,
          kind: 'pr',
          parentRef: parents.get(pr.number) ?? null,
          baseRef: base ? `pr:${base.number}` : null,
          title: pr.title,
          status: 'open',
          terminal: false,
        },
        prAgo(pr),
      ),
    );
  }
  for (const pr of [...(state.world.closedPullRequests ?? []), ...state.archivedPullRequests]) {
    if (out.some((n) => n.ref === `pr:${pr.number}`)) continue;
    out.push(
      node(
        now,
        {
          ref: `pr:${pr.number}`,
          kind: 'pr',
          parentRef: parents.get(pr.number) ?? null,
          title: pr.title,
          status: pr.merged === true ? 'merged' : 'closed',
          terminal: true,
          provenance: 'observed',
        },
        prAgo(pr) + 24,
        prAgo(pr) * 30,
      ),
    );
  }

  out.push(
    node(
      now,
      {
        ref: 'pr:412:ci',
        kind: 'concern',
        parentRef: 'pr:412',
        title: 'Fix failing CI on PR #412',
        status: 'live',
        terminal: false,
      },
      0.2,
      1,
    ),
  );
  return out;
}

export function workSubtreeReading(now: number, state: AppState, ref: string): WorkSubtreePayload | undefined {
  const nodes = allNodes(now, state);
  if (!nodes.some((n) => n.ref === ref)) return undefined;
  const inside = new Set([ref]);
  for (let grew = true; grew;) {
    grew = false;
    for (const n of nodes) {
      if (n.parentRef !== null && inside.has(n.parentRef) && !inside.has(n.ref)) {
        inside.add(n.ref);
        grew = true;
      }
    }
  }
  const sub = nodes
    .filter((n) => inside.has(n.ref))
    .sort((a, b) =>
      a.firstSeenAt < b.firstSeenAt ? -1 : a.firstSeenAt > b.firstSeenAt ? 1 : a.ref.localeCompare(b.ref),
    );
  return { nodes: sub, refUrls: refUrlsFor(sub.flatMap((n) => [n.ref, n.baseRef])) };
}
