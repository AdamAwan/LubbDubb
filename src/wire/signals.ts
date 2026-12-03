import type { ProjectSignal, SignalRefresh } from '../types.js';

// → docs/spec/18-signals.md#in-the-cockpit

/** A stored signal, with whether it was past its fresh-until time when read. */
interface SignalReading extends ProjectSignal {
  stale: boolean;
}

/** `GET /api/signals`: every stored signal, and the newest refreshes, newest first. */
export interface SignalsPage {
  signals: SignalReading[];
  refreshes: SignalRefresh[];
  /** Whether a signals turn can be launched here at all. */
  available: boolean;
}

/** `POST /api/signals/refresh`: the refresh that was started. */
export interface SignalsRefreshStarted {
  id: string;
}
