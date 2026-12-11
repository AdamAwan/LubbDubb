import { EventEmitter } from 'node:events';
import type { Config } from '../config/config.js';
import type { ErrorRecorder } from '../errorLog.js';
import type { Store } from '../store/store.js';
import type { SupervisorEventKind } from '../types.js';
import { supervisorName, supervisorOn } from './fleet.js';
import { FEATURE_EVENT_KINDS } from './feature/features.js';
import { isModuleKey } from './module/moduleKey.js';
import { MODULE_EVENT_KINDS } from './module/modules.js';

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
  /** Held for the owner's next wake without causing one. */
  held?: boolean;
}

export class SupervisorEvents extends EventEmitter {
  constructor(
    private readonly deps: {
      store: Store;
      errors: ErrorRecorder;
      config: Pick<Config, 'supervisor'>;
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
    let written: boolean;
    try {
      written = this.write(input);
    } catch (err) {
      this.record(
        `A ${input.kind} event for the supervisor of ${supervisorName(input.goal)} could not be enqueued.`,
        err,
      );
      return false;
    }
    if (!written) return false;
    try {
      this.emit('enqueued', input.goal);
    } catch (err) {
      this.record(`A listener on the supervisor events for ${supervisorName(input.goal)} threw.`, err);
    }
    return true;
  }

  private write(input: SupervisorEventInput): boolean {
    const store = this.deps.store.supervisor;
    if (!supervisorOn(this.deps, input.goal)) return false;
    if (isModuleKey(input.goal) && !MODULE_EVENT_KINDS.has(input.kind)) return false;
    const { supervisor, created } = store.ensure(input.goal);
    if (supervisor.status === 'retired') return false;
    if (this.deps.store.features.isFeature(input.goal) && !FEATURE_EVENT_KINDS.has(input.kind)) return false;
    if (created) {
      store.enqueueEvent({
        goal: input.goal,
        kind: 'goal_opened',
        summary: `Watching ${supervisorName(input.goal)}`,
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
