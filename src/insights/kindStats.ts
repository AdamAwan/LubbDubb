import type { GoalKind, KindStats, KindWeek } from '../types.js';
import { issueSubtreeNumber } from '../issueOrigins.js';
import { median, within } from './agentTime.js';
import type { AskRecord } from './askRecords.js';
import { roundUsd } from './issueSpend.js';
import { countWindow, type Counting } from './insightsVitals.js';

// → docs/spec/insights.md#kinds-of-work

const KINDS: readonly GoalKind[] = ['feature', 'bug', 'tech_debt'];

interface Span {
  from: number;
  to: number;
}

/** Each kind of work's shipped goals, their cost and first-time hold, and the asks about them, over a week and the week before. */
export function buildKindStats(
  counting: Counting,
  kindOf: (goal: number) => GoalKind,
  window: Span,
  before: Span,
): KindStats[] {
  const now = weekOf(counting, kindOf, window);
  const prior = weekOf(counting, kindOf, before);
  return KINDS.map((kind) => ({ kind, now: now(kind), before: prior(kind) }));
}

function weekOf(counting: Counting, kindOf: (goal: number) => GoalKind, span: Span): (kind: GoalKind) => KindWeek {
  const { shipped } = countWindow(counting, span.from, span.to);
  const asks = counting.asks.filter((a) => a.settledAt !== null && within(Date.parse(a.settledAt), span.from, span.to));
  return (kind) => {
    const mine = shipped.filter((g) => kindOf(g.goal) === kind);
    const cost = median(mine.map((g) => g.costUsd));
    const asked = asks.filter((a) => askKind(a, kindOf) === kind);
    const suggested = asked.filter((a) => typeof a.took === 'boolean');
    return {
      shipped: mine.length,
      clean: mine.filter((g) => g.clean).length,
      agentMsPerShipped: median(mine.map((g) => g.agentMs)),
      costPerShippedUsd: cost === null ? null : roundUsd(cost),
      asksSettled: asked.length,
      asksSuggested: suggested.length,
      asksTaken: suggested.filter((a) => a.took === true).length,
    };
  };
}

function askKind(ask: AskRecord, kindOf: (goal: number) => GoalKind): GoalKind | null {
  const goal = issueSubtreeNumber(ask.originRef);
  return goal === null ? null : kindOf(goal);
}
