import { Fragment, type JSX, type ReactNode } from 'react';
import { Tabs } from '@mantine/core';
import type { AppErrorBandView, AppErrorEnvironmentView, AppErrorsPayload } from '../types.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { ErrorsShow, ErrorsSort } from '../cockpit/place.js';
import { logControl } from '../cockpit/usage.js';
import type { CockpitView } from '../view/viewModel.js';
import {
  bandLabel,
  bandMembers,
  bandRows,
  filteredRows,
  HOW_SAID,
  isMoved,
  perDay,
  pickBand,
  shownRows,
  sortedRows,
  stateCounts,
  type ErrorLink,
  type ErrorReading,
  type ErrorRow,
  type ErrorState,
  type StateCounts,
} from '../view/appErrors.js';
import { AppErrorDetailFold } from './AppErrorDetail.js';
import { AppErrorFilters, SortHead } from './AppErrorsFilters.js';
import { TrackerCell, TrackerPresses } from './AppErrorsTracker.js';
import { SnoozeControl } from './AppErrorSnooze.js';
import { AgentNote, TriagePress } from './AppErrorsTriage.js';
import { Button } from './button.js';
import { Collapsible } from './collapsible.js';
import { Card, CardHead, Kit } from './kit.js';
import { Ref } from './refs.js';
import { Tag, type TagTone } from './tag.js';
import { ExtLink, relTime } from './util.js';
import { capitalise } from '../view/capitalise.js';
import { useAppErrors } from './useAppErrors.js';
import { CopyButton } from './CopyButton.js';
import { copyErrorReport } from './copyErrorReport.js';
import { Page } from './Page.js';

// → docs/spec/app-errors.md#in-the-cockpit

const STATE_TONE: Record<ErrorState, TagTone> = {
  new: 'red',
  spiking: 'amber',
  returned: 'violet',
  steady: 'grey',
  gone: 'green',
};

/** How many of the fortnight's days at the end are drawn in the state's own hue. */
const RECENT_DAYS = 3;

export function AppErrorsPage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const { reading, failed, reload } = useAppErrors();
  if (failed && reading === null) {
    return (
      <ErrorsPage>
        <p className="empty">The app errors could not be read. The rest of the cockpit is unaffected.</p>
      </ErrorsPage>
    );
  }
  if (reading === null)
    return (
      <ErrorsPage>
        <p className="empty">Reading app errors…</p>
      </ErrorsPage>
    );
  return (
    <AppErrorsView
      payload={reading}
      band={view.errorsBand}
      steady={view.errorsSteady}
      sort={view.errorsSort}
      show={view.errorsShow}
      text={view.errorsText}
      now={view.now}
      actions={actions}
      onPressed={reload}
    />
  );
}

/** @public the seam the page is rendered through in `test/appErrorsCockpit.test.ts` */
export function AppErrorsView({
  payload,
  band,
  steady,
  sort,
  show,
  text,
  now,
  actions,
  onPressed = () => {},
}: {
  payload: AppErrorsPayload;
  band: string | null;
  steady: boolean;
  sort: ErrorsSort;
  show: ErrorsShow;
  text: string | null;
  now: number;
  actions: CockpitActions;
  /** Called once a tracker press lands, so the row redraws from what the route recorded. */
  onPressed?: () => void;
}): JSX.Element {
  const picked = pickBand(payload, band);
  if (picked === null) {
    return (
      <ErrorsPage>
        <p className="empty">
          No environment declares an <code>errors</code> block, so nothing is read. Add{' '}
          <code>{'"errors": { "list": "…{since}" }'}</code> to an environment and restart.
        </p>
      </ErrorsPage>
    );
  }
  const rows = bandRows(payload, picked);
  const shown = shownRows(rows, steady);
  const drawn = sortedRows(filteredRows(shown, show, text), sort);
  return (
    <ErrorsPage>
      <BandTabs payload={payload} picked={picked} actions={actions} />
      <Readings members={bandMembers(payload, picked)} project={payload.project} now={now} />
      <Card className="ae-list">
        <CardHead title={`Errors on ${picked.band}`} note={<Counts counts={stateCounts(rows)} steady={steady} />}>
          <Button
            ghost
            size="small"
            usage="app-error.filter"
            aria-pressed={steady}
            onClick={() => actions.openErrors({ errorsSteady: !steady })}
          >
            {steady ? 'Hide steady and gone' : 'Show steady and gone'}
          </Button>
        </CardHead>
        <AppErrorFilters key={text ?? ''} show={show} text={text} actions={actions} />
        <ErrorTable
          rows={drawn}
          narrowed={shown.length > 0 && (show !== 'all' || text !== null)}
          sort={sort}
          multi={picked.environments.length > 1}
          now={now}
          actions={actions}
          onPressed={onPressed}
        />
      </Card>
    </ErrorsPage>
  );
}

function ErrorsPage({ children }: { children: ReactNode }): JSX.Element {
  return (
    <Page
      title="Errors"
      className="ae"
      blurb="What each environment’s own telemetry reports, grouped by fingerprint and drawn by what moved: new since the deploy, back after a quiet spell, or running well above its baseline. Steady noise and errors that have stopped are folded away."
    >
      {children}
    </Page>
  );
}

function BandTabs({
  payload,
  picked,
  actions,
}: {
  payload: AppErrorsPayload;
  picked: AppErrorBandView;
  actions: CockpitActions;
}): JSX.Element {
  return (
    <Kit>
      <Tabs
        value={picked.band}
        onChange={(band) => {
          logControl('app-error.filter');
          actions.openErrors({ errorsBand: band });
        }}
      >
        <Tabs.List className="kit-tabs" aria-label="Environments">
          {payload.bands.map((b) => {
            const moved = b.groups.filter((g) => isMoved(g.state)).length;
            return (
              <Tabs.Tab key={b.band} value={b.band}>
                <span className="ae-tab">
                  {bandLabel(b)}
                  {moved > 0 && <span className="ae-moved">{moved}</span>}
                  {b.status === 'unknown' && <Tag tone="amber">Unknown</Tag>}
                </span>
              </Tabs.Tab>
            );
          })}
        </Tabs.List>
      </Tabs>
    </Kit>
  );
}

function Readings({
  members,
  project,
  now,
}: {
  members: AppErrorEnvironmentView[];
  project: string;
  now: number;
}): JSX.Element {
  return (
    <Card className="ae-facts">
      <div>
        <h3>Deploy window</h3>
        {members.map((m) => (
          <DeployLine key={m.environment} env={m.environment} head={m.head} multi={members.length > 1} now={now} />
        ))}
      </div>
      <div>
        <h3>Last read</h3>
        {members.map((m) => (
          <ReadLine key={m.environment} env={m.environment} reading={m.reading} multi={members.length > 1} now={now} />
        ))}
      </div>
      <div>
        <h3>Project</h3>
        <p className="ae-line">
          <code>{project}</code>
        </p>
        <p className="ae-note">The middle of every key, so every fleet on this project names a fault the same way.</p>
      </div>
    </Card>
  );
}

function DeployLine({
  env,
  head,
  multi,
  now,
}: {
  env: string;
  head: AppErrorEnvironmentView['head'];
  multi: boolean;
  now: number;
}): JSX.Element {
  return (
    <p className="ae-line">
      {multi && <b>{env} </b>}
      {head === null ? (
        <span className="ae-note">no deployed commit read yet</span>
      ) : (
        <>
          {head.previousSha !== null && <code>{short(head.previousSha)} → </code>}
          <code>{short(head.sha)}</code>
          <span className="ae-note">
            {head.changedAt !== null
              ? ` · noticed ${relTime(head.changedAt, now)}`
              : ' · the first build read, so no deploy time — new means the last day'}
          </span>
        </>
      )}
    </p>
  );
}

function ReadLine({
  env,
  reading,
  multi,
  now,
}: {
  env: string;
  reading: ErrorReading | null;
  multi: boolean;
  now: number;
}): JSX.Element {
  if (reading === null) {
    return (
      <p className="ae-line">
        {multi && <b>{env} </b>}
        <Tag>Not read</Tag> <span className="ae-note">nothing has been read here yet</span>
      </p>
    );
  }
  return (
    <div className="ae-line">
      {multi && <b>{env} </b>}
      <span className="ae-read">
        <Tag tone={reading.status === 'ok' ? 'green' : 'amber'} fill={reading.status === 'unknown'}>
          {reading.status === 'ok' ? 'OK' : 'Unknown'}
        </Tag>
        {relTime(reading.readAt, now)}
        {reading.queryLink !== null && <ExtLink href={reading.queryLink}>Open query</ExtLink>}
      </span>
      {reading.status === 'unknown' && (
        <p className="ae-warn">
          Could not read the errors here — this is not “no errors”.
          {reading.okAt !== null && ` Last answered ${relTime(reading.okAt, now)}.`}
        </p>
      )}
      {reading.detail !== null && <p className="ae-note">{reading.detail}</p>}
      <ReadQuery reading={reading} />
    </div>
  );
}

/** The query the last answered read ran, as its script printed it. */
function ReadQuery({ reading }: { reading: ErrorReading }): JSX.Element | null {
  if (reading.query === null) return null;
  return (
    <Collapsible subject="app-error" title="Found by this query">
      <pre className="ae-stack ae-query-text">{reading.query}</pre>
    </Collapsible>
  );
}

const MOVED = ['new', 'spiking', 'returned'] as const;

function Counts({ counts, steady }: { counts: StateCounts; steady: boolean }): JSX.Element {
  return (
    <span className="ae-counts">
      {MOVED.map((state) =>
        counts[state] > 0 ? (
          <Tag key={state} tone={STATE_TONE[state]} fill>
            {counts[state]} {state}
          </Tag>
        ) : (
          <span key={state}>
            {counts[state]} {state}
          </span>
        ),
      )}
      <span>
        {counts.steady} steady, {counts.gone} gone{steady ? '' : ' (hidden)'}
      </span>
    </span>
  );
}

function ErrorTable({
  rows,
  narrowed,
  sort,
  multi,
  now,
  actions,
  onPressed,
}: {
  rows: ErrorRow[];
  narrowed: boolean;
  sort: ErrorsSort;
  multi: boolean;
  now: number;
  actions: CockpitActions;
  onPressed: () => void;
}): JSX.Element {
  if (rows.length === 0) {
    return (
      <p className="empty ae-empty">{narrowed ? 'Nothing here matches the filter.' : 'Nothing has moved here.'}</p>
    );
  }
  const head = { sort, actions };
  const lead = rows.find((row) => row.tracker?.status === 'none');
  return (
    <div className="ae-scroll">
      <table className="ae-tbl">
        <thead>
          <tr>
            <SortHead by="state" {...head}>
              State
            </SortHead>
            <th>Error</th>
            <SortHead by="first" {...head}>
              First seen
            </SortHead>
            <SortHead by="last" {...head}>
              Last seen
            </SortHead>
            <th>14 days</th>
            <SortHead by="count" className="ae-n" {...head}>
              Count
            </SortHead>
            <th>Linked to</th>
            <th>Tracker</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <ErrorTableRow key={row.key} row={row} first={row === lead} multi={multi} now={now} onPressed={onPressed} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Two rows: what is known, in columns, and under it what was said of it and every press, on one line. */
function ErrorTableRow({
  row,
  first,
  multi,
  now,
  onPressed,
}: {
  row: ErrorRow;
  /** The table's first error with no ticket, whose File bug is the filled one. */
  first: boolean;
  multi: boolean;
  now: number;
  onPressed: () => void;
}): JSX.Element {
  const quiet = isMoved(row.state) ? '' : 'ae-quiet';
  return (
    <Fragment>
      <tr className={quiet}>
        <td>
          <Tag tone={STATE_TONE[row.state]} fill={isMoved(row.state)}>
            {capitalise(row.state)}
          </Tag>
          {row.state === 'spiking' && row.spike !== null && (
            <span className="ae-rate">
              {perDay(row.spike.perDay)}/day vs {perDay(row.spike.baselinePerDay)} usual
              {multi && ` on ${row.environment}`}
            </span>
          )}
        </td>
        <td className="ae-title">
          <b>{row.title}</b>
          <span className="ae-meta">
            <code>{row.key}</code>
            {row.operation !== null && <code>{row.operation}</code>}
            {row.frames[0] !== undefined && <code>{row.frames[0]}</code>}
            {multi && <span>on {row.environments.join(', ')}</span>}
          </span>
        </td>
        <td className="ae-when">{relTime(row.firstSeen, now)}</td>
        <td className="ae-when">{relTime(row.lastSeen, now)}</td>
        <td>
          <Spark daily={row.daily} state={row.state} />
        </td>
        <td className="ae-n">{row.count}</td>
        <td>
          <LinkCell link={row.link} />
        </td>
        <td>
          <TrackerCell tracker={row.tracker} />
        </td>
      </tr>
      <tr className={`ae-under ${quiet}`}>
        <td />
        <td colSpan={7}>
          <AgentNote triage={row.triage} now={now} />
          <div className="ae-acts">
            <TrackerPresses row={row} first={first} onPressed={onPressed} />
            <TriagePress row={row} onPressed={onPressed} />
            <SnoozeControl errorKey={row.key} snooze={row.snooze} onPressed={onPressed} />
            {row.url !== null && <ExtLink href={row.url}>Open in telemetry</ExtLink>}
            <CopyButton
              usage="app-error.copy"
              className="ae-copy"
              title="Copy the error, its spike and its stack, to send to someone"
              label="Copy details"
              text={async () => (await copyErrorReport(row.key, row.environment)) ?? Promise.reject(new Error('gone'))}
            />
          </div>
          <AppErrorDetailFold row={row} />
        </td>
      </tr>
    </Fragment>
  );
}

function Spark({ daily, state }: { daily: number[]; state: ErrorState }): JSX.Element {
  const top = Math.max(1, ...daily);
  return (
    <span className="ae-spark" title={`${daily.join(', ')} a day over the last ${daily.length} days`}>
      {daily.map((count, i) => (
        <i
          key={i}
          className={i >= daily.length - RECENT_DAYS ? `ae-bar ae-${state}` : 'ae-bar'}
          style={{ height: `${Math.max(count === 0 ? 0 : 8, Math.round((count / top) * 100))}%` }}
        />
      ))}
    </span>
  );
}

function LinkCell({ link }: { link: ErrorLink | null }): JSX.Element {
  if (link === null) return <span className="ae-none">—</span>;
  const refs = link.goalRef === null ? link.tied : [link.goalRef];
  const candidates = link.candidates === null ? 'unknown' : String(link.candidates);
  return (
    <div className="ae-link" title={`${link.why} (candidates: ${candidates})`}>
      {link.goalRef === null && <span>No link</span>}
      {refs.length > 0 && (
        <span className="cn-refs">
          {refs.map((goalRef) => (
            <Ref key={goalRef} to={goalRef} />
          ))}
        </span>
      )}
      {link.how.length > 0 && <span>by {link.how.map((how) => HOW_SAID[how]).join(', ')}</span>}
      {link.goalRef === null && (
        <span className="ae-note">
          {link.why} (candidates: {candidates})
        </span>
      )}
    </div>
  );
}

function short(sha: string): string {
  return sha
    .split(' ')
    .map((s) => s.slice(0, 7))
    .join(' ');
}
