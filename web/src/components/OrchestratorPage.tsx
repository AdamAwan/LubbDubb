import type { JSX, ReactNode } from 'react';
import { Progress } from '@mantine/core';
import type { CockpitActions } from '../cockpit/actions.js';
import type { OrchView } from '../cockpit/orchPlace.js';
import type { CockpitDecision, GoalSupervisorLine, OfferedMove, SupervisorLine, SupervisorSection } from '../types.js';
import type { CockpitView } from '../view/viewModel.js';
import {
  cycleSummaries,
  refusedSince,
  supervisorTally,
  waitingOffers,
  wakeQueue,
  wakeState,
  type CycleSummary,
  type WakeQueueState,
} from '../view/orchestrator.js';
import { plural } from '../view/plural.js';
import { WakeBudgetCard, wakesLeft } from './WakeBudgetCard.js';
import { BareButton, Button } from './button.js';
import { Card, CardHead } from './kit.js';
import { Segmented, SupervisorLinks } from './segmented.js';
import { TraceView } from './TraceView.js';
import { SupervisorTreeNav } from './supervisorTreeNav.js';
import { FeedPage } from './FeedPage.js';
import { HeadRow } from './panel.js';
import { aheadOf, capital, FeedKindMark, moveWords } from './FeedRows.js';
import { Ref } from './refs.js';
import { FeatureSupervisorCard } from './featureSupervisorCard.js';
import { ModuleSupervisorCard } from './moduleSupervisorCard.js';
import { Tag, type TagTone } from './tag.js';
import { age, relTime } from './util.js';
import { Page } from '../components/Page.js';

// → docs/spec/feed.md#the-orchestrator-tab

const VIEW_LABEL: Record<Exclude<OrchView, 'trace'>, string> = {
  cycles: 'Cycles',
  feed: 'Feed',
};
const ORCH_VIEWS = Object.keys(VIEW_LABEL) as Exclude<OrchView, 'trace'>[];

const HOUR_MS = 3_600_000;

const OUTCOME_TONE: Record<CockpitDecision['outcome'], TagTone> = {
  executed: 'green',
  deferred: 'amber',
  rejected: 'red',
  skipped: 'grey',
};

const OUTCOME_LABEL: Record<CockpitDecision['outcome'], string> = {
  executed: 'Ran',
  deferred: 'Waited',
  rejected: 'Refused',
  skipped: 'Skipped',
};

const QUEUE_WORDS: Record<WakeQueueState, { tone: TagTone; label: string }> = {
  waking: { tone: 'blue', label: 'Waking now' },
  failing: { tone: 'red', label: 'Wakes failing' },
  'over-budget': { tone: 'amber', label: 'Over its hourly budget' },
  queued: { tone: 'grey', label: 'Waiting for a turn' },
};

function Reading({ label, value, sub, share }: { label: string; value: ReactNode; sub: string; share?: number }) {
  return (
    <Card className="orc-reading">
      <span className="orc-dim">{label}</span>
      <span className="orc-reading-value">
        {value} <small>{sub}</small>
      </span>
      {share !== undefined && (
        <Progress value={Math.min(100, Math.round(share * 100))} color="blue" size={4} aria-hidden="true" />
      )}
    </Card>
  );
}

function Readings({ view }: { view: CockpitView }): JSX.Element {
  const { supervisor, config, upcoming } = view.state;
  const tally = supervisorTally(supervisor);
  const cap = config.maxConcurrentAgents;
  const picks = supervisor.supervisors.reduce((n, s) => n + s.pendingPicks, 0);
  const offers = waitingOffers(upcoming?.offered ?? []);
  const oldest = offers[0]?.since ?? null;
  const { budget } = supervisor;
  return (
    <div className="orc-readings">
      <Reading
        label="Worker slots"
        value={view.live.length}
        sub={`of ${cap} busy`}
        share={cap === 0 ? 0 : view.live.length / cap}
      />
      <Reading
        label="Supervisor turns running"
        value={tally.waking}
        sub={`of ${budget.maxWakes} at once`}
        share={tally.waking / Math.max(1, budget.maxWakes)}
      />
      <Reading label="Supervisor wakes left" {...wakesLeft(budget, view.now)} />
      <Reading label="Picks waiting to run" value={picks} sub={picks === 1 ? 'pick' : 'picks'} />
      <Reading
        label="Offered, not picked"
        value={offers.length}
        sub={oldest === null ? 'moves' : `oldest ${age(oldest, view.now)}`}
      />
    </div>
  );
}

function CycleBars({
  cycles,
  open,
  onOpen,
}: {
  cycles: readonly CycleSummary[];
  open: string | null;
  onOpen: (id: string) => void;
}): JSX.Element {
  const shown = cycles.slice(0, 40).reverse();
  const most = Math.max(1, ...shown.map((c) => c.decisions.length));
  return (
    <div className="orc-bars" role="group" aria-label="Recent cycles, oldest to newest">
      {shown.map((c) => (
        <BareButton
          key={c.cycleId}
          usage="feed.expand"
          className={['orc-bar', c.cycleId === open ? 'cn-on' : '', c.deferred > 0 ? 'orc-bar-held' : '']
            .filter(Boolean)
            .join(' ')}
          aria-pressed={c.cycleId === open}
          title={`${c.cycleId}: ${c.executed} ran, ${c.deferred} waited, ${c.rejected} refused, ${c.skipped} skipped`}
          onClick={() => onOpen(c.cycleId)}
        >
          <i style={{ height: `${Math.max(8, Math.round((c.decisions.length / most) * 100))}%` }} />
        </BareButton>
      ))}
    </div>
  );
}

/** `cycle-104` reads _Cycle 104_; an act outside a cycle keeps its own id. */
function cycleName(id: string): string {
  return /^cycle-/.test(id) ? `Cycle ${id.slice('cycle-'.length)}` : id;
}

function CycleTable({
  cycle,
  now,
  onTrace,
}: {
  cycle: CycleSummary;
  now: number;
  onTrace: (of: string) => void;
}): JSX.Element {
  return (
    <Card className="orc-card">
      <CardHead
        title={cycleName(cycle.cycleId)}
        note={`${relTime(cycle.at, now)} · ${cycle.executed} ran · ${cycle.deferred} waited · ${cycle.rejected} refused · ${cycle.skipped} skipped`}
      />
      <div className="cn-ins-scroll">
        <table className="cn-ins-table orc-cycle">
          <thead>
            <tr>
              <th>Result</th>
              <th>Move</th>
              <th>On</th>
              <th>Rule</th>
              <th>What happened</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {cycle.decisions.map((d) => (
              <tr key={d.id}>
                <td>
                  <Tag tone={OUTCOME_TONE[d.outcome]} fill={d.outcome === 'executed'}>
                    {OUTCOME_LABEL[d.outcome]}
                  </Tag>
                </td>
                <td>
                  {d.action.reason}
                  <div className="orc-dim" title={d.action.type}>
                    {moveWords(d.action.type)}
                  </div>
                </td>
                <td>{d.subjectRef === null ? '—' : <Ref to={d.subjectRef} />}</td>
                <td className="orc-dim" title={d.rule ?? undefined}>
                  {d.rule === null ? '—' : moveWords(d.rule)}
                </td>
                <td className="orc-dim">{d.detail}</td>
                <td>
                  <Button size="small" ghost usage="orchestrator.open" onClick={() => onTrace(`decision:${d.id}`)}>
                    Trace
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function UpNext({ view }: { view: CockpitView }): JSX.Element {
  const items = view.state.upcoming?.items ?? [];
  return (
    <Card className="orc-card">
      <CardHead title="Up next" note="Ordered by priorities, then the arbiter; cut to the free slots" />
      {items.length === 0 ? (
        <p className="orc-empty">Nothing is waiting to be dispatched.</p>
      ) : (
        <ol className="orc-list">
          {items.slice(0, 8).map((item, i) => (
            <li key={`${item.origin}|${item.rule}`}>
              <span className="orc-rank">{i + 1}</span>
              <span className="orc-grow">
                {item.title}
                <span className="orc-dim">
                  {moveWords(item.rule)}
                  {item.ranked !== undefined && ` · ${item.ranked.reason}`}
                </span>
              </span>
              <Tag tone={item.status === 'dispatching' ? 'green' : 'grey'}>{capital(item.status)}</Tag>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

function Offered({ offers, now }: { offers: readonly OfferedMove[]; now: number }): JSX.Element {
  return (
    <Card className="orc-card">
      <CardHead title="Offered, not picked" note="Moves waiting on a supervisor" />
      {offers.length === 0 ? (
        <p className="orc-empty">Every move offered has been picked.</p>
      ) : (
        <ul className="orc-list">
          {offers.slice(0, 8).map((o) => (
            <li key={`${o.goal}|${o.key}`}>
              <span className="cn-refs">
                <Ref to={`issue:${o.goal}`} />
              </span>
              <span className="orc-grow">
                {o.summary}
                {o.held !== undefined && <span className="orc-dim">held: {o.held}</span>}
              </span>
              {o.since !== null && <span className="orc-dim">{age(o.since, now)}</span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function WakeQueue({ view }: { view: CockpitView }): JSX.Element {
  const rows = wakeQueue(view.state.supervisor);
  return (
    <Card className="orc-card">
      <CardHead title="Wake queue" note="Supervisors awake or with news" />
      {rows.length === 0 ? (
        <p className="orc-empty">Every supervisor is asleep with nothing waiting.</p>
      ) : (
        <ul className="orc-list">
          {rows.map((r) => (
            <li key={r.goal}>
              <span className="cn-refs">
                <Ref to={`issue:${r.goal}`} />
              </span>
              <span className="orc-grow">
                <Tag tone={QUEUE_WORDS[r.state].tone} fill={r.state === 'waking' || r.state === 'failing'}>
                  {QUEUE_WORDS[r.state].label}
                </Tag>
              </span>
              <span className="orc-dim">{plural(r.events, 'event')}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Refused({ view }: { view: CockpitView }): JSX.Element | null {
  const rows = refusedSince(view.state.supervisor.feed, view.now - HOUR_MS);
  if (rows.length === 0) return null;
  return (
    <Card className="orc-card">
      <CardHead title="Refused this hour" note="The fence at work" />
      <ul className="orc-list">
        {rows.slice(0, 6).map((r) => (
          <li key={r.id}>
            <span className="cn-refs">{r.goal === null ? '—' : <Ref to={`issue:${r.goal}`} />}</span>
            <span className="orc-grow">{r.text}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function CyclesView({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const cycles = cycleSummaries(view.state.decisions);
  const open = cycles.find((c) => c.cycleId === view.orchCycle) ?? cycles[0] ?? null;
  return (
    <>
      <Card className="orc-card">
        <CardHead
          title="Recent cycles"
          note="Bar height is how many actions a cycle decided; an outlined bar left a move waiting"
        />
        {cycles.length === 0 ? (
          <p className="orc-empty">No cycle has decided anything yet.</p>
        ) : (
          <CycleBars cycles={cycles} open={open?.cycleId ?? null} onOpen={actions.openCycle} />
        )}
      </Card>
      <div className="orc-split">
        <div className="orc-col">
          {open !== null && <CycleTable cycle={open} now={view.now} onTrace={actions.openTrace} />}
          <UpNext view={view} />
        </div>
        <div className="orc-col">
          <Offered offers={waitingOffers(view.state.upcoming?.offered ?? [])} now={view.now} />
          <WakeQueue view={view} />
          <Refused view={view} />
        </div>
      </div>
    </>
  );
}

function statusTag(line: SupervisorLine, budget: SupervisorSection['budget']): JSX.Element {
  const state = wakeState(line, budget);
  if (state === 'idle') return <Tag tone="grey">Idle</Tag>;
  const { tone } = QUEUE_WORDS[state];
  const label = state === 'failing' ? `Failing · ${line.failedWakes}` : capital(state.replace('-', ' '));
  return (
    <Tag tone={tone} fill={state === 'waking' || state === 'failing'}>
      {label}
    </Tag>
  );
}

function SupervisorCard({
  line,
  offered,
  view,
  actions,
}: {
  line: GoalSupervisorLine;
  offered: number;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const { budget } = view.state.supervisor;
  const word = line.lastWord;
  return (
    <Card className="orc-sup">
      <HeadRow>
        <span className="cn-refs">
          <Ref to={`issue:${line.goal}`} />
        </span>
        {statusTag(line, budget)}
      </HeadRow>
      <div className="orc-last">
        {word === null ? (
          <span className="orc-dim">It has not decided anything yet.</span>
        ) : (
          <>
            <span className="orc-word-head">
              <FeedKindMark kind={word.kind} />
              <span className="orc-dim">{relTime(word.at, view.now)}</span>
            </span>
            <span>{word.text}</span>
          </>
        )}
      </div>
      <p className="orc-facts">
        <span>
          menu {offered} · picked {line.pendingPicks}
        </span>
        <span>
          wakes {line.wakesThisHour}/{budget.wakesPerHour} this hour
        </span>
        <span>
          session turn {line.sessionTurns}/{budget.turnsPerSession}
        </span>
        <span>{line.nextTimerAt === null ? 'no timer' : `next look ${aheadOf(line.nextTimerAt, view.now)}`}</span>
        {line.queuedEvents > 0 && <span>{plural(line.queuedEvents, 'event')} waiting</span>}
        {line.noModule && <span>its feature is in no module</span>}
      </p>
      <HeadRow className="orc-sup-foot">
        <SupervisorLinks goal={line.goal} actions={actions} small />
      </HeadRow>
    </Card>
  );
}

function FleetCard({ line, view }: { line: SupervisorLine; view: CockpitView }): JSX.Element {
  const { budget } = view.state.supervisor;
  return (
    <Card className="orc-sup">
      <HeadRow>
        <strong>The fleet</strong>
        {statusTag(line, budget)}
      </HeadRow>
      <div className="orc-last">
        {line.lastWord === null ? (
          <span className="orc-dim">It has not decided anything yet.</span>
        ) : (
          <>
            <span className="orc-word-head">
              <FeedKindMark kind={line.lastWord.kind} />
              <span className="orc-dim">{relTime(line.lastWord.at, view.now)}</span>
            </span>
            <span>{line.lastWord.text}</span>
          </>
        )}
      </div>
      <p className="orc-facts">
        <span>
          wakes {line.wakesThisHour}/{budget.wakesPerHour} this hour
        </span>
        <span>{line.nextTimerAt === null ? 'no timer' : `next look ${aheadOf(line.nextTimerAt, view.now)}`}</span>
        {line.queuedEvents > 0 && <span>{plural(line.queuedEvents, 'event')} waiting</span>}
      </p>
    </Card>
  );
}

function SupervisorDetail({
  goal,
  view,
  actions,
}: {
  goal: number;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const { supervisors, fleet, features, modules } = view.state.supervisor;
  const offered = (view.state.upcoming?.offered ?? []).filter((o) => o.goal === goal).length;
  const card = (() => {
    if (goal === 0 && fleet !== null) return <FleetCard line={fleet} view={view} />;
    const module = modules.find((m) => m.goal === goal);
    if (module !== undefined) return <ModuleSupervisorCard line={module} view={view} />;
    const feature = features.find((f) => f.goal === goal);
    if (feature !== undefined) return <FeatureSupervisorCard line={feature} view={view} />;
    const line = supervisors.find((s) => s.goal === goal);
    if (line !== undefined)
      return <SupervisorCard line={line} offered={offered + line.pendingPicks} view={view} actions={actions} />;
    return <p className="empty">This supervisor is not awake on this harness.</p>;
  })();
  return (
    <>
      {card}
      <FeedPage section={view.state.supervisor} goal={goal} now={view.now} onFilter={actions.filterFeed} embedded />
    </>
  );
}

function AllSupervisors({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const shown = view.orchView === 'feed' ? 'feed' : 'cycles';
  return (
    <>
      <Segmented
        label="View"
        segments={ORCH_VIEWS.map((v) => ({ value: v, label: VIEW_LABEL[v] }))}
        value={shown}
        onPick={actions.openOrchestrator}
      />
      {shown === 'cycles' ? (
        <CyclesView view={view} actions={actions} />
      ) : (
        <FeedPage section={view.state.supervisor} goal={null} now={view.now} onFilter={actions.filterFeed} />
      )}
    </>
  );
}

function Body({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  if (view.orchView === 'trace') return <TraceView view={view} actions={actions} />;
  if (view.feedGoal !== null) return <SupervisorDetail goal={view.feedGoal} view={view} actions={actions} />;
  return <AllSupervisors view={view} actions={actions} />;
}

export function OrchestratorPage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const tally = supervisorTally(view.state.supervisor);
  return (
    <Page
      title="Orchestrator"
      className="orc"
      count={`${plural(tally.total, 'goal supervisor')} awake or asleep`}
      blurb="What the harness did each cycle — what the rules offered, what the supervisors picked and what ran — and what each supervisor is doing."
    >
      <Readings view={view} />
      <WakeBudgetCard budget={view.state.supervisor.budget} now={view.now} actions={actions} />
      <div className="orc-body">
        <SupervisorTreeNav view={view} actions={actions} />
        <div className="orc-main">
          <Body view={view} actions={actions} />
        </div>
      </div>
    </Page>
  );
}
