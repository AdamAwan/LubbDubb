import { EventEmitter } from 'node:events';
import type { Config } from '../config/config.js';
import type { ErrorRecorder } from '../errorLog.js';
import type { Store } from '../store/store.js';
import type { SupervisorEventKind } from '../types.js';

// → docs/spec/02-supervisor.md#events

interface SupervisorEventsEvents {
  enqueued: [number];
}

interface SupervisorEventInput {
  goal: number;
  kind: SupervisorEventKind;
  summary: string;
  payload?: Record<string, unknown>;
  dedupeKey?: string | null;
}

export class SupervisorEvents extends EventEmitter {
  constructor(
    private readonly deps: {
      store: Store;
      config: Pick<Config, 'decider'>;
      errors: ErrorRecorder;
    },
  ) {
    super();
  }

  override emit<K extends keyof SupervisorEventsEvents>(event: K, ...args: SupervisorEventsEvents[K]): boolean {
    return super.emit(event, ...args);
  }

  override on<K extends keyof SupervisorEventsEvents>(
    event: K,
    listener: (...args: SupervisorEventsEvents[K]) => void,
  ): this {
    return super.on(event, listener as (...args: unknown[]) => void);
  }

  enqueue(input: SupervisorEventInput): boolean {
    if (this.deps.config.decider !== 'supervisor') return false;
    let written: boolean;
    try {
      written = this.write(input);
    } catch (err) {
      this.record(`A ${input.kind} event for the supervisor of #${input.goal} could not be enqueued.`, err);
      return false;
    }
    if (!written) return false;
    try {
      this.emit('enqueued', input.goal);
    } catch (err) {
      this.record(`A listener on the supervisor events for #${input.goal} threw.`, err);
    }
    return true;
  }

  private write(input: SupervisorEventInput): boolean {
    const store = this.deps.store.supervisor;
    const { supervisor, created } = store.ensure(input.goal);
    if (supervisor.status === 'retired') return false;
    if (created) {
      store.enqueueEvent({
        goal: input.goal,
        kind: 'goal_opened',
        summary: `Watching #${input.goal}`,
        payload: { issue: input.goal },
        dedupeKey: `opened:${input.goal}`,
      });
      if (input.kind === 'goal_opened') return true;
    }
    return store.enqueueEvent(input);
  }

  private record(message: string, err: unknown): void {
    this.deps.errors.record({
      source: 'runtime',
      message,
      detail: err instanceof Error ? (err.stack ?? err.message) : String(err),
    });
  }
}
