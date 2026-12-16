import type { Store } from '../store/store.js';
import { isActiveTask } from '../tasks.js';
import type { TaskSummary } from '../types.js';
import type { QueueItem } from './dispatcher.js';
import { pushCovers } from './push.js';

// → docs/spec/dispatch.md#pushing-one-item-through

/** Each pulse's sweep of the operator's queue arrangements: drags, prices and pushes. */
export function reconcileArrangements(
  store: Store,
  upcoming: readonly QueueItem[],
  tasks: readonly TaskSummary[],
  ttlMs: number,
): void {
  const live = tasks.filter((t) => isActiveTask(t) && t.originRef).map((t) => t.originRef as string);
  const tracked = new Set<string>([...upcoming.map((i) => i.origin), ...live]);
  store.priority.reconcilePriorityOverrides([...tracked], ttlMs);
  store.profileOverrides.reconcileProfileOverrides([...tracked], ttlMs);
  const pushes = store.priority.listPushes().map((p) => p.origin);
  if (pushes.length === 0) return;
  store.priority.reconcilePushes(
    pushes.filter((p) => [...tracked].some((o) => pushCovers(p, o))),
    ttlMs,
  );
}
