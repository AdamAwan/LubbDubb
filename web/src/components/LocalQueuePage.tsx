import { useState, type JSX } from 'react';
import { api } from '../api.js';
import { usePolled, useNow } from '../hooks.js';
import type { LocalQueueEntryView, LocalQueuePayload, LocalQueueRunningView } from '../types.js';
import { SubmitButton, useAsyncAction } from './AsyncButton.js';
import { Button, ButtonRow } from './button.js';
import { CaptureGallery, FoldedCaptures } from './LocalQueueCaptures.js';
import { Page } from './Page.js';
import { Ref } from './refs.js';
import { relTime } from './util.js';

// → docs/spec/local-queue.md#in-the-cockpit

const REFRESH_MS = 5_000;

type Act = (work: Promise<unknown>) => void;

const loadQueue = (): Promise<LocalQueuePayload> => api.getLocalQueue();

function RunningLocally({ onOpen }: { onOpen: () => void }): JSX.Element {
  return (
    <Button usage={{ counted: 'local-run.view' }} ghost onClick={onOpen}>
      Running locally
    </Button>
  );
}

/** With the queue off or unreadable, the tab is the way to the running-locally panel the queue would otherwise replace. */
export function LocalQueuePage({ onRunningLocally }: { onRunningLocally: () => void }): JSX.Element {
  const { reading, failed, reload } = usePolled(loadQueue, REFRESH_MS);
  const now = useNow(1_000);
  if (reading === null)
    return (
      <Page title="Local" actions={<RunningLocally onOpen={onRunningLocally} />}>
        <p className="empty">{failed ? 'The local queue could not be read.' : 'Reading the local queue…'}</p>
      </Page>
    );
  const act: Act = (work) => void work.finally(reload);
  if (!reading.on)
    return (
      <Page
        title="Local"
        blurb="One queue in front of this machine's one environment."
        actions={<RunningLocally onOpen={onRunningLocally} />}
      >
        <p className="empty">
          The local queue is off. Turn on localQueue.on on the Config page to run local tests through it.
        </p>
      </Page>
    );
  return (
    <Page
      title="Local"
      count={`${reading.queued.length} waiting`}
      blurb="One at a time on this machine, in the order the environment supervisor keeps. A run counts as tested when it had the latest integration branch in it."
      className="lq-page"
      actions={
        <Button usage="local-run.edit" ghost size="small" onClick={() => act(api.pauseLocalQueue(!reading.paused))}>
          {reading.paused ? 'Resume queue' : 'Pause queue'}
        </Button>
      }
    >
      <Running
        run={reading.running}
        held={reading.held}
        limits={reading.limits}
        url={reading.url}
        now={now}
        act={act}
      />
      <div className="lq-cols">
        <section className="lq-card lq-main">
          <RecordForm onQueued={reload} />
          <h2>Up next</h2>
          {reading.queued.length === 0 && <p className="empty">Nothing is waiting.</p>}
          <ol className="lq-list">
            {reading.queued.map((entry) => (
              <Queued key={entry.id} entry={entry} now={now} act={act} />
            ))}
          </ol>
          <ButtonRow>
            <Button usage="local-run.edit" ghost size="small" onClick={() => act(api.reorderLocalQueue())}>
              Ask the supervisor to reorder
            </Button>
          </ButtonRow>
        </section>
        <aside className="lq-side">
          <section className="lq-card">
            <h2>Recent</h2>
            {reading.recent.length === 0 && <p className="empty">Nothing has run yet.</p>}
            {reading.recent.map((entry) => (
              <Recent key={entry.id} entry={entry} now={now} act={act} />
            ))}
          </section>
          <Notes supervisor={reading.supervisor} />
        </aside>
      </div>
    </Page>
  );
}

function Queued({ entry, now, act }: { entry: LocalQueueEntryView; now: number; act: Act }): JSX.Element {
  return (
    <li className="lq-row">
      <span className="lq-pos">{entry.position}</span>
      <div className="lq-body">
        <div>
          <Ref to={`issue:${entry.goal}`} /> {entry.title ?? ''}
          {entry.kind === 'look' && <span className="lq-tag">to look at</span>}
          {entry.kind === 'preview' && <span className="lq-tag">preview</span>}
        </div>
        <div className="lq-dim">{entry.orderReason ?? entry.why}</div>
        <div className="lq-dim lq-mono">
          {entry.ref} · asked by {entry.askedBy} {relTime(entry.requestedAt, now)}
        </div>
      </div>
      <Button usage="local-run.reject" ghost size="small" onClick={() => act(api.removeLocal(entry.id))}>
        Remove
      </Button>
    </li>
  );
}

function RecordForm({ onQueued }: { onQueued: () => void }): JSX.Element {
  const [goal, setGoal] = useState('');
  const [ref, setRef] = useState('');
  const [show, setShow] = useState('');
  const send = useAsyncAction();
  const issue = Number(goal.replace(/^#/, ''));
  const ready = Number.isInteger(issue) && issue > 0 && show.trim() !== '';
  return (
    <form
      className="lrun-say lq-record"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        void send.run(async () => {
          await api.queueLocal({
            issue,
            kind: 'preview',
            show: show.trim(),
            ...(ref.trim() === '' ? {} : { ref: ref.trim() }),
          });
          setShow('');
          onQueued();
        });
      }}
    >
      <h2>Record a flow</h2>
      <div className="lrun-say-row">
        <input
          placeholder="Goal, e.g. 284"
          aria-label="The goal the recording is for"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
        />
        <input
          placeholder="Branch (default: the goal's pull request, else the integration branch)"
          aria-label="The branch to run"
          value={ref}
          onChange={(e) => setRef(e.target.value)}
        />
      </div>
      <div className="lrun-say-row">
        <input
          placeholder="What to record — e.g. applying a workflow to book checkouts"
          aria-label="The flow to drive, screenshot and record"
          value={show}
          onChange={(e) => setShow(e.target.value)}
        />
        <SubmitButton phase={send.phase} usage="local-run.edit" logs={ready}>
          Queue recording
        </SubmitButton>
      </div>
      {send.refusal !== null && <p className="lrun-note lrun-warn">{send.refusal}</p>}
    </form>
  );
}

function Notes({ supervisor }: { supervisor: LocalQueuePayload['supervisor'] }): JSX.Element {
  const empty = supervisor === null || (supervisor.notes.trim() === '' && supervisor.cards.length === 0);
  return (
    <section className="lq-card">
      <h2>Supervisor notes</h2>
      {empty || supervisor === null ? (
        <p className="empty">The environment supervisor has written nothing yet.</p>
      ) : (
        <>
          {supervisor.notes.trim() !== '' && <p className="lq-notes">{supervisor.notes}</p>}
          {supervisor.cards.map((card) => (
            <p key={card.id} className="lq-ask">
              Asking you: {card.prompt.split('\n')[0]}
            </p>
          ))}
        </>
      )}
    </section>
  );
}

function Running({
  run,
  held,
  limits,
  url,
  now,
  act,
}: {
  run: LocalQueueRunningView | null;
  held: LocalQueuePayload['held'];
  limits: LocalQueuePayload['limits'];
  url: string;
  now: number;
  act: Act;
}): JSX.Element {
  if (run === null && held !== null) return <Held held={held} now={now} act={act} />;
  if (run === null)
    return (
      <section className="lq-card lq-now">
        <h2>Nothing running</h2>
        <p className="empty">The environment is free. The head of the queue starts at the next pulse.</p>
      </section>
    );
  const up = run.startedAt === null ? 0 : now - Date.parse(run.startedAt);
  const current = run.steps[run.steps.length - 1] ?? null;
  return (
    <section className="lq-card lq-now">
      <div className="lq-head">
        <h2>
          <span className="lq-dot" aria-hidden="true" /> Now running
        </h2>
        <span className="lq-dim lq-mono">
          up {clock(up)} of {clock(limits.runLimitMs)}
        </span>
        <Button
          usage={{ counted: 'local-run.stop' }}
          tone="danger"
          ghost
          size="small"
          onClick={() => act(api.stopLocalQueue())}
        >
          Stop
        </Button>
      </div>
      <div>
        <Ref to={`issue:${run.goal}`} /> {run.title ?? ''}
      </div>
      <div className="lq-dim lq-mono">{runLine(run)}</div>
      <div className="lq-tiles">
        <Tile label="Why it's here" value={run.why} sub={`asked by ${run.askedBy}`} />
        <Tile
          label="App"
          value={url === '' ? 'no URL set' : url}
          sub={url === '' ? 'the start limit is off' : answeringLine(run)}
        />
        <Tile
          label="Spent"
          value={run.costUsd === null ? '—' : `$${run.costUsd.toFixed(2)}`}
          sub={`${run.turns ?? 0} turns`}
        />
      </div>
      {run.steps.length > 0 && (
        <ol className="lq-steps">
          {run.steps.map((step, i) => (
            <li key={`${step.at}-${i}`} className={i === run.steps.length - 1 ? 'lq-step lq-step-now' : 'lq-step'}>
              <b>{step.name}</b>
              <span className="lq-dim">{relTime(step.at, now)}</span>
            </li>
          ))}
        </ol>
      )}
      {current?.detail != null && <p className="lq-now-line">Now: {current.detail}</p>}
      <CaptureGallery captures={run.captures} />
    </section>
  );
}

function Held({
  held,
  now,
  act,
}: {
  held: NonNullable<LocalQueuePayload['held']>;
  now: number;
  act: Act;
}): JSX.Element {
  return (
    <section className="lq-card lq-now">
      <div className="lq-head">
        <h2>Held by something else</h2>
        {held.stoppable && (
          <Button
            usage={{ counted: 'local-run.stop' }}
            tone="danger"
            ghost
            size="small"
            onClick={() => act(api.stopLocalQueue())}
          >
            Stop it
          </Button>
        )}
      </div>
      <p className="lq-ask">
        The environment is held by {held.holder}, since {relTime(held.since, now)}. Nothing starts until it is free
        {held.stoppable ? '' : ', and the harness cannot stop it: stop it by hand'}.
      </p>
    </section>
  );
}

function answeringLine(run: LocalQueueRunningView): string {
  if (!run.answering) return 'not answering yet';
  return run.freeAtStart
    ? 'answering: this run’s product (nothing answered when it started)'
    : 'answering, but the environment was not checked free when this run started, so it may not be this run’s';
}

function runLine(run: LocalQueueRunningView): string {
  if (run.kind === 'look') return 'brought up for you to look at';
  const commit = (run.commit ?? '').slice(0, 7);
  const merged = run.commit !== null && run.commit !== run.head;
  return `${run.ref} @ ${commit} · ${merged ? `${(run.integration ?? '').slice(0, 7)} merged in` : 'up to date'}`;
}

function Recent({ entry, now, act }: { entry: LocalQueueEntryView; now: number; act: Act }): JSX.Element {
  const bad = entry.status === 'failed' || entry.status === 'killed' || entry.status === 'blocked';
  const tone = bad ? 'lq-status lq-bad' : entry.status === 'passed' ? 'lq-status lq-good' : 'lq-status';
  return (
    <div className="lq-recent">
      <span className={tone}>{entry.status}</span>
      <div className="lq-body">
        <div>
          <Ref to={`issue:${entry.goal}`} /> {entry.title ?? ''}
        </div>
        <div className="lq-dim">
          {entry.endReason ?? ''}
          {entry.limit !== null ? ` (the ${entry.limit} limit)` : ''}
          {entry.endedAt !== null ? ` · ${relTime(entry.endedAt, now)}` : ''}
        </div>
        <FoldedCaptures captures={entry.captures} />
      </div>
      {(entry.status === 'killed' || entry.status === 'blocked') && (
        <Button usage="local-run.edit" ghost size="small" onClick={() => act(api.requeueLocal(entry.id))}>
          Run again
        </Button>
      )}
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }): JSX.Element {
  return (
    <div className="lq-tile">
      <span className="lq-label">{label}</span>
      <span>{value}</span>
      <span className="lq-dim">{sub}</span>
    </div>
  );
}

function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
