import type { CockpitState } from '../wire.js';
import type { GoalPause, Issue as DomainIssue } from '../types.js';
import { issueOriginRef } from '../issueOrigins.js';
import type { SetupReading } from '../setup/reading.js';
import type { AskGroup, AskRow, AskUrgency } from './askRow.js';
import type { AskFrame } from './cards/card.js';
import { CARDS } from './cards/index.js';
import { updateAskRows } from './updateAsks.js';
import { findingsRows, intakeRows, placementRows, profileRows, questionRows } from './issueAsks.js';
import { refusedDispatchRows } from './refusedDispatches.js';
import { orderRows } from './orderAsks.js';
import { fleetStallRows } from './stallAsks.js';
import { uncardedAmendmentRows } from './amendmentAsks.js';
import { assignAskRows, assignedPrRows, botPrRows, descriptionFeedbackRows, undescribedPartRows } from './prAsks.js';
import { configRows, escalationRows, humanTaskRows, limitRows, recoveryRows } from './inboxAsks.js';

// → docs/spec/cockpit.md#one-list-for-the-cockpit-and-for-claude-code

/** The snapshot fields the queue is derived from — a full `CockpitState` is one. */
export type AskInputs = Pick<
  CockpitState,
  | 'build'
  | 'fleetStall'
  | 'recovery'
  | 'escalations'
  | 'proposals'
  | 'tasks'
  | 'agents'
  | 'parkedOnLimit'
  | 'humanTasks'
  | 'decisions'
  | 'refUrls'
  | 'jobs'
  | 'plans'
  | 'planParts'
  | 'undescribedParts'
  | 'descriptionFeedback'
  | 'archivedPullRequests'
  | 'retainedRuns'
  | 'upcoming'
  | 'featureSequences'
  | 'uncardedAmendments'
> & {
  world: Pick<CockpitState['world'], 'takenAt' | 'pullRequests' | 'closedPullRequests' | 'issues'>;
  config: Pick<CockpitState['config'], 'watchLabel' | 'desktopFolder' | 'issueSequencing'>;
};

/** What `pr_read` reads one open pull request and the goal it delivers off — no queue built. */
export type PrReadInputs = Pick<
  AskInputs,
  'plans' | 'planParts' | 'archivedPullRequests' | 'retainedRuns' | 'refUrls'
> & {
  world: Pick<AskInputs['world'], 'takenAt' | 'pullRequests' | 'closedPullRequests'> & { issues: DomainIssue[] };
};

/** The standing asks in the one-at-a-time order, beside the inputs they were derived from. */
export interface AskSnapshot {
  queue: AskRow[];
  inputs: AskInputs;
}

/** A row as its source writes it; the tier, the standing and the Focus rank are added in one pass. */
export type AskDraft = Omit<AskRow, 'urgency' | 'focusRank' | 'standing' | 'frame'> & { standing?: boolean };

function snoozesByGoal(state: AskInputs): ReadonlyMap<string, GoalPause> {
  const out = new Map<string, GoalPause>();
  for (const issue of state.world.issues)
    if (issue.snoozed != null) out.set(issueOriginRef('root', issue.number), issue.snoozed);
  return out;
}

/** Parts held downstream promote any ask to `now`, whatever its kind. */
function urgencyOf(row: AskDraft): AskUrgency {
  return row.priority !== undefined || row.holding > 0 ? 'now' : CARDS[row.kind].urgency;
}

const bare = (line: string): string => line.trim().replace(/\.$/, '');

/** The kind's own frame, with the parts held behind the ask said after whatever else waits on it. */
function frameOf(row: AskDraft, state: AskInputs): AskFrame {
  const said = CARDS[row.kind].frame(row, state);
  const own = { ...said, why: bare(said.why), waiting: said.waiting === null ? null : bare(said.waiting) };
  if (row.holding === 0) return own;
  const held = `${row.holding} later part${row.holding === 1 ? '' : 's'} of the plan can’t start until then`;
  return { ...own, waiting: own.waiting === null ? held : `${own.waiting}; ${held}` };
}

const GROUP_RANK: Record<AskGroup, number> = { blocking: 0, yours: 1 };
const URGENCY_RANK: Record<AskUrgency, number> = { now: 0, next: 1, later: 2 };

type Ranked = Omit<AskRow, 'focusRank'>;

const urgentFirst = (a: Ranked, b: Ranked): number =>
  Number(b.priority !== undefined) - Number(a.priority !== undefined);

function railOrder(a: Ranked, b: Ranked): number {
  if ((a.kind === 'recovery') !== (b.kind === 'recovery')) return a.kind === 'recovery' ? -1 : 1;
  if (urgentFirst(a, b) !== 0) return urgentFirst(a, b);
  if (a.urgency !== b.urgency) return URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency];
  if (a.group !== b.group) return GROUP_RANK[a.group] - GROUP_RANK[b.group];
  if (a.holding !== b.holding) return b.holding - a.holding;
  return a.raisedAt.localeCompare(b.raisedAt);
}

/** @public the order Focus mode walks, pinned by `test/overviewAskOrder.test.ts`. */
export function focusOrder(a: Ranked, b: Ranked): number {
  if (urgentFirst(a, b) !== 0) return urgentFirst(a, b);
  if (a.urgency !== b.urgency) return URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency];
  if (a.holding !== b.holding) return b.holding - a.holding;
  const stage = CARDS[a.kind].stage - CARDS[b.kind].stage;
  if (stage !== 0) return stage;
  return a.raisedAt.localeCompare(b.raisedAt);
}

/**
 * Every ask on the deployment, in the rail's order, each carrying its place in the one-at-a-time
 * order as `focusRank`. Pure over the snapshot, so the cockpit, Claude Code and the demo read one
 * derivation. → docs/spec/cockpit.md#one-list-for-the-cockpit-and-for-claude-code
 */
export function buildAskQueue(
  state: AskInputs,
  setup: SetupReading | null = null,
  nowIso: string = new Date().toISOString(),
  priorities: ReadonlyMap<string, string> = new Map(),
): AskRow[] {
  const drafts: AskDraft[] = [
    ...configRows(setup),
    ...fleetStallRows(state),
    ...updateAskRows(state, nowIso),
    ...refusedDispatchRows(state),
    ...assignedPrRows(state),
    ...botPrRows(state),
    ...assignAskRows(state),
    ...undescribedPartRows(state),
    ...descriptionFeedbackRows(state),
    ...uncardedAmendmentRows(state),
    ...recoveryRows(state),
    ...escalationRows(state),
    ...limitRows(state),
    ...intakeRows(state),
    ...questionRows(state),
    ...findingsRows(state),
    ...profileRows(state),
    ...placementRows(state),
    ...orderRows(state),
    ...humanTaskRows(state),
  ];
  const snoozeOf = snoozesByGoal(state);
  const rail: Ranked[] = drafts
    .map((draft) => {
      const reason = priorities.get(draft.id);
      const row = reason === undefined ? draft : { ...draft, priority: { reason } };
      const snooze = row.goalRef === null ? undefined : snoozeOf.get(row.goalRef);
      const ranked = { ...row, standing: row.standing ?? true, urgency: urgencyOf(row), frame: frameOf(row, state) };
      return snooze === undefined ? ranked : { ...ranked, standing: false, snoozed: { until: snooze.until } };
    })
    .sort(railOrder);
  const focus = new Map([...rail].sort(focusOrder).map((row, i) => [row, i]));
  return rail.map((row) => ({ ...row, focusRank: focus.get(row) ?? 0 }));
}
