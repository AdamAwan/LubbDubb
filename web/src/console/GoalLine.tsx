import { useMemo, type CSSProperties, type JSX } from 'react';
import { isUrgent, type NeedRow } from '../view/needsYou.js';
import {
  LINE_JOIN,
  LINE_PLAN,
  LINE_STATIONS,
  shownParts,
  branchesOpen,
  folded,
  foldedOwner,
  withHidden,
  type GoalLine,
  type LineGoal,
  type LineTrain,
} from '../view/goalLine.js';
import { KIND_LABEL } from '../view/askKinds.js';
import { BareButton } from '../components/button.js';
import { classes } from '../components/classes.js';
import { Logo } from '../components/Logo.js';
import { Icon } from '../components/icons.js';
import { plural } from '../view/plural.js';
import { Asleep } from './goalLineSnooze.js';
import { HEAD, Labels, ROW, STATE_WORD, rowHeight, type Placed } from './goalLineLabels.js';
import { Peek } from './askRail.js';
import { Express, Halo, Sparks, gold } from './goalLinePriority.js';
import { featureFoldKey, featureKey, moduleFoldKey, moduleKey, type Head } from './goalLineOwners.js';

// → docs/spec/needs-you.md#the-line

const WIDTH = 1000;
const STEP = WIDTH / LINE_STATIONS.length;
const x = (station: number): number => (station + 0.5) * STEP;
const FORK = x(LINE_PLAN) + 30;
const JOIN = x(LINE_JOIN) - 30;
const BEND = 20;

const reasonOf = (train: LineTrain): string | null => train.asks.find(isUrgent)?.priority?.reason ?? null;

const groupBy = (goals: readonly LineGoal[], key: (g: LineGoal) => string): Map<string, LineGoal[]> => {
  const groups = new Map<string, LineGoal[]>();
  for (const goal of goals) groups.set(key(goal), [...(groups.get(key(goal)) ?? []), goal]);
  return groups;
};

/** The row above a goal for an owner it does not share with the goal before it. */
function ownerHead(
  kind: Head['kind'],
  whole: LineGoal,
  mine: readonly LineGoal[],
  fold: string,
  shut: boolean,
  order: ReadonlyMap<string, number>,
  y: number,
): Head {
  const feature = kind === 'feature' ? whole.feature : null;
  const label = kind === 'module' ? (whole.module ?? 'In no module') : (feature?.title ?? 'No feature');
  return {
    kind,
    key: kind === 'module' ? `module:${whole.module ?? ''}` : `feature:${String(feature?.number ?? 0)}`,
    fold,
    folded: shut,
    y,
    count: mine.length,
    train: shut ? foldedOwner(fold, label, mine, order) : null,
    urgent: mine.some((g) => g.urgent),
    label,
    ref: feature === null || feature === undefined ? null : `issue:${String(feature.number)}`,
    feature: feature?.number ?? null,
  };
}

function place(
  goals: readonly LineGoal[],
  pressed: ReadonlyMap<string, boolean>,
  order: ReadonlyMap<string, number>,
): { rows: Placed[]; height: number } {
  const byModule = groupBy(goals, moduleKey);
  const byFeature = groupBy(goals, featureKey);
  let y = HEAD + ROW / 2;
  let lastModule: string | null = null;
  let lastFeature: string | null = null;
  const rows = goals.map((whole): Placed => {
    const heads: Head[] = [];
    const moduleFold = moduleFoldKey(whole);
    const featureFold = featureFoldKey(whole);
    const moduleShut = pressed.get(moduleFold) === false;
    const featureShut = pressed.get(featureFold) === false;
    if (moduleKey(whole) !== lastModule) {
      const mine = byModule.get(moduleKey(whole)) ?? [];
      heads.push(ownerHead('module', whole, mine, moduleFold, moduleShut, order, y));
      y += ROW;
      lastModule = moduleKey(whole);
      lastFeature = null;
    }
    if (featureKey(whole) !== lastFeature) {
      lastFeature = featureKey(whole);
      if (!moduleShut) {
        const mine = byFeature.get(featureKey(whole)) ?? [];
        heads.push(ownerHead('feature', whole, mine, featureFold, featureShut, order, y));
        y += ROW;
      }
    }
    if (moduleShut || featureShut) {
      return { goal: whole, y, open: false, parts: [], heads, why: null, hidden: true };
    }
    const open = branchesOpen(whole, pressed);
    const shown = open ? shownParts(whole, pressed) : [];
    const goal = open ? withHidden(whole, shown) : folded(whole);
    const why = reasonOf(goal);
    const tall = rowHeight(why, goal);
    const at = y + (tall - ROW) / 2;
    y += tall;
    const parts = shown.map((part) => {
      const partWhy = reasonOf(part);
      const h = rowHeight(partWhy);
      const row = { part, y: y + (h - ROW) / 2, why: partWhy };
      y += h;
      return row;
    });
    return { goal, y: at, open, parts, heads, why, hidden: false };
  });
  return { rows, height: y - ROW / 2 + 6 };
}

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

function Tracks({ rows, height }: { rows: readonly Placed[]; height: number }): JSX.Element {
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
            <path
              key={head.fold}
              className="cn-gl-track cn-gl-track-folded"
              d={`M${x(0)},${head.y} H${x(LINE_STATIONS.length - 1)}`}
            />
          )),
      )}
      {rows.map(({ goal, y, open, parts, hidden }) => {
        if (hidden) return null;
        const end = x(goal.at);
        const tone = goal.urgent ? 'urgent' : goal.state;
        return (
          <g key={goal.ref}>
            <Halo on={goal.priority} d={`M${x(0)},${y} H${x(LINE_STATIONS.length - 1)}`} />
            <path
              className={classes('cn-gl-track', gold(goal.priority, 'cn-gl-track-priority'))}
              d={`M${x(0)},${y} H${x(LINE_STATIONS.length - 1)}`}
            />
            {!open && end > x(0) && <path className={`cn-gl-run cn-gl-${tone}`} d={`M${x(0)},${y} H${end}`} />}
            {!open && end > x(0) && (
              <Pulse priority={goal.priority} train={goal} d={`M${x(0)},${y} H${end}`} length={end - x(0)} />
            )}
            {open && goal.at > LINE_PLAN && <path className="cn-gl-run cn-gl-done" d={`M${x(0)},${y} H${FORK}`} />}
            {open && goal.at > LINE_PLAN && goal.at < LINE_JOIN && (
              <Pulse priority={goal.priority} train={goal} d={`M${x(0)},${y} H${FORK}`} length={FORK - x(0)} />
            )}
            {open && goal.at >= LINE_JOIN && (
              <>
                <path className={`cn-gl-run cn-gl-${tone}`} d={`M${JOIN},${y} H${end}`} />
                <Pulse priority={goal.priority} train={goal} d={`M${JOIN},${y} H${end}`} length={end - JOIN} />
              </>
            )}
            {parts.map(({ part, y: yPart }) => {
              const to = part.state === 'done' ? null : x(part.at);
              const run = branch(y, yPart, to);
              const length = (to ?? JOIN) - FORK + Math.abs(yPart - y);
              return (
                <g key={part.key}>
                  <path className="cn-gl-track" d={branch(y, yPart, null)} />
                  {goal.at > LINE_PLAN && (
                    <path className={`cn-gl-run cn-gl-${part.asks.some(isUrgent) ? 'urgent' : part.state}`} d={run} />
                  )}
                  {goal.at > LINE_PLAN && <Pulse priority={goal.priority} train={part} d={run} length={length} />}
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}

const signalClass = (on: boolean, busy: boolean, urgent: boolean): string =>
  classes('cn-gl-signal', on && 'cn-on', busy && 'cn-gl-signal-busy', urgent && 'cn-gl-signal-urgent');

/** The queue's number for each ask, the ask under the pointer, and how the pointer reports it. */
interface Hover {
  order: ReadonlyMap<string, number>;
  hovered: string | null;
  onHover: (id: string | null) => void;
}

function Train({
  train,
  y,
  at,
  priority,
  selected,
  onPick,
  order,
  hovered,
  onHover,
}: {
  train: LineTrain;
  y: number;
  at?: number;
  priority?: boolean;
  selected: string | null;
  onPick: (row: NeedRow) => void;
} & Hover): JSX.Element | null {
  const style = { left: `${String((at ?? x(train.at)) / 10)}%`, top: y };
  const first = train.asks[0];
  const busy = train.working.length > 0;
  if (first === undefined) {
    if (busy) return null;
    if (train.state === 'watching') {
      return (
        <span
          className="cn-gl-eye"
          style={style}
          title={`${train.label} — a person’s pull request; LubbDubb is watching it, not working it`}
        >
          <Icon name="eye" size={14} />
        </span>
      );
    }
    return (
      <span
        className={classes(`cn-gl-dot cn-gl-${train.state}`, gold(priority, 'cn-gl-ringed'))}
        style={style}
        title={`${train.label} — ${STATE_WORD[train.state]}`}
      >
        <Sparks on={priority} />
      </span>
    );
  }
  return (
    <span className={classes('cn-gl-stops', busy && 'cn-gl-stops-busy')} style={style}>
      {train.asks.map((ask, k) => {
        const on = ask.id === selected;
        const kindShown = train.asks[k + 1]?.kind !== ask.kind;
        return (
          <BareButton
            key={ask.id}
            usage="escalation.expand"
            className={classes(
              signalClass(on, busy && k === 0, isUrgent(ask)),
              !kindShown && 'cn-gl-signal-bare',
              ask.id === hovered && 'cn-gl-lit',
              gold(priority, 'cn-gl-ringed'),
            )}
            aria-pressed={on}
            aria-label={`${String(order.get(ask.id) ?? '')} ${KIND_LABEL[ask.kind]} — ${ask.title}`}
            onMouseEnter={() => onHover(ask.id)}
            onMouseLeave={() => onHover(null)}
            onClick={() => onPick(ask)}
          >
            {busy && k === 0 && <i className="cn-gl-dot cn-gl-stopped" />}
            <i className="cn-gl-num">{order.get(ask.id)}</i>
            {kindShown && <span className="cn-gl-kind">{KIND_LABEL[ask.kind]}</span>}
            <span className="cn-gl-peek" role="tooltip">
              <Peek row={ask} />
            </span>
            {k === 0 && <Sparks on={priority} />}
          </BareButton>
        );
      })}
    </span>
  );
}

/** The agents out on a train: the logo in a ringed badge that takes the place of its dot. */
function Worker({
  train,
  y,
  at,
  priority,
  onAgent,
}: {
  train: LineTrain;
  y: number;
  at?: number;
  priority?: boolean;
  onAgent: (id: string) => void;
}): JSX.Element | null {
  const first = train.working[0];
  if (first === undefined) return null;
  const count = train.working.length;
  return (
    <BareButton
      usage={{ counted: 'agent.view' }}
      className={classes(`cn-gl-worker cn-gl-${train.state}`, gold(priority, 'cn-gl-ringed'))}
      style={{ left: `${String((at ?? x(train.at)) / 10)}%`, top: y }}
      title={`${plural(count, 'agent')} working on ${train.label} — open ${count > 1 ? 'the first' : 'it'}`}
      onClick={() => onAgent(first)}
    >
      <Logo alive size={18} />
      {count > 1 && <b>{count}</b>}
      <Sparks on={priority} />
    </BareButton>
  );
}

const drawGoal = (row: Placed): boolean =>
  !row.open || row.goal.at <= LINE_PLAN || row.goal.at >= LINE_JOIN || row.goal.asks.length > 0;

/** Where a priority goal's road ahead starts: its train, or where its open branches rejoin. */
const roadFrom = (row: Placed): number => (row.open && row.goal.at < LINE_JOIN ? JOIN : x(row.goal.at));

function GoalTrain({
  row,
  selected,
  onPick,
  hover,
}: {
  row: Placed;
  selected: string | null;
  onPick: (row: NeedRow) => void;
  hover: Hover;
}): JSX.Element | null {
  if (!drawGoal(row)) return null;
  return (
    <Train train={row.goal} y={row.y} priority={row.goal.priority} selected={selected} onPick={onPick} {...hover} />
  );
}

interface StripProps {
  line: GoalLine;
  selected: string | null;
  pressed: ReadonlyMap<string, boolean>;
  onPick: (row: NeedRow) => void;
  /** Opens or folds a goal's parts by its ref, or a module or feature by its fold key. */
  onFold: (key: string, open: boolean) => void;
  onAgent: (id: string) => void;
  onFeature: (issueNumber: number) => void;
  onGoal: (ref: string) => void;
  hover: Hover;
}

export function GoalLineStrip({
  line,
  selected,
  pressed,
  onPick,
  onFold,
  onAgent,
  onFeature,
  onGoal,
  hover,
}: StripProps): JSX.Element {
  const { rows, height } = useMemo(() => place(line.goals, pressed, hover.order), [line.goals, pressed, hover.order]);
  return (
    <section className="cn-card cn-gl" aria-label="Goals in flight, and where each is stopped">
      {line.goals.length === 0 ? (
        <p className="cn-empty">No goal is in flight.</p>
      ) : (
        <div className="cn-gl-grid">
          <Labels
            rows={rows}
            selected={selected}
            waiting={line.waiting}
            onPick={onPick}
            onFeature={onFeature}
            onFold={onFold}
          />
          <div className="cn-gl-map" style={{ height }}>
            <Tracks rows={rows} height={height} />
            {LINE_STATIONS.map((name, i) => (
              <span key={name} className="cn-gl-name" style={{ left: `${String(x(i) / 10)}%` }}>
                {name}
              </span>
            ))}
            {rows.map((row) => (
              <span key={row.goal.ref}>
                {row.heads.map(
                  (head) =>
                    head.train !== null && (
                      <FoldedOwner
                        key={head.fold}
                        train={head.train}
                        y={head.y}
                        selected={selected}
                        onPick={onPick}
                        onAgent={onAgent}
                        hover={hover}
                      />
                    ),
                )}
                {!row.hidden && (
                  <GoalRow
                    row={row}
                    selected={selected}
                    onPick={onPick}
                    onAgent={onAgent}
                    onGoal={onGoal}
                    hover={hover}
                  />
                )}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/** A goal's own train, its parts' trains, and the agents out on each. */
function GoalRow({
  row,
  selected,
  onPick,
  onAgent,
  onGoal,
  hover,
}: {
  row: Placed;
  selected: string | null;
  onPick: (row: NeedRow) => void;
  onAgent: (id: string) => void;
  onGoal: (ref: string) => void;
  hover: Hover;
}): JSX.Element {
  return (
    <>
      <Express on={row.goal.priority} from={roadFrom(row)} to={x(LINE_STATIONS.length - 1)} y={row.y} />
      {row.goal.snoozed !== null ? (
        <Asleep goal={row.goal} y={row.y} left={x(row.goal.at) / 10} onGoal={onGoal} />
      ) : (
        <GoalTrain row={row} selected={selected} onPick={onPick} hover={hover} />
      )}
      <Worker train={row.goal} y={row.y} priority={row.goal.priority} onAgent={onAgent} />
      {row.parts.map(({ part, y }) => {
        const at = part.state === 'done' ? { at: JOIN - 2 * BEND } : {};
        return (
          <span key={part.key}>
            <Train train={part} y={y} selected={selected} onPick={onPick} {...hover} {...at} />
            <Worker train={part} y={y} onAgent={onAgent} {...at} />
          </span>
        );
      })}
    </>
  );
}

/** A folded owner's row: the one train `foldedOwner` merged from everything under it. */
function FoldedOwner({
  train,
  y,
  selected,
  onPick,
  onAgent,
  hover,
}: {
  train: LineTrain;
  y: number;
  selected: string | null;
  onPick: (row: NeedRow) => void;
  onAgent: (id: string) => void;
  hover: Hover;
}): JSX.Element {
  return (
    <>
      <Train train={train} y={y} selected={selected} onPick={onPick} {...hover} />
      <Worker train={train} y={y} onAgent={onAgent} />
    </>
  );
}
