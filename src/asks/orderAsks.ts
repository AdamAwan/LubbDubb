import type { AskDraft, AskInputs } from './queue.js';
import { askTitle, goalIssue } from './lines.js';
import { issueOriginNumber } from '../issueOrigins.js';
import { unansweredOrderHolds } from '../sequence/readiness.js';

// → docs/spec/38-unanswered-story-order.md#on-needs-you

/** An unanswered story order that is holding at least one story, as an ask on the Feature. */
export function orderRows(state: AskInputs): AskDraft[] {
  const rows: AskDraft[] = [];
  for (const order of state.featureSequences ?? []) {
    const feature = issueOriginNumber('root', order.originRef);
    if (feature === null) continue;
    const held = [...unansweredOrderHolds(state.config.issueSequencing, order, state.world.issues).keys()]
      .filter((n) => state.world.issues.some((i) => i.number === n && i.state === 'open'))
      .sort((a, b) => a - b);
    if (held.length === 0) continue;
    const goalRef = order.originRef;
    const named =
      goalIssue(state, goalRef) === undefined
        ? state.world.issues.find((i) => i.parent?.number === feature)?.parent?.title
        : undefined;
    rows.push({
      id: `order:${goalRef}`,
      kind: 'order',
      subject: { type: 'feature_order', featureNumber: feature },
      group: 'blocking',
      ...askTitle(
        `Story order for Feature #${feature}${named === undefined ? '' : ` · ${named}`} — ${held.length} ${held.length === 1 ? 'story waits' : 'stories wait'} on your answer`,
        goalRef,
        state,
      ),
      goalRef,
      originRef: goalRef,
      opens: 'ask',
      agentId: null,
      agentLabel: null,
      holding: 0,
      note: held.map((n) => `#${n}`).join(', '),
      raisedAt: order.updatedAt,
    });
  }
  return rows;
}
