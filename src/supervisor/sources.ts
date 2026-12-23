import type { ErrorRecorder } from '../errorLog.js';
import { prGoalIndex } from '../graph/prGoals.js';
import { issueSubtreeNumber } from '../issueOrigins.js';
import { prNumberOf, prOriginNumber } from '../primitives.js';
import type { Config } from '../config/config.js';
import type { Store } from '../store/store.js';
import type { WorldEvent, WorldSnapshot } from '../types.js';
import type { SupervisorEvents } from './events.js';
import { tellFeatureChanged } from './bossNotes.js';
import { featureLive } from './feature/features.js';
import { tellModuleOfGoal } from './module/modules.js';

// → docs/spec/supervisor.md#events

interface WorldSource {
  on(event: 'world:events', listener: (payload: { events: WorldEvent[] }) => void): unknown;
  on(event: 'cycle:end', listener: () => void): unknown;
}

interface AgentSource {
  on(
    event: 'done',
    listener: (payload: { agentId: string; taskId: string; status: string; by?: string }) => void,
  ): unknown;
}

interface SourceDeps {
  store: Store;
  config: Config;
  events: SupervisorEvents;
  errors: ErrorRecorder;
}

/** The goal each pull request delivers: its work-graph root, else the issue that links it. */
export function prGoals(store: Store, world: Pick<WorldSnapshot, 'issues'>): (pr: number) => number | null {
  const index = prGoalIndex(store.graph.listWorkNodes());
  return (pr) =>
    issueSubtreeNumber(index.get(pr) ?? null) ?? world.issues.find((i) => i.linkedPrNumber === pr)?.number ?? null;
}

function goalOfWorldEvent(goalOf: (pr: number) => number | null, event: WorldEvent): number | null {
  const pr = event.ref === null ? null : prNumberOf(event.ref);
  return pr === null ? issueSubtreeNumber(event.ref) : goalOf(pr);
}

function enqueueWorld(deps: SourceDeps, pending: WorldEvent[]): void {
  const goalOf = prGoals(deps.store, deps.store.world.getWorldBaseline() ?? { issues: [] });
  for (const event of pending) {
    const goal = goalOfWorldEvent(goalOf, event);
    if (goal === null) continue;
    if (deps.store.supervisor.get(goal) === null) continue;
    deps.events.enqueue({
      goal,
      kind: 'world',
      summary: event.summary,
      payload: { kind: event.kind, ref: event.ref },
      dedupeKey: `world:${event.id}`,
    });
    if (event.kind === 'issue_edited' && featureLive(deps, goal))
      tellFeatureChanged(
        deps,
        goal,
        `feature #${goal}'s ticket changed: ${event.summary}`,
        { feature: goal, ticket: true },
        `world:${event.id}`,
      );
    if (event.kind === 'pr_merged')
      tellModuleOfGoal(deps, goal, {
        kind: 'pr_merged',
        summary: event.summary,
        payload: { ref: event.ref },
        dedupeKey: `world:${event.id}`,
      });
  }
}

function enqueueFinished(deps: SourceDeps, agentId: string, taskId: string, status: string, by?: string): void {
  const task = deps.store.tasks.getTask(taskId);
  const goal = task === null ? null : storedGoalOfOrigin(deps.store, task.originRef);
  if (!task || goal === null || deps.store.supervisor.get(goal) === null) return;
  const said = task.originRef === null ? null : deps.store.verdicts.getIssueConclusion(task.originRef);
  const conclusion = said?.agentId === agentId ? { verdict: said.verdict, note: said.note } : null;
  const title = task.title.split('\n')[0]?.trim() ?? task.title;
  deps.events.enqueue({
    goal,
    kind: 'agent_finished',
    summary: `${title} ${status === 'failed' ? 'failed' : 'finished'}${conclusion ? `, concluding ${conclusion.verdict}` : ''}`,
    payload: { agentId, taskId, title, rule: task.rule ?? null, status, by: by ?? 'agent', conclusion },
    dedupeKey: `agent:${agentId}`,
  });
}

/** The goal an origin belongs to: its own `issue:` subtree, or the one its pull request delivers. */
export function goalOfOrigin(originRef: string | null, goalOf: (pr: number) => number | null): number | null {
  const pr = prOriginNumber(originRef);
  return pr === null ? issueSubtreeNumber(originRef) : goalOf(pr);
}

/** `goalOfOrigin` for one origin, read off the store. */
export function storedGoalOfOrigin(store: Store, originRef: string | null): number | null {
  return goalOfOrigin(originRef, (pr) => prGoals(store, store.world.getWorldBaseline() ?? { issues: [] })(pr));
}

const LEFT_WORK_WINDOW_MS = 6 * 60 * 60 * 1000;

/** A code worker on a pull request that ended done, pushed nothing, and left the threads it was sent for open. */
function enqueueLeftWork(deps: SourceDeps): void {
  const world = deps.store.world.getWorldBaseline();
  if (world === null) return;
  const after = new Date(Date.parse(world.takenAt) - LEFT_WORK_WINDOW_MS).toISOString();
  for (const task of deps.store.tasks.listEndedWithStartHead(after, world.takenAt)) {
    const number = prOriginNumber(task.originRef);
    const pr = world.pullRequests.find((p) => p.number === number);
    if (pr === undefined || pr.headSha !== task.startHead) continue;
    const open = pr.unresolvedComments.filter((c) => !c.handled).length;
    if (open === 0) continue;
    const goal = storedGoalOfOrigin(deps.store, task.originRef);
    if (goal === null || deps.store.supervisor.get(goal) === null) continue;
    const title = task.title.split('\n')[0]?.trim() ?? task.title;
    deps.events.enqueue({
      goal,
      kind: 'agent_finished',
      summary:
        `${title} ended without pushing anything to #${pr.number}, and ${open} review thread(s) there are still ` +
        'unhandled: the move is not done, and picking it again dispatches it again',
      payload: { taskId: task.id, title, status: 'left_work', pr: pr.number, unhandled: open },
      dedupeKey: `left_work:${task.id}`,
    });
  }
}

export function wireSupervisorSources(deps: SourceDeps, harness: WorldSource, agents: AgentSource): void {
  let pending: WorldEvent[] = [];
  harness.on('world:events', ({ events }) => {
    pending.push(...events);
  });
  harness.on('cycle:end', () => {
    try {
      enqueueLeftWork(deps);
    } catch (err) {
      deps.errors.record({
        source: 'runtime',
        message: 'Workers that left their pull request untouched could not be told to their supervisors.',
        detail: String(err),
      });
    }
    const batch = pending;
    pending = [];
    if (batch.length === 0) return;
    try {
      enqueueWorld(deps, batch);
    } catch (err) {
      deps.errors.record({
        source: 'runtime',
        message: 'World events could not be sorted to their supervisors.',
        detail: String(err),
      });
    }
  });
  agents.on('done', ({ agentId, taskId, status, by }) => {
    try {
      enqueueFinished(deps, agentId, taskId, status, by);
    } catch (err) {
      deps.errors.record({
        source: 'runtime',
        message: `Agent ${agentId}'s end could not reach its supervisor.`,
        detail: String(err),
      });
    }
  });
}
