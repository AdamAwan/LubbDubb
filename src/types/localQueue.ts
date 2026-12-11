import type { ValidationMediaKind } from './localRuns.js';

// → docs/spec/37-the-local-queue.md#the-entry

export type LocalQueueKind = 'test' | 'preview' | 'look';

export type LocalQueueAsker = 'supervisor' | 'harness' | 'operator';

export type LocalQueueStatus =
  'queued' | 'running' | 'passed' | 'failed' | 'killed' | 'skipped' | 'blocked' | 'dropped';

export type LocalQueueLimit = 'start' | 'run' | 'stall';

export interface LocalQueueStep {
  name: string;
  at: string;
  detail: string | null;
}

export interface LocalQueueEntry {
  id: string;
  goal: number;
  kind: LocalQueueKind;
  items: string[];
  ref: string;
  askedBy: LocalQueueAsker;
  why: string;
  position: number;
  orderReason: string | null;
  status: LocalQueueStatus;
  /** The commit the run tested: the branch head with the integration tip merged in. */
  commit: string | null;
  head: string | null;
  integration: string | null;
  kills: number;
  steps: LocalQueueStep[];
  requestedAt: string;
  startedAt: string | null;
  dispatchedAt: string | null;
  endedAt: string | null;
  /** Why it ended, in a line: the limit that killed it, the conflict that blocked it, the report's summary. */
  endReason: string | null;
  limit: LocalQueueLimit | null;
  runId: string | null;
  /** For a `preview` the operator asked for: the flow to drive and record. */
  show: string | null;
}

/** A video or screenshot a run saved in its own capture folder. `item` is the subfolder it sits in, the proof item's id. */
export interface LocalQueueCapture {
  name: string;
  kind: ValidationMediaKind;
  item: string | null;
}

/** One of a goal's pull requests, as the queue needs it: which branch, and whether it is still open. */
export interface GoalPullRequest {
  number: number;
  branch: string;
  open: boolean;
}

/** What holds the environment while the queue cannot start: the entry it blocked, and who holds it. */
export interface LocalQueueHeld {
  entry: string;
  holder: string;
  /** The holder is the v1 local run or its checkout, which Stop can take down; otherwise the harness cannot. */
  stoppable: boolean;
  since: string;
}
