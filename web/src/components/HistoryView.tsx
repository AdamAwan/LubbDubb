import { useState, type JSX } from 'react';
import { api } from '../api.js';
import { usePolled } from '../hooks.js';
import type { SourceHistoryPage } from '../types.js';
import { Ref } from './refs.js';
import { Segmented } from './segmented.js';
import { Tag, type TagTone } from './tag.js';
import { relTime } from './util.js';

// → docs/spec/26-source-reads.md#the-history

const REFRESH_MS = 30_000;

const loaders = new Map<number | null, () => Promise<SourceHistoryPage>>();

function loaderFor(owner: number | null): () => Promise<SourceHistoryPage> {
  let load = loaders.get(owner);
  if (load === undefined) {
    load = () => api.getSourceHistory(owner ?? undefined);
    loaders.set(owner, load);
  }
  return load;
}

type FeatureAsk = SourceHistoryPage['askedFeature'][number];
type ModuleAsk = SourceHistoryPage['askedModule'][number];
type SourceAsk = SourceHistoryPage['askedSource'][number];
type Run = SourceHistoryPage['reads'][number];
type Kind = 'all' | 'up' | 'source' | 'read';

const KINDS: { value: Kind; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'up', label: 'Asked up' },
  { value: 'source', label: 'Asked a source' },
  { value: 'read', label: 'Reads' },
];

interface Item {
  key: string;
  kind: Exclude<Kind, 'all'>;
  at: string;
  node: JSX.Element;
}

function Who({ owner, modules }: { owner: number; modules: Map<number, string> }): JSX.Element {
  if (owner < 0) return <span>module {modules.get(-owner) ?? -owner}</span>;
  return <Ref to={`issue:${owner}`} />;
}

function specName(spec: Run['spec']): string {
  if (spec.kind === 'script') return spec.script;
  if (spec.kind === 'discussion') return `the discussion of #${spec.issue}`;
  return `a query on ${spec.source}`;
}

const FEATURE_STATUS: Record<FeatureAsk['status'], [string, TagTone]> = {
  open: ['waiting', 'amber'],
  answered: ['answered by the feature', 'green'],
  passed_up: ['passed to the module', 'blue'],
  forwarded: ['passed to you', 'violet'],
};

const MODULE_STATUS: Record<ModuleAsk['status'], [string, TagTone]> = {
  open: ['waiting', 'amber'],
  answered: ['answered by the module', 'green'],
  forwarded: ['passed to you', 'violet'],
};

function Row({
  head,
  tag,
  body,
  foot,
}: {
  head: JSX.Element;
  tag: [string, TagTone];
  body: string;
  foot: (string | null)[];
}): JSX.Element {
  const lines = foot.filter((f): f is string => f !== null);
  return (
    <article className="su-update">
      <header className="su-head">
        <span>{head}</span>
        <Tag tone={tag[1]}>{tag[0]}</Tag>
      </header>
      <div className="su-body">{body}</div>
      {lines.map((l) => (
        <p key={l} className="sf-faint">
          {l}
        </p>
      ))}
    </article>
  );
}

function featureItem(q: FeatureAsk, now: number): Item {
  return {
    key: `f${q.id}`,
    kind: 'up',
    at: q.createdAt,
    node: (
      <Row
        head={
          <>
            <Ref to={`issue:${q.goal}`} /> asked feature <Ref to={`issue:${q.feature}`} /> · {relTime(q.createdAt, now)}
          </>
        }
        tag={FEATURE_STATUS[q.status]}
        body={q.prompt}
        foot={[q.answer === null ? null : `Answer: ${q.answer}`, `Why it asked: ${q.reason}`]}
      />
    ),
  };
}

function moduleItem(q: ModuleAsk, now: number, modules: Map<number, string>): Item {
  return {
    key: `m${q.id}`,
    kind: 'up',
    at: q.createdAt,
    node: (
      <Row
        head={
          <>
            <Ref to={`issue:${q.goal ?? q.feature}`} /> asked <Who owner={-q.module} modules={modules} />
            {q.goal !== null && (
              <>
                {' '}
                through feature <Ref to={`issue:${q.feature}`} />
              </>
            )}{' '}
            · {relTime(q.createdAt, now)}
          </>
        }
        tag={MODULE_STATUS[q.status]}
        body={q.prompt}
        foot={[
          q.note === null ? null : `The feature added: ${q.note}`,
          q.answer === null ? null : `Answer: ${q.answer}`,
          q.gap === null ? null : `Gap: ${q.gap.label} — ${q.gap.line}`,
        ]}
      />
    ),
  };
}

function sourceItem(q: SourceAsk, now: number, modules: Map<number, string>): Item {
  const tag: [string, TagTone] =
    q.status === 'asking'
      ? ['asking', 'amber']
      : [q.answer ?? 'unknown', q.answer === 'yes' ? 'green' : q.answer === 'no' ? 'grey' : 'red'];
  return {
    key: `q${q.id}`,
    kind: 'source',
    at: q.askedAt,
    node: (
      <Row
        head={
          <>
            <Who owner={q.owner} modules={modules} /> asked <code>{specName(q.spec)}</code> · {relTime(q.askedAt, now)}
          </>
        }
        tag={tag}
        body={q.question}
        foot={[
          q.why === null ? null : `${q.why}${q.fromRecord ? ' (from the record)' : ''}`,
          q.quotes.length === 0 ? null : `Quoted: ${q.quotes.map((x) => `“${x.text}”`).join(' · ')}`,
          `Why it asked: ${q.reason}`,
        ]}
      />
    ),
  };
}

function readItem(r: Run, now: number, modules: Map<number, string>): Item {
  return {
    key: `r${r.id}`,
    kind: 'read',
    at: r.startedAt,
    node: (
      <Row
        head={
          <>
            <Who owner={r.owner} modules={modules} /> read <code>{specName(r.spec)}</code>
            {r.standing === null ? ' now' : ` (standing read #${r.standing})`} · {relTime(r.startedAt, now)}
          </>
        }
        tag={
          r.status === 'answered'
            ? [r.verdict ?? 'answered', r.verdict === 'fail' ? 'red' : 'green']
            : ['unknown', 'red']
        }
        body={r.summary}
        foot={[
          `${r.rowCount} rows${r.seen === null ? '' : `, ${r.seen} seen`}, ${r.ms} ms`,
          r.detail === null ? null : r.detail,
        ]}
      />
    ),
  };
}

function tally(page: SourceHistoryPage): string {
  const up = [...page.askedFeature.map((q) => q.status), ...page.askedModule.map((q) => q.status)];
  const count = (s: string) => up.filter((x) => x === s).length;
  return (
    `${page.askedFeature.length} asked a feature and ${page.askedModule.length} a module: ` +
    `${count('answered')} answered by their owner, ${count('passed_up')} passed to a module, ` +
    `${count('forwarded')} passed to you, ${count('open')} waiting. ` +
    `${page.askedSource.length} questions of a source, ${page.reads.length} reads.`
  );
}

/** What the supervisors asked up the chain and of the sources, and every read run for them, newest first. */
export function HistoryView({ now, owner }: { now: number; owner?: number }): JSX.Element {
  const { reading, failed } = usePolled(loaderFor(owner ?? null), REFRESH_MS);
  const [kind, setKind] = useState<Kind>('all');
  if (failed && reading === null) return <p className="empty">The history could not be read.</p>;
  if (reading === null) return <p className="empty">Reading the history…</p>;
  const modules = new Map(reading.modules.map((m) => [m.id, m.name]));
  const items = [
    ...reading.askedFeature.map((q) => featureItem(q, now)),
    ...reading.askedModule.map((q) => moduleItem(q, now, modules)),
    ...reading.askedSource.map((q) => sourceItem(q, now, modules)),
    ...reading.reads.map((r) => readItem(r, now, modules)),
  ]
    .filter((i) => kind === 'all' || i.kind === kind)
    .sort((a, b) => b.at.localeCompare(a.at));
  return (
    <div className="su">
      <div className="bp-strip">
        <span>
          {owner === undefined
            ? 'What the supervisors asked and read to find out what they needed: a goal’s question up to its feature or module and how it was settled, a question put to a source, and every read the harness ran.'
            : 'What this supervisor asked up the chain or was asked, and how each was settled; the questions it put to a source; and every read the harness ran for it.'}
        </span>
      </div>
      <p className="sf-faint">{tally(reading)}</p>
      <Segmented label="Kind" segments={KINDS} value={kind} onPick={setKind} />
      {items.length === 0 ? (
        <p className="empty">Nothing has been asked or read yet.</p>
      ) : (
        items.map((i) => <div key={i.key}>{i.node}</div>)
      )}
    </div>
  );
}
