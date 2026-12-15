import type { JSX, ReactNode } from 'react';
import type { CockpitActions } from '../cockpit/actions.js';
import type { OrchView } from '../cockpit/orchPlace.js';
import type { CockpitView } from '../view/viewModel.js';
import { cycleSummaries, supervisorTally, waitingOffers } from '../view/orchestrator.js';
import { BareButton } from '../components/button.js';
import { aheadOf } from '../components/FeedRows.js';
import { Ref } from '../components/refs.js';
import { age, relTime } from '../components/util.js';
import { wakeRefill } from '../view/wakeRefill.js';

// → docs/spec/needs-you.md#the-orchestrator-strip

function Cell({
  label,
  children,
  to,
  actions,
  title,
}: {
  label: string;
  children: ReactNode;
  to: OrchView;
  actions: CockpitActions;
  title: string;
}): JSX.Element {
  return (
    <BareButton
      usage="orchestrator.open"
      className="cn-ny-orc-cell"
      title={title}
      onClick={() => actions.openOrchestrator(to)}
    >
      <span className="cn-ny-orc-label">{label}</span>
      <span className="cn-ny-orc-value">{children}</span>
    </BareButton>
  );
}

function supervisorsSaid(tally: ReturnType<typeof supervisorTally>): ReactNode {
  return (
    <>
      {`${tally.waking} waking`}
      {tally.failing > 0 ? (
        <small className="cn-ny-orc-bad">{` · ${tally.failing} failing`}</small>
      ) : (
        <small>{` · ${tally.total} in all`}</small>
      )}
    </>
  );
}

function since(iso: string | null, now: number): string {
  return iso === null ? '' : ` · oldest ${age(iso, now)}`;
}

/** One line over the page: what the orchestrator and the supervisors are doing, each reading a way into it. */
export function OrchestratorStrip({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const { supervisor, upcoming } = view.state;
  const last = cycleSummaries(view.state.decisions)[0] ?? null;
  const offers = waitingOffers(upcoming?.offered ?? []);
  const next = supervisor.timers[0] ?? null;
  const refill = wakeRefill(supervisor.budget, view.now);
  return (
    <nav className="cn-card cn-ny-orc" aria-label="The orchestrator">
      <span className="cn-ny-orc-head">
        <b>Orchestrator</b>
        <span className="sf-faint">{last === null ? 'no cycle yet' : `last cycle ${relTime(last.at, view.now)}`}</span>
      </span>
      <Cell label="Last cycle" to="cycles" actions={actions} title="Open the cycles: what each one ran, and why">
        {last === null ? '—' : `${last.executed} ran`}
        <small>{` · ${upcoming?.items.length ?? 0} up next`}</small>
      </Cell>
      <Cell
        label="Supervisors"
        to="cycles"
        actions={actions}
        title="Open the supervisors: what each goal’s is doing and its last decision"
      >
        {supervisorsSaid(supervisorTally(supervisor))}
      </Cell>
      <Cell
        label="Offered, not picked"
        to="cycles"
        actions={actions}
        title="Moves the rules offered that no supervisor has picked yet"
      >
        {offers.length}
        <small>{since(offers[0]?.since ?? null, view.now)}</small>
      </Cell>
      <Cell
        label="Wake budget"
        to="cycles"
        actions={actions}
        title="Supervisor wakes left, across the fleet, and when the next one comes back"
      >
        {`${refill.left}/${refill.perHour}`}
        <small>{refill.nextInMin === null ? ' left' : ` left · +1 in ${refill.nextInMin}m`}</small>
      </Cell>
      <Cell label="Next look" to="cycles" actions={actions} title="The next supervisor timer due">
        {next === null ? 'none set' : aheadOf(next.dueAt, view.now)}
        <small>{next === null ? '' : ' · a supervisor’s timer'}</small>
      </Cell>
    </nav>
  );
}

/** What is due next: the supervisors' timers, soonest first. */
export function ComingUp({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const rows = view.state.supervisor.timers.slice(0, 6);
  return (
    <section className="cn-card cn-ny-coming">
      <header className="cn-ny-coming-head">
        <h3>Coming up</h3>
        <BareButton
          usage="orchestrator.open"
          className="cn-ny-fleet-open"
          onClick={() => actions.openOrchestrator('cycles')}
        >
          Supervisors ›
        </BareButton>
      </header>
      {rows.length === 0 ? (
        <p className="cn-empty">No supervisor has a timer set.</p>
      ) : (
        <ul className="orc-list">
          {rows.map((r) => (
            <li key={r.id}>
              <span className="sf-faint orc-when">{aheadOf(r.dueAt, view.now)}</span>
              {r.goal === 0 ? (
                <span className="sf-faint">the fleet</span>
              ) : (
                <span className="cn-refs">
                  <Ref to={`issue:${r.goal}`} />
                </span>
              )}
              <span className="orc-grow">{r.note}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
