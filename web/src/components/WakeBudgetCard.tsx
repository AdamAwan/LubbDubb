import type { JSX } from 'react';
import type { CockpitActions } from '../cockpit/actions.js';
import type { SupervisorSection } from '../types.js';
import { MINUTE_MS, SOON_MINUTES, WINDOW_MINUTES, wakeRefill, type RefillGroup } from '../view/wakeRefill.js';
import { ConfirmButton } from './ConfirmButton.js';
import { relTime } from './util.js';

// → docs/spec/supervisor.md#budget

function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function span(group: RefillGroup): string {
  const from = group.fromMin + 1;
  const to = group.toMin + 1;
  return from === to ? `In ${from} min` : `In ${from}–${to} min`;
}

function ticks(now: number): string[] {
  return [0, 0.25, 0.5, 0.75, 1].map((f) => clock(new Date(now + f * WINDOW_MINUTES * MINUTE_MS).toISOString()));
}

/** The next hour, one square per spent wake in the minute it comes back. */
function RefillChart({ columns, now }: { columns: number[]; now: number }): JSX.Element {
  const [first, ...rest] = ticks(now);
  return (
    <>
      <div className="orc-budget-chart" role="img" aria-label="Wakes coming back over the next hour, one square each">
        {columns.map((n, m) => (
          <span key={m} className="orc-budget-col">
            {Array.from({ length: n }, (_, i) => (
              <i key={i} className={m < SOON_MINUTES ? 'soon' : undefined} />
            ))}
          </span>
        ))}
      </div>
      <div className="orc-budget-axis" aria-hidden="true">
        <span>now {first}</span>
        {rest.map((t) => (
          <span key={t}>{t}</span>
        ))}
      </div>
    </>
  );
}

/** The fleet's wakes left, for the readings over the Orchestrator page. */
export function wakesLeft(
  budget: SupervisorSection['budget'],
  now: number,
): { value: number; sub: string; share: number } {
  const refill = wakeRefill(budget, now);
  const next = refill.nextInMin === null ? '' : ` · +1 in ${refill.nextInMin}m`;
  return { value: refill.left, sub: `of ${refill.perHour}${next}`, share: refill.left / Math.max(1, refill.perHour) };
}

/** The fleet's wake budget: how many are left, when the spent ones come back, and a reset. */
export function WakeBudgetCard({
  budget,
  now,
  actions,
}: {
  budget: SupervisorSection['budget'];
  now: number;
  actions: CockpitActions;
}): JSX.Element {
  const refill = wakeRefill(budget, now);
  return (
    <section className="cn-card orc-card" aria-label="Supervisor wake budget">
      <header className="orc-card-head">
        <h3>
          {refill.left} of {refill.perHour} wakes left
          {refill.nextInMin !== null && (
            <small className="orc-budget-next"> · next back in {refill.nextInMin} min</small>
          )}
        </h3>
        {refill.left < refill.perHour && (
          <ConfirmButton
            ghost
            size="small"
            tone="secondary"
            usage="orchestrator.refresh"
            label="Reset"
            confirmLabel="Give back every wake now?"
            title="Start a fresh hour: every supervisor's wakes are available again, and queued events wake now"
            onConfirm={() => actions.resetWakeBudget()}
          />
        )}
      </header>
      <div className="orc-budget">
        {refill.groups.length === 0 ? (
          <p className="orc-budget-note">None spent in the last hour.</p>
        ) : (
          <>
            <RefillChart columns={refill.columns} now={now} />
            <dl className="orc-budget-steps">
              {refill.groups.map((g) => (
                <div key={g.fromMin} className={g.fromMin < SOON_MINUTES ? 'soon' : undefined}>
                  <dt>{span(g)}</dt>
                  <dd>+{g.count}</dd>
                </div>
              ))}
              {refill.allBackAt !== null && (
                <div>
                  <dt>All back by {clock(refill.allBackAt)}</dt>
                  <dd>{refill.perHour}</dd>
                </div>
              )}
            </dl>
          </>
        )}
        <p className="orc-budget-note">
          Each wake comes back {WINDOW_MINUTES} minutes after it was used.
          {budget.resetAt !== null && <> Reset {relTime(budget.resetAt, now)}.</>}
        </p>
      </div>
    </section>
  );
}
