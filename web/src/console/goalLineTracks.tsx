import type { CSSProperties, JSX, ReactNode } from 'react';
import { isUrgent } from '../view/needsYou.js';
import { LINE_JOIN, LINE_PLAN, LINE_STATIONS, type LineGoal, type LineTrain } from '../view/goalLine.js';
import { classes } from '../components/classes.js';
import { moving, useMove } from './lineNewsContext.js';
import { HEAD, type Placed } from './goalLineLabels.js';

// → docs/spec/needs-you.md#parts

const WIDTH = 1000;
const STEP = WIDTH / LINE_STATIONS.length;
export const x = (station: number): number => (station + 0.5) * STEP;
const START = x(0);
const END = x(LINE_STATIONS.length - 1);
const FORK = x(LINE_PLAN) + 30;
export const JOIN = x(LINE_JOIN) - 30;
export const BEND = 20;

/** Whether the goal is its parts for now: open, past Plan and not yet rejoined. */
export const isSplit = ({ open, goal }: Placed): boolean => open && goal.at > LINE_PLAN && goal.at < LINE_JOIN;

/** Where a goal's own train stands: its station, or the fork while the goal is its parts. */
export const trainX = (row: Placed): number => (isSplit(row) ? FORK : x(row.goal.at));

function branch(yGoal: number, yPart: number, to: number | null): string {
  const out = `M${FORK},${yGoal} C${FORK + BEND},${yGoal} ${FORK + BEND},${yPart} ${FORK + 2 * BEND},${yPart}`;
  if (to !== null) return `${out} H${Math.max(to, FORK + 2 * BEND)}`;
  return `${out} H${JOIN - 2 * BEND} C${JOIN - BEND},${yPart} ${JOIN - BEND},${yGoal} ${JOIN},${yGoal}`;
}

/** A run with an agent out on it glows, and a comet runs along it toward its train. */
function Pulse({
  train,
  d,
  length,
  priority,
}: {
  train: LineTrain;
  d: string;
  length: number;
  priority: boolean;
}): JSX.Element | null {
  if (train.working.length === 0) return null;
  const style = { '--cn-gl-len': `${String(Math.round(length) + 40)}px` } as CSSProperties;
  return (
    <>
      <path className={`cn-gl-glow cn-gl-${train.state}`} d={d} />
      <path
        className={classes(`cn-gl-comet cn-gl-${train.state}`, priority && 'cn-gl-comet-priority')}
        d={d}
        style={style}
      />
    </>
  );
}

/** A run lit only as far as its robot has walked, while it walks. */
function Lit({ train, still, children }: { train: LineTrain; still: boolean; children: ReactNode }): JSX.Element {
  const move = useMove(train);
  if (move === null || still) return <>{children}</>;
  const { name, style } = moving(move, x);
  return (
    <g className={`${name} cn-gl-lights`} style={style}>
      {children}
    </g>
  );
}

/** A stretch of the goal's own track, run up to its train. */
function Stretch({
  goal,
  y,
  from,
  to,
  train,
  tone,
}: {
  goal: LineGoal;
  y: number;
  from: number;
  to: number;
  /** Where the goal's train stands, anywhere on the line. */
  train: number;
  tone: string;
}): JSX.Element {
  const track = `M${from},${y} H${to}`;
  const end = Math.min(to, train);
  const run = `M${from},${y} H${end}`;
  return (
    <>
      <path className="cn-gl-track" d={track} />
      {end > from && (
        <Lit train={goal} still={train !== x(goal.at)}>
          <path className={`cn-gl-run cn-gl-${tone}`} d={run} />
          {train <= to && <Pulse priority={goal.priority} train={goal} d={run} length={end - from} />}
        </Lit>
      )}
    </>
  );
}

/** A goal's own track: whole, or in two with its parts' branches the only way between. */
function GoalTrack({ row }: { row: Placed }): JSX.Element {
  const { goal, y, open, parts } = row;
  const train = trainX(row);
  if (!open) {
    const tone = goal.urgent ? 'urgent' : goal.state;
    return <Stretch goal={goal} y={y} from={START} to={END} train={train} tone={tone} />;
  }
  const own = goal.asks.some(isUrgent) ? 'urgent' : goal.state;
  const planned = goal.at > LINE_PLAN;
  const behind = goal.at >= LINE_JOIN || (planned && goal.asks.length === 0);
  return (
    <>
      <Stretch goal={goal} y={y} from={START} to={FORK} train={train} tone={behind ? 'done' : own} />
      <Stretch goal={goal} y={y} from={JOIN} to={END} train={train} tone={own} />
      {parts.map(({ part, y: yPart }) => {
        const to = part.state === 'done' ? null : x(part.at);
        const run = branch(y, yPart, to);
        const length = (to ?? JOIN) - FORK + Math.abs(yPart - y);
        return (
          <g key={part.key}>
            <path className="cn-gl-track" d={branch(y, yPart, null)} />
            {planned && (
              <Lit train={part} still={false}>
                <path className={`cn-gl-run cn-gl-${part.asks.some(isUrgent) ? 'urgent' : part.state}`} d={run} />
                <Pulse priority={goal.priority} train={part} d={run} length={length} />
              </Lit>
            )}
          </g>
        );
      })}
    </>
  );
}

export function Tracks({ rows, height }: { rows: readonly Placed[]; height: number }): JSX.Element {
  return (
    <svg
      className="cn-gl-svg"
      aria-hidden="true"
      viewBox={`0 0 ${String(WIDTH)} ${String(height)}`}
      preserveAspectRatio="none"
    >
      {LINE_STATIONS.map((name, i) => (
        <path key={name} className="cn-gl-station" d={`M${x(i)},${HEAD} V${height}`} />
      ))}
      {rows.flatMap(({ heads }) =>
        heads
          .filter((head) => head.folded)
          .map((head) => (
            <path key={head.fold} className="cn-gl-track cn-gl-track-folded" d={`M${START},${head.y} H${END}`} />
          )),
      )}
      {rows.map(
        (row) =>
          !row.hidden && (
            <g key={row.goal.ref}>
              <GoalTrack row={row} />
            </g>
          ),
      )}
    </svg>
  );
}
