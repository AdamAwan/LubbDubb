// → docs/spec/26-source-reads.md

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

export type ReadSpec = QueryRead | ScriptRead;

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
