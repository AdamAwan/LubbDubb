import { Fragment, useState, type JSX } from 'react';
import { api } from '../api.js';
import { usePolled } from '../hooks.js';
import type { SourceHistoryPage } from '../types.js';
import { capital } from './FeedRows.js';
import { Card, CardHead } from './kit.js';
import { Ref } from './refs.js';
import { Segmented } from './segmented.js';
import { Tag, type TagTone } from './tag.js';
import { relTime } from './util.js';

// → docs/spec/source-reads.md#the-history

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
    <li className="hv-row">
      <header className="hv-head">
        <span>{head}</span>
        <Tag tone={tag[1]}>{tag[0]}</Tag>
      </header>
      <div className="hv-body">{body}</div>
      {lines.map((l) => (
        <p key={l} className="orc-dim">
          {l}
        </p>
      ))}
    </li>
  );
}

type Card = SourceHistoryPage['cards'][number];
type Step = { key: string; head: JSX.Element; lines: (string | null)[] };

function youSettled(card: Card | undefined, now: number): { step: Step; tag: [string, TagTone] } {
  if (card === undefined || card.status === 'open')
    return { step: { key: 'you', head: <>Waiting on you</>, lines: [] }, tag: ['Waiting on you', 'violet'] };
  const when = card.answeredAt === null ? '' : ` · ${relTime(card.answeredAt, now)}`;
  if (card.status === 'dismissed')
    return { step: { key: 'you', head: <>You dismissed it{when}</>, lines: [] }, tag: ['Dismissed by you', 'grey'] };
  return {
    step: {
      key: 'you',
      head: <>You answered{when}</>,
      lines: [card.response === null ? null : `Answer: ${card.response}`],
    },
    tag: ['Answered by you', 'green'],
  };
}

function moduleSteps(
  q: ModuleAsk,
  now: number,
  modules: Map<number, string>,
  cards: Map<string, Card>,
): { steps: Step[]; tag: [string, TagTone] } {
  const who = <Who owner={-q.module} modules={modules} />;
  if (q.status === 'open') return { steps: [], tag: ['Waiting on the module', 'amber'] };
  if (q.status === 'withdrawn') return { steps: [], tag: ['Withdrawn: its agent ended or was answered', 'grey'] };
  if (q.status === 'answered')
    return {
      steps: [
        {
          key: 'm-answer',
          head: (
            <>
              {who} answered{q.settledAt === null ? '' : ` · ${relTime(q.settledAt, now)}`}
            </>
          ),
          lines: [q.answer === null ? null : `Answer: ${q.answer}`],
        },
      ],
      tag: ['Answered by the module', 'green'],
    };
  const you = youSettled(q.escalationId === null ? undefined : cards.get(q.escalationId), now);
  return {
    steps: [
      {
        key: 'm-fwd',
        head: (
          <>
            {who} passed it to you{q.settledAt === null ? '' : ` · ${relTime(q.settledAt, now)}`}
          </>
        ),
        lines: [q.gap === null ? null : `Gap: ${q.gap.label} — ${q.gap.line}`],
      },
      you.step,
    ],
    tag: you.tag,
  };
}

function Thread({ steps, tag, body }: { steps: Step[]; tag: [string, TagTone]; body: string }): JSX.Element {
  const [first, ...rest] = steps;
  return (
    <li className="hv-row">
      <header className="hv-head">
        <span>{first?.head}</span>
        <Tag tone={tag[1]}>{tag[0]}</Tag>
      </header>
      <div className="hv-body">{body}</div>
      {first?.lines
        .filter((l): l is string => l !== null)
        .map((l) => (
          <p key={l} className="orc-dim">
            {l}
          </p>
        ))}
      {rest.length > 0 && (
        <ol className="hv-thread">
          {rest.map((s) => (
            <li key={s.key}>
              <span>{s.head}</span>
              {s.lines
                .filter((l): l is string => l !== null)
                .map((l) => (
                  <p key={l} className="orc-dim">
                    {l}
                  </p>
                ))}
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

/** Who a question was put to: the goal's feature, or its own supervisor where an agent of its asked. */
function ownerOf(q: FeatureAsk): { name: JSX.Element; waiting: [string, TagTone]; answered: string } {
  const own = q.feature === q.goal;
  return {
    name: own ? (
      <>Its supervisor</>
    ) : (
      <>
        Feature <Ref to={`issue:${q.feature}`} />
      </>
    ),
    waiting:
      q.status === 'withdrawn'
        ? ['Withdrawn: its agent ended or was answered', 'grey']
        : [own ? 'Waiting on its supervisor' : 'Waiting on the feature', 'amber'],
    answered: own ? 'Answered by its supervisor' : 'Answered by the feature',
  };
}

/** A goal's question and every hop it took up the chain, and how it was settled, as one thread. */
function featureThread(
  q: FeatureAsk,
  passed: ModuleAsk | undefined,
  now: number,
  modules: Map<number, string>,
  cards: Map<string, Card>,
): Item {
  const steps: Step[] = [
    {
      key: 'asked',
      head: (
        <>
          <Ref to={`issue:${q.goal}`} /> asked{' '}
          {q.feature === q.goal ? (
            'its supervisor'
          ) : (
            <>
              feature <Ref to={`issue:${q.feature}`} />
            </>
          )}{' '}
          · {relTime(q.createdAt, now)}
        </>
      ),
      lines: [`Why it asked: ${q.reason}`],
    },
  ];
  const settled = q.settledAt === null ? '' : ` · ${relTime(q.settledAt, now)}`;
  const feature = <Ref to={`issue:${q.feature}`} />;
  const owner = ownerOf(q);
  let tag = owner.waiting;
  if (q.status === 'answered') {
    steps.push({
      key: 'f-answer',
      head: (
        <>
          {owner.name} answered{settled}
        </>
      ),
      lines: [q.answer === null ? null : `Answer: ${q.answer}`],
    });
    tag = [owner.answered, 'green'];
  } else if (q.status === 'forwarded') {
    steps.push({
      key: 'f-fwd',
      head: (
        <>
          {owner.name} passed it to you{settled}
        </>
      ),
      lines: [],
    });
    const you = youSettled(q.escalationId === null ? undefined : cards.get(q.escalationId), now);
    steps.push(you.step);
    tag = you.tag;
  } else if (q.status === 'passed_up') {
    steps.push({
      key: 'f-up',
      head: (
        <>
          Feature {feature} passed it to{' '}
          {passed === undefined ? 'its module' : <Who owner={-passed.module} modules={modules} />}
          {settled}
        </>
      ),
      lines: [passed?.note == null ? null : `The feature added: ${passed.note}`],
    });
    if (passed === undefined) tag = ['Passed to the module', 'blue'];
    else {
      const up = moduleSteps(passed, now, modules, cards);
      steps.push(...up.steps);
      tag = up.tag;
    }
  }
  return { key: `f${q.id}`, kind: 'up', at: q.createdAt, node: <Thread steps={steps} tag={tag} body={q.prompt} /> };
}

/** A module question with no goal question listed to hang it on: a feature's own, or one whose start fell off the page. */
function moduleThread(q: ModuleAsk, now: number, modules: Map<number, string>, cards: Map<string, Card>): Item {
  const up = moduleSteps(q, now, modules, cards);
  const asked: Step = {
    key: 'asked',
    head: (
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
    ),
    lines: [`Why it asked: ${q.reason}`, q.note === null ? null : `The feature added: ${q.note}`],
  };
  return {
    key: `m${q.id}`,
    kind: 'up',
    at: q.createdAt,
    node: <Thread steps={[asked, ...up.steps]} tag={up.tag} body={q.prompt} />,
  };
}

function upItems(page: SourceHistoryPage, now: number, modules: Map<number, string>): Item[] {
  const cards = new Map(page.cards.map((c) => [c.id, c]));
  const byFrom = new Map(page.askedModule.flatMap((m) => (m.fromQuestion === null ? [] : [[m.fromQuestion, m]])));
  const listed = new Set(page.askedFeature.map((f) => f.id));
  return [
    ...page.askedFeature.map((f) => featureThread(f, byFrom.get(f.id), now, modules, cards)),
    ...page.askedModule
      .filter((m) => m.fromQuestion === null || !listed.has(m.fromQuestion))
      .map((m) => moduleThread(m, now, modules, cards)),
  ];
}

function sourceItem(q: SourceAsk, now: number, modules: Map<number, string>): Item {
  const tag: [string, TagTone] =
    q.status === 'asking'
      ? ['Asking', 'amber']
      : [capital(q.answer ?? 'unknown'), q.answer === 'yes' ? 'green' : q.answer === 'no' ? 'grey' : 'red'];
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
            ? [capital(r.verdict ?? 'answered'), r.verdict === 'fail' ? 'red' : 'green']
            : ['Unknown', 'red']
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
    `${count('forwarded')} passed to you, ${count('open')} waiting, ${count('withdrawn')} withdrawn. ` +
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
    ...upItems(reading, now, modules),
    ...reading.askedSource.map((q) => sourceItem(q, now, modules)),
    ...reading.reads.map((r) => readItem(r, now, modules)),
  ]
    .filter((i) => kind === 'all' || i.kind === kind)
    .sort((a, b) => b.at.localeCompare(a.at));
  return (
    <Card className="orc-card">
      <CardHead title="History">
        <Segmented label="Kind" segments={KINDS} value={kind} onPick={setKind} />
      </CardHead>
      <p className="cn-ins-read">
        {owner === undefined
          ? 'What the supervisors asked and read to find out what they needed: a goal’s question up to its feature or module and how it was settled, a question put to a source, and every read the harness ran.'
          : 'What this supervisor asked up the chain or was asked, and how each was settled; the questions it put to a source; and every read the harness ran for it.'}{' '}
        {tally(reading)}
      </p>
      {items.length === 0 ? (
        <p className="orc-empty">Nothing has been asked or read yet.</p>
      ) : (
        <ul className="hv-rows">
          {items.map((i) => (
            <Fragment key={i.key}>{i.node}</Fragment>
          ))}
        </ul>
      )}
    </Card>
  );
}
