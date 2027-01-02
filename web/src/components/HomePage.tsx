import type { JSX, ReactNode } from 'react';
import { api } from '../api.js';
import type { CockpitActions, ConsoleTab } from '../cockpit/actions.js';
import { usePolled } from '../hooks.js';
import type { CockpitView } from '../view/viewModel.js';
import { homeAttention, quickAsks, type AttentionItem } from '../view/home.js';
import type { NeedRow } from '../view/needsYou.js';
import { NeedsBand } from '../console/NeedsBand.js';
import { supervisorTally } from '../view/orchestrator.js';
import { prsOnYou } from '../view/prsOnYou.js';
import { isUrgent } from '../view/needsYou.js';
import { plural } from '../view/plural.js';
import { untriagedCount } from '../worldBuckets.js';
import { BareButton } from './button.js';
import { Card, CardHead } from './kit.js';
import { aheadOf } from './FeedRows.js';
import { findingAct, FindingView } from './insightsFindings.js';
import { VitalTiles } from './insightsVitals.js';
import { Ref } from './refs.js';
import { StandupView } from './StandupView.js';
import { Tag } from './tag.js';
import { Page } from '../components/Page.js';
import { HomeTown } from '../town/HomeTown.js';
import { HomeGreeter } from './HomeGreeter.js';

// → docs/spec/needs-you.md#home

const INSIGHTS_MS = 5 * 60_000;
const HOME_FINDINGS = 2;

const loadInsights = () => api.getInsights().then((payload) => payload.page);

function open(item: AttentionItem, actions: CockpitActions): void {
  if (item.open.kind === 'ask') actions.openAsk(item.open.id);
  else if (item.open.kind === 'supervisor') actions.filterFeed(item.open.key);
  else actions.openTab('needs');
}

function Attention({
  view,
  actions,
  needs,
}: {
  view: CockpitView;
  actions: CockpitActions;
  needs: readonly NeedRow[];
}): JSX.Element {
  const quickOnly = view.needsYou.length > needs.length;
  const items = homeAttention(needs, view.state.supervisor);
  return (
    <Card>
      <CardHead title="Look at these first" note="most pressing first" />
      {items.length === 0 ? (
        <p className="home-empty">{quickOnly ? 'Nothing but the quick asks below.' : 'Nothing is waiting on you.'}</p>
      ) : (
        <ul className="home-attn">
          {items.map((item) => (
            <li key={item.key}>
              <span className="cn-refs">{item.goalRef !== null && <Ref to={item.goalRef} />}</span>
              <BareButton usage="home.open" className="home-attn-what" onClick={() => open(item, actions)}>
                <span className="home-attn-title">{item.title}</span>
                {item.detail !== null && <span className="home-attn-detail">{item.detail}</span>}
              </BareButton>
              <Tag tone={item.tone} fill={item.tone === 'red'}>
                {item.passesOnAt === null
                  ? item.label
                  : `${item.label} · passes on ${aheadOf(item.passesOnAt, view.now)}`}
              </Tag>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function RattleThrough({
  quick,
  view,
  actions,
}: {
  quick: readonly NeedRow[];
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element | null {
  if (quick.length === 0) return null;
  return (
    <Card>
      <CardHead title="Rattle through" note={`${plural(quick.length, 'quick ask')} · one press each`} />
      <div className="home-quick">
        {quick.map((row) => (
          <NeedsBand key={row.id} row={row} view={view} actions={actions} line />
        ))}
      </div>
    </Card>
  );
}

function Tile({
  tab,
  label,
  children,
  actions,
}: {
  tab: ConsoleTab;
  label: string;
  children: ReactNode;
  actions: CockpitActions;
}): JSX.Element {
  return (
    <BareButton usage="home.open" className="home-tile" onClick={() => actions.openTab(tab)}>
      <span className="home-tile-label">{label}</span>
      <span className="home-tile-value">{children}</span>
      <span className="home-tile-go" aria-hidden="true">
        →
      </span>
    </BareButton>
  );
}

function Glance({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const urgent = view.needsYou.filter(isUrgent).length;
  const tally = supervisorTally(view.state.supervisor);
  const prs = prsOnYou(view.state.world.pullRequests).length;
  const untriaged = untriagedCount(view.state.world.issues, view.state.config.watchLabel);
  return (
    <Card>
      <CardHead title="At a glance" />
      <div className="home-tiles">
        <Tile tab="needs" label="Needs you" actions={actions}>
          <b>{view.needsYou.length}</b> {view.needsYou.length === 1 ? 'ask' : 'asks'}
          {urgent > 0 && <small className="home-bad"> · {urgent} urgent</small>}
        </Tile>
        <Tile tab="prs" label="PRs waiting on you" actions={actions}>
          <b>{prs}</b>
        </Tile>
        <Tile tab="needs" label="Agents" actions={actions}>
          <b>{view.live.length}</b> {view.live.length === 1 ? 'agent' : 'agents'} out
        </Tile>
        <Tile tab="feed" label="Orchestrator" actions={actions}>
          <b>{tally.waking}</b> waking
          {tally.failing > 0 && <small className="home-bad"> · {tally.failing} failing</small>}
        </Tile>
        <Tile tab="tickets" label="Tickets" actions={actions}>
          <b>{untriaged}</b> untriaged
        </Tile>
        <Tile tab="inbox" label="Sources" actions={actions}>
          <small>Inbox · Signals · Reads</small>
        </Tile>
      </div>
    </Card>
  );
}

function Insights({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const { reading, failed, reload } = usePolled(loadInsights, INSIGHTS_MS);
  const onAct = findingAct(actions, reload, () => actions.openInsights());
  const change = reading?.beforeAfter[0] ?? null;
  return (
    <Card>
      <CardHead title="What should you change?" note="from Insights · the last seven days">
        <BareButton usage="home.open" className="home-more" onClick={() => actions.openInsights()}>
          All insights ›
        </BareButton>
      </CardHead>
      {reading === null ? (
        <p className="home-empty">{failed ? 'Insights could not be read.' : 'Counting the week…'}</p>
      ) : (
        <div className="home-ins">
          <VitalTiles vitals={reading.vitals} />
          {reading.findings.length === 0 ? (
            <p className="home-empty">Nothing to change this week.</p>
          ) : (
            <div>
              {reading.findings.slice(0, HOME_FINDINGS).map((finding) => (
                <FindingView key={finding.subject} finding={finding} now={view.now} onAct={onAct} />
              ))}
            </div>
          )}
          {change !== null && (
            <p className="home-change">
              <b>{change.status === 'held' ? 'A change you made held' : 'Checking a change you made'}</b> —{' '}
              {change.line}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}

/** Where the cockpit opens: what deserves the operator's attention today, across every tab. */
export function HomePage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const { quick, rest } = quickAsks(view.needsYou, view.state);
  const other = homeAttention([], view.state.supervisor).length > 0;
  return (
    <Page
      title="Home"
      className="home"
      count={`${plural(view.live.length, 'agent')} out · ${plural(view.needsYou.length, 'ask')} waiting on you`}
    >
      <HomeGreeter view={view} other={other} />
      <Attention view={view} actions={actions} needs={rest} />
      <RattleThrough quick={quick} view={view} actions={actions} />
      <div className="home-split">
        <StandupView now={view.now} />
        <Glance view={view} actions={actions} />
      </div>
      <Insights view={view} actions={actions} />
      {view.state.town !== null && <HomeTown town={view.state.town} actions={actions} />}
    </Page>
  );
}
