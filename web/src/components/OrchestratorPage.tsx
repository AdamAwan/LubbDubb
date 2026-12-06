import type { JSX, ReactNode } from 'react';
import type { CockpitActions } from '../cockpit/actions.js';
import type { OrchView } from '../cockpit/orchPlace.js';
import type { CockpitDecision, GoalSupervisorLine, OfferedMove, SupervisorLine, SupervisorSection } from '../types.js';
import type { CockpitView } from '../view/viewModel.js';
import {
  cycleSummaries,
  refusedSince,
  supervisorTally,
  waitingOffers,
  WAKE_ORDER,
  wakeQueue,
  wakeState,
  type CycleSummary,
  type WakeQueueState,
} from '../view/orchestrator.js';
import { plural } from '../view/plural.js';
import { BareButton } from './button.js';
import { Segmented, SupervisorLinks } from './segmented.js';
import { TraceView } from './TraceView.js';
import { FeedPage } from './FeedPage.js';
import { StandupView } from './StandupView.js';
import { SignalsView } from './SignalsView.js';
import { ReadsView } from './ReadsView.js';
import { HeadRow } from './panel.js';
import { aheadOf, FeedKindMark } from './FeedRows.js';
import { Ref } from './refs.js';
import { FeatureSupervisorCard } from './featureSupervisorCard.js';
import { ModuleSupervisorCard } from './moduleSupervisorCard.js';
import { Tag, type TagTone } from './tag.js';
import { age, relTime } from './util.js';

// → docs/spec/06-feed.md#the-orchestrator-tab

const VIEW_LABEL: Record<OrchView, string> = {
  cycles: 'Cycles',
  supervisors: 'Supervisors',
  trace: 'Trace',
  feed: 'Feed',
  standup: 'Standup',
  signals: 'Signals',
  reads: 'Reads',
};
const ORCH_VIEWS = Object.keys(VIEW_LABEL) as OrchView[];

const HOUR_MS = 3_600_000;

const OUTCOME_TONE: Record<CockpitDecision['outcome'], TagTone> = {
  executed: 'green',
  deferred: 'amber',
  rejected: 'red',
  skipped: 'grey',
};

const OUTCOME_LABEL: Record<CockpitDecision['outcome'], string> = {
  executed: 'ran',
  deferred: 'waits',
  rejected: 'refused',
  skipped: 'skipped',
};

const QUEUE_WORDS: Record<WakeQueueState, { tone: TagTone; label: string }> = {
  waking: { tone: 'blue', label: 'waking now' },
  failing: { tone: 'red', label: 'wakes failing' },
  'over-budget': { tone: 'amber', label: 'over its hourly budget' },
  queued: { tone: 'grey', label: 'waiting for a turn' },
};

function Reading({ label, value, sub, share }: { label: string; value: ReactNode; sub: string; share?: number }) {
  return (
    <div className="orc-reading">
      <span className="orc-reading-label">{label}</span>
      <span className="orc-reading-value">
        {value} <small>{sub}</small>
      </span>
      {share !== undefined && (
        <span className="orc-meter" aria-hidden="true">
          <i style={{ width: `${Math.min(100, Math.round(share * 100))}%` }} />
        </span>
      )}
    </div>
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
      <Reading
        label="Supervisor wakes this hour"
        value={budget.fleetWakesThisHour}
        sub={`of ${budget.fleetWakesPerHour}`}
        share={budget.fleetWakesThisHour / Math.max(1, budget.fleetWakesPerHour)}
      />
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
    <section className="cn-card orc-card">
      <header className="orc-card-head">
        <h3>
          {cycle.cycleId} <span className="sf-faint">· {relTime(cycle.at, now)}</span>
        </h3>
        <span className="sf-faint">
          {cycle.executed} ran · {cycle.deferred} waited · {cycle.rejected} refused · {cycle.skipped} skipped
        </span>
      </header>
      <div className="orc-scroll">
        <table className="sf-table">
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
                  <span className="sf-mono">{d.action.type}</span>
                  <div>{d.action.reason}</div>
                </td>
                <td className="cn-refs">{d.subjectRef === null ? '—' : <Ref to={d.subjectRef} />}</td>
                <td className="sf-mono">{d.rule ?? '—'}</td>
                <td>{d.detail}</td>
                <td>
                  <BareButton usage="orchestrator.open" onClick={() => onTrace(`decision:${d.id}`)}>
                    Trace
                  </BareButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function UpNext({ view }: { view: CockpitView }): JSX.Element {
  const items = view.state.upcoming?.items ?? [];
  return (
    <section className="cn-card orc-card">
      <header className="orc-card-head">
        <h3>Up next</h3>
        <span className="sf-faint">Ordered by priorities, then the arbiter; cut to the free slots</span>
      </header>
      {items.length === 0 ? (
        <p className="orc-empty">Nothing is waiting to be dispatched.</p>
      ) : (
        <ol className="orc-list">
          {items.slice(0, 8).map((item, i) => (
            <li key={`${item.origin}|${item.rule}`}>
              <span className="sf-mono">{i + 1}</span>
              <span className="orc-grow">
                {item.title}
                <span className="sf-faint"> · {item.rule}</span>
                {item.ranked !== undefined ? <span className="sf-faint"> · {item.ranked.reason}</span> : null}
              </span>
              <Tag tone={item.status === 'dispatching' ? 'green' : 'grey'}>{item.status}</Tag>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Offered({ offers, now }: { offers: readonly OfferedMove[]; now: number }): JSX.Element {
  return (
    <section className="cn-card orc-card">
      <header className="orc-card-head">
        <h3>Offered, not picked</h3>
        <span className="sf-faint">Moves waiting on a supervisor</span>
      </header>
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
                {o.held !== undefined && <span className="sf-faint"> · held: {o.held}</span>}
              </span>
              {o.since !== null && <span className="sf-faint">{age(o.since, now)}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function WakeQueue({ view }: { view: CockpitView }): JSX.Element {
  const rows = wakeQueue(view.state.supervisor);
  return (
    <section className="cn-card orc-card">
      <header className="orc-card-head">
        <h3>Wake queue</h3>
        <span className="sf-faint">Supervisors awake or with news</span>
      </header>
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
              <span className="sf-faint">{plural(r.events, 'event')}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Refused({ view }: { view: CockpitView }): JSX.Element | null {
  const rows = refusedSince(view.state.supervisor.feed, view.now - HOUR_MS);
  if (rows.length === 0) return null;
  return (
    <section className="cn-card orc-card">
      <header className="orc-card-head">
        <h3>Refused this hour</h3>
        <span className="sf-faint">The fence at work</span>
      </header>
      <ul className="orc-list">
        {rows.slice(0, 6).map((r) => (
          <li key={r.id}>
            <span className="cn-refs">{r.goal === null ? '—' : <Ref to={`issue:${r.goal}`} />}</span>
            <span className="orc-grow">{r.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CyclesView({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const cycles = cycleSummaries(view.state.decisions);
  const open = cycles.find((c) => c.cycleId === view.orchCycle) ?? cycles[0] ?? null;
  return (
    <>
      <section className="cn-card orc-card">
        <header className="orc-card-head">
          <h3>Recent cycles</h3>
          <span className="sf-faint">
            Bar height is how many actions a cycle decided; an outlined bar left a move waiting
          </span>
        </header>
        {cycles.length === 0 ? (
          <p className="orc-empty">No cycle has decided anything yet.</p>
        ) : (
          <CycleBars cycles={cycles} open={open?.cycleId ?? null} onOpen={actions.openCycle} />
        )}
      </section>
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
  if (state === 'idle') return <Tag tone="grey">idle</Tag>;
  const { tone } = QUEUE_WORDS[state];
  const label = state === 'failing' ? `failing · ${line.failedWakes}` : state.replace('-', ' ');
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
    <article className={line.failedWakes > 0 ? 'cn-card orc-sup sf-failing' : 'cn-card orc-sup'}>
      <HeadRow>
        <span className="cn-refs">
          <Ref to={`issue:${line.goal}`} />
        </span>
        {statusTag(line, budget)}
      </HeadRow>
      <div className="orc-word">
        {word === null ? (
          <span className="sf-faint">It has not decided anything yet.</span>
        ) : (
          <>
            <span className="orc-word-head">
              <FeedKindMark kind={word.kind} />
              <span className="sf-faint">{relTime(word.at, view.now)}</span>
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
    </article>
  );
}

function FleetCard({ line, view }: { line: SupervisorLine; view: CockpitView }): JSX.Element {
  const { budget } = view.state.supervisor;
  return (
    <article className={line.failedWakes > 0 ? 'cn-card orc-sup sf-failing' : 'cn-card orc-sup'}>
      <HeadRow>
        <strong>The fleet</strong>
        {statusTag(line, budget)}
      </HeadRow>
      <div className="orc-word">
        {line.lastWord === null ? (
          <span className="sf-faint">It has not decided anything yet.</span>
        ) : (
          <>
            <span className="orc-word-head">
              <FeedKindMark kind={line.lastWord.kind} />
              <span className="sf-faint">{relTime(line.lastWord.at, view.now)}</span>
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
    </article>
  );
}

function SupervisorsView({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const { supervisors, budget, fleet, features, modules } = view.state.supervisor;
  const order = (line: SupervisorLine) => WAKE_ORDER[wakeState(line, budget)];
  const lines = [...supervisors].sort((a, b) => order(a) - order(b) || a.goal - b.goal);
  const offered = new Map<number, number>();
  for (const o of view.state.upcoming?.offered ?? []) offered.set(o.goal, (offered.get(o.goal) ?? 0) + 1);
  if (lines.length === 0 && fleet === null && features.length === 0 && modules.length === 0)
    return <p className="empty">No supervisor has been born yet. One is, with each watched goal’s first event.</p>;
  return (
    <div className="orc-sups">
      {fleet !== null && <FleetCard line={fleet} view={view} />}
      {modules.map((line) => (
        <ModuleSupervisorCard key={line.goal} line={line} view={view} />
      ))}
      {features.map((line) => (
        <FeatureSupervisorCard key={line.goal} line={line} view={view} />
      ))}
      {lines.map((line) => (
        <SupervisorCard
          key={line.goal}
          line={line}
          offered={(offered.get(line.goal) ?? 0) + line.pendingPicks}
          view={view}
          actions={actions}
        />
      ))}
    </div>
  );
}

export function OrchestratorPage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const tally = supervisorTally(view.state.supervisor);
  return (
    <div className="bp orc">
      <div className="orc-top">
        <div className="bp-head">
          <h2>Orchestrator</h2>
          <p className="bp-blurb">
            What the harness did each cycle — what the rules offered, what the supervisors picked and what ran — and
            what each goal’s supervisor is doing. {plural(tally.total, 'supervisor')} awake or asleep.
          </p>
        </div>
        <Segmented
          label="View"
          segments={ORCH_VIEWS.map((v) => ({ value: v, label: VIEW_LABEL[v] }))}
          value={view.orchView}
          onPick={actions.openOrchestrator}
        />
      </div>
      <Readings view={view} />
      {view.orchView === 'cycles' && <CyclesView view={view} actions={actions} />}
      {view.orchView === 'supervisors' && <SupervisorsView view={view} actions={actions} />}
      {view.orchView === 'trace' && <TraceView view={view} actions={actions} />}
      {view.orchView === 'feed' && (
        <FeedPage section={view.state.supervisor} goal={view.feedGoal} now={view.now} onFilter={actions.filterFeed} />
      )}
      {view.orchView === 'standup' && <StandupView now={view.now} />}
      {view.orchView === 'signals' && <SignalsView now={view.now} />}
      {view.orchView === 'reads' && <ReadsView now={view.now} />}
    </div>
  );
}
