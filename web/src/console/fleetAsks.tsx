import type { JSX, ReactNode } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { NeedRow } from '../view/needsYou.js';
import { AsyncButton } from '../components/AsyncButton.js';
import { ButtonRow } from '../components/button.js';
import { Ref } from '../components/refs.js';
import { relTime } from '../components/util.js';
import { standsFor } from '../view/goalRefs.js';

// → docs/spec/11-needs-you.md#one-card

export function recoveryBody(row: NeedRow, view: CockpitView, actions: CockpitActions): ReactNode {
  const ids = row.subject.type === 'recovery' ? row.subject.taskIds : [];
  const runs = view.crashed.filter((c) => ids.includes(c.taskId));
  if (runs.length === 0) return null;
  return (
    <>
      <p className="cn-tick">
        Restore picks the conversation up where it stopped. Requeue starts the same work again with a fresh agent.
        Remove abandons it; the branch and worktree stay on disk.
      </p>
      <ul className="cn-ask-threads">
        {runs.map((c) => (
          <RecoveryRun key={c.taskId} run={c} view={view} actions={actions} />
        ))}
      </ul>
    </>
  );
}

function RecoveryRun({
  run,
  view,
  actions,
}: {
  run: CockpitView['crashed'][number];
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const origin = standsFor(view.state, run.originRef);
  return (
    <li>
      <b>{run.title}</b>
      <span className="cn-grow">
        {run.died === 'never_started' ? 'never started' : run.died === 'crashed' ? 'crashed' : 'shut down'},{' '}
        {relTime(run.startedAt, view.now)}
        {!run.restorable && run.restoreBlocked !== null && ` · cannot restore: ${run.restoreBlocked}`}
      </span>
      {origin !== null && (
        <span className="cn-refs">
          <Ref to={origin} />
        </span>
      )}
      <ButtonRow>
        {run.restorable && (
          <AsyncButton
            size="small"
            tone="primary"
            usage="agent.accept"
            onClick={() => actions.decideRecovery(run.taskId, 'restore')}
          >
            Restore
          </AsyncButton>
        )}
        <AsyncButton size="small" usage="agent.reject" onClick={() => actions.decideRecovery(run.taskId, 'requeue')}>
          Requeue
        </AsyncButton>
        <AsyncButton
          size="small"
          tone="danger"
          usage="agent.abandon"
          onClick={() => actions.decideRecovery(run.taskId, 'remove')}
        >
          Remove
        </AsyncButton>
      </ButtonRow>
    </li>
  );
}

export function fleetStallBody(_row: NeedRow, view: CockpitView): ReactNode {
  const stall = view.state.fleetStall;
  if (stall === null) return null;
  return (
    <>
      <p>
        <strong>
          Nothing has started for {stall.cycles} cycles, since {relTime(stall.since, view.now)}.
        </strong>
      </p>
      <p className="cn-tick">{stall.refusal ?? 'No start was attempted, so there is no refusal to read.'}</p>
      {stall.candidates.length > 0 && (
        <div className="cn-refs">
          {stall.candidates.map((c) => (
            <Ref key={c} to={c} title="Work that could start" />
          ))}
        </div>
      )}
    </>
  );
}
