import { useState, type JSX } from 'react';
import type { OutcomeModule, OutcomeModules, OutcomeNode, OutcomeRow, OutcomesPage as Reading } from '../types.js';
import { getOutcomes, readOutcomesNow } from '../apiOutcomes.js';
import { usePolled } from '../hooks.js';
import { AsyncButton } from './AsyncButton.js';
import { relTime } from './util.js';
import { capitalise } from '../view/capitalise.js';
import { plural } from '../view/plural.js';
import { Button } from './button.js';
import { Ref } from './refs.js';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import { Card, CardHead } from './kit.js';
import { Tag } from './tag.js';
import { Page } from './Page.js';

// → docs/spec/outcomes.md#in-the-cockpit

const REFRESH_MS = 5 * 60_000;

const KIND_LABEL: Record<OutcomeNode['kind'], string> = {
  outcome: 'Outcome',
  group: 'Group',
  opportunity: 'Opportunity',
  solution: 'Solution',
  assumption: 'Assumption',
  experiment: 'Experiment',
};

const GAP_LABEL: Record<Reading['gaps'][number]['kind'], string> = {
  'no-reading': 'No reading',
  'no-work': 'No work',
  'no-why': 'No why',
};

export function OutcomesPage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  if (!view.state.config.outcomes)
    return (
      <Page title="Outcomes">
        <p className="muted">
          The Outcomes tab is off. Set <code>outcomesPage</code> to turn it on.
        </p>
      </Page>
    );
  return <OutcomesReading view={view} actions={actions} />;
}

function OutcomesReading({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const { reading, failed, reload } = usePolled(getOutcomes, REFRESH_MS);
  const [refused, setRefused] = useState<string | null>(null);
  const readNow = (
    <AsyncButton
      usage="outcomes-tab.refresh"
      size="small"
      tone="secondary"
      onRefused={setRefused}
      onClick={() => {
        setRefused(null);
        return readOutcomesNow().then(reload);
      }}
    >
      Read now
    </AsyncButton>
  );
  const said = refused === null ? null : <p className="oc-refused">{refused}</p>;
  if (reading === null || reading.status !== 'answered')
    return (
      <Page title="Outcomes" actions={reading === null ? undefined : readNow}>
        <p className="empty">{unreadText(reading, failed)}</p>
        {said}
      </Page>
    );
  const byId = new Map(reading.nodes.map((n) => [n.id, n]));
  const outcomes = reading.trees.map((t) => byId.get(t.outcome)).filter((n): n is OutcomeNode => n !== undefined);
  const tree = reading.trees.find((t) => t.outcome === view.outcome) ?? reading.trees[0] ?? null;
  return (
    <Page title="Outcomes" count={outcomes.length} blurb={blurbOf(reading, view.now)} actions={readNow}>
      {said}
      <OutcomeChips outcomes={outcomes} on={tree?.outcome ?? null} actions={actions} />
      <div className="oc-cols">
        <div className="oc-main">
          {tree !== null && byId.has(tree.outcome) && (
            <OutcomeHead outcome={byId.get(tree.outcome)!} modules={tree.modules} />
          )}
          <Card className="oc-card">
            <CardHead title="Tree, as the vault keeps it" />
            {tree === null || tree.rows.length <= 1 ? (
              <p className="empty">
                {tree === null ? 'The vault names no outcome.' : 'Nothing hangs off this outcome yet.'}
              </p>
            ) : (
              <Rows rows={tree.rows.slice(1)} byId={byId} shift={1} />
            )}
            {reading.loose.length > 0 && (
              <>
                <h3 className="oc-sub">Not placed yet</h3>
                <Rows rows={reading.loose} byId={byId} shift={0} />
              </>
            )}
          </Card>
        </div>
        <Gaps gaps={reading.gaps} />
      </div>
    </Page>
  );
}

function unreadText(reading: Reading | null, failed: boolean): string {
  if (reading === null) return failed ? 'The Outcomes reading could not be fetched.' : 'Reading the research vault…';
  const lead =
    reading.status === 'missing' ? 'No research vault is read here.' : 'The research vault could not be read.';
  return reading.detail === null ? lead : `${lead} ${reading.detail}`;
}

function blurbOf(reading: Reading, now: number): string {
  return [
    `From the project’s research-tree script, read ${reading.readAt === null ? 'never' : relTime(reading.readAt, now)}`,
    reading.seen === null ? null : `${String(reading.seen)} notes`,
    copies(reading.nodes),
    reading.dropped > 0 ? `${plural(reading.dropped, 'row')} could not be read` : null,
  ]
    .filter((p) => p !== null)
    .join(' · ');
}

function OutcomeChips({
  outcomes,
  on,
  actions,
}: {
  outcomes: OutcomeNode[];
  on: string | null;
  actions: CockpitActions;
}): JSX.Element | null {
  if (outcomes.length < 2) return null;
  return (
    <div className="oc-chips" role="group" aria-label="Outcome">
      {outcomes.map((o) => (
        <Button
          key={o.id}
          size="small"
          ghost={o.id !== on}
          aria-pressed={o.id === on}
          usage="outcomes-tab.filter"
          onClick={() => actions.pickOutcome(o.id)}
        >
          {o.title}
          {o.metric?.script == null && ' · no reading'}
        </Button>
      ))}
    </div>
  );
}

function Gaps({ gaps }: { gaps: Reading['gaps'] }): JSX.Element {
  return (
    <Card className="oc-card oc-gaps">
      <CardHead title="Gaps" count={gaps.length} />
      {gaps.length === 0 ? (
        <p className="empty">None: every outcome is read, every solution links work, and every Feature is reached.</p>
      ) : (
        <ul>
          {gaps.map((g) => (
            <li key={`${g.kind}:${g.node ?? ''}:${String(g.ticket ?? '')}`}>
              <Tag tone="amber">{GAP_LABEL[g.kind]}</Tag>
              <span>{g.text}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function OutcomeHead({ outcome, modules }: { outcome: OutcomeNode; modules: OutcomeModules | null }): JSX.Element {
  const facts = [
    outcome.metric?.owner == null ? null : `Owner: ${outcome.metric.owner}`,
    outcome.status === null ? null : `status: ${outcome.status}`,
    outcome.updated === null ? null : `updated ${outcome.updated}`,
  ].filter((f) => f !== null);
  return (
    <Card className="oc-card">
      <CardHead title={outcome.title} note={['Outcome', ...facts].join(' · ')}>
        {outcome.link === null ? undefined : <NoteLink href={outcome.link} />}
      </CardHead>
      <p className="oc-meta">
        {outcome.metric === null
          ? 'No metric is written down.'
          : `Metric, as the team wrote it: “${outcome.metric.text}”.`}{' '}
        {outcome.metric?.script == null ? (
          <Tag tone="amber">No reading</Tag>
        ) : (
          <>
            Read by <code>{outcome.metric.script}</code>.
          </>
        )}
      </p>
      {modules !== null && <p className="oc-meta">{modulesText(modules)}</p>}
    </Card>
  );
}

function Rows({
  rows,
  byId,
  shift,
}: {
  rows: OutcomeRow[];
  byId: Map<string, OutcomeNode>;
  shift: number;
}): JSX.Element {
  return (
    <ol className="oc-rows">
      {rows.map((row, i) => {
        const indent = { paddingLeft: `${String((row.depth - shift) * 24)}px` };
        const node = row.id === null ? undefined : byId.get(row.id);
        if (node === undefined)
          return (
            <li key={`empty:${String(i)}`} className="oc-row" style={indent}>
              <span className="oc-meta">{row.empty}</span>
            </li>
          );
        return (
          <li key={`${node.id}:${String(i)}`} className="oc-row" style={indent}>
            <span className="oc-kind">{KIND_LABEL[node.kind]}</span>
            <div className="oc-node">
              <div className="oc-line">
                <span className={node.kind === 'group' ? 'oc-name oc-quiet' : 'oc-name'}>{node.title}</span>
                {node.label !== null && <span className="oc-meta">“{node.label}” in the vault</span>}
              </div>
              <div className="oc-meta">{capitalise(nodeFacts(node, row))}</div>
              <div className="oc-line oc-meta">
                {node.tickets.map((t) => (
                  <span key={t.number}>
                    <Ref to={`issue:${String(t.number)}`} />
                    {t.level !== null && ` ${t.level}`}
                    {t.title !== null && ` · ${t.title}`}
                    {t.covers > 0 && ` · covers ${String(t.covers)}`}
                    {t.module !== null && ` · ${moduleText(t.module)}`}
                  </span>
                ))}
                {node.files > 1 && <span>{node.files} files, counted once</span>}
                {row.alsoUnder.map((p) => (
                  <span key={p.id}>
                    also under “{p.title}”{p.fit === null ? '' : ` · fit: ${p.fit}`}
                  </span>
                ))}
                {node.link !== null && <NoteLink href={node.link} />}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function moduleText(m: OutcomeModule): string {
  if (!m.known) return 'module not known';
  return m.name === null ? 'In no module' : `module: ${m.name}`;
}

function modulesText(m: OutcomeModules): string {
  const parts = [
    m.names.length === 0 ? null : `Its tickets fall in ${m.names.join(', ')}`,
    m.inNoModule === 0 ? null : `${plural(m.inNoModule, 'ticket')} in no module`,
    m.notKnown === 0 ? null : `${plural(m.notKnown, 'ticket')} whose module is not known`,
  ].filter((p) => p !== null);
  return parts.length === 0 ? 'No tickets, so no modules.' : `${parts.join(' · ')}.`;
}

function NoteLink({ href }: { href: string }): JSX.Element {
  return (
    <a className="oc-note-link" href={href}>
      Open the note
    </a>
  );
}

function nodeFacts(node: OutcomeNode, row: OutcomeRow): string {
  const facts = [
    node.kind === 'group' ? 'Orders the tree. Never treated as work.' : null,
    node.status,
    node.updated === null ? null : `updated ${node.updated}`,
    row.fit === null ? null : `fit: ${row.fit}`,
  ];
  return facts.filter((f) => f !== null).join(' · ');
}

function copies(nodes: readonly OutcomeNode[]): string | null {
  const n = nodes.filter((node) => node.files > 1).length;
  return n === 0 ? null : `${plural(n, 'conflict copy', 'conflict copies')} counted once`;
}
