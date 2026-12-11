import type { GoalOverhead, LayerCost, LayerSpend, SpendLayer, UsageEvent } from '../types.js';
import { within } from './agentTime.js';
import { roundUsd } from './issueSpend.js';
import type { WakeFact } from './supervisorSpend.js';

// → docs/spec/25-insights.md#spend-by-layer

const LAYERS: readonly SpendLayer[] = ['workers', 'goal', 'feature', 'module', 'fleet', 'other'];
const GOAL_ROWS = 10;

interface Span {
  from: number;
  to: number;
}

interface OtherTurn {
  at: number;
  costUsd: number | null;
}

export interface LayerSpendInput {
  usageEvents: readonly UsageEvent[];
  wakes: readonly WakeFact[];
  otherTurns: readonly OtherTurn[];
  /** The window's worker cost on each goal. */
  workerUsdByGoal: ReadonlyMap<number | null, number>;
}

function costIn(input: LayerSpendInput, layer: SpendLayer, span: Span): number {
  let sum = 0;
  if (layer === 'workers') {
    for (const e of input.usageEvents) if (within(Date.parse(e.at), span.from, span.to)) sum += e.costUsd;
  } else if (layer === 'other') {
    for (const t of input.otherTurns) if (within(t.at, span.from, span.to)) sum += t.costUsd ?? 0;
  } else {
    for (const w of input.wakes) if (w.level === layer && within(w.at, span.from, span.to)) sum += w.costUsd ?? 0;
  }
  return roundUsd(sum);
}

function overheadOf(layers: readonly LayerCost[], pick: (l: LayerCost) => number): number | null {
  const workers = layers.find((l) => l.layer === 'workers');
  const work = workers === undefined ? 0 : pick(workers);
  if (work <= 0) return null;
  const rest = layers.filter((l) => l.layer !== 'workers').reduce((n, l) => n + pick(l), 0);
  return rest / work;
}

function goalRows(input: LayerSpendInput, window: Span): GoalOverhead[] {
  const supervisor = new Map<number, number>();
  for (const w of input.wakes) {
    if (w.level !== 'goal' || !within(w.at, window.from, window.to)) continue;
    supervisor.set(w.owner, (supervisor.get(w.owner) ?? 0) + (w.costUsd ?? 0));
  }
  return [...supervisor]
    .filter(([, usd]) => usd > 0)
    .map(([goal, usd]): GoalOverhead => {
      const workerUsd = roundUsd(input.workerUsdByGoal.get(goal) ?? 0);
      const supervisorUsd = roundUsd(usd);
      return { goal, workerUsd, supervisorUsd, ratio: workerUsd > 0 ? supervisorUsd / workerUsd : null };
    })
    .sort(
      (a, b) => (b.ratio ?? Infinity) - (a.ratio ?? Infinity) || b.supervisorUsd - a.supervisorUsd || a.goal - b.goal,
    )
    .slice(0, GOAL_ROWS);
}

export function buildLayerSpend(input: LayerSpendInput, window: Span, before: Span): LayerSpend {
  const layers = LAYERS.map((layer): LayerCost => ({
    layer,
    costUsd: costIn(input, layer, window),
    costBeforeUsd: costIn(input, layer, before),
  })).filter((l) => l.costUsd > 0 || l.costBeforeUsd > 0);
  return {
    layers,
    overhead: overheadOf(layers, (l) => l.costUsd),
    overheadBefore: overheadOf(layers, (l) => l.costBeforeUsd),
    goals: goalRows(input, window),
  };
}
