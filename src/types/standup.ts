// → docs/spec/standup.md#the-record

export type StandupStatus = 'running' | 'ok' | 'failed' | 'unauthenticated' | 'limited';

/** What started it: the daily time, or the operator asking for one now. */
export type StandupCause = 'scheduled' | 'asked';

export interface Standup {
  id: string;
  startedAt: string;
  endedAt: string | null;
  status: StandupStatus;
  cause: StandupCause;
  /** The start of the span it covers. */
  since: string;
  /** The update, as Markdown, once `ok`. */
  text: string | null;
  /** Why it failed, when it did. */
  why: string | null;
  costUsd: number | null;
}
