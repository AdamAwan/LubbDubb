import type { ErrorRecorder } from '../../errorLog.js';
import { formatCount } from '../../insights/beforeAfter.js';
import { readCheckSince } from '../../insights/readInsights.js';
import type { BeforeAfterCheck } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';
import { featureLive } from '../feature/features.js';
import { isFleet } from '../fleet.js';
import { isModuleKey } from '../module/moduleKey.js';
import { moduleLive } from '../module/modules.js';

// → docs/spec/25-insights.md#after-you-act

interface CheckDeskDeps {
  deps: Pick<SupervisorDeps, 'store' | 'config' | 'events' | 'now'>;
  errors: ErrorRecorder;
}

/** At the end of a cycle: closes each before-and-after check whose fortnight is up, and tells its filer once. */
export class BeforeAfterDesk {
  constructor(private readonly d: CheckDeskDeps) {}

  run(): void {
    const { store } = this.d.deps;
    const now = this.d.deps.now().getTime();
    for (const check of store.findings.dueChecks(new Date(now).toISOString())) {
      try {
        this.close(check, now);
      } catch (err) {
        this.d.errors.record({
          source: 'runtime',
          message: `The before-and-after check on ${check.subject} could not be closed.`,
          detail: err instanceof Error ? (err.stack ?? err.message) : String(err),
        });
      }
    }
  }

  private close(check: BeforeAfterCheck, now: number): void {
    const { store, config } = this.d.deps;
    const count = readCheckSince(store, config, now, check, Date.parse(check.endsAt));
    const status = count.trips ? 'returned' : 'held';
    store.findings.closeCheck(check.id, status, count.value);
    if (check.owner === null || !this.live(check.owner)) return;
    const after = formatCount(check.check, count.value, check.subject);
    const before = formatCount(check.check, check.before, check.subject);
    this.d.deps.events.enqueue({
      goal: check.owner,
      kind: 'check_ended',
      summary:
        `the before-and-after check on ${check.subject} ${status === 'held' ? 'held' : 'came back'}: ` +
        `${after} over the fortnight since ${check.actionLabel}, ${before} the week before`,
      payload: {
        subject: check.subject,
        check: check.check,
        action: check.action,
        actionLabel: check.actionLabel,
        result: status,
        before,
        after,
        goalsCounted: count.goals,
        startedAt: check.startedAt,
        endsAt: check.endsAt,
      },
      dedupeKey: `check_ended:${check.id}`,
    });
  }

  private live(owner: number): boolean {
    const { deps } = this.d;
    if (isFleet(owner)) return deps.config.supervisor.fleet;
    if (isModuleKey(owner)) return moduleLive(deps, owner);
    return featureLive(deps, owner);
  }
}
