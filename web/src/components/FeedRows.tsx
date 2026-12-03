import { useEffect, useRef, useState, type JSX } from 'react';
import type { FeedKind, SupervisorFeedRow, SupervisorLine } from '../types.js';
import { BareButton } from './button.js';
import { Ref } from './refs.js';
import { Tag, type TagTone } from './tag.js';
import { relTime } from './util.js';

// → docs/spec/06-feed.md#in-the-cockpit

const KIND_MARK: Record<FeedKind, { label: string; tone: TagTone; fill?: boolean; dashed?: boolean; title: string }> = {
  woke: { label: 'woke', tone: 'blue', title: 'A wake started, and these are the events it woke for' },
  read: { label: 'read', tone: 'grey', title: 'The supervisor read the goal' },
  action: { label: 'move', tone: 'accent', fill: true, title: 'A move was picked or a worker dispatched' },
  asked: { label: 'asked', tone: 'violet', fill: true, title: 'A card was raised or a conversation opened' },
  decided: { label: 'decided', tone: 'green', title: 'A hold, a timer, a proof plan, a verdict or the notes' },
  refused: {
    label: 'refused',
    tone: 'amber',
    dashed: true,
    title: 'The harness refused a call, or the budget held a wake',
  },
  error: { label: 'error', tone: 'red', fill: true, title: 'A wake failed, or wakes are paused on a limit' },
  slept: { label: 'slept', tone: 'grey', dashed: true, title: 'The wake ended' },
};

export function FeedKindMark({ kind }: { kind: FeedKind }): JSX.Element {
  const mark = KIND_MARK[kind];
  return (
    <Tag tone={mark.tone} fill={mark.fill} dashed={mark.dashed} title={mark.title}>
      {mark.label}
    </Tag>
  );
}

function clock(iso: string): string {
  return new Date(iso).toLocaleString();
}

export function aheadOf(iso: string, now: number): string {
  const mins = Math.max(0, Math.round((new Date(iso).getTime() - now) / 60_000));
  if (mins < 60) return `in ${mins}m`;
  if (mins < 48 * 60) return `in ${Math.floor(mins / 60)}h ${mins % 60}m`;
  return `in ${Math.round(mins / 1440)}d`;
}

function FeedRowLine({ row, now, goal }: { row: SupervisorFeedRow; now: number; goal: boolean }): JSX.Element {
  return (
    <li className={`sf-row sf-k-${row.kind}`}>
      <time className="sf-at" dateTime={row.at} title={clock(row.at)}>
        {relTime(row.at, now)}
      </time>
      {goal && (
        <span className="sf-goal cn-refs">
          {row.goal === null ? '—' : row.goal < 0 ? 'module' : <Ref to={`issue:${row.goal}`} />}
        </span>
      )}
      <span className="sf-kind">
        <FeedKindMark kind={row.kind} />
      </span>
      <span className="sf-text">{row.text}</span>
    </li>
  );
}

/**
 * The newest id drawn when the operator scrolled down into the list, or null while its top is in
 * view. Rows newer than it are held back, so a row arriving never moves what is being read.
 */
function useHeldTop(rows: readonly SupervisorFeedRow[], list: { readonly current: HTMLElement | null }) {
  const newest = useRef<number | null>(null);
  newest.current = rows[0]?.id ?? null;
  const [heldAt, setHeldAt] = useState<number | null>(null);
  useEffect(() => {
    const onScroll = (): void => {
      const away = (list.current?.getBoundingClientRect().top ?? 0) < -40;
      setHeldAt((prev) => (away ? (prev ?? newest.current) : null));
    };
    document.addEventListener('scroll', onScroll, true);
    return () => document.removeEventListener('scroll', onScroll, true);
  }, [list]);
  return { heldAt, release: () => setHeldAt(null) };
}

export function FeedList({
  rows,
  now,
  goal = true,
  hold = false,
}: {
  rows: readonly SupervisorFeedRow[];
  now: number;
  goal?: boolean;
  hold?: boolean;
}): JSX.Element {
  const list = useRef<HTMLDivElement | null>(null);
  const { heldAt, release } = useHeldTop(rows, list);
  const held = hold && heldAt !== null ? rows.filter((r) => r.id > heldAt).length : 0;
  const shown = held > 0 && heldAt !== null ? rows.filter((r) => r.id <= heldAt) : rows;
  return (
    <div className="sf-list" ref={list}>
      {held > 0 && (
        <BareButton
          usage="feed.expand"
          className="sf-new"
          onClick={() => {
            release();
            list.current?.scrollIntoView({ block: 'start' });
          }}
        >
          {held} new — show
        </BareButton>
      )}
      <ul className={goal ? 'sf-rows' : 'sf-rows sf-one'}>
        {shown.map((row) => (
          <FeedRowLine key={row.id} row={row} now={now} goal={goal} />
        ))}
      </ul>
    </div>
  );
}

/** One supervisor in a line: its goal, whether it is awake, its next look, what it has picked, and failing wakes. */
export function SupervisorLineView({
  line,
  now,
  goal = true,
}: {
  line: SupervisorLine;
  now: number;
  goal?: boolean;
}): JSX.Element {
  return (
    <span className="sf-line">
      {goal && (
        <span className="cn-refs">
          <Ref to={`issue:${line.goal}`} />
        </span>
      )}
      {line.status === 'waking' ? (
        <Tag tone="blue" fill title="A turn is running for this goal now">
          waking
        </Tag>
      ) : (
        <Tag tone="grey" title="Asleep until an event arrives for this goal">
          {line.status}
        </Tag>
      )}
      <span className="sf-fact" title={line.nextTimerAt === null ? undefined : clock(line.nextTimerAt)}>
        {line.nextTimerAt === null ? 'no timer' : `next look ${aheadOf(line.nextTimerAt, now)}`}
      </span>
      <span className="sf-fact">
        {line.pendingPicks === 0
          ? 'nothing picked'
          : `${line.pendingPicks} pick${line.pendingPicks === 1 ? '' : 's'} waiting`}
      </span>
      {line.lastWakeAt !== null && <span className="sf-fact sf-faint">woke {relTime(line.lastWakeAt, now)}</span>}
      {line.failedWakes > 0 && (
        <Tag tone="red" fill title={`${line.failedWakes} wake(s) in a row have failed for this goal`}>
          {`⚠ ${line.failedWakes} failed`}
        </Tag>
      )}
    </span>
  );
}
