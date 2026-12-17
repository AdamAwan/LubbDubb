import type { JSX, ReactNode } from 'react';
import { api } from '../api.js';
import { getAutonomy, sendBackPass, setSwitch, spotChecked } from '../apiAutonomy.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { InsightsKind, InsightsQuestion, InsightsScope } from '../cockpit/place.js';
import { usePolled, useNow } from '../hooks.js';
import type { AutonomyPayload, InsightsPagePayload } from '../types.js';
import { QuestionPage } from './insightsDrill.js';
import { findingAct, type FindingActHandler } from './insightsFindings.js';
import { KindPage } from './insightsKindPage.js';
import { LABELS_ID, type LabelDecideHandler } from './insightsLabels.js';
import { InsightsLanding } from './insightsLanding.js';
import { PoolReading, poolBlurb } from './insightsPool.js';
import type { AutonomyHandlers, InsightsNav } from './insightsQuestion.js';
import { dayMonth } from './insightsText.js';
import { Page } from './Page.js';
import { Segmented } from './segmented.js';
import { relTime } from './util.js';

// → docs/spec/insights.md#the-page

type Reading = InsightsPagePayload['page'];
type PoolReadingData = InsightsPagePayload['pool'];

const REFRESH_MS = 5 * 60_000;
const TITLE = 'What should you change?';

const loadInsights = (): Promise<InsightsPagePayload> => api.getInsights();
const loadAutonomy = (): Promise<AutonomyPayload> => getAutonomy();

const SCOPES = [
  { value: 'fleet', label: 'This fleet' },
  { value: 'pool', label: 'Pool' },
] as const;

function autonomyHandlers(reload: () => void): AutonomyHandlers {
  const then = async (write: Promise<unknown>): Promise<void> => {
    await write;
    reload();
  };
  return {
    setSwitch: (kind, signOff, state) => then(setSwitch({ kind, signOff, state })),
    spotChecked: (seen) => then(spotChecked({ seen })),
    sendBack: (id, note) => then(sendBackPass(id, { note })),
  };
}

export function InsightsPage({
  scope,
  question,
  kind,
  actions,
}: {
  scope: InsightsScope;
  question: InsightsQuestion | null;
  kind: InsightsKind | null;
  actions: CockpitActions;
}): JSX.Element {
  const { reading: payload, failed, reload } = usePolled(loadInsights, REFRESH_MS);
  const autonomy = usePolled(loadAutonomy, REFRESH_MS);
  const reading = payload?.page ?? null;
  const now = useNow(60_000);
  const onAct = findingAct(actions, reload, () => {
    actions.openInsightsQuestion('time');
    setTimeout(() => document.getElementById(LABELS_ID)?.scrollIntoView({ behavior: 'smooth' }), 0);
  });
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
        autonomy={autonomy.reading}
        toggle={toggle}
        now={now}
        question={question}
        kind={kind}
        nav={{ openQuestion: actions.openInsightsQuestion, openKind: actions.openInsightsKind }}
        onAct={onAct}
        onDecide={onDecide}
        handlers={autonomyHandlers(autonomy.reload)}
      />
    );
  return (
    <Page title={TITLE} className="cn-ins">
      <p className="empty">{failed ? 'Insights could not be read.' : 'Counting the week…'}</p>
    </Page>
  );
}

function PoolPage({ page, pool, toggle }: { page: Reading; pool: PoolReadingData; toggle: ReactNode }): JSX.Element {
  return (
    <Page
      title={TITLE}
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

/** This fleet's reading: the landing, one question's drill-down, or one kind of work's page. */
export function InsightsReading({
  page,
  pool = null,
  autonomy = null,
  toggle,
  now,
  question = null,
  kind = null,
  nav,
  onAct,
  onDecide,
  handlers,
}: {
  page: Reading;
  pool?: PoolReadingData;
  autonomy?: AutonomyPayload | null;
  toggle?: ReactNode;
  now: number;
  question?: InsightsQuestion | null;
  kind?: InsightsKind | null;
  nav: InsightsNav;
  onAct: FindingActHandler;
  onDecide: LabelDecideHandler;
  handlers: AutonomyHandlers;
}): JSX.Element {
  return (
    <Page
      title={TITLE}
      className="cn-ins cn-plainrefs"
      actions={toggle}
      blurb={`${dayMonth(page.window.from)} – ${dayMonth(page.window.to)} · against the week before · counted ${relTime(page.countedAt, now)}`}
    >
      {kind !== null ? (
        <KindPage kind={kind} page={page} autonomy={autonomy} now={now} nav={nav} handlers={handlers} />
      ) : question !== null ? (
        <QuestionPage
          question={question}
          page={page}
          pool={pool}
          now={now}
          nav={nav}
          onAct={onAct}
          onDecide={onDecide}
        />
      ) : (
        <InsightsLanding page={page} autonomy={autonomy} now={now} nav={nav} onAct={onAct} />
      )}
    </Page>
  );
}
