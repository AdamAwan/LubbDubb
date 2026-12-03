import type { JSX, ReactNode } from 'react';
import type { CockpitActions } from '../cockpit/actions.js';
import type { OrchView } from '../cockpit/orchPlace.js';
import type { CockpitDecision, OfferedMove, SupervisorLine } from '../types.js';
import type { CockpitView } from '../view/viewModel.js';
import {
  cycleSummaries,
  refusedSince,
  supervisorTally,
  waitingOffers,
  wakeQueue,
  type CycleSummary,
  type WakeQueueState,
} from '../view/orchestrator.js';
import { BareButton, Button } from './button.js';
import { FeedPage } from './FeedPage.js';
import { HeadRow } from './panel.js';
import { aheadOf, FeedKindMark } from './FeedRows.js';
import { Ref } from './refs.js';
import { Tag, type TagTone } from './tag.js';
import { relTime } from './util.js';

// → docs/spec/06-feed.md#the-orchestrator-tab

const VIEW_LABEL: Record<OrchView, string> = { cycles: 'Cycles', supervisors: 'Supervisors', feed: 'Feed' };

const HOUR_MS = 3_600_000;

/** A decision's subject as a reference the cockpit can open: the goal or the pull request it names. */
function subjectRef(ref: string | null): string | null {
  if (ref === null) return null;
  const goal = /^issue:(\d+)/.exec(ref)?.[1];
  if (goal !== undefined) return `issue:${goal}`;
  const pr = /^pr:(\d+)/.exec(ref)?.[1];
  return pr === undefined ? null : `pr:${pr}`;
}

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
        sub={oldest === null ? 'moves' : `oldest ${relTime(oldest, view.now).replace(' ago', '')}`}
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

function CycleTable({ cycle, now }: { cycle: CycleSummary; now: number }): JSX.Element {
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
            </tr>
          </thead>
          <tbody>
            {cycle.decisions.map((d) => {
              const ref = subjectRef(d.subjectRef);
              return (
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
                  <td className="cn-refs">{ref === null ? '—' : <Ref to={ref} />}</td>
                  <td className="sf-mono">{d.rule ?? '—'}</td>
                  <td>{d.detail}</td>
                </tr>
              );
            })}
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
        <span className="sf-faint">Ranked by the arbiter; cut to the free slots</span>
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
              {o.since !== null && <span className="sf-faint">{relTime(o.since, now).replace(' ago', '')}</span>}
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
              <span className="sf-faint">
                {r.events} event{r.events === 1 ? '' : 's'}
              </span>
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
          {open !== null && <CycleTable cycle={open} now={view.now} />}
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

function statusTag(line: SupervisorLine, wakesPerHour: number): JSX.Element {
  if (line.status === 'waking')
    return (
      <Tag tone="blue" fill>
        waking
      </Tag>
    );
  if (line.failedWakes > 0)
    return (
      <Tag tone="red" fill>
        {`failing · ${line.failedWakes}`}
      </Tag>
    );
  if (line.queuedEvents > 0 && line.wakesThisHour >= wakesPerHour) return <Tag tone="amber">over budget</Tag>;
  return <Tag tone="grey">idle</Tag>;
}

function SupervisorCard({
  line,
  offered,
  view,
  actions,
}: {
  line: SupervisorLine;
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
        {statusTag(line, budget.wakesPerHour)}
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
        {line.queuedEvents > 0 && <span>{line.queuedEvents} events waiting</span>}
      </p>
      <HeadRow className="orc-sup-foot">
        <Button usage="feed.open" size="small" onClick={() => actions.openSupervisor(line.goal, 'wakes')}>
          Wakes
        </Button>
        <Button usage="feed.open" size="small" onClick={() => actions.openSupervisor(line.goal, 'transcript')}>
          Transcript
        </Button>
        <Button usage="feed.open" size="small" onClick={() => actions.openSupervisor(line.goal, 'notes')}>
          Notes
        </Button>
      </HeadRow>
    </article>
  );
}

function needsAttention(line: SupervisorLine): number {
  if (line.failedWakes > 0) return 0;
  if (line.status === 'waking') return 1;
  if (line.queuedEvents > 0) return 2;
  return 3;
}

function SupervisorsView({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const lines = [...view.state.supervisor.supervisors].sort(
    (a, b) => needsAttention(a) - needsAttention(b) || a.goal - b.goal,
  );
  const offered = new Map<number, number>();
  for (const o of view.state.upcoming?.offered ?? []) offered.set(o.goal, (offered.get(o.goal) ?? 0) + 1);
  if (lines.length === 0)
    return <p className="empty">No supervisor has been born yet. One is, with each watched goal’s first event.</p>;
  return (
    <div className="orc-sups">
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
            what each goal’s supervisor is doing. {tally.total} supervisor{tally.total === 1 ? '' : 's'} awake or
            asleep.
          </p>
        </div>
        <div className="orc-seg" role="group" aria-label="View">
          {(Object.keys(VIEW_LABEL) as OrchView[]).map((v) => (
            <BareButton
              key={v}
              usage="feed.filter"
              className={v === view.orchView ? 'cn-on' : undefined}
              aria-pressed={v === view.orchView}
              onClick={() => actions.openOrchestrator(v)}
            >
              {VIEW_LABEL[v]}
            </BareButton>
          ))}
        </div>
      </div>
      <Readings view={view} />
      {view.orchView === 'cycles' && <CyclesView view={view} actions={actions} />}
      {view.orchView === 'supervisors' && <SupervisorsView view={view} actions={actions} />}
      {view.orchView === 'feed' && (
        <FeedPage section={view.state.supervisor} goal={view.feedGoal} now={view.now} onFilter={actions.filterFeed} />
      )}
    </div>
  );
}
