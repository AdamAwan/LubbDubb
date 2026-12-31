import { oneLine } from '../../asks/lines.js';
import { issueOriginRef } from '../../issueOrigins.js';
import { recordGap, type GapLabel } from '../../insights/labels.js';
import type { Escalation, FeatureQuestion, SupervisorEventKind } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';
import { raiseWorkerCard } from '../guidance/workerCards.js';

// → docs/spec/feature-supervisor.md

/** The only events a feature supervisor hears; any other source's news for its number is dropped. */
export const FEATURE_EVENT_KINDS: ReadonlySet<SupervisorEventKind> = new Set([
  'goal_opened',
  'goal_joined',
  'goal_question',
  'inbox_shared',
  'operator_answered',
  'timer',
  'world',
  'module_note',
  'module_answered',
  'source_changed',
  'read_matched',
  'read_failing',
  'read_ended',
  'question_answered',
  'count_tripped',
  'check_ended',
  'notes_corrected',
  'plan_proposed',
  'plan_stale',
  'goal_built',
  'review_departure',
  'goal_decision',
]);

/** A question left this long without its feature supervisor answering or forwarding it reaches the operator. */
export const QUESTION_WAIT_MS = 30 * 60_000;

type Deps = Pick<SupervisorDeps, 'store' | 'config'>;

export function isFeature(deps: Pick<SupervisorDeps, 'store'>, goal: number): boolean {
  return deps.store.features.isFeature(goal);
}

/** Whether a feature supervisor is on and may still be woken. */
export function featureLive(deps: Deps, feature: number): boolean {
  if (!deps.config.supervisor.feature || !deps.store.features.isFeature(feature)) return false;
  const row = deps.store.supervisor.get(feature);
  return row !== null && row.status !== 'retired';
}

/** The live feature supervisor a goal answers to, or null. */
export function liveFeatureOf(deps: Deps, goal: number): number | null {
  const feature = deps.store.features.featureOf(goal)?.feature ?? null;
  return feature !== null && featureLive(deps, feature) ? feature : null;
}

/** The goals a feature supervisor speaks for: placed under it, with a live supervisor of their own. */
export function liveGoalsOf(deps: Pick<SupervisorDeps, 'store'>, feature: number): number[] {
  return deps.store.features.goalsOf(feature).filter((goal) => {
    const row = deps.store.supervisor.get(goal);
    return row !== null && row.status !== 'retired';
  });
}

/** What a goal is told of its feature: its ticket as the world reads it, its supervisor's notes and its brief for the goal. */
export function featureContextFor(
  deps: Deps,
  goal: number,
): { feature: number; ticket: { title: string; body: string } | null; notes: string; brief: string | null } | null {
  const feature = liveFeatureOf(deps, goal);
  if (feature === null) return null;
  const issue = deps.store.world.getWorldBaseline()?.issues.find((i) => i.number === feature);
  const brief = deps.store.features.briefOf(goal);
  return {
    feature,
    ticket: issue === undefined ? null : { title: issue.title, body: issue.body },
    notes: deps.store.supervisor.get(feature)?.notes ?? '',
    brief: brief?.feature === feature ? brief.brief : null,
  };
}

/** The asker's brief, for the card a passed-on question becomes. → docs/spec/needs-you.md#what-an-author-must-say */
export function briefOf(question: { situation: string | null; expected: string | null }): {
  situation?: string;
  expected?: string;
} {
  return {
    ...(question.situation === null ? {} : { situation: question.situation }),
    ...(question.expected === null ? {} : { expected: question.expected }),
  };
}

/** Whether the supervisor a question was put to can still answer it: a feature's, or the goal's own. */
export function askedLive(deps: Deps, question: Pick<FeatureQuestion, 'feature' | 'goal'>): boolean {
  if (question.feature !== question.goal) return featureLive(deps, question.feature);
  const own = deps.store.supervisor.get(question.goal);
  return own !== null && own.status !== 'retired';
}

/** The supervisor a question was put to, as its card and the feed name it. */
export function askedName(question: Pick<FeatureQuestion, 'feature' | 'goal'>): string {
  return question.feature === question.goal ? `#${question.goal}'s supervisor` : `feature #${question.feature}`;
}

type ForwardDeps = Pick<SupervisorDeps, 'store' | 'feed' | 'escalations'>;

/** Puts a goal's question to the operator as the goal's own card, which the goal hears answered, and records its gap. */
export function forwardQuestion(
  deps: ForwardDeps,
  question: FeatureQuestion,
  why: string,
  note?: string,
  gap: GapLabel | null = null,
): boolean {
  const known = note?.trim() ?? '';
  const who = question.feature === question.goal ? `#${question.goal}` : `feature #${question.feature}`;
  const notes = known === '' ? [] : [`From the supervisor of ${who}: ${known}`];
  const escalation =
    question.worker === null ? raiseGoalCard(deps, question, notes) : raiseWorkerCard(deps, question, notes);
  if (escalation === null || !deps.store.features.settle(question.id, 'forwarded', null, escalation.id)) return false;
  recordGap(deps.store, { escalationId: escalation.id, goal: question.goal, prompt: question.prompt }, gap);
  deps.feed.append({
    goal: question.goal,
    wakeId: null,
    kind: 'asked',
    text: `card: ${oneLine(question.prompt)} — passed on by ${askedName(question)}: ${why}`,
  });
  return true;
}

function raiseGoalCard(deps: ForwardDeps, question: FeatureQuestion, notes: readonly string[]): Escalation {
  const options = question.options ?? undefined;
  return deps.escalations.create({
    type: 'answer_question',
    prompt: [question.prompt, ...notes.flatMap((note) => ['', note])].join('\n'),
    context: {
      originRef: issueOriginRef('root', question.goal),
      supervisor: { goal: question.goal, kind: 'card' },
      feature: question.feature,
      ...(options === undefined ? {} : { options }),
      ...(question.recommend === null ? {} : { recommend: question.recommend }),
      ...(question.recommendWhy === null ? {} : { recommendWhy: question.recommendWhy }),
      ...briefOf(question),
    },
  });
}

/** Tells every live goal under a feature something its feature supervisor decided. */
export function notifyGoals(
  deps: Pick<SupervisorDeps, 'store' | 'events'>,
  feature: number,
  summary: string,
  payload: Record<string, unknown>,
  dedupe?: string,
): number[] {
  const goals = liveGoalsOf(deps, feature);
  for (const goal of goals)
    deps.events.enqueue({
      goal,
      kind: 'feature_note',
      summary,
      payload: { feature, ...payload },
      ...(dedupe === undefined ? {} : { dedupeKey: `${dedupe}:goal:${goal}` }),
    });
  return goals;
}
