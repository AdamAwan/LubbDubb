import type { JSX } from 'react';
import { LINE_STATIONS, type GoalLine } from '../view/goalLine.js';
import type { NeedRow } from '../view/needsYou.js';
import { KIND_LABEL } from '../view/askKinds.js';
import { BareButton } from '../components/button.js';
import { classes } from '../components/classes.js';
import { Ref } from '../components/refs.js';

// → docs/spec/needs-you.md

export interface RailGroup {
  key: string;
  goal: string | null;
  label: string;
  station: string | null;
  rows: NeedRow[];
}

/** Every ask grouped by the goal it stops, in the line's order, then the asks on no goal. Its order is the stepper's. */
export function railGroups(line: GoalLine, asks: readonly NeedRow[]): RailGroup[] {
  const live = new Map(asks.map((row) => [row.id, row]));
  const seen = new Set<string>();
  const take = (rows: readonly NeedRow[]): NeedRow[] =>
    rows.flatMap((row) => {
      const found = live.get(row.id);
      if (found === undefined || seen.has(row.id)) return [];
      seen.add(row.id);
      return [found];
    });
  const groups: RailGroup[] = [];
  for (const goal of line.goals) {
    const rows = take([...goal.asks, ...goal.parts.flatMap((part) => part.asks)]);
    if (rows.length > 0)
      groups.push({ key: goal.ref, goal: goal.ref, label: goal.label, station: LINE_STATIONS[goal.at] ?? null, rows });
  }
  const loose = take(line.loose);
  if (loose.length > 0) groups.push({ key: 'loose', goal: null, label: 'Not on the line', station: null, rows: loose });
  const rest = take(asks);
  if (rest.length > 0) groups.push({ key: 'rest', goal: null, label: 'Elsewhere', station: null, rows: rest });
  return groups;
}

export function AskRail({
  groups,
  order,
  selected,
  hovered,
  onHover,
  onPick,
}: {
  groups: readonly RailGroup[];
  order: ReadonlyMap<string, number>;
  selected: string | null;
  hovered: string | null;
  onHover: (id: string | null) => void;
  onPick: (row: NeedRow) => void;
}): JSX.Element {
  return (
    <aside className="cn-card cn-ny-rail" aria-label="Every ask, in order">
      <h3 className="cn-ny-rail-head">Needs you · {order.size}</h3>
      {order.size === 0 && <p className="cn-empty">Nothing is waiting on you.</p>}
      {groups.map((group) => (
        <section key={group.key} className="cn-ny-rail-group">
          <h4>
            {group.goal !== null && (
              <span className="cn-refs">
                <Ref to={group.goal} />
              </span>
            )}
            <span className="cn-ny-rail-label">{group.label}</span>
            {group.station !== null && <em>at {group.station}</em>}
          </h4>
          {group.rows.map((row) => (
            <BareButton
              key={row.id}
              usage="escalation.expand"
              className={classes('cn-ny-rail-row', row.id === selected && 'cn-on', row.id === hovered && 'cn-gl-lit')}
              aria-pressed={row.id === selected}
              onMouseEnter={() => onHover(row.id)}
              onMouseLeave={() => onHover(null)}
              onClick={() => onPick(row)}
            >
              <i className="cn-gl-num">{order.get(row.id)}</i>
              <span className="cn-ny-rail-text">
                <span className="cn-ny-rail-top">
                  <b>{row.summary ?? row.title}</b>
                  <em>{KIND_LABEL[row.kind]}</em>
                </span>
                <span className="cn-ny-rail-sum">{row.frame.issue ?? row.frame.why}</span>
              </span>
            </BareButton>
          ))}
        </section>
      ))}
    </aside>
  );
}
