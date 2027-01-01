import type { JSX } from 'react';
import { api } from '../api.js';
import { type ErrorRow, type ErrorTracker, type TrackerPress, trackerPresses } from '../view/appErrors.js';
import { AsyncButton } from './AsyncButton.js';
import { Ref } from './refs.js';
import { Tag } from './tag.js';

// → docs/spec/app-errors.md#in-the-cockpit

export function TrackerCell({ tracker }: { tracker: ErrorTracker | null }): JSX.Element {
  if (tracker === null) return <span className="ae-none">—</span>;
  return (
    <div className="ae-link">
      {tracker.status === 'open' && <span>Filed:</span>}
      {tracker.status === 'none' && <span>No ticket</span>}
      {tracker.status === 'closed' && <Tag tone="green">Closed</Tag>}
      {tracker.status === 'unknown' && <Tag tone="amber">{"Search failed — not 'no bug'"}</Tag>}
      {tracker.ticketRef !== null && (
        <span className="cn-refs">
          <Ref to={tracker.ticketRef} />
        </span>
      )}
      {tracker.note !== null && <span className="ae-note">{tracker.note}</span>}
    </div>
  );
}

/** What the tracker search leaves to press. `first` fills File bug, which one row of the table does. */
export function TrackerPresses({
  row,
  first,
  onPressed,
}: {
  row: ErrorRow;
  first: boolean;
  onPressed: () => void;
}): JSX.Element | null {
  if (row.tracker === null) return null;
  return (
    <>
      {trackerPresses(row.tracker, row.link).map((press) => (
        <TrackerButton key={press} press={press} primary={first && press === 'file'} row={row} onPressed={onPressed} />
      ))}
    </>
  );
}

const PRESS_LABEL: Record<TrackerPress, string> = {
  file: 'File bug',
  investigate: 'Investigate',
  reopen: 'Reopen',
  'file-new': 'File new',
  'file-anyway': 'File bug anyway',
  search: 'Retry search',
};

function TrackerButton({
  press,
  primary,
  row,
  onPressed,
}: {
  press: TrackerPress;
  primary: boolean;
  row: ErrorRow;
  onPressed: () => void;
}): JSX.Element {
  const act = async (): Promise<void> => {
    if (press === 'reopen') await api.reopenAppErrorTicket(row.key);
    else if (press === 'search') await api.searchAppErrorKey(row.key);
    else
      await api.fileAppErrorBug(row.environment, row.fingerprint, {
        investigate: press === 'investigate',
        unsearched: press === 'file-anyway',
      });
    onPressed();
  };
  return (
    <AsyncButton usage={PRESS_USAGE[press]} tone={primary ? 'primary' : undefined} size="small" onClick={act}>
      {PRESS_LABEL[press]}
    </AsyncButton>
  );
}

const PRESS_USAGE = {
  file: 'app-error.create',
  investigate: 'app-error.send',
  reopen: 'app-error.undo',
  'file-new': 'app-error.create',
  'file-anyway': 'app-error.create',
  search: 'app-error.refresh',
} as const satisfies Record<TrackerPress, string>;
