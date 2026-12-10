import type { JSX, ReactNode } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { agentTime, dayAndTime, money, share } from './insightsText.js';

// → docs/spec/25-insights.md#vitals

type Vitals = InsightsPagePayload['page']['vitals'];

function Tile({
  label,
  value,
  worse,
  was,
}: {
  label: string;
  value: string;
  worse: boolean;
  was: ReactNode;
}): JSX.Element {
  return (
    <div className="cn-ins-card cn-ins-vital">
      <div className="cn-ins-lb">
        {label}
        {worse && <span className="cn-ins-worse">worse</span>}
      </div>
      <div className={worse ? 'cn-ins-vl cn-ins-attn' : 'cn-ins-vl'}>{value}</div>
      <div className="cn-ins-was">{was}</div>
    </div>
  );
}

export function parts(...items: (string | null | false)[]): string {
  return items.filter((s): s is string => typeof s === 'string' && s !== '').join(' · ');
}

function askTile(v: Vitals['askWaitMs']): JSX.Element {
  return (
    <Tile
      label="Asks wait on you"
      value={v.now === null ? 'none answered' : agentTime(v.now)}
      worse={v.worse}
      was={parts(
        v.now !== null && `median of ${v.answered}`,
        v.before !== null && `was ${agentTime(v.before)}`,
        v.oldestOpenMs !== null && `oldest open ${agentTime(v.oldestOpenMs)}`,
      )}
    />
  );
}

function runOut(at: string | null, beforeReset: boolean | null): string {
  if (at === null || beforeReset === false) return 'after the reset';
  return dayAndTime(at);
}

function allowanceTile(v: Vitals['allowanceRunsOut']): JSX.Element {
  const value = v.now === null && v.beforeReset === null ? 'no reading' : runOut(v.now, v.beforeReset);
  return (
    <Tile
      label="Allowance runs out"
      value={value.charAt(0).toUpperCase() + value.slice(1)}
      worse={v.worse}
      was={parts(v.resetsAt !== null && `resets ${dayAndTime(v.resetsAt)}`, `was ${runOut(v.before, null)}`)}
    />
  );
}

function mergedTile(v: Vitals['mergedClean']): JSX.Element {
  return (
    <Tile
      label="Merged without a send-back"
      value={v.merged === 0 ? 'nothing merged' : `${v.clean} of ${v.merged}`}
      worse={v.worse}
      was={parts(v.now !== null && share(v.now), v.before !== null && `was ${share(v.before)}`)}
    />
  );
}

function goalTimeTile(v: Vitals['agentMsPerShippedGoal']): JSX.Element {
  return (
    <Tile
      label="Agent time per shipped goal"
      value={v.now === null || v.shipped === 0 ? 'nothing merged' : agentTime(v.now)}
      worse={v.worse}
      was={parts(
        v.now !== null && `median of ${v.shipped}`,
        v.before !== null && `was ${agentTime(v.before)}`,
        v.costUsd !== null && `${money(v.costUsd)} each`,
      )}
    />
  );
}

function checkedTile(v: Vitals['shippedChecked']): JSX.Element {
  return (
    <Tile
      label="Shipped with proof"
      value={v.due === 0 ? 'nothing due' : `${v.checked} of ${v.due}`}
      worse={v.worse}
      was={parts(v.now !== null && share(v.now), v.before !== null && `was ${share(v.before)}`)}
    />
  );
}

export function VitalTiles({ vitals }: { vitals: Vitals }): JSX.Element {
  return (
    <div className="cn-ins-vitals">
      {askTile(vitals.askWaitMs)}
      {allowanceTile(vitals.allowanceRunsOut)}
      {mergedTile(vitals.mergedClean)}
      {goalTimeTile(vitals.agentMsPerShippedGoal)}
      {checkedTile(vitals.shippedChecked)}
    </div>
  );
}
