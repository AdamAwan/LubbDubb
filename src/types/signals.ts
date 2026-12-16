// → docs/spec/signals.md

export type SignalRefreshStatus = 'running' | 'ok' | 'failed' | 'unauthenticated' | 'limited';

/** One part of a signal, naming the feature or module it concerns, or neither where it concerns everyone. */
export interface SignalEntry {
  feature: number | null;
  module: string | null;
  summary: string;
}

/** One project signal's summary, as the last refresh that returned it wrote it. */
export interface ProjectSignal {
  name: string;
  /** The headline the ranking and standup turns read. */
  summary: string;
  entries: SignalEntry[];
  fetchedAt: string;
  freshUntil: string;
  refreshId: string;
}

export interface SignalRefresh {
  id: string;
  startedAt: string;
  endedAt: string | null;
  status: SignalRefreshStatus;
  /** The turn's one-line summary once `ok`; why it failed otherwise. */
  summary: string | null;
  costUsd: number | null;
  /** The script that kept a signal on the pulse; null for a model turn. → docs/spec/signals.md#a-signal-a-script-keeps */
  script: string | null;
}
