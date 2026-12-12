import type { CSSProperties, JSX, ReactNode } from 'react';
import { isUrgent, type NeedRow } from '../view/needsYou.js';
import {
  LINE_JOIN,
  LINE_PLAN,
  LINE_STATIONS,
  shownParts,
  branchesOpen,
  folded,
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
import { HEAD, Labels, REASON, ROW, STACK, STATE_WORD, stackOf, type Placed } from './goalLineLabels.js';
import { Callout, type CalloutControl } from './goalLineCallout.js';
import { Express, Halo, Sparks, gold } from './goalLinePriority.js';
import { OwnerStop, featureKey, moduleKey, type Head } from './goalLineOwners.js';

// → docs/spec/needs-you.md#the-line

const WIDTH = 1000;
/** The owner stations, Module and Feature, stand upstream of Plan. */
const OWNERS = ['Module', 'Feature'] as const;
const STEP = WIDTH / (LINE_STATIONS.length + OWNERS.length);
const x = (station: number): number => (station + OWNERS.length + 0.5) * STEP;
const ox = (column: number): number => (column + 0.5) * STEP;
const CURVE = 10;
const FORK = x(LINE_PLAN) + 30;
const JOIN = x(LINE_JOIN) - 30;
const BEND = 20;

const reasonOf = (train: LineTrain): string | null => train.asks.find(isUrgent)?.priority?.reason ?? null;

function place(goals: readonly LineGoal[], pressed: ReadonlyMap<string, boolean>): { rows: Placed[]; height: number } {
  let y = HEAD + ROW / 2;
  let lastModule: string | null = null;
  let lastFeature: string | null = null;
  let moduleY = y;
  let featureY = y;
  const rows = goals.map((whole): Placed => {
    const open = branchesOpen(whole, pressed);
    const shown = open ? shownParts(whole, pressed) : [];
    const goal = open ? withHidden(whole, shown) : folded(whole);
    const heads: Head[] = [];
    const urgentIn = (key: (g: LineGoal) => string): boolean => goals.some((g) => g.urgent && key(g) === key(whole));
    if (moduleKey(whole) !== lastModule) {
      moduleY = y;
      heads.push({
        kind: 'module',
        key: `module:${whole.module ?? ''}`,
        label: whole.module ?? 'In no module',
        ref: null,
        feature: null,
        y,
        from: null,
        urgent: urgentIn(moduleKey),
      });
      y += ROW;
      lastModule = moduleKey(whole);
      lastFeature = null;
    }
    if (featureKey(whole) !== lastFeature) {
      featureY = y;
      heads.push({
        kind: 'feature',
        key: `feature:${String(whole.feature?.number ?? 0)}`,
        label: whole.feature?.title ?? 'No feature',
        ref: whole.feature === null ? null : `issue:${String(whole.feature.number)}`,
        feature: whole.feature?.number ?? null,
        y,
        from: moduleY,
        urgent: urgentIn(featureKey),
      });
      y += ROW;
      lastFeature = featureKey(whole);
    }
    const at = y + stackOf(goal) / 2;
    const why = reasonOf(goal);
    y += ROW + stackOf(goal) + (why === null ? 0 : REASON);
    const parts = shown.map((part) => {
      const row = { part, y: y + stackOf(part) / 2, why: reasonOf(part) };
      y += ROW + stackOf(part) + (row.why === null ? 0 : REASON);
      return row;
    });
    return { goal, y: at, open, parts, heads, from: featureY, why };
  });
  return { rows, height: y - ROW / 2 + 6 };
}

/** A metro join: down the owner's column, then a curve out along the row. */
const hang = (column: number, from: number, y: number, to: number): string =>
  `M${ox(column)},${from} V${y - CURVE} Q${ox(column)},${y} ${ox(column) + CURVE},${y} H${to}`;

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
      {rows.map(({ goal, y, open, parts, heads, from }) => {
        const end = x(goal.at);
        const tone = goal.urgent ? 'urgent' : goal.state;
        return (
          <g key={goal.ref}>
            {heads.map((head) =>
              head.from === null ? null : (
                <path
                  key={head.key}
                  className={classes('cn-gl-trunk', head.urgent && 'cn-gl-trunk-urgent')}
                  d={hang(0, head.from, head.y, ox(1))}
                />
              ),
            )}
            <Halo on={goal.priority} d={`M${x(0)},${y} H${x(LINE_STATIONS.length - 1)}`} />
            <path
              className={classes(
                'cn-gl-trunk',
                goal.urgent && 'cn-gl-trunk-urgent',
                gold(goal.priority, 'cn-gl-trunk-priority'),
              )}
              d={hang(1, from, y, x(0))}
            />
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
export interface Hover {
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
  const n = train.asks.length;
  return (
    <>
      {train.asks.map((ask, k) => {
        const on = ask.id === selected;
        return (
          <BareButton
            key={ask.id}
            usage="escalation.expand"
            className={classes(
              signalClass(on, busy, isUrgent(ask)),
              ask.id === hovered && 'cn-gl-lit',
              gold(priority, 'cn-gl-ringed'),
            )}
            style={{ ...style, top: y + (k - (n - 1) / 2) * STACK }}
            aria-pressed={on}
            aria-label={`${String(order.get(ask.id) ?? '')} ${KIND_LABEL[ask.kind]} — ${ask.title}`}
            onMouseEnter={() => onHover(ask.id)}
            onMouseLeave={() => onHover(null)}
            onClick={() => onPick(ask)}
          >
            {busy && <i className="cn-gl-dot cn-gl-stopped" />}
            <i className="cn-gl-num">{order.get(ask.id)}</i>
            <span className="cn-gl-kind">{KIND_LABEL[ask.kind]}</span>
            <span className="cn-gl-peek" role="tooltip">
              <em>{KIND_LABEL[ask.kind]}</em>
              <strong>{ask.summary ?? ask.title}</strong>
              <span>{ask.frame.issue ?? ask.frame.why}</span>
            </span>
            {k === 0 && <Sparks on={priority} />}
          </BareButton>
        );
      })}
    </>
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

/** An urgent ask's reason, on its own line under its train's row, from Intake to the map's edge. */
function Reason({ text, y }: { text: string | null; y: number }): JSX.Element | null {
  if (text === null) return null;
  return (
    <p className="cn-gl-reason" style={{ left: `${String(x(0) / 10)}%`, top: y + ROW / 2 }} title={text}>
      {text}
    </p>
  );
}

/** Where the train holding the selected ask stands on the map, or null where no train holds it. */
function anchorOf(rows: readonly Placed[], selected: string | null): { x: number; y: number } | null {
  if (selected === null) return null;
  const has = (train: LineTrain): boolean => train.asks.some((ask) => ask.id === selected);
  for (const row of rows) {
    for (const { part, y } of row.parts) {
      if (has(part)) return { x: part.state === 'done' ? JOIN - 2 * BEND : x(part.at), y };
    }
    if (has(row.goal)) return { x: x(row.goal.at), y: row.y };
  }
  return null;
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
  onToggle: (goal: LineGoal, open: boolean) => void;
  onAgent: (id: string) => void;
  onFeature: (issueNumber: number) => void;
  onGoal: (ref: string) => void;
  /** The selected ask's card, floated under its train; null leaves the line bare. */
  callout: ReactNode;
  control: CalloutControl;
  hover: Hover;
}

export function GoalLineStrip({
  line,
  selected,
  pressed,
  onPick,
  onToggle,
  onAgent,
  onFeature,
  onGoal,
  callout,
  control,
  hover,
}: StripProps): JSX.Element {
  const { rows, height } = place(line.goals, pressed);
  const anchor = callout === null ? null : anchorOf(rows, selected);
  return (
    <section className="cn-card cn-gl" aria-label="Goals in flight, and where each is stopped">
      {line.goals.length === 0 ? (
        <p className="cn-empty">No goal is in flight.</p>
      ) : (
        <div className="cn-gl-grid">
          <Labels rows={rows} selected={selected} onToggle={onToggle} onPick={onPick} onFeature={onFeature} />
          <div className="cn-gl-map" style={{ height }}>
            <Tracks rows={rows} height={height} />
            {OWNERS.map((name, i) => (
              <span key={name} className="cn-gl-name cn-gl-name-owner" style={{ left: `${String(ox(i) / 10)}%` }}>
                {name}
              </span>
            ))}
            {LINE_STATIONS.map((name, i) => (
              <span key={name} className="cn-gl-name" style={{ left: `${String(x(i) / 10)}%` }}>
                {name}
              </span>
            ))}
            {rows.map((row) => (
              <span key={row.goal.ref}>
                <Express on={row.goal.priority} from={roadFrom(row)} to={x(LINE_STATIONS.length - 1)} y={row.y} />
                {row.heads.map((head) => (
                  <OwnerStop
                    key={head.key}
                    head={head}
                    waiting={line.waiting.get(head.key) ?? 0}
                    left={ox(head.kind === 'module' ? 0 : 1) / 10}
                  />
                ))}
                {row.goal.snoozed !== null ? (
                  <Asleep goal={row.goal} y={row.y} left={x(row.goal.at) / 10} onGoal={onGoal} />
                ) : (
                  <GoalTrain row={row} selected={selected} onPick={onPick} hover={hover} />
                )}
                <Worker train={row.goal} y={row.y} priority={row.goal.priority} onAgent={onAgent} />
                {drawGoal(row) && <Reason text={row.why} y={row.y + stackOf(row.goal) / 2} />}
                {row.parts.map(({ part, y, why }) => {
                  const at = part.state === 'done' ? { at: JOIN - 2 * BEND } : {};
                  return (
                    <span key={part.key}>
                      <Train train={part} y={y} selected={selected} onPick={onPick} {...hover} {...at} />
                      <Worker train={part} y={y} onAgent={onAgent} {...at} />
                      <Reason text={why} y={y + stackOf(part) / 2} />
                    </span>
                  );
                })}
              </span>
            ))}
            {anchor !== null && (
              <Callout at={{ x: anchor.x, y: anchor.y + ROW / 2 + 4 }} control={control}>
                {callout}
              </Callout>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
