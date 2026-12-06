import type { ErrorRecorder } from '../errorLog.js';
import type { Store } from '../store/store.js';
import type { WorldSnapshot } from '../types.js';

// → docs/spec/25-insights.md#flaky-checks

/** Each open pull request's checks, red or green, against the head commit they ran on. */
export function recordCheckVerdicts(store: Store, world: WorldSnapshot, errors: ErrorRecorder): void {
  try {
    for (const pr of world.pullRequests) {
      if (pr.headSha === undefined || pr.ciChecksWithheld === true) continue;
      for (const check of pr.ciChecks ?? []) {
        if (check.status === 'pending' || check.expired === true) continue;
        store.world.recordCheckVerdict({
          pr: pr.number,
          check: check.name,
          headSha: pr.headSha,
          status: check.status,
          at: world.takenAt,
        });
      }
    }
  } catch (err) {
    errors.record({
      source: 'cycle',
      message: `Check verdicts could not be recorded from the world read: ${(err as Error).message}`,
      detail: (err as Error).stack ?? null,
    });
  }
}
