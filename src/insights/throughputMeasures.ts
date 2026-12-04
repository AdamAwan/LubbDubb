import type { WorldEventKind } from '../types.js';

// → docs/spec/18-observability.md

export type ThroughputMeasure =
  | 'issue-opened'
  | 'issue-closed'
  | 'pr-opened'
  | 'pr-merged'
  | 'pr-closed'
  | 'pr-approved'
  | 'review-received'
  | 'reply-sent';

export const THROUGHPUT_EVENT_KINDS: readonly WorldEventKind[] = [
  'issue_opened',
  'issue_closed',
  'pr_opened',
  'pr_merged',
  'pr_closed',
  'pr_approved',
  'pr_comment',
];

const MEASURE_OF_KIND: Partial<Record<WorldEventKind, ThroughputMeasure>> = {
  issue_opened: 'issue-opened',
  issue_closed: 'issue-closed',
  pr_opened: 'pr-opened',
  pr_merged: 'pr-merged',
  pr_closed: 'pr-closed',
  pr_approved: 'pr-approved',
  pr_comment: 'review-received',
};

const MEASURE_ORDER: readonly ThroughputMeasure[] = [
  'issue-opened',
  'pr-opened',
  'pr-merged',
  'pr-closed',
  'pr-approved',
  'review-received',
  'reply-sent',
  'issue-closed',
];

const MEASURE_COPY: Record<ThroughputMeasure, { label: string; blurb: string; ours: boolean }> = {
  'issue-opened': {
    label: 'Issues opened',
    blurb: 'Entered the watched set — filed by the fleet or by a person',
    ours: false,
  },
  'issue-closed': { label: 'Issues closed', blurb: 'Left the watched set closed', ours: false },
  'pr-opened': { label: 'PRs opened', blurb: 'First seen open by the world model', ours: false },
  'pr-merged': { label: 'PRs merged', blurb: 'Landed on their base branch', ours: false },
  'pr-closed': { label: 'PRs abandoned', blurb: 'Closed without merging', ours: false },
  'pr-approved': { label: 'Approvals', blurb: 'A pull request first read as approved', ours: false },
  'review-received': { label: 'Review comments', blurb: 'Unresolved comments the world model first saw', ours: false },
  'reply-sent': {
    label: 'Replies sent',
    blurb: 'Review replies that left through the sink — the fleet’s own',
    ours: true,
  },
};

export function throughputMeasureOf(kind: WorldEventKind): ThroughputMeasure | null {
  return MEASURE_OF_KIND[kind] ?? null;
}

export function throughputMeasureLabel(key: string): string {
  return MEASURE_COPY[key as ThroughputMeasure]?.label ?? key;
}

/* Where each measure's rows come from, which is what decides whether the pool may
   sum them: a slice the provider filtered to this operator is the fleet's alone,
   and an unfiltered one is the repository's, reported by every fleet watching it.
   Which slices were filtered is a property of the *deployment*, not of this module
   — `worldScope` answers it — so this map states the source and nothing more.
   → docs/spec/28-cross-fleet-pool.md#only-a-slice-a-fleet-had-to-itself-may-cross */
type ThroughputSource = 'pull-request' | 'issue' | 'fleet';

const SOURCE_OF: Record<ThroughputMeasure, ThroughputSource> = {
  'issue-opened': 'issue',
  'issue-closed': 'issue',
  'pr-opened': 'pull-request',
  'pr-merged': 'pull-request',
  'pr-closed': 'pull-request',
  'pr-approved': 'pull-request',
  'review-received': 'pull-request',
  'reply-sent': 'fleet',
};

/* The measures a fleet may publish as its own, given what its world was scoped by.
   `fleet` always crosses: `pr_replies_sent` is this harness's own record of what
   left through its sink, which no other fleet holds. */
export function poolableThroughputMeasures(scope: {
  pullRequests: boolean;
  issues: boolean;
}): readonly ThroughputMeasure[] {
  return MEASURE_ORDER.filter((measure) => {
    const source = SOURCE_OF[measure];
    if (source === 'fleet') return true;
    return source === 'pull-request' ? scope.pullRequests : scope.issues;
  });
}

export function isThroughputMeasure(key: string): key is ThroughputMeasure {
  return key in SOURCE_OF;
}
