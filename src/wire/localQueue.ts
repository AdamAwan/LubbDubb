import type { LocalQueueEntry } from '../types.js';

// → docs/spec/37-the-local-queue.md#in-the-cockpit

export interface LocalQueueEntryView extends LocalQueueEntry {
  title: string | null;
}

export interface LocalQueueRunningView extends LocalQueueEntryView {
  /** The product answered at `localQueue.url` during this run. */
  answering: boolean;
  costUsd: number | null;
  turns: number | null;
}

interface LocalQueueSupervisorView {
  notes: string;
  cards: { id: string; prompt: string }[];
}

/** The top bar's chip: what runs and how many wait. */
export interface LocalQueueGlance {
  running: number | null;
  waiting: number;
  paused: boolean;
}

export interface LocalQueuePayload {
  on: boolean;
  paused: boolean;
  url: string;
  limits: { startLimitMs: number; runLimitMs: number; stallLimitMs: number };
  running: LocalQueueRunningView | null;
  queued: LocalQueueEntryView[];
  recent: LocalQueueEntryView[];
  supervisor: LocalQueueSupervisorView | null;
}
