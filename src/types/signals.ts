// → docs/spec/18-signals.md

export type SignalRefreshStatus = 'running' | 'ok' | 'failed' | 'limited';

/** One project signal's summary, as the last refresh that returned it wrote it. */
export interface ProjectSignal {
  name: string;
  summary: string;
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
}
