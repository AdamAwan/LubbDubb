import type { LocalQueueCapture, LocalQueueEntry, LocalQueueHeld } from '../types.js';

// → docs/spec/37-the-local-queue.md#in-the-cockpit

export interface LocalQueueEntryView extends LocalQueueEntry {
  title: string | null;
  /** The run's videos and screenshots; empty before it has run. */
  captures: LocalQueueCaptureView[];
}

export interface LocalQueueRunningView extends LocalQueueEntryView {
  /** The product answered at `localQueue.url` during this run. */
  answering: boolean;
  /** The harness found the environment free when the run started, so an answer since is this run's product. */
  freeAtStart: boolean;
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
  /** What holds the environment while the queue waits for it; null when it is free. */
  held: LocalQueueHeld | null;
  queued: LocalQueueEntryView[];
  recent: LocalQueueEntryView[];
  supervisor: LocalQueueSupervisorView | null;
}

/** A run's capture, with where to look at it. */
export interface LocalQueueCaptureView extends LocalQueueCapture {
  url: string;
}
