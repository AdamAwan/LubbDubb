import { useState, type JSX } from 'react';
import { api } from '../api.js';
import { usePolled } from '../hooks.js';
import type { SourceReadsPage } from '../types.js';
import { AsyncButton } from './AsyncButton.js';
import { capitalise } from '../view/capitalise.js';
import { Card, CardHead } from './kit.js';
import { Ref } from './refs.js';
import { Tag } from './tag.js';
import { relTime } from './util.js';

// → docs/spec/source-reads.md#in-the-cockpit

const REFRESH_MS = 30_000;

type Script = SourceReadsPage['scripts'][number];
type Read = SourceReadsPage['reads'][number];

function Owner({ owner }: { owner: number | null }): JSX.Element {
  if (owner === null) return <span>the project</span>;
  if (owner < 0) return <span>module {-owner}</span>;
  return <Ref to={`issue:${owner}`} />;
}

function readName(read: Read): string {
  const { spec } = read;
  if (spec.kind === 'script') return spec.script;
  if (spec.kind === 'discussion') return `discussion of #${spec.issue}`;
  return `query on ${spec.source}`;
}

function unknownRate(s: Script): string {
  if (s.runs === 0) return 'never run';
  return `${s.runs} runs, ${Math.round((s.unknown / s.runs) * 100)}% unknown`;
}

function ScriptRow({ script, now, onRefused }: { script: Script; now: number; onRefused: (why: string) => void }) {
  return (
    <article className="src-row">
      <header className="src-row-head">
        <code>{script.name}</code>
        <span className="src-facts">
          {script.kind} · {script.origin}
          {script.personal && ' · personal'} · {unknownRate(script)}
          {script.lastRunAt !== null && ` · last ${relTime(script.lastRunAt, now)}`}
        </span>
        {script.origin === 'local' && (
          <AsyncButton
            usage="source-read.send"
            size="small"
            tone="secondary"
            onRefused={onRefused}
            onClick={() => api.promoteSourceScript(script.name)}
          >
            Promote
          </AsyncButton>
        )}
      </header>
      <p>{script.description}</p>
      {script.origin === 'local' && (
        <p className="src-facts">
          Written by <Owner owner={script.author} />
          {script.writtenAt !== null && ` ${relTime(script.writtenAt, now)}`}: {script.reason ?? 'no reason given'}
        </p>
      )}
    </article>
  );
}

function ReadRow({ read, now, onStopped }: { read: Read; now: number; onStopped: () => void }) {
  const [refused, setRefused] = useState<string | null>(null);
  return (
    <article className="src-row">
      <header className="src-row-head">
        <span>
          <code>#{read.id}</code> <code>{readName(read)}</code> for <Owner owner={read.owner} />
          {read.handedFrom !== null && (
            <>
              {' '}
              (from <Ref to={`issue:${read.handedFrom}`} />)
            </>
          )}
        </span>
        <span className="src-facts">
          every {read.everyMinutes} min
          {read.proofItem !== null && ` · proof item ${read.proofItem}`}
          {read.prompt !== null && ` · asks “${read.prompt}”`}
          {read.unknownStreak > 0 && ` · ${read.unknownStreak} unknown in a row`}
        </span>
        {read.status === 'active' ? (
          <AsyncButton
            usage="source-read.stop"
            size="small"
            tone="secondary"
            onRefused={setRefused}
            onClick={() => api.stopSourceRead(read.id).then(onStopped)}
          >
            Stop
          </AsyncButton>
        ) : (
          <Tag tone="grey">{capitalise(read.status)}</Tag>
        )}
      </header>
      <p>{read.reason}</p>
      <p className="src-facts">
        {read.last === null
          ? 'No reading yet.'
          : `Last reading ${relTime(read.last.startedAt, now)}, ${read.last.status}: ${read.last.summary}`}
        {read.endedWhy !== null && ` — ${read.endedWhy}`}
      </p>
      {refused !== null && <p className="ib-problem">{refused}</p>}
    </article>
  );
}

export function ReadsView({ now }: { now: number }): JSX.Element {
  const { reading, failed, reload } = usePolled(api.getSourceReads, REFRESH_MS);
  const [refused, setRefused] = useState<string | null>(null);
  if (failed && reading === null) return <p className="empty">The source reads could not be read.</p>;
  if (reading === null) return <p className="empty">Reading the source reads…</p>;
  return (
    <>
      <p className="src-lede">
        Scripts the supervisors may run, and the standing reads the harness runs for them with no model turn. Any read
        can be stopped; Promote sends a local script to a worker who opens a pull request into the project’s
        lubbdubb-sources skill.
      </p>
      {refused !== null && <p className="ib-problem">{refused}</p>}
      <Card className="src-list">
        <CardHead title="Standing reads" count={reading.reads.length} />
        {reading.reads.length === 0 ? (
          <p className="empty">No supervisor has registered a standing read.</p>
        ) : (
          reading.reads.map((r) => <ReadRow key={r.id} read={r} now={now} onStopped={reload} />)
        )}
      </Card>
      <Card className="src-list">
        <CardHead title="Scripts" count={reading.scripts.length} />
        {reading.scripts.length === 0 ? (
          <p className="empty">No script is in the library yet.</p>
        ) : (
          reading.scripts.map((s) => <ScriptRow key={s.name} script={s} now={now} onRefused={setRefused} />)
        )}
      </Card>
    </>
  );
}
