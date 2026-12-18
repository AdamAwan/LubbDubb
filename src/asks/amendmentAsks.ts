import { issueOriginRef } from '../issueOrigins.js';
import { askTitle, oneLine, opensAt } from './lines.js';
import type { AskDraft, AskInputs } from './queue.js';

// → docs/spec/needs-you.md#an-amendment-nobody-was-asked-about

/** One row per pending amendment to a running plan that has no card past the time it should have one. */
export function uncardedAmendmentRows(state: AskInputs): AskDraft[] {
  return (state.uncardedAmendments ?? []).map((a) => {
    const goalRef = issueOriginRef('root', a.goal);
    return {
      id: `amendment:${a.amendmentId}`,
      kind: 'amendment',
      subject: { type: 'plan_amendment', amendmentId: a.amendmentId },
      group: 'yours',
      ...askTitle(`A change to the plan is waiting with no card to answer it — “${oneLine(a.note)}”`, goalRef, state),
      goalRef,
      originRef: goalRef,
      opens: opensAt(goalRef, state),
      agentId: null,
      agentLabel: null,
      holding: 0,
      raisedAt: a.createdAt,
    };
  });
}
