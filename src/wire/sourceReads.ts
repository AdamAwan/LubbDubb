import type { ReadRun, SourceScript, StandingRead } from '../types.js';

// → docs/spec/26-source-reads.md#in-the-cockpit

/** A script in the library, with how often it ran and answered `unknown`. */
interface ScriptListing extends SourceScript {
  runs: number;
  unknown: number;
  lastRunAt: string | null;
}

/** A standing read, with its newest reading. */
interface StandingReadListing extends StandingRead {
  last: ReadRun | null;
}

/** `GET /api/source-reads`: every script, and the standing reads, active first. */
export interface SourceReadsPage {
  scripts: ScriptListing[];
  reads: StandingReadListing[];
}

/** `POST /api/source-scripts/:name/promote`: the job that will open the pull request. */
export interface ScriptPromoteStarted {
  job: string;
}
