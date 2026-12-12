import type { JSX } from 'react';
import type { NeedRow } from '../view/needsYou.js';
import { allAsks, type LineGoal, type LineTrain } from '../view/goalLine.js';
import { BareButton } from '../components/button.js';
import { Ref } from '../components/refs.js';
import { classes } from '../components/classes.js';
import { fmtUsd } from '../components/util.js';
import { snoozeWords } from '../view/snooze.js';
import { Held, MoreParts, PartName } from './goalLineBits.js';
import { Star, gold } from './goalLinePriority.js';
import { OwnerLabel, type Head } from './goalLineOwners.js';

// → docs/spec/needs-you.md#the-line

export const HEAD = 26;
export const ROW = 30;
/** The room under a train for its urgent ask's reason, two lines at most. */
export const REASON = 34;
/** The room each ask past a train's first takes, stacked one stop per ask. */
export const STACK = 26;
export const stackOf = (train: LineTrain): number => Math.max(0, train.asks.length - 1) * STACK;

export const STATE_WORD: Record<LineTrain['state'], string> = {
  stopped: 'stopped on you',
  moving: 'moving',
  watching: 'watching',
  waiting: 'waiting',
  done: 'merged',
  snoozed: 'snoozed',
};

export interface Placed {
  goal: LineGoal;
  y: number;
  open: boolean;
  parts: { part: LineTrain; y: number; why: string | null }[];
  /** The urgent ask's reason, written on its own line under the goal's row. */
  why: string | null;
  /** The module and feature rows drawn above this goal, each with the row it hangs from. */
  heads: Head[];
  /** Where the goal's feature row stands, which its track runs from. */
  from: number;
}

function GoalTitle({ goal, onPick }: { goal: LineGoal; onPick: (row: NeedRow) => void }): JSX.Element {
  const ask = allAsks(goal)[0];
  if (ask === undefined) return <span className="cn-gl-title">{goal.label}</span>;
  return (
    <BareButton
      usage="escalation.expand"
      className="cn-gl-title"
      title={`${goal.label} — put its ask in front`}
      onClick={() => onPick(ask)}
    >
      {goal.label}
    </BareButton>
  );
}

export function Labels({
  rows,
  selected,
  onToggle,
  onPick,
  onFeature,
}: {
  rows: readonly Placed[];
  selected: string | null;
  onToggle: (goal: LineGoal, open: boolean) => void;
  onPick: (row: NeedRow) => void;
  onFeature: (issueNumber: number) => void;
}): JSX.Element {
  const has = (train: LineTrain): boolean => train.asks.some((ask) => ask.id === selected);
  return (
    <div className="cn-gl-labels cn-plainrefs" style={{ paddingTop: HEAD }}>
      {rows.map(({ goal, open, parts, heads, why }) => (
        <div key={goal.ref}>
          {heads.map((head) => (
            <OwnerLabel key={head.key} head={head} height={ROW} onFeature={onFeature} />
          ))}
          <div
            className={classes(
              'cn-gl-label',
              'cn-gl-goal',
              has(goal) && 'cn-on',
              goal.urgent && 'cn-gl-label-urgent',
              goal.idle && 'cn-gl-label-idle',
              goal.snoozed !== null && 'cn-gl-label-snoozed',
              gold(goal.priority, 'cn-gl-label-priority'),
            )}
            style={{ height: ROW + stackOf(goal) }}
          >
            {goal.parts.length > 0 ? (
              <BareButton
                usage="escalation.expand"
                className="cn-gl-fold"
                aria-expanded={open}
                aria-label={`${open ? 'Fold' : 'Show'} the parts of ${goal.label}`}
                onClick={() => onToggle(goal, !open)}
              >
                <i className={open ? 'fold-caret open' : 'fold-caret'} aria-hidden="true">
                  ›
                </i>
              </BareButton>
            ) : (
              <i className="cn-gl-fold" />
            )}
            <span className="cn-refs">
              <Ref to={goal.ref} />
            </span>
            <Star on={goal.priority} />
            <GoalTitle goal={goal} onPick={onPick} />
            {!open && goal.parts.length > 0 && <em>{goal.parts.length} parts</em>}
            {open && <MoreParts hidden={goal.parts.length - parts.length} onOpen={() => onToggle(goal, true)} />}
            {goal.state === 'watching' && <em className="cn-gl-watching">watching</em>}
            {goal.snoozed !== null && <em className="cn-gl-snoozed">{snoozeWords(goal.snoozed)}</em>}
            {goal.spend !== null && <em className="cn-gl-spend">{fmtUsd(goal.spend)}</em>}
            <Held held={goal.held} />
          </div>
          {why !== null && <div style={{ height: REASON }} />}
          {parts.map(({ part, why: partWhy }) => (
            <div key={part.key}>
              <div
                className={classes('cn-gl-label cn-gl-part', has(part) && 'cn-on')}
                style={{ height: ROW + stackOf(part) }}
              >
                <PartName part={part} />
                <em>{STATE_WORD[part.state]}</em>
              </div>
              {partWhy !== null && <div style={{ height: REASON }} />}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
