import { episodeAnchor } from '../appErrors/triage.js';
import type { ErrorRecorder } from '../errorLog.js';
import { issueOriginNumber } from '../issueOrigins.js';
import type { AppErrorOnGoal } from '../types.js';
import type { AppErrorGroupView, AppErrorsPayload } from '../wire.js';
import type { SupervisorDeps } from './deps.js';
import { FLEET_GOAL, isIssueKey } from './fleet.js';

// → docs/spec/04-post-merge.md#an-error-on-the-goal

interface AppErrorEvent {
  goal: number;
  summary: string;
  payload: Record<string, unknown>;
  dedupeKey: string;
}

type GroupOnGoal = AppErrorGroupView & { onGoal: AppErrorOnGoal };

/** The goal an error wakes, or null: a link, or a guess at medium or above, on a supervised goal. */
function wakesGoal(group: AppErrorGroupView, goals: ReadonlySet<number>): number | null {
  const on = group.onGoal;
  if (on === null) return null;
  if (on.basis === 'guess' && !CONFIDENT.has(group.triage?.confidence ?? 'low')) return null;
  const goal = issueOriginNumber('root', on.goalRef);
  return goal !== null && goals.has(goal) ? goal : null;
}

const CONFIDENT: ReadonlySet<string> = new Set(['medium', 'high']);

function basisOf(group: GroupOnGoal): { line: string; detail: Record<string, unknown> } {
  if (group.onGoal.basis === 'linked') {
    const how = group.link?.how ?? [];
    return { line: `linked by ${how.join(', ')}`, detail: { how, why: group.link?.why ?? null } };
  }
  const confidence = group.triage?.confidence ?? null;
  return { line: `guess · ${String(confidence)}`, detail: { confidence, why: group.triage?.reason ?? null } };
}

function eventOf(environment: string, group: GroupOnGoal, goal: number, anchor: string): AppErrorEvent {
  const basis = basisOf(group);
  const tracker = group.tracker;
  return {
    goal,
    summary: `${group.state} error on ${environment}: ${group.title} (${String(group.count)}, ${basis.line})`,
    payload: {
      environment,
      key: group.key,
      state: group.state,
      count: group.count,
      firstSeen: group.firstSeen,
      lastSeen: group.lastSeen,
      basis: group.onGoal.basis,
      ...basis.detail,
      tracker: tracker === null ? null : { status: tracker.status, ticket: tracker.ticketRef },
    },
    dedupeKey: `app_error:${String(goal)}:${environment}:${group.fingerprint}:${group.state}:${anchor}`,
  };
}

/** Every moved error put on a supervised goal, once per episode: linked, or guessed at medium or above. */
export function appErrorEvents(payload: AppErrorsPayload, goals: ReadonlySet<number>): AppErrorEvent[] {
  const out: AppErrorEvent[] = [];
  for (const view of payload.environments)
    for (const group of view.groups) {
      const goal = wakesGoal(group, goals);
      const anchor = goal === null ? null : episodeAnchor(group, view.head);
      if (goal === null || anchor === null) continue;
      out.push(eventOf(view.environment, group as GroupOnGoal, goal, anchor));
    }
  return out;
}

/** Every moved, unmuted error put on no goal, once per episode, for the fleet supervisor. */
export function fleetAppErrorEvents(payload: AppErrorsPayload): AppErrorEvent[] {
  const out: AppErrorEvent[] = [];
  for (const view of payload.environments)
    for (const group of view.groups) {
      const anchor = group.onGoal === null ? episodeAnchor(group, view.head) : null;
      if (anchor === null) continue;
      out.push({
        goal: FLEET_GOAL,
        summary: `${group.state} error on ${view.environment}, on no goal: ${group.title} (${String(group.count)})`,
        payload: {
          environment: view.environment,
          key: group.key,
          state: group.state,
          count: group.count,
          lastSeen: group.lastSeen,
          why: group.link?.why ?? null,
          tied: group.link?.tied ?? [],
          tracker: group.tracker?.status ?? null,
        },
        dedupeKey: `app_error:${String(FLEET_GOAL)}:${view.environment}:${group.fingerprint}:${group.state}:${anchor}`,
      });
    }
  return out;
}

interface AppErrorSourceDeps {
  deps: Pick<SupervisorDeps, 'store' | 'events' | 'config'>;
  current: { readLinked(now: number): Promise<{ payload: AppErrorsPayload }>; linkBasis(): string };
  errors: ErrorRecorder;
  now?: () => number;
}

/**
 * Hands each goal's supervisor the errors put on its goal, and the fleet supervisor the ones put on none.
 * Starts a read and never waits on it.
 */
export class SupervisorAppErrors {
  private reading: Promise<void> | null = null;
  private seen: string | null = null;

  constructor(private readonly source: AppErrorSourceDeps) {}

  run(): void {
    const { store, config } = this.source.deps;
    if (this.reading !== null || !config.environments.some((e) => e.errors !== undefined)) return;
    const goals = new Set(
      store.supervisor
        .list()
        .filter((s) => s.status !== 'retired' && isIssueKey(s.goal))
        .map((s) => s.goal),
    );
    const fleet = config.supervisor.fleet;
    if (goals.size === 0 && !fleet) return;
    const mark = `${this.mark(goals)}\nfleet ${String(fleet)}`;
    if (mark === this.seen) return;
    const now = this.source.now?.() ?? Date.now();
    this.reading = this.source.current
      .readLinked(now)
      .then(({ payload }) => {
        const events = [...appErrorEvents(payload, goals), ...(fleet ? fleetAppErrorEvents(payload) : [])];
        for (const event of events) this.source.deps.events.enqueue({ kind: 'app_error', ...event });
        this.seen = mark;
      })
      .catch((err: unknown) => {
        this.source.errors.record({
          source: 'cycle',
          message: `handing app errors to the supervisors failed: ${(err as Error).message}`,
        });
      })
      .finally(() => (this.reading = null));
  }

  /** @public resolves once the read a pass started has landed; tests read the store after it */
  async settled(): Promise<void> {
    await this.reading;
  }

  private mark(goals: ReadonlySet<number>): string {
    const { store } = this.source.deps;
    return [
      ...store.appErrors.listReads().map((r) => `${r.environment}@${r.readAt}`),
      this.source.current.linkBasis(),
      `triage ${store.appErrorTriage
        .listTriages()
        .map((t) => `${t.key}:${t.goalRef ?? ''}:${t.confidence ?? ''}`)
        .join(',')}`,
      `dismissed ${String(store.appErrorTickets.listDismissals().length)}`,
      `goals ${[...goals].join(',')}`,
    ].join('\n');
  }
}
