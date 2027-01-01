import { useState, type JSX, type MouseEvent } from 'react';
import { LINE_STATIONS, type GoalLine } from '../view/goalLine.js';
import type { NeedRow } from '../view/needsYou.js';
import { KIND_LABEL } from '../view/askKinds.js';
import { BareButton } from '../components/button.js';
import { classes } from '../components/classes.js';
import { CardHead } from '../components/kit.js';
import { Icon } from '../components/icons.js';
import { Ref } from '../components/refs.js';
import { waitedFor } from '../components/util.js';

// → docs/spec/needs-you.md

interface RailHead {
  key: string;
  goal: string | null;
  label: string;
  station: string | null;
}

export interface RailRow {
  row: NeedRow;
  /** The goal this row starts, where the row above it stood on another; null under the same goal. */
  head: RailHead | null;
}

const SHUT_KEY = 'lubbdubb.needs.railShut';

function readRailShut(): boolean {
  try {
    return localStorage.getItem(SHUT_KEY) === '1';
  } catch {
    return false;
  }
}

function writeRailShut(shut: boolean): void {
  try {
    localStorage.setItem(SHUT_KEY, shut ? '1' : '0');
  } catch {
    // A browser refusing storage costs the fold its durability, not the page.
  }
}

/** Whether the rail is folded away, kept in this browser across reloads. */
export function useRailShut(): [boolean, (shut: boolean) => void] {
  const [shut, setShut] = useState(readRailShut);
  return [
    shut,
    (next) => {
      writeRailShut(next);
      setShut(next);
    },
  ];
}

/** Each goal's asks together, the goals in the order of their most pressing ask; the queue's order within a goal. */
export function railRows(line: GoalLine, asks: readonly NeedRow[]): RailRow[] {
  const where = new Map<string, Omit<RailHead, 'key'>>();
  for (const goal of line.goals) {
    const at = { goal: goal.ref, label: goal.label, station: LINE_STATIONS[goal.at] ?? null };
    for (const row of [...goal.asks, ...goal.parts.flatMap((part) => part.asks)]) where.set(row.id, at);
  }
  const runs = new Map<string, { at: Omit<RailHead, 'key'>; rows: NeedRow[] }>();
  for (const row of asks) {
    const at = where.get(row.id) ?? { goal: null, label: 'Not on the line', station: null };
    const key = at.goal ?? 'loose';
    const run = runs.get(key) ?? { at, rows: [] };
    run.rows.push(row);
    runs.set(key, run);
  }
  return [...runs].flatMap(([key, { at, rows }]) =>
    rows.map((row, i) => ({ row, head: i === 0 ? { key, ...at } : null })),
  );
}

/** An ask's kind, headline and why it is yours, drawn where the pointer rests on it. */
export function Peek({ row }: { row: NeedRow }): JSX.Element {
  return (
    <>
      <em>{KIND_LABEL[row.kind]}</em>
      <strong>{row.summary ?? row.title}</strong>
      <span>{row.frame.issue ?? row.frame.why}</span>
    </>
  );
}

/** How long an ask has waited, on its rail row and in its modal's header. */
export function Waited({ at, now, className }: { at: string; now: number; className?: string }): JSX.Element | null {
  if (at === '') return null;
  return (
    <time className={className} dateTime={at} title="How long it has waited for you">
      {waitedFor(at, now)}
    </time>
  );
}

function ShutRail({ count, onShut }: { count: number; onShut: (shut: boolean) => void }): JSX.Element {
  return (
    <aside className="cn-card cn-ny-rail cn-ny-rail-shut" aria-label="Every ask, in order">
      <BareButton
        usage="escalation.expand"
        className="cn-ny-rail-toggle"
        title="Show the asks"
        onClick={() => onShut(false)}
      >
        <Icon name="prev" />
        <b>{count}</b>
      </BareButton>
    </aside>
  );
}

interface RailProps {
  rows: readonly RailRow[];
  order: ReadonlyMap<string, number>;
  selected: string | null;
  hovered: string | null;
  onHover: (id: string | null) => void;
  onPick: (row: NeedRow) => void;
  shut: boolean;
  onShut: (shut: boolean) => void;
  now: number;
}

export function AskRail({
  rows,
  order,
  selected,
  hovered,
  onHover,
  onPick,
  shut,
  onShut,
  now,
}: RailProps): JSX.Element {
  const [peek, setPeek] = useState<{ row: NeedRow; top: number; right: number } | null>(null);
  if (shut) return <ShutRail count={order.size} onShut={onShut} />;
  const enter = (row: NeedRow, e: MouseEvent<HTMLButtonElement>): void => {
    const box = e.currentTarget.getBoundingClientRect();
    setPeek({ row, top: box.top, right: window.innerWidth - box.left + 8 });
    onHover(row.id);
  };
  const leave = (): void => {
    setPeek(null);
    onHover(null);
  };
  return (
    <aside className="cn-card cn-ny-rail" aria-label="Every ask, in order">
      <CardHead title="Needs you" count={order.size}>
        <BareButton
          usage="escalation.expand"
          className="cn-ny-rail-toggle"
          title="Hide the asks"
          aria-label="Hide the asks"
          onClick={() => onShut(true)}
        >
          <Icon name="next" />
        </BareButton>
      </CardHead>
      {order.size === 0 && <p className="cn-empty">Nothing is waiting on you.</p>}
      {rows.map(({ row, head }) => (
        <div key={row.id}>
          {head !== null && (
            <h4 className="cn-ny-rail-group">
              {head.goal !== null && (
                <span className="cn-refs">
                  <Ref to={head.goal} />
                </span>
              )}
              <span className="cn-ny-rail-label">{head.label}</span>
              {head.station !== null && <em>at {head.station}</em>}
            </h4>
          )}
          <BareButton
            usage="escalation.expand"
            className={classes('cn-ny-rail-row', row.id === selected && 'cn-on', row.id === hovered && 'cn-gl-lit')}
            aria-pressed={row.id === selected}
            onMouseEnter={(e) => enter(row, e)}
            onMouseLeave={leave}
            onClick={() => onPick(row)}
          >
            <i className="cn-gl-num">{order.get(row.id)}</i>
            <b>{row.summary ?? row.title}</b>
            <em>{KIND_LABEL[row.kind]}</em>
            <Waited at={row.raisedAt} now={now} className="cn-ny-rail-age" />
          </BareButton>
        </div>
      ))}
      {peek !== null && (
        <div className="cn-gl-peek cn-ny-rail-peek" role="tooltip" style={{ top: peek.top, right: peek.right }}>
          <Peek row={peek.row} />
        </div>
      )}
    </aside>
  );
}
