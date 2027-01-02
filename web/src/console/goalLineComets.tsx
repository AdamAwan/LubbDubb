import { useEffect, useRef, type CSSProperties, type JSX } from 'react';
import { LINE_PLAN, type LineTrain } from '../view/goalLine.js';
import { classes } from '../components/classes.js';
import { useMove } from './lineNewsContext.js';
import { BEND, FORK, JOIN, START, trainX, x } from './goalLineTracks.js';
import type { Placed } from './goalLineLabels.js';

// → docs/spec/needs-you.md#the-line

interface Run {
  train: LineTrain;
  from: number;
  to: number;
  /** The track it leaves, where it is a part's. */
  leaves: number;
  y: number;
  rejoins: boolean;
}

function runsOf(row: Placed): Run[] {
  const { goal, y, open, parts } = row;
  const train = trainX(row);
  const from = open && train > FORK ? JOIN : START;
  const own: Run = { train: goal, from, to: train, leaves: y, y, rejoins: false };
  if (!open || goal.at <= LINE_PLAN) return [own];
  const branches = parts.map(({ part, y: yPart }): Run => {
    const rejoins = part.state === 'done';
    const to = rejoins ? JOIN : Math.max(x(part.at), FORK + 2 * BEND);
    return { train: part, from: FORK, to, leaves: y, y: yPart, rejoins };
  });
  return [own, ...branches];
}

/** The steps of one trip along a run: across in per cent of the run, down in pixels. */
export function trip(run: Omit<Run, 'train'>, width: number): Keyframe[] {
  const span = run.to - run.from;
  const scale = width / span;
  const drop = run.leaves - run.y;
  const points: [number, number][] = [];
  const bend = (start: number, a: number, b: number): void => {
    for (let i = 0; i <= 6; i += 1) {
      const t = i / 6;
      points.push([start + BEND * (3 * t * (1 - t) + 2 * t ** 3), a + (b - a) * t * t * (3 - 2 * t)]);
    }
  };
  if (drop === 0) points.push([0, 0]);
  else bend(0, drop, 0);
  if (run.rejoins && drop !== 0) bend(span - 2 * BEND, 0, drop);
  else if (points.at(-1)?.[0] !== span) points.push([span, 0]);
  const lengths = [0];
  points.slice(1).forEach(([px, py], i) => {
    const [qx, qy] = points[i] ?? [0, 0];
    lengths.push((lengths[i] ?? 0) + Math.hypot((px - qx) * scale, py - qy));
  });
  const whole = lengths.at(-1) ?? 1;
  return points.map(([px, py], i) => {
    const [ax, ay] = points[Math.max(0, i - 1)] ?? [0, 0];
    const [bx, by] = points[Math.min(points.length - 1, i + 1)] ?? [0, 0];
    const turn = Math.atan2(by - ay, (bx - ax) * scale);
    return {
      offset: i === points.length - 1 ? 1 : (lengths[i] ?? 0) / whole,
      transform: `translate(${((px / span) * 100).toFixed(2)}%, ${py.toFixed(1)}px) rotate(${turn.toFixed(3)}rad)`,
    };
  });
}

/** Half the light's length, which a straight run starts it in by so none of it hangs off the end. */
const HALF = 19;

const FADE: Keyframe[] = [{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.9 }, { opacity: 0 }];

function Comet({ run, priority }: { run: Run; priority: boolean }): JSX.Element | null {
  const el = useRef<HTMLDivElement>(null);
  const { from, to, leaves, y, rejoins } = run;
  const walking = useMove(run.train) !== null;
  useEffect(() => {
    const at = el.current;
    if (at === null || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timing = { duration: priority ? 1200 : 1800, iterations: Infinity, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' };
    const playing = [trip({ from, to, leaves, y, rejoins }, at.clientWidth), FADE].map((steps) =>
      at.animate(steps, timing),
    );
    return () => playing.forEach((one) => one.cancel());
  }, [from, to, leaves, y, rejoins, priority, walking]);
  if (walking) return null;
  const inset = leaves === y ? HALF : 0;
  const style: CSSProperties = {
    left: `calc(${String(from / 10)}% + ${String(inset)}px)`,
    width: `calc(${String((to - from) / 10)}% - ${String(inset)}px)`,
    top: y,
  };
  return <div ref={el} className={classes('cn-gl-comet', `cn-gl-${run.train.state}`)} style={style} />;
}

/** The light that runs along each run an agent is out on, toward its train. */
export function Comets({ rows }: { rows: readonly Placed[] }): JSX.Element {
  return (
    <div className="cn-gl-comets" aria-hidden="true">
      {rows
        .filter((row) => !row.hidden)
        .flatMap((row) =>
          runsOf(row)
            .filter(({ train, from, to }) => train.working.length > 0 && to > from)
            .map((run) => <Comet key={run.train.key} run={run} priority={row.goal.priority} />),
        )}
    </div>
  );
}
