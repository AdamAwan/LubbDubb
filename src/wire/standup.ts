import type { Standup } from '../types.js';

// → docs/spec/17-standup.md#the-record

/** `GET /api/standups`: the newest standup updates, newest first. */
export interface StandupsPage {
  standups: Standup[];
  /** Whether a standup can be written here at all. */
  available: boolean;
}

/** `POST /api/standups`: the standup that was started. */
export interface StandupStarted {
  id: string;
}
