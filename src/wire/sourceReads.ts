import type {
  Escalation,
  FeatureQuestion,
  ModuleQuestion,
  ReadQuestion,
  ReadRun,
  SourceScript,
  StandingRead,
  SupervisedModule,
} from '../types.js';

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

/**
 * `GET /api/source-history`: what the supervisors asked and read, each list newest first. A run's
 * rows are left out; its summary and row count stay.
 */
export interface SourceHistoryPage {
  /** A goal's question to its feature's supervisor. */
  askedFeature: FeatureQuestion[];
  /** A question passed up to a module's supervisor. */
  askedModule: ModuleQuestion[];
  /** A `question_ask` of a source. */
  askedSource: ReadQuestion[];
  reads: ReadRun[];
  /** The operator's card for each question above passed to them, so its answer is drawn on the thread. */
  cards: Escalation[];
  /** Every module, so a negative supervisor key can be named. */
  modules: SupervisedModule[];
}
