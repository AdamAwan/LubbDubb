import type { JSX } from 'react';
import { api } from '../api.js';
import { canTriage, type ErrorRow, type ErrorTriage, VERDICT_SAID } from '../view/appErrors.js';
import { AsyncButton } from './AsyncButton.js';
import { Ref } from './refs.js';
import { relTime } from './util.js';

// → docs/spec/app-errors.md#in-the-cockpit

/**
 * The triage agent's word, kept apart from the deterministic link: what it said, whether a run holding
 * the group is still out, and whether it read the stored stack.
 */
export function AgentNote({ triage, now }: { triage: ErrorTriage | null; now: number }): JSX.Element | null {
  if (triage === null) return null;
  const { detailQuery } = triage;
  const did = [
    triage.queued ? 'The triage agent has this group.' : null,
    triage.detailReadAt !== null ? 'The triage agent read the stack.' : null,
    detailQuery === null
      ? null
      : detailQuery.ok
        ? 'The triage agent ran the detail query.'
        : 'The triage agent ran the detail query, and it failed.',
  ].filter((line) => line !== null);
  return (
    <div className="ae-agent">
      <AgentSaid triage={triage} now={now} />
      {did.length > 0 && (
        <p title={detailQuery === null ? undefined : `ran ${relTime(detailQuery.at, now)}`}>{did.join(' ')}</p>
      )}
    </div>
  );
}

function AgentSaid({ triage, now }: { triage: ErrorTriage; now: number }): JSX.Element | null {
  if (triage.verdict === null) return null;
  return (
    <>
      <p title={triage.at === null ? undefined : `said ${relTime(triage.at, now)}`}>
        <b>Agent: {VERDICT_SAID[triage.verdict]}</b>
        {triage.goalRef !== null && (
          <>
            {' '}
            <Ref to={triage.goalRef} />
          </>
        )}
        {triage.confidence !== null && ` · ${triage.confidence} confidence`}
        {triage.reason !== null && ` · ${triage.reason}`}
      </p>
      {triage.note !== null && <p className="ae-agent-note">{triage.note}</p>}
    </>
  );
}

export function TriagePress({ row, onPressed }: { row: ErrorRow; onPressed: () => void }): JSX.Element | null {
  if (!canTriage(row)) return null;
  const answered = row.triage !== null && row.triage.verdict !== null;
  return (
    <AsyncButton
      usage="app-error.send"
      size="small"
      onClick={async () => {
        await api.triageAppError(row.environment, row.fingerprint);
        onPressed();
      }}
    >
      {answered ? 'Triage again' : 'Triage'}
    </AsyncButton>
  );
}
