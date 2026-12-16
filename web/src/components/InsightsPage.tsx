import { useState, type JSX, type ReactNode } from 'react';
import { api } from '../api.js';
import type { CockpitActions } from '../cockpit/actions.js';
import { usePolled, useNow } from '../hooks.js';
import type { InsightsPagePayload } from '../types.js';
import { Button } from './button.js';
import { FoldToggle } from './collapsible.js';
import { saveCsv } from './csv.js';
import { agentTime, dayMonth, money, ordinal } from './insightsText.js';
import { FineSection } from './insightsFine.js';
import { TrendsSection } from './insightsTrends.js';
import { ReviewSplitSection } from './insightsReview.js';
import { LABELS_ID, LabelsSection, type LabelDecideHandler } from './insightsLabels.js';
import { Ref } from './refs.js';
import { SupervisorsSection } from './insightsSupervisors.js';
import { LayersSection } from './insightsLayers.js';
import { OwnersSection } from './insightsOwners.js';
import { HowToRead, InsightsGroup } from './insightsGroup.js';
import { AdviceSection } from './insightsAdvice.js';
import { AsksSection } from './insightsAsks.js';
import { TriageSection } from './insightsTriage.js';
import { PrototypeSection } from './insightsPrototype.js';
import { TimeSection } from './insightsTime.js';
import { relTime } from './util.js';
import { parts, VitalTiles } from './insightsVitals.js';
import { findingAct, FindingsSection, type FindingActHandler } from './insightsFindings.js';
import { Page } from './Page.js';
import { Segmented } from './segmented.js';
import { FleetFaultsAndUse, PoolReading, poolBlurb } from './insightsPool.js';
import type { InsightsScope } from '../cockpit/place.js';

// → docs/spec/insights.md#the-page

type Reading = InsightsPagePayload['page'];
type PoolReadingData = InsightsPagePayload['pool'];
type Effort = Reading['effort'];
type RecordTable = Reading['records'][number];

const REFRESH_MS = 5 * 60_000;
const RECORD_ROWS = 50;

const loadInsights = (): Promise<InsightsPagePayload> => api.getInsights();

const SCOPES = [
  { value: 'fleet', label: 'This fleet' },
  { value: 'pool', label: 'Pool' },
] as const;

export function InsightsPage({ scope, actions }: { scope: InsightsScope; actions: CockpitActions }): JSX.Element {
  const { reading: payload, failed, reload } = usePolled(loadInsights, REFRESH_MS);
  const reading = payload?.page ?? null;
  const now = useNow(60_000);
  const onAct = findingAct(actions, reload, () =>
    document.getElementById(LABELS_ID)?.scrollIntoView({ behavior: 'smooth' }),
  );
  const onDecide: LabelDecideHandler = async (label, into) => {
    await api.decideLabel(label.question, label.name, into);
    reload();
  };
  const toggle = (
    <Segmented
      label="Whose week"
      usage="insights.filter"
      segments={SCOPES.map((s) => ({
        ...s,
        label: s.value === 'pool' && payload?.pool != null ? `Pool · ${payload.pool.fleets} fleets` : s.label,
      }))}
      value={scope}
      onPick={actions.setInsightsScope}
    />
  );
  if (reading !== null && scope === 'pool')
    return <PoolPage page={reading} pool={payload?.pool ?? null} toggle={toggle} />;
  if (reading !== null)
    return (
      <InsightsReading
        page={reading}
        pool={payload?.pool ?? null}
        toggle={toggle}
        now={now}
        onAct={onAct}
        onDecide={onDecide}
      />
    );
  return (
    <Page title="What should you change?" className="cn-ins">
      <p className="empty">{failed ? 'Insights could not be read.' : 'Counting the week…'}</p>
    </Page>
  );
}

function PoolPage({ page, pool, toggle }: { page: Reading; pool: PoolReadingData; toggle: ReactNode }): JSX.Element {
  return (
    <Page
      title="What should you change?"
      className="cn-ins cn-plainrefs"
      actions={toggle}
      blurb={
        pool === null
          ? 'Every fleet in the pool'
          : `${dayMonth(page.window.from)} – ${dayMonth(page.window.to)} · ${poolBlurb(pool)}`
      }
    >
      {pool === null ? (
        <p className="empty">
          This fleet is in no pool, or has not published yet. A pool is set up in lubbdubb.project.json, with a fleetId
          for each machine.
        </p>
      ) : (
        <PoolReading pool={pool} />
      )}
    </Page>
  );
}

function GlanceGroup({ vitals, pool }: { vitals: Reading['vitals']; pool: PoolReadingData }): JSX.Element {
  return (
    <InsightsGroup
      title="This week at a glance"
      why={`Five numbers that say whether work is shipping, gets checked, and isn't stuck waiting on you${pool === null ? '' : ", each with the pool's middle fleet beside it"}. Worse marks a number that slipped against the week before.`}
    >
      <VitalTiles vitals={vitals} pool={pool?.vitals ?? null} />
    </InsightsGroup>
  );
}

export function InsightsReading({
  page,
  pool = null,
  toggle,
  now,
  onAct,
  onDecide,
}: {
  page: Reading;
  pool?: PoolReadingData;
  toggle?: ReactNode;
  now: number;
  onAct: FindingActHandler;
  onDecide: LabelDecideHandler;
}): JSX.Element {
  return (
    <Page
      title="What should you change?"
      className="cn-ins cn-plainrefs"
      actions={toggle}
      blurb={`${dayMonth(page.window.from)} – ${dayMonth(page.window.to)} · against the week before · counted ${relTime(page.countedAt, now)}`}
    >
      <GlanceGroup vitals={page.vitals} pool={pool} />
      <InsightsGroup
        title="What to change"
        why="Problems LubbDubb counted from its own records, each with something you can do about it."
      >
        <FindingsSection findings={page.findings} now={now} onAct={onAct} />
        <LabelsSection
          labels={page.labels}
          asked={page.findings.some((f) => f.actions.some((a) => a.kind === 'labels'))}
          now={now}
          onDecide={onDecide}
        />
      </InsightsGroup>
      <InsightsGroup
        title="Are your asks worth your time?"
        why="Which kinds of ask you settle as suggested, and which wait longest on you. One you always settle as suggested may not need asking; a slow one is worth finding out why."
      >
        <AsksSection asks={page.asks} />
      </InsightsGroup>
      <FleetFaultsAndUse page={page} />
      <InsightsGroup
        title="Where the time and money went"
        why="Where agents spent the week, and how much of it was the work itself. The longest bar is where a fix saves the most."
      >
        <TimeSection time={page.time} />
        <EffortSection effort={page.effort} />
        <LayersSection layers={page.layers} />
      </InsightsGroup>
      <InsightsGroup
        title="Are the owners earning their keep?"
        why="Supervisors own goals, features, modules and the fleet. These show what each layer caught that the one below it missed, what it cost, and whether you took its advice."
      >
        <OwnersSection owners={page.owners} />
        <SupervisorsSection levels={page.supervisors} />
        <AdviceSection advice={page.advice} />
      </InsightsGroup>
      <InsightsGroup
        title="Is review looking in the right place?"
        why="Review should spend its attention where the faults are, and leave picky comments to the bots."
      >
        <ReviewSplitSection split={page.reviewSplit} />
        <TriageSection triage={page.triage} />
      </InsightsGroup>
      <InsightsGroup title="Is it getting better?" why="Longer views, to tell a bad week from a real change.">
        <PrototypeSection prototype={page.prototype} />
        <TrendsSection trends={page.trends} />
      </InsightsGroup>
      <InsightsGroup
        title="Nothing to do here"
        why="What was checked and held, and the raw rows behind every number above."
      >
        <FineSection fine={page.fine} beforeAfter={page.beforeAfter} />
        <RecordsSection records={page.records} />
      </InsightsGroup>
    </Page>
  );
}

interface Bar {
  key: string;
  name: ReactNode;
  agentMs: number;
  costUsd: number | null;
  tone: number;
}

function Bars({ title, bars }: { title: string; bars: readonly Bar[] }): JSX.Element {
  const max = Math.max(1, ...bars.map((b) => b.agentMs));
  return (
    <div className="cn-ins-card cn-ins-bars">
      <h4>{title}</h4>
      {bars.length === 0 && <p className="cn-ins-quiet">No agent time this week.</p>}
      {bars.map((bar) => (
        <div key={bar.key} className="cn-ins-row">
          <span className="cn-ins-nm">{bar.name}</span>
          <div className="cn-ins-track">
            <div className={`cn-ins-fill cn-ins-s${bar.tone}`} style={{ width: `${(bar.agentMs / max) * 100}%` }} />
          </div>
          <span className="cn-ins-n">
            {agentTime(bar.agentMs)}
            <small>{money(bar.costUsd)}</small>
          </span>
        </div>
      ))}
    </div>
  );
}

function goalBars(effort: Effort): Bar[] {
  const bars: Bar[] = effort.byGoal.map((g) => ({
    key: g.goal === null ? 'none' : String(g.goal),
    name:
      g.goal === null ? (
        'No goal'
      ) : (
        <>
          <Ref to={`issue:${g.goal}`} /> {g.title}
          {g.rank !== null && (
            <span className="cn-ins-rk" title={g.flagged ? 'You put it first' : 'Its place in the ranking'}>
              {ordinal(g.rank)}
              {g.flagged && ' ★'}
            </span>
          )}
        </>
      ),
    agentMs: g.agentMs,
    costUsd: g.costUsd,
    tone: 0,
  }));
  if (effort.rest !== null)
    bars.push({
      key: 'rest',
      name: `${effort.rest.goals} more`,
      agentMs: effort.rest.agentMs,
      costUsd: effort.rest.costUsd,
      tone: 3,
    });
  return bars;
}

const KIND_NAMES = { feature: 'New features', bug: 'Bug fixes', tech_debt: 'Tech debt', rework: 'Rework' } as const;
const KIND_TONES = { feature: 0, bug: 1, tech_debt: 2, rework: 3 } as const;

function EffortSection({ effort }: { effort: Effort }): JSX.Element {
  return (
    <section>
      <h3 className="cn-ins-h">
        Where the effort went{' '}
        <small>
          {parts(`${agentTime(effort.total.agentMs)} agent time`, money(effort.total.costUsd))}
          {effort.fallbackMs > 0 &&
            ` · ${agentTime(effort.fallbackMs)} of it counted from start to end, before running time was recorded`}
        </small>
      </h3>
      <HowToRead>
        Agent time by goal, by module and by kind of work. Check the top goals match what you ranked first. A large
        share of rework or bug fixes means work is being done twice.
      </HowToRead>
      <div className={effort.byModule === null ? 'cn-ins-grid2' : 'cn-ins-grid3'}>
        <Bars title="By goal" bars={goalBars(effort)} />
        {effort.byModule !== null && (
          <Bars
            title="By module"
            bars={effort.byModule.map((m) => ({
              key: m.module ?? 'none',
              name: m.module ?? 'no module',
              agentMs: m.agentMs,
              costUsd: m.costUsd,
              tone: 1,
            }))}
          />
        )}
        <Bars
          title="By kind of work"
          bars={effort.byKind.map((k) => ({
            key: k.kind,
            name: KIND_NAMES[k.kind],
            agentMs: k.agentMs,
            costUsd: k.costUsd,
            tone: KIND_TONES[k.kind],
          }))}
        />
      </div>
    </section>
  );
}

function RecordsSection({ records }: { records: readonly RecordTable[] }): JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <section>
      <div className="cn-ins-card cn-ins-records">
        <FoldToggle subject="insights" open={open} onToggle={setOpen} label="Records" logClose={false} />
        {open && (
          <div className="cn-ins-recs">
            {records.length === 0 && <p className="cn-ins-quiet">No records this week.</p>}
            {records.map((table) => (
              <RecordView key={table.key} table={table} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function RecordView({ table }: { table: RecordTable }): JSX.Element {
  const shown = table.rows.slice(0, RECORD_ROWS);
  return (
    <div className="cn-ins-rec">
      <div className="cn-ins-rec-head">
        <h4>{table.title}</h4>
        <span className="cn-ins-quiet">
          {table.rows.length > shown.length
            ? `the first ${shown.length} of ${table.rows.length} rows`
            : `${table.rows.length} rows`}
        </span>
        <Button
          ghost
          size="small"
          usage="insights.send"
          title={`Every row of ${table.title.toLowerCase()} as CSV`}
          onClick={() => saveCsv(`lubbdubb-${table.key}`, [table.columns, ...table.rows])}
        >
          .csv
        </Button>
      </div>
      <div className="cn-ins-scroll">
        <table className="cn-ins-table">
          <thead>
            <tr>
              {table.columns.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j} className={typeof cell === 'number' ? 'num' : undefined}>
                    {cell ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
