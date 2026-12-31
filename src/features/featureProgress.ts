import { issueOriginRef, issueSubtreeNumber } from '../issueOrigins.js';
import { askedPart } from '../plans/partGroup.js';
import { isContainerType } from '../issueRelations.js';
import { partIsHuman, partOrigin } from '../plans/parts.js';
import type { QueueItem } from '../dispatcher/dispatcher.js';
import type { MirroredTicket } from '../store/tickets.js';
import type { AccountRateLimits, FeatureSequence, GoalEnvironmentReach, Plan, PlanPart } from '../types.js';
import type {
  FeatureFirstVisible,
  FeatureHoldCause,
  FeaturePartState,
  FeatureProgress,
  FeatureProgressHold,
  FeatureProgressStory,
} from '../wire.js';

// → docs/spec/cockpit.md#where-the-feature-has-got-to

interface ProgressInput {
  number: number;
  items: readonly MirroredTicket[];
  containerTypes: readonly string[] | undefined;
  plans: readonly Plan[];
  parts: readonly PlanPart[];
  sequence: FeatureSequence | null;
  /** The last cycle's queue, or null where no cycle has run since the harness started. */
  queue: readonly QueueItem[] | null;
  control: { cap: number; paused: boolean; running: number };
  limits: AccountRateLimits | null;
  reach: readonly { goalRef: string; environments: GoalEnvironmentReach[] }[];
  /** Why the plan-part rule passes a whole story over — closed, unwatched or paused — keyed by story. */
  storyGates: ReadonlyMap<number, string>;
  /** Origins with a live agent: the rule skips them, and their status may not have moved yet. */
  activeOrigins: ReadonlySet<string>;
  hasSummary: boolean;
  summariesOn: boolean;
}

const QUEUE_CAUSE: Record<QueueItem['status'], FeatureHoldCause | null> = {
  dispatching: null,
  superseded: 'fleet',
  capped: 'fleet',
  cooldown: 'fleet',
  waiting: 'fleet',
  sequenced: 'anotherGoal',
  questions: 'operator',
  briefing: 'fleet',
  unapproved: 'operator',
};

export function buildFeatureProgress(input: ProgressInput): FeatureProgress {
  const children = input.items.filter(
    (i) => i.parent?.number === input.number && !isContainerType(i.issueType, input.containerTypes),
  );
  const members = new Set(children.map((c) => c.number));
  const edges = orderEdges(input.sequence, members);
  const plansByGoal = new Map(input.plans.filter((p) => p.status !== 'abandoned').map((p) => [p.originRef, p]));
  const partsByPlan = new Map<string, PlanPart[]>();
  for (const part of input.parts) {
    const seen = partsByPlan.get(part.planId);
    if (seen === undefined) partsByPlan.set(part.planId, [part]);
    else seen.push(part);
  }
  const reachByGoal = new Map(input.reach.map((r) => [r.goalRef, r.environments]));

  const stories: FeatureProgressStory[] = children.map((child) => {
    const goalRef = issueOriginRef('root', child.number);
    const plan = plansByGoal.get(goalRef) ?? null;
    return {
      number: child.number,
      title: child.title,
      wave: waveOf(child.number, edges),
      waitsOn: (edges.get(child.number) ?? []).slice().sort((a, b) => a - b),
      plan: plan?.status ?? null,
      parts:
        plan === null
          ? []
          : (partsByPlan.get(plan.id) ?? [])
              .sort((a, b) => a.seq - b.seq)
              .map((p) => ({
                slug: p.slug,
                title: p.title,
                state: partState(p.status),
                prNumber: p.prNumber,
                dependsOn: p.dependsOn,
                visible: p.visible ?? null,
                flag: p.flag ?? null,
              })),
      reach: reachByGoal.get(goalRef) ?? [],
    };
  });
  stories.sort((a, b) => a.wave - b.wave || a.number - b.number);

  return {
    number: input.number,
    stories,
    holds: holdsFor(stories, input, humanParts(input.parts)),
    fleet: {
      cap: input.control.cap,
      running: input.control.running,
      paused: input.control.paused,
      fiveHourUsed: input.limits?.fiveHour?.usedPercentage ?? null,
      sevenDayUsed: input.limits?.sevenDay?.usedPercentage ?? null,
    },
    firstVisible: firstVisible(stories),
    noAccount: noAccount(input),
  };
}

const FINISHED: ReadonlySet<FeaturePartState> = new Set(['merged', 'concluded', 'retired']);

function firstVisible(stories: readonly FeatureProgressStory[]): FeatureFirstVisible | null {
  const byNumber = new Map(stories.map((s) => [s.number, s]));
  for (const story of stories)
    for (const part of story.parts) {
      if (part.visible === null || part.state === 'retired') continue;
      const ahead = new Map<string, FeaturePartState>();
      const ownParts = new Map(story.parts.map((p) => [p.slug, p]));
      const walkParts = (slug: string): void => {
        const found = ownParts.get(slug);
        if (found === undefined || ahead.has(`${story.number}/${slug}`)) return;
        ahead.set(`${story.number}/${slug}`, found.state);
        found.dependsOn.forEach(walkParts);
      };
      part.dependsOn.forEach(walkParts);
      const seen = new Set<number>();
      const walkStories = (number: number): void => {
        const before = byNumber.get(number);
        if (before === undefined || seen.has(number)) return;
        seen.add(number);
        for (const p of before.parts) ahead.set(`${number}/${p.slug}`, p.state);
        before.waitsOn.forEach(walkStories);
      };
      story.waitsOn.forEach(walkStories);
      return {
        story: story.number,
        part: part.slug,
        title: part.title,
        visible: part.visible,
        flag: part.flag,
        state: part.state,
        ahead: [...ahead.values()].filter((state) => !FINISHED.has(state)).length,
      };
    }
  return null;
}

function orderEdges(sequence: FeatureSequence | null, members: ReadonlySet<number>): Map<number, number[]> {
  const out = new Map<number, number[]>();
  if (sequence === null || sequence.status === 'declined') return out;
  for (const { issue, dependsOn } of sequence.edges) {
    if (issue === dependsOn || !members.has(dependsOn)) continue;
    const seen = out.get(issue);
    if (seen === undefined) out.set(issue, [dependsOn]);
    else if (!seen.includes(dependsOn)) seen.push(dependsOn);
  }
  return out;
}

function waveOf(issue: number, edges: ReadonlyMap<number, number[]>, walking = new Set<number>()): number {
  if (walking.has(issue)) return 0;
  walking.add(issue);
  let deepest = 0;
  for (const dep of edges.get(issue) ?? []) deepest = Math.max(deepest, waveOf(dep, edges, walking) + 1);
  walking.delete(issue);
  return deepest;
}

function humanParts(parts: readonly PlanPart[]): Set<string> {
  return new Set(parts.filter(partIsHuman).map((p) => `${p.planId}:${p.slug}`));
}

function holdsFor(
  stories: readonly FeatureProgressStory[],
  input: Pick<ProgressInput, 'queue' | 'storyGates' | 'plans' | 'sequence' | 'activeOrigins'>,
  human: ReadonlySet<string>,
): FeatureProgressHold[] {
  const { queue } = input;
  const planOf = new Map(input.plans.filter((p) => p.status !== 'abandoned').map((p) => [p.originRef, p.id]));
  const unansweredOrder = input.sequence?.status === 'proposed';
  const members = new Set(stories.map((s) => s.number));
  const holds: FeatureProgressHold[] = [];
  const queued = new Set<string>();
  for (const item of queue ?? []) {
    queued.add(item.origin);
    const story = issueSubtreeNumber(item.origin);
    if (story === null || !members.has(story)) continue;
    const cause = item.status === 'sequenced' && unansweredOrder ? 'operator' : QUEUE_CAUSE[item.status];
    if (cause === null) continue;
    holds.push({
      cause,
      story,
      part: askedPart(item.origin),
      says: `${item.status}: ${item.reason}`,
    });
  }

  for (const story of stories)
    for (const part of story.parts) {
      const origin = partOrigin(story.number, part.slug);
      if (part.state !== 'ready' || queued.has(origin) || input.activeOrigins.has(origin)) continue;
      const planId = planOf.get(issueOriginRef('root', story.number));
      holds.push({
        story: story.number,
        part: part.slug,
        ...notQueued(story, input, human.has(`${planId}:${part.slug}`)),
      });
    }
  return holds;
}

function notQueued(
  story: FeatureProgressStory,
  input: Pick<ProgressInput, 'queue' | 'storyGates'>,
  human: boolean,
): Pick<FeatureProgressHold, 'cause' | 'says'> {
  if (human) return { cause: 'operator', says: 'A part for a person to do; the fleet never dispatches it.' };
  const gate = input.storyGates.get(story.number);
  if (gate !== undefined) return { cause: 'operator', says: `Ready, but the story is passed over: ${gate}.` };
  if (story.plan !== 'active' && story.plan !== 'awaiting_approval')
    return { cause: 'notQueued', says: `Ready, but its plan is ${story.plan ?? 'missing'}, so no part is offered.` };
  if (input.queue === null)
    return {
      cause: 'notQueued',
      says: 'Ready, but no cycle has run since the harness started, so there is no queue yet.',
    };
  return { cause: 'notQueued', says: 'Ready, but not in the queue, and no reason is recorded for it.' };
}

function noAccount(input: ProgressInput): string | null {
  if (input.hasSummary) return null;
  if (!input.summariesOn) return 'Feature summaries are off on this deployment (`featureBoard` in the config).';
  const stories = input.items.some(
    (i) => i.parent?.number === input.number && !isContainerType(i.issueType, input.containerTypes),
  );
  if (!stories) return 'No story is mirrored under it, so there is nothing to write an account of yet.';
  return 'No account has been written yet. One is written when something under the Feature next moves.';
}

function partState(status: PlanPart['status']): FeaturePartState {
  return status === 'dispatched' || status === 'in_review' ? 'working' : status;
}
