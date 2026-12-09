import type { CSSProperties, JSX, ReactNode } from 'react';
import { isUrgent, type NeedRow } from '../view/needsYou.js';
import {
  LINE_JOIN,
  LINE_PLAN,
  LINE_STATIONS,
  allAsks,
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
import { Ref } from '../components/refs.js';
import { classes } from '../components/classes.js';
import { Logo } from '../components/Logo.js';
import { Icon } from '../components/icons.js';
import { plural } from '../view/plural.js';
import { fmtUsd } from '../components/util.js';
import { Held, MoreParts, PartName } from './goalLineBits.js';
import { Callout, type CalloutControl } from './goalLineCallout.js';
import { Express, Halo, Sparks, Star, gold } from './goalLinePriority.js';
import { OwnerLabel, OwnerStop, featureKey, moduleKey, type Head } from './goalLineOwners.js';

// → docs/spec/11-needs-you.md#the-line

const HEAD = 26;
const ROW = 30;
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
/** The room under a train for its urgent ask's reason, two lines at most. */
const REASON = 34;

const reasonOf = (train: LineTrain): string | null => train.asks.find(isUrgent)?.priority?.reason ?? null;

const STATE_WORD: Record<LineTrain['state'], string> = {
  stopped: 'stopped on you',
  moving: 'moving',
  watching: 'watching',
  waiting: 'waiting',
  done: 'merged',
};

interface Placed {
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
    const at = y;
    const why = reasonOf(goal);
    y += ROW + (why === null ? 0 : REASON);
    const parts = shown.map((part) => {
      const row = { part, y, why: reasonOf(part) };
      y += ROW + (row.why === null ? 0 : REASON);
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

function Train({
  train,
  y,
  at,
  priority,
  selected,
  onPick,
}: {
  train: LineTrain;
  y: number;
  at?: number;
  priority?: boolean;
  selected: string | null;
  onPick: (row: NeedRow) => void;
}): JSX.Element | null {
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
  const on = train.asks.find((ask) => ask.id === selected);
  const next = on === undefined ? first : (train.asks[(train.asks.indexOf(on) + 1) % train.asks.length] ?? first);
  const urgent = train.asks.find(isUrgent)?.priority;
  return (
    <BareButton
      usage="escalation.expand"
      className={classes(signalClass(on !== undefined, busy, urgent !== undefined), gold(priority, 'cn-gl-ringed'))}
      style={style}
      aria-pressed={on !== undefined}
      title={`${train.label} — ${(on ?? first).summary ?? (on ?? first).title}`}
      onClick={() => onPick(next)}
    >
      <i className="cn-gl-dot cn-gl-stopped" />
      <span className="cn-gl-kind">{KIND_LABEL[(on ?? first).kind]}</span>
      {train.asks.length > 1 && <b>{train.asks.length}</b>}
      <Sparks on={priority} />
    </BareButton>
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

function Labels({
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
              gold(goal.priority, 'cn-gl-label-priority'),
            )}
            style={{ height: ROW }}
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
            {goal.spend !== null && <em className="cn-gl-spend">{fmtUsd(goal.spend)}</em>}
            <Held held={goal.held} />
          </div>
          {why !== null && <div style={{ height: REASON }} />}
          {parts.map(({ part, why: partWhy }) => (
            <div key={part.key}>
              <div className={classes('cn-gl-label cn-gl-part', has(part) && 'cn-on')} style={{ height: ROW }}>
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

interface StripProps {
  line: GoalLine;
  selected: string | null;
  pressed: ReadonlyMap<string, boolean>;
  onPick: (row: NeedRow) => void;
  onToggle: (goal: LineGoal, open: boolean) => void;
  onAgent: (id: string) => void;
  onFeature: (issueNumber: number) => void;
  /** The selected ask's card, floated under its train; null leaves the line bare. */
  callout: ReactNode;
  control: CalloutControl;
}

export function GoalLineStrip({
  line,
  selected,
  pressed,
  onPick,
  onToggle,
  onAgent,
  onFeature,
  callout,
  control,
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
                {drawGoal(row) && (
                  <Train train={row.goal} y={row.y} priority={row.goal.priority} selected={selected} onPick={onPick} />
                )}
                <Worker train={row.goal} y={row.y} priority={row.goal.priority} onAgent={onAgent} />
                {drawGoal(row) && <Reason text={row.why} y={row.y} />}
                {row.parts.map(({ part, y, why }) => {
                  const at = part.state === 'done' ? { at: JOIN - 2 * BEND } : {};
                  return (
                    <span key={part.key}>
                      <Train train={part} y={y} selected={selected} onPick={onPick} {...at} />
                      <Worker train={part} y={y} onAgent={onAgent} {...at} />
                      <Reason text={why} y={y} />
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
