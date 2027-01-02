import type { JSX } from 'react';
import type { NeedRow } from '../view/needsYou.js';
import { allAsks, type LineGoal, type LineTrain } from '../view/goalLine.js';
import { BareButton } from '../components/button.js';
import { Ref } from '../components/refs.js';
import { Icon } from '../components/icons.js';
import type { PrGates } from '../view/prGates.js';
import { classes } from '../components/classes.js';
import { fmtUsd } from '../components/util.js';
import { snoozeWords } from '../view/snooze.js';
import { builtOf } from '../view/lineNews.js';
import { Tower } from './goalLineNews.js';
import { Held, MoreParts, PartName } from './goalLineBits.js';
import { Star, gold } from './goalLinePriority.js';
import { OwnerLabel, type Head } from './goalLineOwners.js';

// → docs/spec/needs-you.md#the-line

export const HEAD = 26;
export const ROW = 30;
/** A row with a second line under its name — the urgent reason, what holds it, its release's watch, its spend. */
const TALL = 44;
const hasSub = (why: string | null, goal?: LineGoal): boolean =>
  why !== null || (goal !== undefined && (goal.held.length > 0 || goal.spend !== null || goal.releaseWatch !== null));
export const rowHeight = (why: string | null, goal?: LineGoal): number => (hasSub(why, goal) ? TALL : ROW);

/** What a robot or a ghost standing on a row's track needs above it, and more on a priority goal's rocket. */
export const headroom = (train: LineTrain | null, priority = false): number => {
  if (train === null) return 0;
  if (train.working.length > 0) return priority ? 26 : 18;
  return train.ghost === null ? 0 : 18;
};

const sized = (height: number, train: LineTrain, priority: boolean): { height: number; paddingTop: number } => {
  const room = headroom(train, priority);
  return { height: height + room, paddingTop: room };
};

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
  /** `more` marks the one row that stands for the parts the goal keeps hidden. */
  parts: { part: LineTrain; y: number; why: string | null; more: boolean }[];
  /** The urgent ask's reason, written under the goal's name. */
  why: string | null;
  /** The module and feature rows drawn above this goal. */
  heads: Head[];
  /** Under a folded module or feature: only its owner rows are drawn. */
  hidden: boolean;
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

function GoalFold({
  goal,
  open,
  onFold,
}: {
  goal: LineGoal;
  open: boolean;
  onFold: (key: string, open: boolean) => void;
}): JSX.Element {
  if (goal.parts.length === 0) return <i className="cn-gl-fold" />;
  return (
    <BareButton
      usage="escalation.expand"
      className="cn-gl-fold"
      aria-expanded={open}
      aria-label={`${open ? 'Fold' : 'Show'} the parts of ${goal.label}`}
      onClick={() => onFold(goal.ref, !open)}
    >
      <i className={open ? 'fold-caret open' : 'fold-caret'} aria-hidden="true">
        ›
      </i>
    </BareButton>
  );
}

/** The goal's second line: the urgent reason, its release's watch, or what holds it; then its spend. */
function GoalSub({ goal, why }: { goal: LineGoal; why: string | null }): JSX.Element | null {
  if (!hasSub(why, goal)) return null;
  const watch = goal.releaseWatch;
  const regressed = watch?.reading === 'regressed';
  return (
    <span className="cn-gl-line cn-gl-sub">
      {why !== null ? (
        <em className="cn-gl-why" title={why}>
          {why}
        </em>
      ) : watch !== null && (regressed || goal.held.length === 0) ? (
        <em className={classes('cn-gl-release', regressed && 'cn-gl-release-regressed')} title={watch.said.join('\n')}>
          {watch.short}
        </em>
      ) : (
        <Held held={goal.held} />
      )}
      {goal.spend !== null && <em className="cn-gl-spend">{fmtUsd(goal.spend)}</em>}
    </span>
  );
}

/** A folded goal's parts: how many, and how many of them are merged. */
function PartsSaid({ goal }: { goal: LineGoal }): JSX.Element {
  const built = builtOf(goal);
  const parts = `${String(goal.parts.length)} parts`;
  if (built === null) return <em>{parts}</em>;
  return (
    <em className="cn-gl-built" title={`${String(built.merged)} of ${String(built.of)} parts merged`}>
      <Tower built={built} size={4} />
      {parts}
    </em>
  );
}

function GoalLabel({
  row,
  on,
  onFold,
  onPick,
}: {
  row: Placed;
  on: boolean;
  onFold: (key: string, open: boolean) => void;
  onPick: (row: NeedRow) => void;
}): JSX.Element {
  const { goal, open, why } = row;
  return (
    <div
      className={classes(
        'cn-gl-label',
        'cn-gl-goal',
        on && 'cn-on',
        goal.urgent && 'cn-gl-label-urgent',
        goal.idle && 'cn-gl-label-idle',
        goal.snoozed !== null && 'cn-gl-label-snoozed',
        gold(goal.priority, 'cn-gl-label-priority'),
      )}
      style={sized(rowHeight(why, goal), goal, goal.priority)}
    >
      <span className="cn-gl-line">
        <GoalFold goal={goal} open={open} onFold={onFold} />
        <span className="cn-refs">
          <Ref to={goal.ref} />
        </span>
        <Star on={goal.priority} />
        <GoalTitle goal={goal} onPick={onPick} />
        {!open && goal.parts.length > 0 && <PartsSaid goal={goal} />}
        {goal.state === 'watching' && <em className="cn-gl-watching">watching</em>}
        {goal.snoozed !== null && <em className="cn-gl-snoozed">{snoozeWords(goal.snoozed)}</em>}
      </span>
      <GoalSub goal={goal} why={why} />
    </div>
  );
}

const GATE_ICON = { CI: 'flask', Review: 'review', Comments: 'chat' } as const;

/** A part's pull request gates — CI, review, comments — as icons, then the first one holding it. */
function Gates({ gates }: { gates: PrGates }): JSX.Element {
  const said = gates.gates.map((g) => `${g.name}: ${g.said}`).join(' · ');
  return (
    <span className="cn-gl-gates" title={said} aria-label={said}>
      {gates.gates.map((g) => (
        <span key={g.name} className={`cn-gl-gate cn-gl-gate-${g.tone}`} aria-hidden="true">
          <Icon name={GATE_ICON[g.name]} size={13} />
        </span>
      ))}
      {gates.word !== null && (
        <em className={`cn-gl-gate-word cn-gl-gate-${gates.tone}`} aria-hidden="true">
          {gates.word}
        </em>
      )}
    </span>
  );
}

function PartLabel({
  part,
  why,
  on,
  priority,
}: {
  part: LineTrain;
  why: string | null;
  on: boolean;
  priority: boolean;
}): JSX.Element {
  return (
    <div className={classes('cn-gl-label cn-gl-part', on && 'cn-on')} style={sized(rowHeight(why), part, priority)}>
      <span className="cn-gl-line">
        <PartName part={part} />
        {(part.gates === null || part.state === 'stopped') && <em>{STATE_WORD[part.state]}</em>}
        {part.gates !== null && <Gates gates={part.gates} />}
      </span>
      {why !== null && (
        <span className="cn-gl-line cn-gl-sub">
          <em className="cn-gl-why" title={why}>
            {why}
          </em>
        </span>
      )}
    </div>
  );
}

export function Labels({
  rows,
  selected,
  waiting,
  onPick,
  onFeature,
  onFold,
}: {
  rows: readonly Placed[];
  selected: string | null;
  waiting: ReadonlyMap<string, number>;
  onPick: (row: NeedRow) => void;
  onFeature: (issueNumber: number) => void;
  onFold: (key: string, open: boolean) => void;
}): JSX.Element {
  const has = (train: LineTrain): boolean => train.asks.some((ask) => ask.id === selected);
  return (
    <div className="cn-gl-labels" style={{ paddingTop: HEAD }}>
      {rows.map((row) => (
        <div key={row.goal.ref} className="cn-gl-tree">
          {row.heads.map((head) => (
            <OwnerLabel
              key={head.key}
              head={head}
              height={ROW}
              room={headroom(head.train)}
              waiting={waiting.get(head.key) ?? 0}
              onFeature={onFeature}
              onFold={onFold}
            />
          ))}
          {!row.hidden && <GoalLabel row={row} on={has(row.goal)} onFold={onFold} onPick={onPick} />}
          {!row.hidden &&
            row.parts.map(({ part, why, more }) =>
              more ? (
                <div key={part.key} className="cn-gl-label cn-gl-part" style={sized(ROW, part, row.goal.priority)}>
                  <span className="cn-gl-line">
                    <MoreParts part={part} onOpen={() => onFold(row.goal.ref, true)} />
                  </span>
                </div>
              ) : (
                <PartLabel key={part.key} part={part} why={why} on={has(part)} priority={row.goal.priority} />
              ),
            )}
        </div>
      ))}
    </div>
  );
}
