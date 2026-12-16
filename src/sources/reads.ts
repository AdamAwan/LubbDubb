import { randomBytes } from 'node:crypto';
import type { EnvironmentConfig } from '../environments/policy.js';
import { observationAsk, type EnvironmentObserver } from '../environments/observer.js';
import { resolveWatchSource, type WatchSource } from '../environments/watchSource.js';
import type { WatchResult } from '../environments/watchResult.js';
import type { Store } from '../store/store.js';
import { sharedEntries } from '../discussions/entries.js';
import type { DiscussionFiles } from '../discussions/discussionFile.js';
import type { DiscussionRead, QueryRead, Reading, ReadRun, ReadSpec, ScriptRead, SourceScript } from '../types.js';
import {
  aggregatingQueryRefusal,
  aggregatingTail,
  carriesSince,
  missingSinceRefusal,
} from '../validation/watchQueryShape.js';
import type { ScriptLibrary } from './library.js';
import { unknownReading, type ScriptRunner } from './scriptRunner.js';

// → docs/spec/source-reads.md#running-a-read

/** How long a query's answer may be reused; a script says its own. */
const QUERY_FRESH_MINUTES = 15;

export interface SourceReadsDeps {
  store: Store;
  library: ScriptLibrary;
  scripts: ScriptRunner;
  observer: EnvironmentObserver;
  environments: () => readonly EnvironmentConfig[];
  discussions: Pick<DiscussionFiles, 'enabled' | 'read'>;
  now: () => Date;
}

/** An entry's text past this is cut: a question reads entries, not whole transcripts. */
const ENTRY_TEXT_MAX = 4000;

export interface ReadAnswer {
  run: ReadRun;
  /** Answered from the record, younger than its freshness: nothing ran. */
  cached: boolean;
  /** A personal script's rows, handed back to this turn only and never stored. */
  rows: Reading['rows'];
}

/** A read's identity, for reuse: the same read with the same arguments is the same key. */
function readKey(spec: ReadSpec): string {
  if (spec.kind === 'discussion') return JSON.stringify(['discussion', spec.issue, spec.sinceMinutes]);
  if (spec.kind === 'query')
    return JSON.stringify(['query', spec.source, spec.environment, spec.query, spec.presence, spec.sinceMinutes]);
  const args = Object.keys(spec.args)
    .sort()
    .map((k) => [k, spec.args[k]]);
  return JSON.stringify(['script', spec.script, args, spec.sinceMinutes]);
}

function callId(): string {
  return `read-${randomBytes(6).toString('hex')}`;
}

/** Runs reads for supervisors, guarded, and records every run. */
export class SourceReads {
  constructor(private readonly deps: SourceReadsDeps) {}

  scripts(): SourceScript[] {
    return this.deps.library.list();
  }

  get library(): ScriptLibrary {
    return this.deps.library;
  }

  /** Why a read cannot be run as written, or null. The guards a refusal names, so the owner fixes it now. */
  refusal(spec: ReadSpec): string | null {
    if (spec.kind === 'discussion')
      return this.deps.discussions.enabled ? null : 'no discussion files are kept here: discussionsDir is not set';
    return spec.kind === 'query' ? this.queryRefusal(spec) : this.scriptRefusal(spec);
  }

  script(spec: ReadSpec): SourceScript | null {
    return spec.kind === 'script' ? this.deps.library.get(spec.script) : null;
  }

  /** Runs it, or answers from the record when an answer is still fresh. A refused read is never run. */
  async run(
    owner: number,
    spec: ReadSpec,
    opts: { standing?: number | null; reuse?: boolean } = {},
  ): Promise<ReadAnswer> {
    const key = readKey(spec);
    const script = this.script(spec);
    const personal = script?.personal ?? false;
    const fresh = script?.freshMinutes ?? QUERY_FRESH_MINUTES;
    const now = this.deps.now();
    if (opts.reuse !== false && !personal && fresh > 0) {
      const since = new Date(now.getTime() - fresh * 60_000).toISOString();
      const kept = this.deps.store.reads.freshAnswer(key, since);
      if (kept !== null) return { run: kept, cached: true, rows: kept.rows };
    }
    const refusal = this.refusal(spec);
    const started = Date.now();
    const reading = refusal !== null ? unknownReading(refusal) : await this.read(spec, script, now);
    const run = this.deps.store.reads.recordRun({
      owner,
      standing: opts.standing ?? null,
      readKey: key,
      spec,
      personal,
      reading,
      startedAt: now.toISOString(),
      ms: Date.now() - started,
    });
    return { run, cached: false, rows: reading.rows };
  }

  /** A script run for a desk that keeps its own record: guarded as any read, recorded and reused nowhere here. → docs/spec/signals.md#a-signal-a-script-keeps, docs/spec/outcomes.md#the-read */
  runUnrecorded(spec: ScriptRead): Promise<Reading> {
    const refusal = this.refusal(spec);
    if (refusal !== null) return Promise.resolve(unknownReading(refusal));
    return this.read(spec, this.deps.library.get(spec.script), this.deps.now());
  }

  private read(spec: ReadSpec, script: SourceScript | null, now: Date): Promise<Reading> {
    const until = now.toISOString();
    const since = new Date(now.getTime() - spec.sinceMinutes * 60_000).toISOString();
    if (spec.kind === 'script')
      return this.deps.scripts.run({
        path: script!.path,
        kind: script!.kind,
        callId: callId(),
        args: spec.args,
        since,
        until,
      });
    if (spec.kind === 'discussion') return Promise.resolve(this.discussion(spec, since));
    return this.query(spec, since, until);
  }

  /** Its shared entries dated on or after `since`'s day, or undated. A private inbox entry is never read. */
  private discussion(spec: DiscussionRead, since: string): Reading {
    const doc = this.deps.discussions.read(spec.issue);
    if (doc === null) return unknownReading(`#${String(spec.issue)} has no discussion file`);
    const shared = sharedEntries(doc.entries);
    if (shared.length === 0) return unknownReading('no entry in it is shared with agents');
    const day = since.slice(0, 10);
    const rows = shared
      .filter((e) => e.date === null || e.date >= day)
      .map((e) => ({
        id: e.id,
        kind: e.kind,
        heading: e.heading,
        date: e.date,
        text: e.body.slice(0, ENTRY_TEXT_MAX),
        link: e.id === null ? doc.path : `${doc.path}#^${e.id}`,
      }));
    return {
      status: 'answered',
      verdict: null,
      seen: shared.length,
      summary: `${String(rows.length)} shared entries since ${day}, of ${String(shared.length)}`,
      rows,
      rowCount: rows.length,
      values: {},
      detail: null,
    };
  }

  private async query(spec: QueryRead, since: string, until: string): Promise<Reading> {
    const picked = this.pickEnvironment(spec);
    if (typeof picked === 'string') return unknownReading(picked);
    const id = callId();
    const ask = observationAsk(picked.environment, picked.source, id, { since, until });
    const [rows, presence] = await Promise.all([
      this.deps.observer.observe({ ...ask, query: spec.query, kind: 'signal' }),
      this.deps.observer.observe({ ...ask, query: spec.presence, kind: 'presence' }),
    ]);
    return queryReading(rows, presence);
  }

  private pickEnvironment(
    spec: QueryRead,
  ): { environment: string; source: WatchSource & { observe: string } } | string {
    const environments = this.deps
      .environments()
      .filter((e) => spec.environment === null || e.name === spec.environment);
    if (environments.length === 0) return `no environment is named ${spec.environment ?? ''}`.trim();
    let why = `no environment declares a \`${spec.source}\` source`;
    for (const environment of environments) {
      const resolved = resolveWatchSource(environment, { source: spec.source, kind: 'signal' });
      if (resolved.source !== null) return { environment: environment.name, source: resolved.source };
      why = resolved.refusal;
    }
    return why;
  }

  private queryRefusal(spec: QueryRead): string | null {
    if (!carriesSince(spec.query)) return missingSinceRefusal('query');
    if (!carriesSince(spec.presence)) return missingSinceRefusal('presence');
    const tail = aggregatingTail(spec.query);
    if (tail !== null) return aggregatingQueryRefusal('query', tail);
    const picked = this.pickEnvironment(spec);
    return typeof picked === 'string' ? picked : null;
  }

  private scriptRefusal(spec: ScriptRead): string | null {
    const script = this.deps.library.get(spec.script);
    if (script === null) return `no script is named ${spec.script}`;
    const declared = new Map(script.args.map((a) => [a.name, a]));
    for (const [name, value] of Object.entries(spec.args)) {
      const arg = declared.get(name);
      if (arg === undefined) return `${spec.script} takes no argument ${name}`;
      if (typeof value !== arg.type) return `${spec.script}'s ${name} is a ${arg.type}`;
    }
    const missing = script.args.filter((a) => !(a.name in spec.args)).map((a) => a.name);
    if (missing.length > 0) return `${spec.script} needs ${missing.join(', ')}`;
    return null;
  }
}

/** A query's rows, trusted only beside a presence query that answered: nothing present is `unknown`. */
function queryReading(rows: WatchResult, presence: WatchResult): Reading {
  if (rows.verdict === 'unknown' || rows.rows === null)
    return unknownReading(`the query: ${rows.detail ?? 'no answer'}`);
  if (presence.verdict === 'unknown' || presence.rows === null)
    return unknownReading(`the presence query: ${presence.detail ?? 'no answer'}`);
  const seen = presence.rows.length;
  const reading: Reading = {
    status: 'answered',
    verdict: null,
    seen,
    summary: `${String(rows.rows.length)} rows; the presence query saw ${String(seen)}`,
    rows: rows.rows,
    rowCount: rows.rows.length,
    values: {},
    detail: null,
  };
  return seen === 0
    ? { ...reading, status: 'unknown', detail: 'the presence query saw nothing: the path did not run' }
    : reading;
}
