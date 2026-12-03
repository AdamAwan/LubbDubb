import { oneLine } from '../../asks/lines.js';
import { issueOriginRef } from '../../issueOrigins.js';
import type { FeatureQuestion, SupervisorEvent, SupervisorEventKind } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';

// → docs/spec/22-feature-supervisor.md

/** The only events a feature supervisor hears; any other source's news for its number is dropped. */
export const FEATURE_EVENT_KINDS: ReadonlySet<SupervisorEventKind> = new Set([
  'goal_opened',
  'goal_joined',
  'goal_question',
  'inbox_shared',
  'operator_answered',
  'timer',
  'world',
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

/** What a goal's wake carries of its feature: the feature's notes. */
export function featureNotesFor(deps: Deps, goal: number): { feature: number; notes: string } | null {
  const feature = liveFeatureOf(deps, goal);
  if (feature === null) return null;
  return { feature, notes: deps.store.supervisor.get(feature)?.notes ?? '' };
}

type ForwardDeps = Pick<SupervisorDeps, 'store' | 'feed' | 'escalations'>;

/** Puts a goal's question to the operator as the goal's own card, which the goal hears answered. */
export function forwardQuestion(deps: ForwardDeps, question: FeatureQuestion, why: string, note?: string): boolean {
  const options = question.options ?? undefined;
  const lines = options?.map((o) => `- ${o}${o === question.recommend ? ' (recommended)' : ''}`) ?? [];
  const prompt = [
    question.prompt,
    ...(lines.length > 0 ? ['', ...lines] : []),
    ...(note === undefined || note.trim() === ''
      ? []
      : ['', `From the supervisor of feature #${question.feature}: ${note.trim()}`]),
  ].join('\n');
  const escalation = deps.escalations.create({
    type: 'answer_question',
    prompt,
    context: {
      originRef: issueOriginRef('root', question.goal),
      supervisor: { goal: question.goal, kind: 'card' },
      feature: question.feature,
      ...(options === undefined ? {} : { options }),
      ...(question.recommend === null ? {} : { recommend: question.recommend }),
    },
  });
  if (!deps.store.features.settle(question.id, 'forwarded', null, escalation.id)) return false;
  deps.feed.append({
    goal: question.goal,
    wakeId: null,
    kind: 'asked',
    text: `card: ${oneLine(question.prompt)} — passed on by feature #${question.feature}: ${why}`,
  });
  return true;
}

/** A feature turn that ended leaving a question it was woken for open passes it on, so none is lost. */
export function forwardUnhandled(deps: ForwardDeps, events: readonly SupervisorEvent[]): void {
  for (const event of events) {
    if (event.kind !== 'goal_question') continue;
    const id = event.payload.question;
    if (typeof id !== 'number') continue;
    const question = deps.store.features.question(id);
    if (question?.status === 'open') forwardQuestion(deps, question, 'its turn ended without an answer');
  }
}

/** Tells every live goal under a feature something its feature supervisor decided. */
export function notifyGoals(
  deps: Pick<SupervisorDeps, 'store' | 'events'>,
  feature: number,
  summary: string,
  payload: Record<string, unknown>,
): number[] {
  const goals = liveGoalsOf(deps, feature);
  for (const goal of goals)
    deps.events.enqueue({ goal, kind: 'feature_note', summary, payload: { feature, ...payload } });
  return goals;
}
