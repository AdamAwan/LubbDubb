import type { SendResult } from '../sink/actionSink.js';

// → docs/spec/07-pull-requests.md#a-merge-ask-outlives-its-pull-request

export async function mergeOrSettled(
  alreadyMerged: () => Promise<boolean>,
  merge: () => Promise<SendResult>,
): Promise<SendResult> {
  try {
    return await merge();
  } catch (err) {
    if (await alreadyMerged()) return { ok: true, alreadyMerged: true };
    throw err;
  }
}
