import { useSyncExternalStore } from 'react';
import type { SupervisorFeedRow } from '../types.js';

// → docs/spec/06-feed.md#in-the-cockpit

const ROWS_KEPT = 2_000;

interface StreamEvent {
  type: string;
  row?: unknown;
}

/**
 * The feed rows the cockpit holds, newest first: the snapshot's, the ones streamed in since, and
 * any older page the operator loaded. Held outside the root state so a row arriving redraws the
 * surfaces that draw rows and nothing else.
 */
export class SupervisorFeedStore {
  private rows: readonly SupervisorFeedRow[] = [];
  private readonly listeners = new Set<() => void>();

  apply(e: StreamEvent): boolean {
    if (e.type !== 'supervisor:feed') return false;
    if (isRow(e.row)) this.absorb([e.row]);
    return true;
  }

  absorb(rows: readonly SupervisorFeedRow[]): void {
    const known = new Set(this.rows.map((r) => r.id));
    const fresh = rows.filter((r) => !known.has(r.id));
    if (fresh.length === 0) return;
    this.rows = [...this.rows, ...fresh].sort((a, b) => b.id - a.id).slice(0, ROWS_KEPT);
    for (const listener of this.listeners) listener();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly snapshot = (): readonly SupervisorFeedRow[] => this.rows;
}

function isRow(value: unknown): value is SupervisorFeedRow {
  return typeof value === 'object' && value !== null && typeof (value as { id?: unknown }).id === 'number';
}

export const supervisorFeed = new SupervisorFeedStore();

export function useSupervisorFeed(): readonly SupervisorFeedRow[] {
  return useSyncExternalStore(supervisorFeed.subscribe, supervisorFeed.snapshot, supervisorFeed.snapshot);
}

/** The rows for one goal, or every goal, newest first. */
export function feedFor(rows: readonly SupervisorFeedRow[], goal: number | null): SupervisorFeedRow[] {
  return goal === null ? [...rows] : rows.filter((r) => r.goal === goal);
}
