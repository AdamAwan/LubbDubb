import { oneLine } from '../../asks/lines.js';
import { issueOriginRef } from '../../issueOrigins.js';
import { REVIEW_WAIT_MS, SEND_BACKS_MAX } from '../../plans/featureReview.js';
import { CARD_CHECK, cardLines, partTag } from '../../plans/planCard.js';
import { planIssueNumber } from '../../plans/parts.js';
import type { FeatureReviewStatus, Plan, PlanPart, SupervisorEvent } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';
import { liveFeatureOf, featureLive } from './features.js';
import { issueForPr } from '../../pr/prIssue.js';

// → docs/spec/feature-supervisor.md#the-plan, docs/spec/feature-supervisor.md#the-whole

type Deps = Pick<SupervisorDeps, 'store' | 'config' | 'events' | 'feed' | 'now' | 'triggerCycle'>;

type Which = 'review' | 'check';

const SCOPE_MAX = 400;

function goalOf(plan: Plan): number | null {
  return planIssueNumber(plan.originRef);
}

/** Settles a feature's ruling on a plan or its whole, and keeps it beyond the next replan. */
export function rule(
  deps: Pick<Deps, 'store'>,
  planId: string,
  which: Which,
  review: { status: FeatureReviewStatus; feature: number | null; note: string | null },
): void {
  deps.store.plans.setFeatureReview(planId, which, review);
  deps.store.features.recordRuling(planId, which, review.status);
}

function settle(deps: Deps, plan: Plan, which: Which, status: 'none' | 'passed', why: string): void {
  const held = which === 'review' ? plan.featureReview : plan.featureCheck;
  rule(deps, plan.id, which, { status, feature: held?.feature ?? null, note: why });
  const goal = goalOf(plan);
  if (status === 'passed' && held?.feature !== undefined && held.feature !== null)
    deps.feed.append({
      goal: held.feature,
      wakeId: null,
      kind: 'action',
      text: `${which === 'review' ? 'plan' : 'built whole'} of #${goal ?? '?'} passed on unreviewed: ${why}`,
    });
  if (which === 'review') deps.triggerCycle();
}

/** Puts each newly proposed plan, and each newly completed one, to its goal's live feature supervisor. */
export function startFeatureReviews(deps: Deps): void {
  const off = !deps.config.supervisor.feature;
  for (const plan of deps.store.plans.listPlans()) {
    const goal = goalOf(plan);
    if (plan.featureReview?.status === 'due') {
      const feature = off || goal === null ? null : liveFeatureOf(deps, goal);
      if (plan.status !== 'awaiting_approval' || feature === null) settle(deps, plan, 'review', 'none', 'no feature');
      else start(deps, plan, 'review', goal as number, feature);
    }
    if (plan.status === 'complete' && plan.featureCheck === null) {
      const feature = off || goal === null ? null : liveFeatureOf(deps, goal);
      if (feature === null) settle(deps, plan, 'check', 'none', 'no feature');
      else start(deps, plan, 'check', goal as number, feature);
    }
  }
}

function start(deps: Deps, plan: Plan, which: Which, goal: number, feature: number): void {
  deps.store.plans.setFeatureReview(plan.id, which, { status: 'pending', feature, note: null });
  const at = deps.store.plans.getPlan(plan.id)?.[which === 'review' ? 'featureReview' : 'featureCheck']?.at ?? '';
  deps.events.enqueue(
    which === 'review'
      ? {
          goal: feature,
          kind: 'plan_proposed',
          summary: `#${goal} proposed a plan: ${oneLine(plan.reason ?? plan.title)}`,
          payload: { goal, plan: plan.id },
          dedupeKey: `plan_proposed:${plan.id}:${at}`,
        }
      : {
          goal: feature,
          kind: 'goal_built',
          summary: `every part of #${goal} is done: ${oneLine(plan.title)}`,
          payload: { goal, plan: plan.id },
          dedupeKey: `goal_built:${plan.id}`,
        },
  );
}

/** A review or check left too long, or whose feature supervisor went away, is passed on so nothing waits on it. */
export function passOnStaleReviews(deps: Deps): void {
  const due = deps.now().getTime() - REVIEW_WAIT_MS;
  for (const plan of deps.store.plans.listPlans()) {
    for (const which of ['review', 'check'] as const) {
      const held = which === 'review' ? plan.featureReview : plan.featureCheck;
      if (held?.status !== 'pending') continue;
      if (held.feature === null || !featureLive(deps, held.feature))
        settle(deps, plan, which, 'passed', 'its feature has no live supervisor');
      else if (Date.parse(held.at) <= due)
        settle(
          deps,
          plan,
          which,
          'passed',
          `its feature supervisor did not answer within ${REVIEW_WAIT_MS / 60_000} minutes`,
        );
    }
  }
}

/** A feature turn that ended without settling a review or check it was woken for passes it on. */
export function passOnUnreviewed(deps: Deps, events: readonly SupervisorEvent[]): void {
  for (const event of events) {
    if (event.kind !== 'plan_proposed' && event.kind !== 'goal_built') continue;
    const id = event.payload.plan;
    if (typeof id !== 'string') continue;
    const plan = deps.store.plans.getPlan(id);
    if (plan === null) continue;
    const which: Which = event.kind === 'plan_proposed' ? 'review' : 'check';
    const held = which === 'review' ? plan.featureReview : plan.featureCheck;
    if (held?.status === 'pending' && held.feature === event.goal)
      settle(deps, plan, which, 'passed', 'its turn ended without an answer');
  }
}

/** The plan of a goal under this feature whose review or check is waiting on it, or why there is none. */
export function pendingPlan(
  deps: Pick<SupervisorDeps, 'store'>,
  feature: number,
  goal: number,
  which: Which,
): { ok: true; plan: Plan } | { ok: false; why: string } {
  const plan = deps.store.plans.getPlanByOrigin(issueOriginRef('root', goal));
  const held = plan === null ? null : which === 'review' ? plan.featureReview : plan.featureCheck;
  if (plan === null || held?.status !== 'pending' || held.feature !== feature)
    return {
      ok: false,
      why: `#${goal} has no ${which === 'review' ? 'plan' : 'built whole'} waiting on feature #${feature}'s ${which}`,
    };
  return { ok: true, plan };
}

function partLine(part: PlanPart, built: boolean): string {
  const scope = part.scope.length > SCOPE_MAX ? `${part.scope.slice(0, SCOPE_MAX)}…` : part.scope;
  if (!built)
    return `  - ${part.slug}: ${part.title}${partTag(part)} — ${oneLine(scope)}${part.acceptance ? ` Done when: ${oneLine(part.acceptance)}` : ''}`;
  const pr = part.prNumber === null ? '' : ` (PR #${part.prNumber})`;
  const outcome = part.outcomeSummary === null ? '' : ` — ${oneLine(part.outcomeSummary)}`;
  return `  - ${part.slug}: ${part.title}, ${part.status}${pr}${outcome}`;
}

function reviewedPlanLines(deps: Pick<SupervisorDeps, 'store'>, plan: Plan): string[] {
  const parts = deps.store.plans.listPlanParts(plan.id).filter((p) => p.status !== 'retired');
  const sent = plan.featureSentBack ?? [];
  return [
    `- #${goalOf(plan) ?? '?'} ${plan.title}`,
    `  Why this shape: ${oneLine(plan.reason ?? '(none given)')}`,
    ...(plan.approach ? [`  Approach: ${oneLine(plan.approach)}`] : []),
    `  Conflicts the planner declared: ${plan.conflicts ? oneLine(plan.conflicts) : 'none'}`,
    `  Open questions the planner named: ${plan.openQuestions ? oneLine(plan.openQuestions) : 'none'}`,
    ...sent.map((s) => `  You sent it back: ${oneLine(s.note)}`),
    ...(sent.length >= SEND_BACKS_MAX
      ? ['  It has been sent back as often as it may be: endorse it, or say concerns for the operator to settle.']
      : []),
    ...cardLines(plan.card).map((line) => `  ${line}`),
    '  Parts:',
    ...parts.map((p) => partLine(p, false)),
    '',
  ];
}

/** What a feature's wake shows of the plans and built wholes waiting on it. */
export function reviewLines(deps: Pick<SupervisorDeps, 'store'>, feature: number): string[] {
  const plans = deps.store.plans.listPlans();
  const reviews = plans.filter((p) => p.featureReview?.status === 'pending' && p.featureReview.feature === feature);
  const checks = plans.filter((p) => p.featureCheck?.status === 'pending' && p.featureCheck.feature === feature);
  if (reviews.length === 0 && checks.length === 0) return [];
  const lines: string[] = [];
  if (reviews.length > 0) {
    lines.push(
      '## Plans to review',
      '',
      'You are the senior here. The planner had one ticket and the code, and it is easy from there to follow a pattern ' +
        'because it is easy and looks sensible. You know the problem, who has it, what success is and where the ' +
        'feature is heading. So ask of each plan: if this is built exactly as written, is the feature closer to what ' +
        'it is for? A plan can meet every line of its ticket and still take the feature the wrong way.',
      '',
      'Where it is going the wrong way and you know the right one, do not leave it for the operator to spot: ' +
        'review_plan with `send_back`, saying what is wrong, why, and what to do instead. Reusing what is there is ' +
        'normally right; send it back for copying a pattern only where this feature means to leave that pattern ' +
        'behind, and for building new only where what exists would serve. Never send back what the operator has ' +
        'decided, or a detail a reviewer could change in the pull request. Where only the operator can settle it, ' +
        'say `concerns`.',
      '',
      'Read each against the feature’s ticket, your notes and the module’s document, then call review_plan. ' +
        'Rule on each conflict the planner declared; your ruling binds the goal, so put a standing one in your ' +
        'notes and suggest the ticket change it implies. A conflict the planner did not declare is a buried ' +
        'doubt: name it with `undeclared`. The approval ask waits on you.',
      '',
      'Before you rule, search the project’s sources you may read — not only the signals’ headlines — for what ' +
        'bears on this plan: what customers asked for, old requests included, live bugs, usage, company goals. ' +
        'Search for each open question the planner named too. List every search in `searched`, with what it ' +
        'found or "nothing". A request or need the ticket lacks is a suggest_change naming its record; an open ' +
        'question a source could answer later is a question_ask; one only a person can settle goes in ' +
        '`unknowns`, which the operator ticks before accepting.',
      '',
      CARD_CHECK,
      '',
    );
    lines.push(...reviews.flatMap((plan) => reviewedPlanLines(deps, plan)));
  }
  if (checks.length > 0) {
    lines.push(
      '## Goals built, to check',
      '',
      'Every part of these is done and merged. Judge the whole, not the parts: is it what the feature needed? ' +
        'Call judge_goal. Nothing is held back; a miss is put right by a follow-up the operator decides on.',
      '',
    );
    for (const plan of checks) {
      const parts = deps.store.plans.listPlanParts(plan.id).filter((p) => p.status !== 'retired');
      lines.push(
        `- #${goalOf(plan) ?? '?'} ${plan.title}`,
        ...(plan.verification ? [`  How it was to be known to work: ${oneLine(plan.verification)}`] : []),
        '  Parts:',
        ...parts.map((p) => partLine(p, true)),
        '',
      );
    }
  }
  return lines;
}

const DEPARTURE_WINDOW_MS = 24 * 60 * 60_000;

/** A fleet review that found the diff departing from the plan, its ruling or the module tells the goal's feature. */
export function relayDepartures(deps: Deps): void {
  const since = deps.now().getTime() - DEPARTURE_WINDOW_MS;
  const world = deps.store.world.getWorldBaseline();
  if (world === null) return;
  for (const review of deps.store.prReviews.listPrReviews()) {
    const departures = review.departures ?? [];
    if (departures.length === 0 || Date.parse(review.reviewedAt) < since) continue;
    const pr = world.pullRequests.find((p) => p.number === review.prNumber);
    const issue = pr === undefined ? null : issueForPr(pr, world.issues);
    const feature = issue === null ? null : liveFeatureOf(deps, issue.number);
    if (issue === null || feature === null) continue;
    deps.events.enqueue({
      goal: feature,
      kind: 'review_departure',
      summary: `the review of #${issue.number}'s PR #${review.prNumber} found it departing from the plan: ${departures.map(oneLine).join('; ')}`,
      payload: { goal: issue.number, pr: review.prNumber, departures },
      dedupeKey: `review_departure:${review.prNumber}:${review.reviewedAt}`,
    });
  }
}
