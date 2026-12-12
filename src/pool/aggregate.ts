import { CAUSE_COPY, GUARD_COPY } from '../remedies/remedies.js';
import { PHASE_ORDER, phaseLabel, type SpendPhase } from '../insights/spendInsights.js';
import type { RemedyCause, RemedyGuard, RemedyKind } from '../types.js';
import type { UsageEvent } from '../usage/events.js';
import { USAGE_COPY } from '../usage/eventCopy.js';

// → docs/spec/pool.md

export function poolPhaseLabel(key: string): string {
  return PHASE_ORDER.includes(key as SpendPhase) ? phaseLabel(key as SpendPhase) : key;
}

export function poolCauseLabel(key: string): string {
  const [kind, cause, guard] = key.split('/') as [RemedyKind, RemedyCause, RemedyGuard];
  return `${poolKindCauseLabel(kind, cause)} · ${GUARD_COPY[guard]?.label ?? guard}`;
}

export function poolKindCauseLabel(kind: RemedyKind, cause: RemedyCause): string {
  return `${kind === 'ci' ? 'CI' : 'Review'} · ${CAUSE_COPY[cause]?.label ?? cause}`;
}

export function poolUsageLabel(key: string): string {
  return USAGE_COPY[key as UsageEvent]?.label ?? key;
}
