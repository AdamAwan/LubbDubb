import { issueSubtreeNumber } from '../issueOrigins.js';
import type { Store } from '../store/store.js';
import type { ValidationCheck } from '../types.js';

// → docs/spec/25-insights.md#send-backs

export function noteFailedReading(store: Store, originRef: string, check: ValidationCheck | null): void {
  if (check === null || check.state !== 'failed' || check.resultAt === null) return;
  const goal = issueSubtreeNumber(originRef);
  if (goal === null) return;
  store.sendBacks.record({
    goal,
    kind: 'validation',
    ref: `validation:${originRef}:${check.id}:${check.resultAt}`,
    detail: check.resultNote,
    at: check.resultAt,
  });
}
