import { issueSubtreeNumber } from '../issueOrigins.js';
import type { ErrorRecorder } from '../errorLog.js';
import type { Store } from '../store/store.js';
import type { WorldEvent, WorldSnapshot } from '../types.js';
import { issueBehind } from './issueSpend.js';

// → docs/spec/25-insights.md#send-backs

export function recordWorldSendBacks(
  store: Store,
  world: WorldSnapshot,
  events: readonly WorldEvent[],
  errors: ErrorRecorder,
): void {
  try {
    recordSightings(store, world, events);
  } catch (err) {
    errors.record({
      source: 'cycle',
      message: `Send-backs could not be recorded from the world read: ${(err as Error).message}`,
      detail: (err as Error).stack ?? null,
    });
  }
}

function recordSightings(store: Store, world: WorldSnapshot, events: readonly WorldEvent[]): void {
  const parentOf = new Map(store.graph.listWorkNodes().map((n) => [n.ref, n.parentRef]));
  const linked = new Map(
    world.issues.flatMap((i) => (i.linkedPrNumber === null ? [] : [[i.linkedPrNumber, i.number]])),
  );
  const goalOfPr = (pr: number): number | null => issueBehind(`pr:${pr}`, parentOf) ?? linked.get(pr) ?? null;

  for (const pr of world.pullRequests) {
    const goal = goalOfPr(pr.number);
    if (goal === null) continue;
    for (const request of pr.changesRequested ?? [])
      store.sendBacks.record({
        goal,
        kind: 'review_changes',
        ref: `pr:${pr.number}:${request.by}:${request.at ?? ''}`,
        detail: `${request.by} requested changes on #${pr.number}`,
        ...(request.at === undefined ? {} : { at: request.at }),
      });
  }

  const reopened = events.filter((e) => e.kind === 'issue_reopened');
  if (reopened.length === 0) return;
  const mergedGoals = new Set(
    store.world
      .listWorldEventsOfKindsSince(new Date(0).toISOString(), ['pr_merged'])
      .map((e) => {
        const pr = /^pr:(\d+)/.exec(e.ref ?? '')?.[1];
        return pr === undefined ? null : goalOfPr(Number(pr));
      })
      .filter((g): g is number => g !== null),
  );
  for (const event of reopened) {
    const goal = issueSubtreeNumber(event.ref);
    if (goal === null || !mergedGoals.has(goal)) continue;
    store.sendBacks.record({
      goal,
      kind: 'reopened',
      ref: `reopened:${event.id}`,
      detail: event.summary,
      at: event.createdAt,
    });
  }
}
