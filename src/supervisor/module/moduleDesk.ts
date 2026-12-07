import type { ErrorRecorder } from '../../errorLog.js';
import type { Issue } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';
import { featureLive, QUESTION_WAIT_MS } from '../feature/features.js';
import { isIssueKey } from '../fleet.js';
import { moduleKey } from './moduleKey.js';
import type { ModuleOf } from './moduleOf.js';
import { liveFeaturesOf, moduleLive } from './modules.js';
import { forwardModuleQuestion } from './questions.js';

// → docs/spec/24-module-supervisor.md#which-module

/** How long an answer to "which module" stands before a feature is asked about again. */
const REASK_MS = 60 * 60_000;

/** A module supervisor not woken for this long is woken to look across its features. */
const WEEK_MS = 7 * 24 * 60 * 60_000;

interface ModuleDeskDeps {
  deps: Pick<SupervisorDeps, 'store' | 'config' | 'events' | 'feed' | 'escalations' | 'now'>;
  /** Null where no extension is asked: there are no modules. */
  moduleOf: ModuleOf | null;
  errors: ErrorRecorder;
}

/** At the end of each cycle: places each feature supervisor's feature, and each goal with no Feature, in its module, keeps the weekly look, and passes on questions left too long. */
export class ModuleDesk {
  private readonly asking = new Set<number>();
  private readonly askingGoals = new Set<number>();
  private readonly inflight = new Set<Promise<void>>();

  constructor(private readonly d: ModuleDeskDeps) {}

  run(): void {
    try {
      if (!this.d.deps.config.supervisor.module) {
        this.passOnAll('module supervisors are off');
        return;
      }
      this.place();
      this.passOnStale();
      this.weekly();
    } catch (err) {
      this.record('The module desk could not run.', err);
    }
  }

  async settled(): Promise<void> {
    while (this.inflight.size > 0) await Promise.all([...this.inflight]);
  }

  private place(): void {
    const { store, now } = this.d.deps;
    const moduleOf = this.d.moduleOf;
    if (moduleOf === null) return;
    const issues = new Map((store.world.getWorldBaseline()?.issues ?? []).map((i) => [i.number, i]));
    const due = now().getTime() - REASK_MS;
    for (const feature of store.features.features()) {
      if (this.asking.has(feature) || !featureLive(this.d.deps, feature)) continue;
      const issue = issues.get(feature);
      if (issue === undefined) continue;
      const held = store.modules.moduleOf(feature);
      if (held !== undefined && Date.parse(held.askedAt) > due) continue;
      this.ask(moduleOf, issue);
    }
    this.placeGoals(moduleOf, issues, due);
  }

  private placeGoals(moduleOf: ModuleOf, issues: ReadonlyMap<number, Issue>, due: number): void {
    const { store, config } = this.d.deps;
    const containers = new Set(config.issueContainerTypes);
    for (const issue of issues.values()) {
      if (issue.state !== 'open' || (issue.parent ?? null) !== null || !isIssueKey(issue.number)) continue;
      if (issue.issueType != null && containers.has(issue.issueType)) continue;
      if (store.features.isFeature(issue.number) || this.askingGoals.has(issue.number)) continue;
      if (store.supervisor.get(issue.number)?.status === 'retired') continue;
      const held = store.modules.goalModuleOf(issue.number);
      if (held !== undefined && Date.parse(held.askedAt) > due) continue;
      this.askGoal(moduleOf, issue);
    }
  }

  /** A goal with no Feature is placed for the line alone: no module supervisor is born, told or given it. */
  private askGoal(moduleOf: ModuleOf, issue: Issue): void {
    this.askingGoals.add(issue.number);
    const running = moduleOf
      .moduleOf(issue)
      .then((answer) => {
        if (answer === 'unknown' || !this.d.deps.store.open) return;
        this.d.deps.store.modules.setGoalModuleOf(issue.number, answer.module);
      })
      .catch((err: unknown) => this.record(`Placing goal #${issue.number} in its module failed.`, err))
      .finally(() => {
        this.askingGoals.delete(issue.number);
        this.inflight.delete(running);
      });
    this.inflight.add(running);
  }

  private ask(moduleOf: ModuleOf, issue: Issue): void {
    this.asking.add(issue.number);
    const running = moduleOf
      .moduleOf(issue)
      .then((answer) => {
        if (answer === 'unknown' || !this.d.deps.store.open) return;
        if (answer.module === null) this.d.deps.store.modules.setModuleOf(issue.number, null);
        else this.placed(issue, answer.module, answer.doc);
      })
      .catch((err: unknown) => this.record(`Placing feature #${issue.number} in its module failed.`, err))
      .finally(() => {
        this.asking.delete(issue.number);
        this.inflight.delete(running);
      });
    this.inflight.add(running);
  }

  private placed(issue: Issue, name: string, doc: string): void {
    const { store, events, now } = this.d.deps;
    const { module } = store.modules.upsert(name, doc);
    const changed = store.modules.setModuleOf(issue.number, module.id);
    const key = moduleKey(module.id);
    const row = store.supervisor.get(key);
    const retired = row?.status === 'retired';
    if (!changed && row !== null && !retired) return;
    if (retired) {
      store.supervisor.setStatus(key, 'idle');
      this.d.deps.feed.append({
        goal: key,
        wakeId: null,
        kind: 'decided',
        text: `reborn: feature #${issue.number} ${issue.title} is in module ${name}`,
      });
    }
    events.enqueue({
      goal: key,
      kind: 'feature_joined',
      summary: `feature #${issue.number} ${issue.title} is in this module`,
      payload: { feature: issue.number },
      dedupeKey: `feature_joined:${module.id}:${issue.number}${retired ? `:${now().toISOString()}` : ''}`,
    });
  }

  private passOnStale(): void {
    const { store, now } = this.d.deps;
    const due = now().getTime() - QUESTION_WAIT_MS;
    for (const q of store.modules.allOpenQuestions()) {
      if (!moduleLive(this.d.deps, moduleKey(q.module)))
        forwardModuleQuestion(this.d.deps, q, 'the module has no live supervisor');
      else if (Date.parse(q.createdAt) <= due)
        forwardModuleQuestion(
          this.d.deps,
          q,
          `its module supervisor did not answer within ${QUESTION_WAIT_MS / 60_000} minutes`,
        );
    }
  }

  /** The look across a module's features that nobody's news asked for, at least once a week. */
  private weekly(): void {
    const { store, events, now } = this.d.deps;
    const at = now().getTime();
    for (const module of store.modules.list()) {
      const key = moduleKey(module.id);
      if (!moduleLive(this.d.deps, key) || liveFeaturesOf(this.d.deps, key).length === 0) continue;
      const row = store.supervisor.get(key);
      const last = Date.parse(row?.lastWakeAt ?? row?.createdAt ?? '');
      if (!Number.isFinite(last) || at - last < WEEK_MS) continue;
      events.enqueue({
        goal: key,
        kind: 'timer',
        summary: 'the weekly look: read across your features for conflicts nobody’s news raised',
        payload: { weekly: true },
        dedupeKey: `module_weekly:${module.id}:${Math.floor(at / WEEK_MS)}`,
      });
    }
  }

  private passOnAll(why: string): void {
    for (const q of this.d.deps.store.modules.allOpenQuestions()) forwardModuleQuestion(this.d.deps, q, why);
  }

  private record(message: string, err: unknown): void {
    this.d.errors.record({
      source: 'runtime',
      message,
      detail: err instanceof Error ? (err.stack ?? err.message) : String(err),
    });
  }
}
