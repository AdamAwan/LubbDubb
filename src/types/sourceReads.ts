// → docs/spec/source-reads.md

/** `check` keeps the 07 contract; `lookup` answers rows. */
export type ScriptKind = 'check' | 'lookup';

type ScriptArgType = 'string' | 'number' | 'boolean';

export interface ScriptArg {
  name: string;
  type: ScriptArgType;
  description: string;
}

/** Local to this harness, under `scriptsDir`; or the project's, listed in `lubbdubb-sources`. */
type ScriptOrigin = 'local' | 'project';

export interface SourceScript {
  name: string;
  description: string;
  kind: ScriptKind;
  args: ScriptArg[];
  /** It may return a person's details: a lookup only, its rows never stored. */
  personal: boolean;
  /** How long an answer may be reused. */
  freshMinutes: number;
  origin: ScriptOrigin;
  /** The supervisor that wrote it, by key; null for a project script. */
  author: number | null;
  reason: string | null;
  writtenAt: string | null;
  /** The file it runs, absolute. */
  path: string;
  /** The project signal it keeps, where `sources.json` declares one; null for a local script. → docs/spec/signals.md#a-signal-a-script-keeps */
  signal: ScriptSignal | null;
}

/** A project signal a script keeps on the pulse, with no model turn. */
export interface ScriptSignal {
  name: string;
  freshForMinutes: number;
  /** How far back `LUBBDUBB_SINCE` reaches. */
  sinceMinutes: number;
  args: Record<string, ReadArgValue>;
  /** The row field each entry is split by, or null for a headline alone. */
  entriesBy: 'feature' | 'module' | null;
}

export type ReadArgValue = string | number | boolean;

/** A query in one environment source's language, with the presence query that proves it looked. */
export interface QueryRead {
  kind: 'query';
  source: string;
  /** The environment to ask; null for the first that lets the harness read the source. */
  environment: string | null;
  query: string;
  presence: string;
  sinceMinutes: number;
}

export interface ScriptRead {
  kind: 'script';
  script: string;
  args: Record<string, ReadArgValue>;
  sinceMinutes: number;
}

/** The shared entries of one issue's discussion file; a private inbox entry is never read. */
export interface DiscussionRead {
  kind: 'discussion';
  issue: number;
  sinceMinutes: number;
}

export type ReadSpec = QueryRead | ScriptRead | DiscussionRead;

export type ReadRow = Record<string, string | number | boolean | null>;

/** `unknown` whenever the read could not tell: a refusal, a failure, a wrong shape, nothing seen. */
type ReadStatus = 'answered' | 'unknown';

export interface Reading {
  status: ReadStatus;
  /** A `check` script's verdict; null for a lookup or a query. */
  verdict: 'pass' | 'fail' | 'unknown' | null;
  seen: number | null;
  summary: string;
  /** Null where it never answered, or where the script is `personal` and the rows were not kept. */
  rows: ReadRow[] | null;
  rowCount: number;
  /** The output's other top-level numbers, which a condition may test. */
  values: Record<string, number>;
  detail: string | null;
}

export interface ReadRun extends Reading {
  id: number;
  /** The supervisor key that ran it. */
  owner: number;
  /** The standing read it was a reading of; null for a read run now. */
  standing: number | null;
  readKey: string;
  spec: ReadSpec;
  startedAt: string;
  ms: number;
}

/** A number a condition may test: the row count, `seen`, or one of the reading's values. */
export type ConditionOp = '>' | '>=' | '<' | '<=' | '=' | '!=';

/**
 * When a standing read has something to say. Data, tested by arithmetic; an `unknown` reading matches
 * none. `yes` is a read with a prompt, matching when the prompt answers yes.
 */
export type ReadCondition =
  | { kind: 'always' }
  | { kind: 'changed' }
  | { kind: 'verdict'; is: 'pass' | 'fail' }
  | { kind: 'number'; field: string; op: ConditionOp; value: number }
  | { kind: 'yes' };

/** `wake` enqueues an event that wakes the owner; `next` holds it for the owner's next wake. */
export type ReadDeliver = 'wake' | 'next';

export type StandingReadStatus = 'active' | 'stopped' | 'ended';

export interface StandingRead {
  id: number;
  /** The supervisor key that owns it. */
  owner: number;
  spec: ReadSpec;
  everyMinutes: number;
  /** When it ends by itself; null runs until it is stopped or its owner retires. */
  untilAt: string | null;
  condition: ReadCondition;
  deliver: ReadDeliver;
  reason: string;
  status: StandingReadStatus;
  /** Why it stopped or ended. */
  endedWhy: string | null;
  createdAt: string;
  nextDueAt: string;
  lastRunId: number | null;
  /** `unknown` readings in a row. */
  unknownStreak: number;
  /** Its condition matched and has not yet cleared. */
  episodeOpen: boolean;
  episodes: number;
  /** The last answered reading's summary, which `changed` compares against. */
  lastAnswered: string | null;
  /** A fixed question a reading turn asks of what the read found. */
  prompt: string | null;
  /** The goal that handed it up, for a read a feature took over. */
  handedFrom: number | null;
  /** The proof-plan item it reads, for a read the harness set up from a goal's proof plan. */
  proofItem: string | null;
}

/** What a question's reading turn answered; `unknown` where the read or the turn could not tell. */
export type QuestionAnswer = 'yes' | 'no' | 'unknown';

export interface QuestionQuote {
  text: string;
  link: string | null;
}

/** A fixed question a reading turn asked of what a read found. → docs/spec/source-reads.md#questions */
export interface ReadQuestion {
  id: number;
  owner: number;
  /** The standing read it was asked for; null for `question_ask`. */
  standing: number | null;
  question: string;
  reason: string;
  spec: ReadSpec;
  runId: number | null;
  status: 'asking' | 'answered';
  answer: QuestionAnswer | null;
  quotes: QuestionQuote[];
  why: string | null;
  /** Answered from an earlier question with the same text over the same items. */
  fromRecord: boolean;
  askedAt: string;
  answeredAt: string | null;
}
