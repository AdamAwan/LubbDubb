import { useMemo, type JSX, type ReactNode } from 'react';
import { isUrgent, type NeedRow } from '../view/needsYou.js';
import {
  LINE_JOIN,
  LINE_STATIONS,
  shownParts,
  branchesOpen,
  folded,
  foldedOwner,
  hiddenParts,
  lightStands,
  type GoalLine,
  type LineGoal,
  type LineTrain,
} from '../view/goalLine.js';
import type { GoalSupervisorLine } from '../types.js';
import { KIND_LABEL } from '../view/askKinds.js';
import { BareButton } from '../components/button.js';
import { classes } from '../components/classes.js';
import { Icon } from '../components/icons.js';
import { Asleep } from './goalLineSnooze.js';
import { HEAD, Labels, ROW, STATE_WORD, headroom, rowHeight, type Placed } from './goalLineLabels.js';
import { Peek } from './askRail.js';
import { Comets } from './goalLineComets.js';
import { BEND, JOIN, Tracks, isSplit, trainX, x } from './goalLineTracks.js';
import { holdsSign } from '../view/robots.js';
import { Worker } from './goalLineRobot.js';
import { Haunt, Sky } from './goalLineTroubles.js';
import { Carrier, Merged } from './goalLineNews.js';
import { Visitor } from './goalLineSupervisor.js';
import { Lighthouse } from './goalLinePlaces.js';
import { featureFoldKey, featureKey, moduleFoldKey, moduleKey, type Head } from './goalLineOwners.js';

// → docs/spec/needs-you.md#the-line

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
  top: number,
): Head {
  const feature = kind === 'feature' ? whole.feature : null;
  const label = kind === 'module' ? (whole.module ?? 'In no module') : (feature?.title ?? 'No feature');
  const train = shut ? foldedOwner(fold, label, mine, order) : null;
  return {
    kind,
    key: kind === 'module' ? `module:${whole.module ?? ''}` : `feature:${String(feature?.number ?? 0)}`,
    fold,
    folded: shut,
    y: top + headroom(train),
    count: mine.length,
    train,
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
    const head = (next: Head): void => {
      heads.push(next);
      y = next.y + ROW;
    };
    const moduleFold = moduleFoldKey(whole);
    const featureFold = featureFoldKey(whole);
    const moduleShut = pressed.get(moduleFold) === false;
    const featureShut = pressed.get(featureFold) === false;
    if (moduleKey(whole) !== lastModule) {
      const mine = byModule.get(moduleKey(whole)) ?? [];
      head(ownerHead('module', whole, mine, moduleFold, moduleShut, order, y));
      lastModule = moduleKey(whole);
      lastFeature = null;
    }
    if (featureKey(whole) !== lastFeature) {
      lastFeature = featureKey(whole);
      if (!moduleShut) {
        const mine = byFeature.get(featureKey(whole)) ?? [];
        head(ownerHead('feature', whole, mine, featureFold, featureShut, order, y));
      }
    }
    if (moduleShut || featureShut) {
      return { goal: whole, y, open: false, parts: [], heads, why: null, hidden: true };
    }
    const open = branchesOpen(whole, pressed);
    const shown = open ? shownParts(whole, pressed) : [];
    const goal = open ? whole : folded(whole);
    const why = reasonOf(goal);
    const tall = rowHeight(why, goal);
    y += headroom(goal, goal.priority);
    const at = y + (tall - ROW) / 2;
    y += tall;
    const more = open ? hiddenParts(whole, shown) : null;
    const parts = [...shown, ...(more === null ? [] : [more])].map((part) => {
      const partWhy = reasonOf(part);
      const h = rowHeight(partWhy);
      y += headroom(part, goal.priority);
      const row = { part, y: y + (h - ROW) / 2, why: partWhy, more: part === more };
      y += h;
      return row;
    });
    return { goal, y: at, open, parts, heads, why, hidden: false };
  });
  return { rows, height: y - ROW / 2 + 6 };
}

const signalClass = (on: boolean, busy: boolean, urgent: boolean): string =>
  classes('cn-gl-signal', on && 'cn-on', busy && 'cn-gl-signal-busy', urgent && 'cn-gl-signal-urgent');

/** The queue's number for each ask, the ask under the pointer, and how the pointer reports it. */
interface Hover {
  now: number;
  order: ReadonlyMap<string, number>;
  hovered: string | null;
  onHover: (id: string | null) => void;
}

function Train({
  train,
  y,
  at,
  selected,
  onPick,
  order,
  hovered,
  onHover,
  now,
}: {
  train: LineTrain;
  y: number;
  at?: number;
  selected: string | null;
  onPick: (row: NeedRow) => void;
} & Hover): JSX.Element | null {
  const style = { left: `${String((at ?? x(train.at)) / 10)}%`, top: y };
  const first = train.asks[0];
  const busy = train.working.length > 0;
  if (first === undefined) {
    if (busy || train.ghost !== null) return null;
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
        className={`cn-gl-dot cn-gl-${train.state}`}
        style={style}
        title={`${train.label} — ${STATE_WORD[train.state]}`}
      />
    );
  }
  return (
    <span
      className={classes(
        'cn-gl-stops',
        busy && 'cn-gl-stops-busy',
        busy && holdsSign(train.asks, now) && 'cn-gl-stops-held',
      )}
      style={style}
    >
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
            )}
            aria-pressed={on}
            aria-label={`${String(order.get(ask.id) ?? '')} ${KIND_LABEL[ask.kind]} — ${ask.title}`}
            onMouseEnter={() => onHover(ask.id)}
            onMouseLeave={() => onHover(null)}
            onClick={() => onPick(ask)}
          >
            <i className="cn-gl-num">{order.get(ask.id)}</i>
            {kindShown && <span className="cn-gl-kind">{KIND_LABEL[ask.kind]}</span>}
            <span className="cn-gl-peek" role="tooltip">
              <Peek row={ask} />
            </span>
          </BareButton>
        );
      })}
    </span>
  );
}

const REJOIN = `${String((JOIN - 2 * BEND) / 10)}%`;

const drawGoal = (row: Placed): boolean => !isSplit(row) || row.goal.asks.length > 0;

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
  if (!drawGoal(row) || lightStands(row.goal) === 'alone') return null;
  return <Train train={row.goal} y={row.y} at={trainX(row)} selected={selected} onPick={onPick} {...hover} />;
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
  onSupervisor: (goal: number) => void;
  /** Each goal's supervisor, by the goal's ref. */
  supervisors: ReadonlyMap<string, GoalSupervisorLine>;
  hover: Hover;
  /** What sits beside the Watch heading, in the header band. */
  corner: ReactNode;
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
  onSupervisor,
  supervisors,
  hover,
  corner,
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
            <Comets rows={rows} />
            {LINE_STATIONS.map((name, i) => (
              <span key={name} className="cn-gl-name" style={{ left: `${String(x(i) / 10)}%` }}>
                {name}
              </span>
            ))}
            {corner}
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
                    onSupervisor={onSupervisor}
                    supervisors={supervisors}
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

/** What has gone wrong on a train: the ghost of an agent that died there, and its CI's weather. */
function Trouble(props: Parameters<typeof Haunt>[0]): JSX.Element {
  return (
    <>
      <Haunt {...props} />
      <Sky train={props.train} y={props.y} {...(props.at === undefined ? {} : { at: props.at })} />
    </>
  );
}

/** A goal's own train, its parts' trains, and the agents out on each. */
function GoalRow({
  row,
  selected,
  onPick,
  onAgent,
  onGoal,
  onSupervisor,
  supervisors,
  hover,
}: {
  row: Placed;
  selected: string | null;
  onPick: (row: NeedRow) => void;
  onAgent: (id: string) => void;
  onGoal: (ref: string) => void;
  onSupervisor: (goal: number) => void;
  supervisors: StripProps['supervisors'];
  hover: Hover;
}): JSX.Element {
  return (
    <>
      {row.open && <Merged goal={row.goal} left={REJOIN} y={row.y} />}
      <Visitor
        goal={row.goal}
        y={row.y}
        left={`${String(trainX(row) / 10)}%`}
        split={isSplit(row)}
        line={supervisors.get(row.goal.ref)}
        onSupervisor={onSupervisor}
      />
      <Lighthouse goal={row.goal} y={row.y} />
      {row.goal.snoozed !== null ? (
        <Asleep
          goal={row.goal}
          y={row.y}
          left={trainX(row) / 10}
          beside={row.goal.working.length > 0}
          onGoal={onGoal}
        />
      ) : (
        <GoalTrain row={row} selected={selected} onPick={onPick} hover={hover} />
      )}
      <Worker
        key={`${String(row.open)}:${String(row.goal.snoozed !== null)}`}
        train={row.goal}
        y={row.y}
        at={trainX(row)}
        priority={row.goal.priority}
        now={hover.now}
        onAgent={onAgent}
      />
      <Trouble
        key={`trouble:${String(row.open)}`}
        train={row.goal}
        y={row.y}
        at={trainX(row)}
        now={hover.now}
        onAgent={onAgent}
      />
      {row.parts.map(({ part, y }) => {
        const at = part.state === 'done' ? { at: JOIN - 2 * BEND } : {};
        return (
          <span key={part.key}>
            <Train train={part} y={y} selected={selected} onPick={onPick} {...hover} {...at} />
            <Worker train={part} y={y} priority={row.goal.priority} now={hover.now} onAgent={onAgent} {...at} />
            <Trouble train={part} y={y} now={hover.now} onAgent={onAgent} {...at} />
            <Carrier part={part.key} from={`${String(x(LINE_JOIN - 1) / 10)}%`} to={REJOIN} y={y} top={row.y} />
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
      <Worker key={train.state} train={train} y={y} priority={false} now={hover.now} onAgent={onAgent} />
      <Trouble train={train} y={y} now={hover.now} onAgent={onAgent} />
    </>
  );
}
