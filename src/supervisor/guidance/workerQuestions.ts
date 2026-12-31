import { oneLine } from '../../asks/lines.js';
import { agentCard } from '../../escalation/context.js';
import { blockOf, joinBlocks } from '../../escalation/blocked.js';
import { issueSubtreeNumber } from '../../issueOrigins.js';
import type { AgentAsk, GoalBlock, WorkerAsk } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';
import { liveFeatureOf } from '../feature/features.js';
import { storedGoalOfOrigin } from '../sources.js';

// → docs/spec/guidance.md#an-agents-question, docs/spec/guidance.md#a-block

/** After this many releases by a supervisor, a goal's next block goes straight to the operator. */
const RELEASES_MAX = 2;

/** What only the operator may give, or has always been theirs to send. */
const OPERATORS_KINDS: ReadonlySet<string> = new Set(['approve', 'review']);

type AskDeps = Pick<SupervisorDeps, 'store' | 'config' | 'events' | 'feed'>;

/** The supervisor an agent's question goes to: its feature's, else the goal's own; null where neither is live. */
function supervisorOver(deps: AskDeps, goal: number): number | null {
  const feature = liveFeatureOf(deps, goal);
  if (feature !== null) return feature;
  const own = deps.store.supervisor.get(goal);
  return own === null || own.status === 'retired' ? null : goal;
}

function situationOf(ask: AgentAsk): string {
  const questions = (ask.questions ?? []).map(
    (q, i) =>
      `${i + 1}. ${q.question}${q.detail ? ` ${q.detail}` : ''}${q.options ? ` (${q.options.join(' | ')})` : ''}`,
  );
  return [ask.situation, ask.detail, ...questions].filter((s) => s !== undefined && s !== '').join('\n');
}

function put(
  deps: AskDeps,
  to: number,
  goal: number,
  title: string,
  ask: { prompt: string; situation: string; reason: string; options?: string[]; expected?: string; worker: WorkerAsk },
): void {
  const question = deps.store.features.ask({
    feature: to,
    goal,
    prompt: ask.prompt,
    options: ask.options ?? null,
    recommend: null,
    reason: ask.reason,
    situation: ask.situation,
    expected: ask.expected ?? null,
    worker: ask.worker,
  });
  const who = ask.worker.kind === 'block' ? 'an agent concluded the goal blocked' : `an agent on "${title}" asks`;
  deps.events.enqueue({
    goal: to,
    kind: 'goal_question',
    summary: `#${goal}: ${who}: ${oneLine(ask.prompt)}`,
    payload: {
      question: question.id,
      goal,
      situation: ask.situation,
      ...(ask.options === undefined ? {} : { options: ask.options }),
      why: ask.reason,
      waits: ask.worker.kind === 'block' ? 'nothing more is started on the goal' : 'the agent is stopped',
    },
    dedupeKey: `feature_question:${question.id}`,
  });
  deps.feed.append({ goal, wakeId: null, kind: 'asked', text: `${who}: ${oneLine(ask.prompt)}` });
}

/** Puts an agent's question to the supervisor above it; false where it is the operator's from the start. */
export function takeAsk(deps: AskDeps, from: { agentId: string; taskId: string; ask: AgentAsk | undefined }): boolean {
  const { agentId, taskId, ask } = from;
  if (ask === undefined || OPERATORS_KINDS.has(ask.kind ?? '')) return false;
  const task = deps.store.tasks.getTask(taskId);
  const goal = storedGoalOfOrigin(deps.store, task?.originRef ?? null);
  const to = goal === null ? null : supervisorOver(deps, goal);
  if (goal === null || to === null) return false;
  put(deps, to, goal, oneLine(task?.title ?? 'its work'), {
    prompt: ask.question,
    situation: situationOf(ask),
    reason: ask.whyYou ?? 'it could not settle this itself',
    options: ask.options,
    expected: ask.expected,
    worker: { kind: 'ask', ...agentCard(deps.store, { agentId, taskId, ask }) },
  });
  return true;
}

/** Puts a block to the supervisor above the goal; false where the operator should have it. */
export function takeBlock(deps: AskDeps, block: GoalBlock, taskId: string): boolean {
  const { store } = deps;
  for (const q of store.features.openWorkerQuestions()) {
    if (q.worker?.kind !== 'block' || q.worker.block.originRef !== block.originRef) continue;
    const joined = joinBlocks(q.worker.block, block);
    store.features.restateWorker(q.id, joined.note, { ...q.worker, block: joined });
    return true;
  }
  const goal = issueSubtreeNumber(block.originRef);
  const to = goal === null ? null : supervisorOver(deps, goal);
  if (goal === null || to === null || store.guidance.releasesOf(goal) >= RELEASES_MAX) return false;
  const standing = store.escalations.listOpenEscalations();
  if (standing.some((e) => blockOf(e)?.originRef === block.originRef)) return false;
  put(deps, to, goal, '', {
    prompt: block.reason,
    situation: `What it got as far as: ${block.note}`,
    reason: 'something that is not this goal kept it from finishing',
    worker: { kind: 'block', taskId, block },
  });
  return true;
}

/** An agent parked on its question, or cut off by a restart it has yet to resume from. */
const WAITS: ReadonlySet<string> = new Set(['waiting', 'interrupted', 'starting']);

/** Takes down each question whose agent has ended or gone on, and each block whose goal has closed. */
export function withdrawSettled(deps: Pick<SupervisorDeps, 'store' | 'agents'>): void {
  const { store } = deps;
  const issues = store.world.getWorldBaseline()?.issues ?? [];
  for (const q of store.features.openWorkerQuestions()) {
    const waits =
      q.worker?.kind === 'ask'
        ? WAITS.has(store.agents.getAgent(q.worker.agentId)?.status ?? '')
        : issues.find((i) => i.number === q.goal)?.state !== 'closed';
    if (waits) continue;
    store.features.closeWorker(q.id, null);
    store.features.settle(q.id, 'withdrawn', null, null);
    const up = store.modules.openFrom(q.id);
    if (up !== null) store.modules.settle(up.id, 'withdrawn', null, null);
  }
}
