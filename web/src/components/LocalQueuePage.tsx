import { useState, type JSX, type ReactNode } from 'react';
import { TextInput } from '@mantine/core';
import { api } from '../api.js';
import { usePolled, useNow } from '../hooks.js';
import type { LocalQueueEntryView, LocalQueuePayload, LocalQueueRunningView } from '../types.js';
import { SubmitButton, useAsyncAction } from './AsyncButton.js';
import { Button } from './button.js';
import { Card, CardHead } from './kit.js';
import { Label } from './label.js';
import { Tag, type TagTone } from './tag.js';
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
    <Button usage={{ counted: 'local-run.view' }} onClick={onOpen}>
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
      actions={
        <Button usage="local-run.edit" size="small" onClick={() => act(api.pauseLocalQueue(!reading.paused))}>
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
        <div className="lq-side">
          <RecordForm onQueued={reload} />
          <Card>
            <CardHead title="Up next" count={reading.queued.length}>
              <Button usage="local-run.edit" ghost size="small" onClick={() => act(api.reorderLocalQueue())}>
                Ask the supervisor to reorder
              </Button>
            </CardHead>
            {reading.queued.length === 0 && <p className="lq-text">Nothing is waiting.</p>}
            <ol className="lq-list">
              {reading.queued.map((entry) => (
                <Queued key={entry.id} entry={entry} now={now} act={act} />
              ))}
            </ol>
          </Card>
        </div>
        <aside className="lq-side">
          <Card>
            <CardHead title="Recent" />
            {reading.recent.length === 0 && <p className="lq-text">Nothing has run yet.</p>}
            {reading.recent.map((entry) => (
              <Recent key={entry.id} entry={entry} now={now} act={act} />
            ))}
          </Card>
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
        <RunName goal={entry.goal} title={entry.title}>
          {entry.kind === 'look' && <Tag tone="violet">To look at</Tag>}
          {entry.kind === 'preview' && <Tag tone="violet">Preview</Tag>}
        </RunName>
        <div className="lq-dim">{entry.orderReason ?? entry.why}</div>
        <div className="lq-dim">
          <code>{entry.ref}</code> · asked by {entry.askedBy} {relTime(entry.requestedAt, now)}
        </div>
      </div>
      <Button usage="local-run.reject" ghost size="small" onClick={() => act(api.removeLocal(entry.id))}>
        Remove
      </Button>
    </li>
  );
}

function RunName({ goal, title, children }: { goal: number; title: string | null; children?: ReactNode }): JSX.Element {
  return (
    <div className="lq-name">
      <span className="cn-refs">
        <Ref to={`issue:${goal}`} />
      </span>
      <b>{title ?? ''}</b>
      {children}
    </div>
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
    <Card>
      <CardHead title="Record a flow" />
      <form
        className="lq-record"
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
        <TextInput
          placeholder="Goal, e.g. 284"
          aria-label="The goal the recording is for"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
        />
        <TextInput
          placeholder="Branch (default: the goal's pull request, else the integration branch)"
          aria-label="The branch to run"
          value={ref}
          onChange={(e) => setRef(e.target.value)}
        />
        <TextInput
          placeholder="What to record — e.g. applying a workflow to book checkouts"
          aria-label="The flow to drive, screenshot and record"
          value={show}
          onChange={(e) => setShow(e.target.value)}
        />
        <SubmitButton tone="primary" phase={send.phase} usage="local-run.edit" logs={ready}>
          Queue recording
        </SubmitButton>
        {send.refusal !== null && <p className="lrun-note lrun-warn">{send.refusal}</p>}
      </form>
    </Card>
  );
}

function Notes({ supervisor }: { supervisor: LocalQueuePayload['supervisor'] }): JSX.Element {
  const empty = supervisor === null || (supervisor.notes.trim() === '' && supervisor.cards.length === 0);
  return (
    <Card>
      <CardHead title="Supervisor notes" />
      {empty || supervisor === null ? (
        <p className="lq-text">The environment supervisor has written nothing yet.</p>
      ) : (
        <>
          {supervisor.notes.trim() !== '' && <p className="lq-text lq-notes">{supervisor.notes}</p>}
          {supervisor.cards.map((card) => (
            <p key={card.id} className="lq-text lq-ask">
              Asking you: {card.prompt.split('\n')[0]}
            </p>
          ))}
        </>
      )}
    </Card>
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
      <Card>
        <CardHead title="Nothing running" />
        <p className="lq-text">The environment is free. The head of the queue starts at the next pulse.</p>
      </Card>
    );
  const up = run.startedAt === null ? 0 : now - Date.parse(run.startedAt);
  const current = run.steps[run.steps.length - 1] ?? null;
  return (
    <Card>
      <CardHead
        title={
          <>
            <span className="lrun-dot up" aria-hidden="true" /> Now running
          </>
        }
        note={
          <>
            up{' '}
            <code>
              {clock(up)} of {clock(limits.runLimitMs)}
            </code>
          </>
        }
      >
        <Button
          usage={{ counted: 'local-run.stop' }}
          tone="danger"
          ghost
          size="small"
          onClick={() => act(api.stopLocalQueue())}
        >
          Stop
        </Button>
      </CardHead>
      <div className="lq-now">
        <div>
          <RunName goal={run.goal} title={run.title} />
          <RunLine run={run} />
        </div>
        <div className="lrun-grid">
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
        <Steps run={run} now={now} />
        {current?.detail != null && <p className="lq-dim">Now: {current.detail}</p>}
        <CaptureGallery captures={run.captures} />
      </div>
    </Card>
  );
}

function Steps({ run, now }: { run: LocalQueueRunningView; now: number }): JSX.Element | null {
  if (run.steps.length === 0) return null;
  return (
    <ol className="lq-steps">
      {run.steps.map((step, i) => (
        <li key={`${step.at}-${i}`} aria-current={i === run.steps.length - 1 ? 'step' : undefined}>
          <b>{step.name}</b> {relTime(step.at, now)}
        </li>
      ))}
    </ol>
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
    <Card>
      <CardHead title="Held by something else">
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
      </CardHead>
      <p className="lq-text lq-ask">
        The environment is held by {held.holder}, since {relTime(held.since, now)}. Nothing starts until it is free
        {held.stoppable ? '' : ', and the harness cannot stop it: stop it by hand'}.
      </p>
    </Card>
  );
}

function answeringLine(run: LocalQueueRunningView): string {
  if (!run.answering) return 'not answering yet';
  return run.freeAtStart
    ? 'answering: this run’s product (nothing answered when it started)'
    : 'answering, but the environment was not checked free when this run started, so it may not be this run’s';
}

function RunLine({ run }: { run: LocalQueueRunningView }): JSX.Element {
  if (run.kind === 'look') return <div className="lq-dim">brought up for you to look at</div>;
  const merged = run.commit !== null && run.commit !== run.head;
  return (
    <div className="lq-dim">
      <code>
        {run.ref} @ {(run.commit ?? '').slice(0, 7)}
      </code>{' '}
      · {merged ? <code>{(run.integration ?? '').slice(0, 7)}</code> : 'up to date'}
      {merged && ' merged in'}
    </div>
  );
}

const STATUS_TONE: Partial<Record<LocalQueueEntryView['status'], TagTone>> = {
  passed: 'green',
  failed: 'red',
  killed: 'red',
  blocked: 'red',
};

function Recent({ entry, now, act }: { entry: LocalQueueEntryView; now: number; act: Act }): JSX.Element {
  return (
    <div className="lq-row">
      <span className="lq-status">
        <Tag tone={STATUS_TONE[entry.status]}>{entry.status}</Tag>
      </span>
      <div className="lq-body">
        <RunName goal={entry.goal} title={entry.title} />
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
    <div className="lrun-tile">
      <Label dense>{label}</Label>
      <span className="lrun-tile-value">{value}</span>
      <span className="lrun-tile-sub">{sub}</span>
    </div>
  );
}

function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
