import { standingReviewDecision } from './reviewRounds.js';
import type { Config } from '../config/config.js';
import type { ErrorRecorder } from '../errorLog.js';
import type { Store } from '../store/store.js';
import type { SupervisorEvents } from '../supervisor/events.js';
import type { SupervisorMenus } from '../supervisor/menus.js';
import type { MenuItem, SupervisorPick } from '../types.js';
import type { Dispatcher, DispatchContext, DispatchResult } from './dispatcher.js';
import { moveKey } from './moves.js';
import { planIssueNumber } from '../plans/parts.js';
import { MoveSort, type AdmittedPick } from './moveSort.js';
import type { RuleDispatcher } from './ruleDispatcher.js';

// → docs/spec/moves.md

interface SupervisedDispatcherDeps {
  rules: RuleDispatcher;
  store: Store;
  config: Pick<Config, 'supervisor' | 'issueContainerTypes' | 'priorities'>;
  menus: SupervisorMenus;
  errors: ErrorRecorder;
}

interface CycleEnds {
  on(event: 'cycle:end', listener: (report: { cycleId: string }) => void): unknown;
}

type Closing = 'executed' | 'dropped';

export class SupervisedDispatcher implements Dispatcher {
  private events: SupervisorEvents | null = null;
  private readonly lastOffered = new Map<number, string>();
  private admitted: AdmittedPick[] = [];

  constructor(private readonly deps: SupervisedDispatcherDeps) {}

  /** Wires the two things built after the fleet: the event queue, and the cycle whose decisions settle picks. */
  connect(cycles: CycleEnds, events: SupervisorEvents): void {
    this.events = events;
    cycles.on('cycle:end', (report) => this.settle(report.cycleId));
  }

  async decide(ctx: DispatchContext): Promise<DispatchResult> {
    const { store, config } = this.deps;
    const picks = store.supervisor.pendingPicks();
    const sort = new MoveSort(
      ctx,
      picks,
      new Set(config.supervisor.passThrough),
      config.issueContainerTypes,
      (goal) => (store.supervisor.get(goal)?.status ?? 'retired') !== 'retired',
      (goal) => standingReviewDecision(store, goal),
    );
    const ranked = config.priorities.enabled ? ctx : { ...ctx, priorityRanking: [] };
    const result = await this.deps.rules.decide(ranked, sort);
    this.admitted = sort.admitted;
    this.deps.menus.replace(sort.menus, ctx.world.takenAt);
    this.deps.menus.replaceRounds(sort.rounds);
    this.announce(sort.menus, ctx.world.takenAt);
    for (const pick of sort.broken) this.close(pick, 'dropped', 'Its action is not a valid supervisor-run dispatch.');
    this.dropUnoffered(picks, sort);
    return result;
  }

  private announce(menus: ReadonlyMap<number, MenuItem[]>, at: string): void {
    const goals = new Set([...menus.keys(), ...this.lastOffered.keys()]);
    for (const goal of goals) {
      const menu = menus.get(goal) ?? [];
      const keys = menu
        .map((item) => `${item.key}\t${item.held ?? ''}`)
        .sort()
        .join('\n');
      if ((this.lastOffered.get(goal) ?? '') === keys) continue;
      if (menu.length === 0) this.lastOffered.delete(goal);
      else this.lastOffered.set(goal, keys);
      this.events?.enqueue({
        goal,
        kind: 'menu_changed',
        summary:
          menu.length === 0 ? `Nothing is offered for #${goal} now` : `${menu.length} move(s) offered for #${goal}`,
        payload: { menu },
        dedupeKey: `menu:${goal}:${at}:${keys}`,
      });
    }
  }

  private dropUnoffered(picks: readonly SupervisorPick[], sort: MoveSort): void {
    for (const pick of picks) {
      if (pick.key === null) continue;
      if ((sort.menus.get(pick.goal) ?? []).some((item) => item.key === pick.key)) continue;
      this.close(pick, 'dropped', `The move ${pick.key} is no longer offered.`);
    }
  }

  private settle(cycleId: string): void {
    const admitted = this.admitted;
    this.admitted = [];
    try {
      const outcomes = new Map(
        this.deps.store.decisions
          .listCycleDecisions(cycleId)
          .map((d) => [moveKey(d.action as unknown as Record<string, unknown>), d]),
      );
      this.askSignoff(cycleId);
      for (const { pick, key } of admitted) {
        const decision = outcomes.get(key);
        if (decision === undefined) continue;
        this.deps.store.decisions.linkPick(decision.id, pick.id);
        if (decision.outcome === 'deferred') continue;
        const closing: Closing = decision.outcome === 'executed' ? 'executed' : 'dropped';
        this.close(pick, closing, `${decision.outcome}: ${decision.detail}`);
      }
    } catch (err) {
      this.deps.errors.record({
        source: 'cycle',
        message: `Settling the supervisors' picks after cycle ${cycleId} failed: ${(err as Error).message}`,
        detail: (err as Error).stack ?? null,
      });
    }
  }

  private askSignoff(cycleId: string): void {
    for (const d of this.deps.store.decisions.listCycleDecisions(cycleId)) {
      const action = d.action as unknown as Record<string, unknown>;
      if (action.type !== 'propose_plan' || d.outcome !== 'executed') continue;
      const goal = planIssueNumber(String(action.originRef ?? ''));
      if (goal === null) continue;
      this.events?.enqueue({
        goal,
        kind: 'plan_proposed',
        summary: `#${goal}’s plan is on the operator’s card; give your view with plan_signoff`,
        payload: { planId: action.planId },
        dedupeKey: `plan_signoff:${d.id}`,
      });
    }
  }

  private close(pick: SupervisorPick, status: Closing, detail: string): void {
    this.deps.store.supervisor.closePick(pick.id, status, detail);
    this.events?.enqueue({
      goal: pick.goal,
      kind: 'move_outcome',
      summary: `${this.label(pick)}: ${outcomeWord(pick, status)}`,
      payload: { pick: pick.id, key: pick.key, status, detail },
      dedupeKey: `outcome:${pick.id}`,
    });
  }

  private label(pick: SupervisorPick): string {
    if (pick.key === null) {
      const title = (pick.action as { title?: unknown } | null)?.title;
      return `your worker "${typeof title === 'string' ? title : 'run_agent'}"`;
    }
    const item = this.deps.menus.menuFor(pick.goal).find((m) => m.key === pick.key);
    return item === undefined ? pick.key : item.summary.replace(/ \(held: [^)]*\)$/, '');
  }
}

function outcomeWord(pick: SupervisorPick, status: Closing): string {
  if (status === 'dropped') return 'dropped';
  return pick.key === null || pick.key.startsWith('dispatch_') ? 'started' : 'done';
}
