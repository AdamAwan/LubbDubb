import type { ErrorRecorder } from '../errorLog.js';
import type { ActionSink } from '../sink/actionSink.js';
import type { Store } from '../store/store.js';
import type { WorldSnapshot } from '../types.js';
import { renderAnswersBlock } from './prAnswers.js';
import { withAnswersBlock } from './prAnswersBlock.js';
import { normaliseBody } from './prDescription.js';
import { prState } from './prHealth.js';

// → docs/spec/41-answers-on-a-pull-request.md#the-block

interface PrAnswersDeskDeps {
  sink: ActionSink;
  store: Store;
  enabled: boolean;
  errors?: ErrorRecorder;
}

/**
 * Writes recorded answers into the live body of their pull request, in place of any block it
 * carried. A pull request with a description or draft still owed is left to `PrDescriptionDesk`,
 * which composes the block into the body it pushes.
 */
export class PrAnswersDesk {
  constructor(private readonly deps: PrAnswersDeskDeps) {}

  async run(world: WorldSnapshot): Promise<void> {
    const { sink, store, enabled, errors } = this.deps;
    if (!enabled || (world.staleSources ?? []).length > 0) return;
    const owed = new Set([
      ...store.prDescriptions.unpushedDescriptions().map((p) => p.prNumber),
      ...store.prDescriptions.unpushedDrafts().map((p) => p.prNumber),
    ]);
    const swept = new Set((world.closedPullRequests ?? []).map((pr) => pr.number));
    for (const record of store.prReviews.unpushedAnswers()) {
      const pr = world.pullRequests.find((p) => p.number === record.prNumber);
      if ((pr !== undefined && prState(pr) !== 'open') || swept.has(record.prNumber)) {
        store.prReviews.dropAnswers(record.prNumber);
        continue;
      }
      if (pr?.body === undefined || owed.has(pr.number)) continue;
      const body = withAnswersBlock(pr.body, renderAnswersBlock(record));
      if (normaliseBody(body) === normaliseBody(pr.body)) {
        store.prReviews.markAnswersPushed(pr.number);
        continue;
      }
      try {
        await sink.setPullBody({ prNumber: pr.number, body });
        store.prReviews.markAnswersPushed(pr.number);
      } catch (err) {
        errors?.record({
          source: 'cycle',
          message: `writing the answers onto PR ${pr.number} failed: ${(err as Error).message}`,
        });
      }
    }
  }
}

/** The block a pull request's body carries, for `PrDescriptionDesk` to compose; null where it carries none. */
export function answersBlockFor(store: Store, enabled: boolean): (prNumber: number) => string | null {
  return (prNumber) => {
    if (!enabled) return null;
    const record = store.prReviews.answersOf(prNumber);
    return record === null ? null : renderAnswersBlock(record);
  };
}
