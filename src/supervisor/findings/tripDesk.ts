import type { ErrorRecorder } from '../../errorLog.js';
import { readInsightsPage } from '../../insights/readInsights.js';
import type { Finding, FindingCheck } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';
import { findingOwner } from './owner.js';

// → docs/spec/25-insights.md#who-counts-and-who-judges

/** How often the findings are counted for trips: the page's count is not cheap, and a week's numbers move slowly. */
const TRIP_EVERY_MS = 30 * 60_000;

interface TripDeskDeps {
  deps: Pick<SupervisorDeps, 'store' | 'config' | 'events' | 'now'>;
  errors: ErrorRecorder;
}

/** At the end of a cycle, at most every half hour: tells each newly tripped count's owner, once per trip. */
export class CountTripDesk {
  private last = Number.NEGATIVE_INFINITY;

  constructor(private readonly d: TripDeskDeps) {}

  run(): void {
    const now = this.d.deps.now().getTime();
    if (now - this.last < TRIP_EVERY_MS) return;
    this.last = now;
    try {
      this.count(now);
    } catch (err) {
      this.d.errors.record({
        source: 'runtime',
        message: 'The tripped counts could not be counted.',
        detail: err instanceof Error ? (err.stack ?? err.message) : String(err),
      });
    }
  }

  private count(now: number): void {
    const { store, config } = this.d.deps;
    const tripped = new Map<string, { finding: Finding; check: FindingCheck }>();
    for (const finding of readInsightsPage(store, config, now, false).findings)
      for (const l of finding.lines) tripped.set(key(finding.subject, l.check), { finding, check: l.check });
    for (const trip of store.findings.openTrips()) {
      const k = key(trip.subject, trip.check);
      if (tripped.has(k)) tripped.delete(k);
      else store.findings.clearTrip(trip.id);
    }
    for (const { finding, check } of tripped.values()) {
      const owner = findingOwner(this.d.deps, finding.subject);
      const id = store.findings.openTrip(finding.subject, check, owner);
      if (id === null || owner === null) continue;
      this.tell(owner, id, finding, check);
    }
  }

  private tell(owner: number, id: number, finding: Finding, check: FindingCheck): void {
    const sentence = finding.lines.find((l) => l.check === check)?.sentence ?? '';
    this.d.deps.events.enqueue({
      goal: owner,
      kind: 'count_tripped',
      summary: `a count tripped on ${finding.subject}: ${sentence}`,
      payload: {
        subject: finding.subject,
        check,
        checks: finding.lines.map((l) => l.check),
        sentence: finding.lines.map((l) => l.sentence).join(' '),
        detail: finding.lines.map((l) => l.detail).filter((d) => d !== null),
        cost: finding.cost,
        actions: finding.actions.map((a) => ({ id: a.id, kind: a.kind, label: a.label })),
      },
      dedupeKey: `count_tripped:${id}`,
    });
  }
}

function key(subject: string, check: FindingCheck): string {
  return `${subject}\u0000${check}`;
}
