import { prGoalsFromAll } from '../graph/prGoals.js';
import { issueOriginRef, issueSubtreeNumber } from '../issueOrigins.js';
import { liveParts, PART_GROUP } from '../plans/partGroup.js';
import { prOriginNumber } from '../primitives.js';
import type { Store } from '../store/store.js';
import type { Agent, Escalation, SendBackKind, TaskSummary, TownFacts } from '../types.js';

// → docs/spec/robot-town.md#the-facts

const JOB_DEPTH = 8;

/** The send-backs only a person makes: the others may be a run's. */
const BY_A_PERSON: ReadonlySet<SendBackKind> = new Set(['review_changes', 'verdict', 'spot_check']);

/** One scan's look at the store: which goal each piece of work was for, and what was true of a goal. Each part is read on first use. */
export class TownRecords {
  private prs: ReadonlyMap<number, string> | null = null;
  private asked: ReadonlyMap<number, number> | null = null;
  private red: ReadonlyMap<number, number> | null = null;
  private died: ReadonlySet<number> | null = null;
  private first: ReadonlySet<string> | null = null;

  constructor(private readonly store: Store) {}

  /** What an origin stands in for: a requeued job's own origin is the work it redoes. */
  standsFor(originRef: string | null): string | null {
    let ref = originRef;
    for (let hop = 0; ref !== null && hop < JOB_DEPTH; hop++) {
      const id = /^job:(.+)$/.exec(ref)?.[1];
      if (id === undefined) return ref;
      const behind = this.store.jobs.getJob(id)?.originRef ?? null;
      if (behind === null) return ref;
      ref = behind;
    }
    return ref;
  }

  /** The goal an origin, already read through `standsFor`, was for; null where it was for none, or for a whole feature. */
  goalOf(origin: string | null): number | null {
    const pr = prOriginNumber(origin);
    const goal = issueSubtreeNumber(pr === null ? origin : (this.goalOfPr().get(pr) ?? null));
    return goal === null || this.store.features.isFeature(goal) ? null : goal;
  }

  factsOf(goal: { ref: string; number: number; startedAt: string }): { facts: TownFacts; allMerged: boolean } {
    const plan = this.store.plans.getPlanByOrigin(goal.ref);
    const parts = plan === null ? [] : liveParts(this.store.plans.listPlanParts(plan.id));
    const investigation = this.store.investigations.get(goal.ref);
    return {
      facts: {
        parts: Math.max(1, parts.length),
        priority: this.priorities().has(goal.ref),
        ciFailures: this.redCommits().get(goal.number) ?? 0,
        sentBack: this.store.sendBacks.listForGoal(goal.number).filter((s) => BY_A_PERSON.has(s.kind)).length,
        questions: this.questions().get(goal.number) ?? 0,
        foundCause:
          investigation !== null &&
          investigation.rootCause.trim() !== '' &&
          investigation.confidence !== 'low' &&
          investigation.recommendation === 'plan',
        agentDied: this.deaths().has(goal.number),
        startedAt: goal.startedAt,
      },
      allMerged: parts.length > 0 && parts.every((part) => PART_GROUP[part.status] === 'merged'),
    };
  }

  private goalOfPr(): ReadonlyMap<number, string> {
    if (this.prs !== null) return this.prs;
    const { store } = this;
    const world = store.world.getWorldBaseline();
    return (this.prs = prGoalsFromAll({
      pullRequests: world?.pullRequests ?? [],
      issues: world?.issues ?? [],
      issueRuns: store.runs.listIssueRuns(),
      nodes: store.graph.listWorkNodes(),
      plans: store.plans.listPlans(),
      planParts: store.plans.listAllPlanParts(),
    }));
  }

  private priorities(): ReadonlySet<string> {
    return (this.first ??= new Set(this.store.priority.listGoalPriorities().map((p) => p.originRef)));
  }

  /** How many of a goal's commits had a check go red. */
  private redCommits(): ReadonlyMap<number, number> {
    if (this.red !== null) return this.red;
    const heads = new Set(
      this.store.world
        .checkVerdictsSince('')
        .filter((v) => v.status === 'failing')
        .map((v) => `${String(v.pr)} ${v.headSha}`),
    );
    return (this.red = tally([...heads].map((head) => this.goalOf(`pr:${head.split(' ')[0]!}`))));
  }

  private questions(): ReadonlyMap<number, number> {
    return (this.asked ??= tally(
      this.store.escalations
        .listEscalations()
        .filter((e) => e.type === 'answer_question' || e.type === 'resolve_ambiguity')
        .map((e) => this.goalOf(this.standsFor(this.askedOn(e)))),
    ));
  }

  private askedOn(escalation: Escalation): string | null {
    const { originRef, prNumber, issueNumber } = escalation.context;
    const task = escalation.taskId === null ? null : this.store.tasks.getTask(escalation.taskId);
    if (task?.originRef != null) return task.originRef;
    if (typeof originRef === 'string') return originRef;
    if (typeof prNumber === 'number') return `pr:${String(prNumber)}`;
    return typeof issueNumber === 'number' ? issueOriginRef('root', issueNumber) : null;
  }

  private deaths(): ReadonlySet<number> {
    if (this.died !== null) return this.died;
    const lost = (agent: Agent): boolean => agent.status === 'crashed' || agent.status === 'failed';
    const tasks = new Map<string, TaskSummary>(this.store.tasks.listTasks().map((task) => [task.id, task]));
    const goals = this.store.agents
      .listAgents()
      .filter(lost)
      .map((agent) => this.goalOf(this.standsFor(tasks.get(agent.taskId)?.originRef ?? null)));
    return (this.died = new Set(goals.filter((goal) => goal !== null)));
  }
}

function tally(goals: readonly (number | null)[]): Map<number, number> {
  const count = new Map<number, number>();
  for (const goal of goals) if (goal !== null) count.set(goal, (count.get(goal) ?? 0) + 1);
  return count;
}
