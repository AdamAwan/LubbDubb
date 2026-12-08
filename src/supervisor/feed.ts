import { EventEmitter } from 'node:events';
import type { Store } from '../store/store.js';
import type { FeedKind, FeedRow } from '../types.js';
import { isReserved } from './fleet.js';

// → docs/spec/06-feed.md

interface SupervisorFeedEvents {
  appended: [FeedRow];
}

export class SupervisorFeed extends EventEmitter {
  constructor(private readonly store: Store) {
    super();
  }

  override emit<K extends keyof SupervisorFeedEvents>(event: K, ...args: SupervisorFeedEvents[K]): boolean {
    return super.emit(event, ...args);
  }

  override on<K extends keyof SupervisorFeedEvents>(
    event: K,
    listener: (...args: SupervisorFeedEvents[K]) => void,
  ): this {
    return super.on(event, listener as (...args: unknown[]) => void);
  }

  append(input: { goal: number | null; wakeId: string | null; kind: FeedKind; text: string }): FeedRow {
    const row = this.store.supervisor.appendFeed(
      input.goal !== null && isReserved(input.goal) ? { ...input, goal: null } : input,
    );
    this.emit('appended', row);
    return row;
  }
}
