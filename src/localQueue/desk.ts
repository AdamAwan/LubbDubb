import { EventEmitter } from 'node:events';
import type { ErrorRecorder } from '../errorLog.js';
import { issueOriginRef } from '../issueOrigins.js';
import { failure } from '../primitives.js';
import type { LocalQueueEnd, LocalQueueRequest } from '../store/localQueue.js';
import type { Store } from '../store/store.js';
import { ENVIRONMENT_GOAL } from '../supervisor/environment.js';
import type {
  FeedKind,
  GoalLanding,
  GoalPullRequest,
  LocalQueueEntry,
  LocalQueueHeld,
  LocalQueueLimit,
  SupervisorEventKind,
} from '../types.js';
import type { LocalQueuePolicy } from './policy.js';
import type { Prepare } from './prepare.js';

// → docs/spec/37-the-local-queue.md

const PAUSED_KEY = 'localQueue.paused';
const SINCE_KEY = 'localQueue.autoSince';
const HELD_KEY = 'localQueue.heldBy';
const ANSWERING = 'App answering';
const FREE = 'Environment free';
const KILLS_BEFORE_ASKING = 2;
const LIMIT_CHECK_MS = 10_000;

export type LocalQueueResult = 'passed' | 'failed' | 'skipped';

export interface LocalQueueDeskDeps {
  store: Store;
  /** The integration branch, which a merged goal is tested on. */
  integrationBranch: string;
  policy: () => LocalQueuePolicy;
  prepare: Prepare;
  /** Whether the product answers at the URL; a refusal or a timeout is `false`. */
  probe: (url: string) => Promise<boolean>;
  /**
   * What holds the environment that is not a queued run: a v1 local run, or processes started in the local-run
   * checkout that no run owns. Null when nothing is known to hold it. Absent, nothing is ever known to.
   */
  holder?: () => Promise<string | null>;
  /** The goal's pull requests, open and merged. Absent, a goal has none the queue knows of. */
  goalPullRequests?: (goal: number) => GoalPullRequest[];
  /** The v1 local run, which a `look` entry brings up and holds. */
  look: {
    start: (originRef: string) => Promise<{ ok: true } | { ok: false; error: string }>;
    stop: () => Promise<unknown>;
    live: (originRef: string) => boolean;
  };
  killAgent: (agentId: string) => boolean;
  events: {
    enqueue(input: {
      goal: number;
      kind: SupervisorEventKind;
      summary: string;
      payload?: Record<string, unknown>;
      dedupeKey?: string | null;
    }): boolean;
  };
  feed: { append(input: { goal: number | null; wakeId: string | null; kind: FeedKind; text: string }): unknown };
  cycle: () => void;
  errors: ErrorRecorder;
  now: () => number;
}

interface LocalQueueDeskEvents {
  changed: [];
}

/** The origin of a `test` entry's worker. */
export function localQueueOrigin(entry: Pick<LocalQueueEntry, 'goal' | 'runId'>): string {
  return issueOriginRef('localQueue', entry.goal, entry.runId ?? 'none');
}

/** The one thing that starts, kills and settles a run on the machine's one environment. */
export class LocalQueueDesk extends EventEmitter {
  private starting: Promise<void> | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly d: LocalQueueDeskDeps) {
    super();
  }

  override emit<K extends keyof LocalQueueDeskEvents>(event: K, ...args: LocalQueueDeskEvents[K]): boolean {
    return super.emit(event, ...args);
  }

  override on<K extends keyof LocalQueueDeskEvents>(
    event: K,
    listener: (...args: LocalQueueDeskEvents[K]) => void,
  ): this {
    return super.on(event, listener as (...args: unknown[]) => void);
  }

  isOn(): boolean {
    return this.d.policy().on;
  }

  paused(): boolean {
    return this.d.store.world.getConnectorState(PAUSED_KEY) === 'yes';
  }

  setPaused(paused: boolean): void {
    this.d.store.world.setConnectorState(PAUSED_KEY, paused ? 'yes' : '');
    this.changed();
    if (!paused) this.d.cycle();
  }

  /** Checks the hard limits every ten seconds until stopped. */
  startWatching(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => void this.checkLimits(), LIMIT_CHECK_MS);
    this.timer.unref();
  }

  stopWatching(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /** Settles until any start in flight has finished; for tests and shutdown. */
  async settled(): Promise<void> {
    while (this.starting !== null) await this.starting;
  }

  request(input: LocalQueueRequest): { entry: LocalQueueEntry; created: boolean } {
    const result = this.d.store.localQueue.request(input);
    const { entry, created } = result;
    this.tell(
      `#${entry.goal} ${created ? 'joined' : 'updated its place in'} the local queue (${entry.kind}, asked by ${entry.askedBy}): ${entry.why}`,
      { entry: entry.id, goal: entry.goal, what: created ? 'added' : 'updated' },
    );
    this.changed();
    this.d.cycle();
    return result;
  }

  /** The pulse pass: settle a finished worker, then start the head of the queue if nothing runs. */
  async run(): Promise<void> {
    if (!this.isOn()) {
      if ((this.d.store.world.getConnectorState(SINCE_KEY) ?? '') !== '')
        this.d.store.world.setConnectorState(SINCE_KEY, '');
      return;
    }
    try {
      this.settleEnded();
      this.queueMerged();
      if (this.starting !== null || this.d.store.localQueue.running() !== null || this.paused()) return;
      if (this.held() !== null && !(await this.release())) return;
      const head = this.d.store.localQueue.queued()[0];
      if (head === undefined) return;
      this.starting = this.startEntry(head).finally(() => {
        this.starting = null;
      });
      await this.starting;
    } catch (err) {
      this.failed('The local queue pass failed', err);
    }
  }

  /**
   * The harness's own entries: a goal whose work has landed on the integration branch since the queue came on,
   * whose proof plan has a `local` item with no passing reading, and that nothing has asked for since the landing.
   */
  private queueMerged(): void {
    const landings = this.d.store.environments.listGoalLandings();
    for (const [goal, landedAt] of this.landedSince(this.since())) {
      const unread = this.landedItems(goal, landings);
      if (unread.length === 0) continue;
      const latest = this.d.store.localQueue.latestForGoal(goal, 'test');
      if (latest !== null && Date.parse(latest.requestedAt) >= landedAt) continue;
      this.request({
        goal,
        kind: 'test',
        items: unread,
        ref: this.d.integrationBranch,
        askedBy: 'harness',
        why: `merged into ${this.d.integrationBranch} with ${unread.length} local item(s) never passed`,
      });
    }
  }

  /** Each goal's newest landing on the integration branch at or after `since`. */
  private landedSince(since: number): Map<number, number> {
    const newest = new Map<number, number>();
    for (const landing of this.d.store.environments.listGoalLandings()) {
      if (landing.onIntegration !== true) continue;
      const goal = Number(/^issue:(\d+)$/.exec(landing.goalRef)?.[1] ?? NaN);
      const at = Date.parse(landing.mergedAt ?? landing.recordedAt);
      if (Number.isInteger(goal) && at >= since && at > (newest.get(goal) ?? 0)) newest.set(goal, at);
    }
    return newest;
  }

  /**
   * The goal's `local` items with no passing reading whose work is on the integration branch: an item that names
   * its pull request's branch once that pull request has landed there, and one that names none once the goal has no
   * pull request left open. The rest are left to the goal's supervisor. → docs/spec/37-the-local-queue.md#the-entry
   */
  private landedItems(goal: number, landings: readonly GoalLanding[]): string[] {
    const { supervisor } = this.d.store;
    const local = (supervisor.newestProofPlan(goal)?.items ?? []).filter((i) => i.kind === 'local');
    const passed = new Set(
      supervisor
        .listEvidence(goal)
        .filter((e) => e.verdict === 'pass')
        .map((e) => e.item),
    );
    const prs = this.d.goalPullRequests?.(goal) ?? [];
    const landed = new Set(landings.filter((l) => l.onIntegration === true).map((l) => l.prNumber));
    const landedBranches = new Set(prs.filter((pr) => !pr.open && landed.has(pr.number)).map((pr) => pr.branch));
    const anyOpen = prs.some((pr) => pr.open);
    return local
      .filter((i) => !passed.has(i.id))
      .filter((i) => (i.branch === undefined ? !anyOpen : landedBranches.has(i.branch)))
      .map((i) => i.id);
  }

  /** Merges count from the moment the queue was first seen on, so turning it on does not queue every goal ever merged. */
  private since(): number {
    const stored = this.d.store.world.getConnectorState(SINCE_KEY) ?? '';
    if (stored !== '') return Date.parse(stored);
    const now = new Date(this.d.now()).toISOString();
    this.d.store.world.setConnectorState(SINCE_KEY, now);
    return Date.parse(now);
  }

  private async startEntry(entry: LocalQueueEntry): Promise<void> {
    if (entry.kind === 'look') {
      const started = await this.d.look.start(issueOriginRef('root', entry.goal));
      if (!started.ok) {
        this.end(entry, 'blocked', `the environment would not start: ${started.error}`);
        return;
      }
      this.d.store.localQueue.start(entry.id, { commit: null, head: null, integration: null });
      this.feedRow(entry.goal, `brought the environment up for #${entry.goal}, for you to look at`);
      this.changed();
      return;
    }
    const holder = await this.holderOf();
    if (holder !== null) {
      this.hold(entry, holder);
      return;
    }
    const prepared = await this.d.prepare(entry.ref);
    if (!prepared.ok) {
      this.end(entry, 'blocked', prepared.error);
      this.d.events.enqueue({
        goal: entry.goal,
        kind: 'local_queue',
        summary: prepared.conflict
          ? `Your local run is blocked: ${prepared.error}. Bring the branch up to date and ask again.`
          : `Your local run could not be prepared: ${prepared.error}`,
        payload: { entry: entry.id, status: 'blocked', conflict: prepared.conflict },
        dedupeKey: `local_queue:${entry.id}:blocked:${entry.requestedAt}`,
      });
      return;
    }
    this.d.store.localQueue.start(entry.id, {
      commit: prepared.commit,
      head: prepared.head,
      integration: prepared.integration,
    });
    const url = this.d.policy().url;
    this.d.store.localQueue.step(
      entry.id,
      FREE,
      url === ''
        ? 'no other run or checkout holds it (no URL is set to probe)'
        : `no other run or checkout holds it, and nothing answered at ${url}`,
    );
    this.d.store.localQueue.step(
      entry.id,
      'Check out',
      `${prepared.commit.slice(0, 7)}${prepared.commit === prepared.head ? '' : ` (merged ${prepared.integration.slice(0, 7)} in)`}`,
    );
    this.feedRow(
      entry.goal,
      `started the local run for #${entry.goal} on ${entry.ref} @ ${prepared.commit.slice(0, 7)}`,
    );
    this.changed();
    this.d.cycle();
  }

  /**
   * What holds the environment before a `test` or `preview` starts: a known holder, or else anything already
   * answering at the URL. → docs/spec/37-the-local-queue.md#before-a-run-starts
   */
  private async holderOf(): Promise<{ holder: string; stoppable: boolean } | null> {
    const known = (await this.d.holder?.()) ?? null;
    if (known !== null) return { holder: known, stoppable: true };
    const { url } = this.d.policy();
    if (url !== '' && (await this.d.probe(url)))
      return {
        holder: `something already answering at ${url} before this run started, which is no run the harness knows of`,
        stoppable: false,
      };
    return null;
  }

  /** The environment is held: the entry is blocked naming the holder, and the queue waits until it is free. */
  private hold(entry: LocalQueueEntry, { holder, stoppable }: { holder: string; stoppable: boolean }): void {
    const held: LocalQueueHeld = { entry: entry.id, holder, stoppable, since: new Date(this.d.now()).toISOString() };
    this.d.store.world.setConnectorState(HELD_KEY, JSON.stringify(held));
    this.end(
      entry,
      'blocked',
      `the environment is held by ${holder}. Nothing more starts until it is free; this entry goes back then`,
    );
    this.d.events.enqueue({
      goal: entry.goal,
      kind: 'local_queue',
      summary: `Your local run is waiting: the environment is held by ${holder}. It goes back in the queue once the environment is free.`,
      payload: { entry: entry.id, status: 'blocked', held: holder },
      dedupeKey: `local_queue:${entry.id}:held:${entry.requestedAt}`,
    });
  }

  /** What holds the environment, as the queue last found it; null when it is free. */
  held(): LocalQueueHeld | null {
    const raw = this.d.store.world.getConnectorState(HELD_KEY) ?? '';
    if (raw === '') return null;
    try {
      return JSON.parse(raw) as LocalQueueHeld;
    } catch (err) {
      this.failed('The local queue could not read what holds the environment', err);
      return null;
    }
  }

  /** Checks whether the holder has let go; when it has, the entry it blocked goes back and the queue goes on. */
  private async release(): Promise<boolean> {
    const held = this.held();
    if (held === null) return true;
    if ((await this.holderOf()) !== null) return false;
    this.d.store.world.setConnectorState(HELD_KEY, '');
    const blocked = this.d.store.localQueue.get(held.entry);
    const back =
      blocked !== null &&
      blocked.status === 'blocked' &&
      this.d.store.localQueue.openForGoal(blocked.goal, blocked.kind) === null;
    if (back) {
      this.d.store.localQueue.requeue(blocked.id, 'the environment is free again');
      this.d.store.localQueue.order([{ id: blocked.id, reason: 'held up by what held the environment; back first' }]);
    }
    this.feedRow(
      blocked?.goal ?? ENVIRONMENT_GOAL,
      `the environment is free again${back ? `; #${blocked.goal}'s local run went back in the queue` : ''}`,
    );
    this.changed();
    return true;
  }

  /** A `test` entry whose worker has gone without reporting ends `blocked`; a `look` whose environment is gone ends `passed`. */
  private settleEnded(): void {
    const entry = this.d.store.localQueue.running();
    if (entry === null) return;
    if (entry.kind === 'look') {
      if (!this.d.look.live(issueOriginRef('root', entry.goal)))
        this.end(entry, 'passed', 'the environment was stopped');
      return;
    }
    if (entry.dispatchedAt === null) {
      if (this.d.store.tasks.findActiveTaskByOrigin(localQueueOrigin(entry)) !== null)
        this.d.store.localQueue.dispatched(entry.id);
      return;
    }
    if (this.d.store.tasks.findActiveTaskByOrigin(localQueueOrigin(entry)) !== null) return;
    this.end(entry, 'blocked', 'the worker ended without reporting a result');
  }

  /** Every hard limit, checked against the running entry. → docs/spec/37-the-local-queue.md#hard-limits */
  async checkLimits(): Promise<void> {
    if (!this.isOn()) return;
    try {
      const entry = this.d.store.localQueue.running();
      if (entry === null || entry.startedAt === null) return;
      const policy = this.d.policy();
      const now = this.d.now();
      const started = Date.parse(entry.startedAt);
      if (now - started >= policy.runLimitMs)
        return this.kill(entry, 'run', `the run passed its ${minutes(policy.runLimitMs)} limit`);
      if (policy.url !== '' && !this.answering(entry)) {
        if (await this.d.probe(policy.url)) {
          this.d.store.localQueue.step(entry.id, ANSWERING, policy.url);
          this.changed();
        } else if (now - started >= policy.startLimitMs)
          return this.kill(
            entry,
            'start',
            `the product did not answer at ${policy.url} within ${minutes(policy.startLimitMs)}`,
          );
      }
      if (entry.kind !== 'look' && now - this.lastActivity(entry) >= policy.stallLimitMs)
        return this.kill(entry, 'stall', `no output and no step for ${minutes(policy.stallLimitMs)}`);
    } catch (err) {
      this.failed('Checking the local run against its limits failed', err);
    }
  }

  /** Whether the app has answered during this run: read from its steps, so a restart does not forget it. */
  answering(entry: LocalQueueEntry): boolean {
    return entry.steps.some((s) => s.name === ANSWERING);
  }

  /** Whether the harness found the environment free when this run started, so an answer since is this run's. */
  freeAtStart(entry: LocalQueueEntry): boolean {
    return entry.steps.some((s) => s.name === FREE);
  }

  private lastActivity(entry: LocalQueueEntry): number {
    const times = [entry.startedAt, entry.dispatchedAt, ...entry.steps.map((s) => s.at)];
    const task = this.d.store.tasks.findActiveTaskByOrigin(localQueueOrigin(entry));
    if (task !== null)
      for (const agent of this.d.store.agents.listAgentsForTasks([task.id]))
        times.push(agent.startedAt, this.d.store.agents.lastSeenAt(agent.id));
    return Math.max(...times.filter((t): t is string => t !== null && t !== '').map((t) => Date.parse(t)));
  }

  private async kill(entry: LocalQueueEntry, limit: LocalQueueLimit, reason: string): Promise<void> {
    if (entry.kind === 'look') await this.d.look.stop();
    else this.killWorker(entry);
    if (!this.d.store.localQueue.end(entry.id, 'killed', reason, limit)) return;
    const kills = entry.kills + 1;
    this.feedRow(entry.goal, `killed the local run for #${entry.goal}: ${reason} (the ${limit} limit)`);
    this.tell(`The local run for #${entry.goal} was killed by the ${limit} limit: ${reason}`, {
      entry: entry.id,
      goal: entry.goal,
      what: 'killed',
      limit,
      kills,
      canRequeue: kills < KILLS_BEFORE_ASKING,
    });
    this.changed();
    this.d.cycle();
  }

  private killWorker(entry: LocalQueueEntry): void {
    const task = this.d.store.tasks.findActiveTaskByOrigin(localQueueOrigin(entry));
    if (task === null) return;
    for (const agent of this.d.store.agents.listAgentsForTasks([task.id]))
      if (agent.endedAt === null) this.d.killAgent(agent.id);
  }

  /** The operator's Stop: the running entry ends `dropped` and its worker or environment is taken down; with nothing running, the v1 local run or its checkout that holds the environment is. */
  async stop(reason: string): Promise<boolean> {
    const entry = this.d.store.localQueue.running();
    if (entry === null) {
      if (this.held()?.stoppable !== true) return false;
      await this.d.look.stop();
      this.d.cycle();
      return true;
    }
    if (entry.kind === 'look') await this.d.look.stop();
    else this.killWorker(entry);
    this.end(entry, 'dropped', reason);
    this.d.cycle();
    return true;
  }

  step(origin: string, name: string, detail: string | null): LocalQueueEntry | null {
    const entry = this.runningFor(origin);
    if (entry === null) return null;
    this.d.store.localQueue.step(entry.id, name, detail);
    this.changed();
    return this.d.store.localQueue.get(entry.id);
  }

  report(origin: string, result: LocalQueueResult, summary: string): LocalQueueEntry | null {
    const entry = this.runningFor(origin);
    if (entry === null) return null;
    this.end(entry, result, summary);
    this.d.events.enqueue({
      goal: entry.goal,
      kind: 'local_queue',
      summary:
        entry.kind === 'preview'
          ? `Your preview ${result}: ${summary}. It proves nothing; its videos and screenshots are for whoever describes the pull request.`
          : `Your local run ${result}: ${summary}`,
      payload: { entry: entry.id, status: result, commit: entry.commit },
      dedupeKey: `local_queue:${entry.id}:${entry.runId ?? ''}:${result}`,
    });
    this.d.cycle();
    return this.d.store.localQueue.get(entry.id);
  }

  /** The running `test` or `preview` entry whose worker has this origin. */
  runningFor(origin: string): LocalQueueEntry | null {
    const entry = this.d.store.localQueue.running();
    if (entry === null || entry.kind === 'look' || localQueueOrigin(entry) !== origin) return null;
    return entry;
  }

  /** Removes a queued entry. */
  drop(id: string, reason: string, by: string): boolean {
    const entry = this.d.store.localQueue.get(id);
    if (entry === null || entry.status !== 'queued') return false;
    this.end(entry, 'dropped', `${by}: ${reason}`);
    this.d.events.enqueue({
      goal: entry.goal,
      kind: 'local_queue',
      summary: `Your local run was taken out of the queue by ${by}: ${reason}`,
      payload: { entry: entry.id, status: 'dropped' },
      dedupeKey: `local_queue:${entry.id}:dropped:${entry.requestedAt}`,
    });
    return true;
  }

  /** Puts a settled entry back. Twice killed on the same commit, only the operator may. */
  requeue(id: string, reason: string, byOperator: boolean): { ok: true } | { ok: false; why: string } {
    const entry = this.d.store.localQueue.get(id);
    if (entry === null) return { ok: false, why: 'no such entry' };
    if (entry.status === 'queued' || entry.status === 'running') return { ok: false, why: 'it is still in the queue' };
    if (this.d.store.localQueue.openForGoal(entry.goal, entry.kind) !== null)
      return { ok: false, why: `#${entry.goal} already has an open ${entry.kind} entry` };
    if (!byOperator && entry.status === 'killed' && entry.kills >= KILLS_BEFORE_ASKING)
      return {
        ok: false,
        why: `it has been killed ${entry.kills} times on this commit; only the operator can put it back, so ask them`,
      };
    this.d.store.localQueue.requeue(id, reason);
    this.changed();
    this.d.cycle();
    return { ok: true };
  }

  order(entries: readonly { id: string; reason: string }[]): void {
    this.d.store.localQueue.order(entries);
    this.changed();
  }

  private end(entry: LocalQueueEntry, status: LocalQueueEnd, reason: string): void {
    if (!this.d.store.localQueue.end(entry.id, status, reason)) return;
    this.feedRow(entry.goal, `the local run for #${entry.goal} ended ${status}: ${reason}`);
    this.tell(`The local run for #${entry.goal} ended ${status}: ${reason}`, {
      entry: entry.id,
      goal: entry.goal,
      what: status,
    });
    this.changed();
  }

  private tell(summary: string, payload: Record<string, unknown>): void {
    this.d.events.enqueue({
      goal: ENVIRONMENT_GOAL,
      kind: 'local_queue',
      summary,
      payload,
      dedupeKey: `local_queue:${String(payload.entry)}:${String(payload.what)}:${String(this.d.now())}`,
    });
  }

  private feedRow(goal: number, text: string): void {
    this.d.feed.append({ goal, wakeId: null, kind: 'action', text });
  }

  private changed(): void {
    this.emit('changed');
  }

  private failed(message: string, err: unknown): void {
    this.d.errors.record({ source: 'cycle', message: `${message}: ${failure(err)}` });
  }
}

function minutes(ms: number): string {
  const m = Math.round(ms / 60_000);
  return m === 1 ? '1 minute' : `${m} minutes`;
}
