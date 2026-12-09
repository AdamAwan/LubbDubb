import type { GoalPause, GoalPauseSpan, Issue } from './types.js';
import { issueOriginNumber, issueOriginRef } from './issueOrigins.js';
import { cascadeToChildren } from './issueRelations.js';

// → docs/spec/06-issue-pickup.md

export function goalPauseOrigin(issueNumber: number): string {
  return issueOriginRef('root', issueNumber);
}

export function pausedIssueNumbers(
  pauses: readonly GoalPause[],
  issues: readonly Issue[],
  containerTypes: readonly string[] | undefined,
): ReadonlySet<number> {
  return cascadeToChildren(markedNumbers(pauses), issues, containerTypes);
}

/** The issue numbers a list of standing marks names, dropping any whose origin is not a goal root. */
export function markedNumbers(marks: readonly { originRef: string }[]): number[] {
  const out: number[] = [];
  for (const mark of marks) {
    const number = issueOriginNumber('root', mark.originRef);
    if (number !== null) out.push(number);
  }
  return out;
}

/** The pause holding each issue: its own where it has one, else the first that cascades onto it. */
export function pauseByIssue(
  pauses: readonly GoalPause[],
  issues: readonly Issue[],
  containerTypes: readonly string[] | undefined,
): ReadonlyMap<number, GoalPause> {
  const out = new Map<number, GoalPause>();
  const own = pauses.flatMap((p) => {
    const number = issueOriginNumber('root', p.originRef);
    return number === null ? [] : [{ number, pause: p }];
  });
  for (const { number, pause } of own) out.set(number, pause);
  for (const { number, pause } of own)
    for (const n of cascadeToChildren([number], issues, containerTypes)) if (!out.has(n)) out.set(n, pause);
  return out;
}

/** Each issue's paused stretches in epoch ms, its own and those cascading from a container. */
export function snoozeStretches(
  spans: readonly GoalPauseSpan[],
  issues: readonly Issue[],
  containerTypes: readonly string[] | undefined,
): Map<number, { from: number; to: number | null }[]> {
  const out = new Map<number, { from: number; to: number | null }[]>();
  for (const span of spans) {
    const number = issueOriginNumber('root', span.originRef);
    if (number === null) continue;
    const stretch = { from: Date.parse(span.from), to: span.to === null ? null : Date.parse(span.to) };
    for (const n of cascadeToChildren([number], issues, containerTypes)) out.set(n, [...(out.get(n) ?? []), stretch]);
  }
  return out;
}
