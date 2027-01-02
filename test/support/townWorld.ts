import { Store } from '../../src/store/store.js';
import { TownKeeper } from '../../src/town/keeper.js';
import type { Issue, IssueRelative } from '../../src/types.js';

export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;

interface GoalOpts {
  title?: string;
  feature?: number | null;
  parts?: number;
  /** False for a goal no supervisor was born for: only its ticket says what it is under. */
  asked?: boolean;
}

const featureOf = (number: number): IssueRelative => ({
  number,
  title: `Feature ${String(number)}`,
  issueType: 'Feature',
  workItemState: '',
  state: 'open',
});

/** A store with a clock a test moves, goals that open, are worked and finish in it, and the town over them. */
export class TownWorld {
  private at = Date.parse('2026-03-02T09:00:00.000Z');
  private readonly open = new Map<number, Issue>();
  readonly store = new Store(':memory:', () => this.time());
  readonly town: TownKeeper;

  constructor(options: { enabled?: boolean; modules?: boolean; pick?: (count: number) => number } = {}) {
    const { enabled = true, modules = true, pick = () => 0 } = options;
    this.town = new TownKeeper(
      this.store,
      { enabled, modules, containerTypes: ['Feature', 'Epic'] },
      { now: () => new Date(this.at), pick },
    );
  }

  time(): string {
    return new Date(this.at).toISOString();
  }

  wait(ms: number): this {
    this.at += ms;
    return this;
  }

  start(
    number: number,
    { title = `Goal ${String(number)}`, feature = null, parts = 0, asked = true }: GoalOpts = {},
  ): void {
    this.open.set(number, {
      id: `issue-${String(number)}`,
      number,
      title,
      body: '',
      labels: [],
      state: 'open',
      issueType: 'User Story',
      linkedPrNumber: null,
      parent: feature === null ? null : featureOf(feature),
    });
    this.publish();
    if (asked) this.store.features.setFeatureOf(number, feature);
    this.store.runs.recordIssueRun({
      originRef: `issue:${String(number)}`,
      issueNumber: number,
      title,
      body: '',
      labels: [],
      linkedPrNumber: null,
      workItemState: null,
      complete: false,
    });
    if (parts === 0) return;
    const plan = this.store.plans.upsertPlan({ originRef: `issue:${String(number)}`, title, status: 'active' });
    this.store.plans.upsertPlanParts(
      plan.id,
      Array.from({ length: parts }, (_, i) => ({
        slug: `part-${String(i)}`,
        seq: i,
        title: `Part ${String(i)}`,
        scope: '',
        touches: [],
        dependsOn: [],
        rationale: null,
        acceptance: null,
        size: null,
        expectedKind: null,
        profile: null,
      })),
    );
  }

  /** An agent at work on `originRef`; the id is its task's. */
  work(originRef: string): string {
    const task = this.store.tasks.createTask({ kind: 'code', title: originRef, prompt: '', branch: null, originRef });
    const agent = this.store.agents.createAgent({ taskId: task.id, cwd: '/tmp/none', pid: null });
    this.store.tasks.updateTask(task.id, { status: 'running', agentId: agent.id });
    return task.id;
  }

  done(taskId: string): void {
    this.store.tasks.updateTask(taskId, { status: 'done' });
  }

  close(number: number, verdict: 'done' | 'more_work' | null = 'done'): void {
    const issue = this.open.get(number);
    this.sweep([number], 'closed');
    this.open.delete(number);
    this.publish();
    if (verdict !== null && issue !== undefined)
      this.store.verdicts.recordIssueConclusion({
        originRef: `issue:${String(number)}`,
        verdict,
        note: '',
        by: 'operator',
      });
  }

  reopen(number: number): void {
    this.open.set(number, { ...this.issue(number), state: 'open' });
    this.sweep([number], 'open');
    this.publish();
  }

  /** Starts, works and finishes a goal, an hour apart; a full day has one builder on it. */
  finish(number: number, opts: GoalOpts = {}): void {
    this.start(number, opts);
    this.done(this.work(`issue:${String(number)}`));
    this.wait(HOUR);
    this.close(number);
  }

  view() {
    const answer = this.town.view();
    if (!answer.ok) throw new Error(answer.error);
    return answer.view;
  }

  private issue(number: number): Issue {
    return {
      id: `issue-${String(number)}`,
      number,
      title: `Goal ${String(number)}`,
      body: '',
      labels: [],
      state: 'open',
      linkedPrNumber: null,
    };
  }

  private publish(): void {
    this.store.world.setWorldBaseline({ takenAt: this.time(), pullRequests: [], issues: [...this.open.values()] });
  }

  private sweep(numbers: readonly number[], state: 'open' | 'closed'): void {
    const items = numbers.map((number) => ({
      number,
      title: this.open.get(number)?.title ?? `Goal ${String(number)}`,
      labels: [],
      state,
      workItemState: null,
      url: null,
      createdAt: this.time(),
      changedAt: this.time(),
    }));
    const facts = items.map(({ number, labels }) => {
      const issue = this.open.get(number);
      return { number, labels, workItemState: null, issueType: 'User Story', parent: issue?.parent ?? null };
    });
    this.store.tickets.recordSweep('2026-01-01T00:00:00.000Z', items, facts);
  }
}
