import { Fragment, type JSX, type ReactNode } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { agentTime, dayAndTime, money, share } from './insightsText.js';

// → docs/spec/insights.md#vitals

type Vitals = InsightsPagePayload['page']['vitals'];
type PoolVitals = NonNullable<InsightsPagePayload['pool']>['vitals'];

/** The pool's middle fleet beside this fleet's own number: the comparison, on the tile it compares. */
function poolSays(pool: PoolVitals | null, pick: (p: PoolVitals) => string | null): string | null {
  if (pool === null) return null;
  const said = pick(pool);
  return said === null ? null : `pool ${said}`;
}

function poolShare(s: PoolVitals['mergedClean']): string | null {
  return s.whole === 0 ? null : share(s.part / s.whole);
}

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

function askTile(v: Vitals['askWaitMs'], pool: PoolVitals | null): JSX.Element {
  return (
    <Tile
      label="Asks wait on you"
      value={v.now === null ? 'none answered' : agentTime(v.now)}
      worse={v.worse}
      was={parts(
        v.now !== null && `median of ${v.answered}`,
        v.before !== null && `was ${agentTime(v.before)}`,
        v.oldestOpenMs !== null && `oldest open ${agentTime(v.oldestOpenMs)}`,
        poolSays(pool, (p) => (p.askWaitMs.median === null ? null : agentTime(p.askWaitMs.median))),
      )}
    />
  );
}

function runOut(at: string | null, beforeReset: boolean | null): string {
  if (at === null || beforeReset === false) return 'after the reset';
  return dayAndTime(at);
}

function allowanceTile(v: Vitals['allowanceRunsOut'], pool: PoolVitals | null): JSX.Element {
  const value = v.now === null && v.beforeReset === null ? 'no reading' : runOut(v.now, v.beforeReset);
  return (
    <Tile
      label="Allowance runs out"
      value={value.charAt(0).toUpperCase() + value.slice(1)}
      worse={v.worse}
      was={parts(
        v.resetsAt !== null && `resets ${dayAndTime(v.resetsAt)}`,
        `was ${runOut(v.before, null)}`,
        poolSays(pool, (p) => (p.runsOut.whole === 0 ? null : `${p.runsOut.part} of ${p.runsOut.whole} run out first`)),
      )}
    />
  );
}

function mergedTile(v: Vitals['mergedClean'], pool: PoolVitals | null): JSX.Element {
  return (
    <Tile
      label="Merged without a send-back"
      value={v.merged === 0 ? 'nothing merged' : `${v.clean} of ${v.merged}`}
      worse={v.worse}
      was={parts(
        v.now !== null && share(v.now),
        v.before !== null && `was ${share(v.before)}`,
        poolSays(pool, (p) => poolShare(p.mergedClean)),
      )}
    />
  );
}

function goalTimeTile(v: Vitals['agentMsPerShippedGoal'], pool: PoolVitals | null): JSX.Element {
  return (
    <Tile
      label="Agent time per shipped goal"
      value={v.now === null || v.shipped === 0 ? 'nothing merged' : agentTime(v.now)}
      worse={v.worse}
      was={parts(
        v.now !== null && `median of ${v.shipped}`,
        v.before !== null && `was ${agentTime(v.before)}`,
        v.costUsd !== null && `${money(v.costUsd)} each`,
        poolSays(pool, (p) =>
          p.agentMsPerShippedGoal.median === null ? null : agentTime(p.agentMsPerShippedGoal.median),
        ),
      )}
    />
  );
}

function checkedTile(v: Vitals['shippedChecked'], pool: PoolVitals | null): JSX.Element {
  return (
    <Tile
      label="Shipped with proof"
      value={v.due === 0 ? 'nothing due' : `${v.checked} of ${v.due}`}
      worse={v.worse}
      was={parts(
        v.now !== null && share(v.now),
        v.before !== null && `was ${share(v.before)}`,
        poolSays(pool, (p) => poolShare(p.shippedChecked)),
      )}
    />
  );
}

type VitalKey = keyof Vitals;
const TILES: Record<VitalKey, (vitals: Vitals, pool: PoolVitals | null) => JSX.Element> = {
  askWaitMs: (v, p) => askTile(v.askWaitMs, p),
  allowanceRunsOut: (v, p) => allowanceTile(v.allowanceRunsOut, p),
  mergedClean: (v, p) => mergedTile(v.mergedClean, p),
  agentMsPerShippedGoal: (v, p) => goalTimeTile(v.agentMsPerShippedGoal, p),
  shippedChecked: (v, p) => checkedTile(v.shippedChecked, p),
};
const ALL_TILES: readonly VitalKey[] = [
  'askWaitMs',
  'allowanceRunsOut',
  'mergedClean',
  'agentMsPerShippedGoal',
  'shippedChecked',
];

/** The vitals as tiles; `only` draws a question's own, in its order. */
export function VitalTiles({
  vitals,
  pool = null,
  only = ALL_TILES,
}: {
  vitals: Vitals;
  pool?: PoolVitals | null;
  only?: readonly VitalKey[];
}): JSX.Element {
  return (
    <div className={only.length < ALL_TILES.length ? 'cn-ins-vitals cn-ins-vitals-few' : 'cn-ins-vitals'}>
      {only.map((key) => (
        <Fragment key={key}>{TILES[key](vitals, pool)}</Fragment>
      ))}
    </div>
  );
}
