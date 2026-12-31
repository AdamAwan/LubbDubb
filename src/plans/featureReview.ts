import { UNREVIEWED } from './caveatRules.js';
import type { FeatureReview, FeatureReviewStatus, Plan, PlanCaveat } from '../types.js';

// → docs/spec/feature-supervisor.md#the-plan

/** How long a plan's approval ask waits on its feature supervisor's review before it goes to the operator unreviewed. */
export const REVIEW_WAIT_MS = 30 * 60_000;

const STATUSES: ReadonlySet<string> = new Set<FeatureReviewStatus>([
  'due',
  'pending',
  'none',
  'passed',
  'endorsed',
  'concerns',
  'aligned',
  'misaligned',
]);

export function storedFeatureReview(raw: string | null | undefined): FeatureReview | null {
  if (raw === null || raw === undefined) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (typeof value.status !== 'string' || !STATUSES.has(value.status) || typeof value.at !== 'string') return null;
    return {
      status: value.status as FeatureReviewStatus,
      feature: typeof value.feature === 'number' ? value.feature : null,
      note: typeof value.note === 'string' ? value.note : null,
      at: value.at,
    };
  } catch {
    return null;
  }
}

/** Whether a plan's approval ask still waits on its feature supervisor's review. */
export function reviewHolds(plan: Pick<Plan, 'featureReview'>, now: string): boolean {
  const review = plan.featureReview;
  if (review === null || (review.status !== 'due' && review.status !== 'pending')) return false;
  return Date.parse(now) - Date.parse(review.at) < REVIEW_WAIT_MS;
}

/** What the approval ask says of the feature supervisor's review. */
export function featureReviewNote(plan: Pick<Plan, 'featureReview' | 'card'>): string {
  const review = plan.featureReview;
  if (review === null || review.feature === null) return '';
  const who = `The supervisor of feature #${review.feature}`;
  if (review.status === 'endorsed')
    return `\n\n${who} reviewed this plan against the feature and endorses it${review.note ? `: ${review.note}` : '.'}`;
  if (review.status === 'passed' && !plan.card)
    return `\n\n${who} did not review this plan${review.note ? ` (${review.note})` : ''}; it reaches you unreviewed.`;
  return '';
}

/**
 * A feature supervisor's concerns are a caveat, ticked before the plan can be accepted. On a plan with a card,
 * a review that never came is a note, since the card is drawn in place of the prose that says so.
 */
export function featureReviewCaveat(plan: Pick<Plan, 'featureReview' | 'card'>): PlanCaveat | null {
  const review = plan.featureReview;
  if (review === null || review.feature === null) return null;
  const late = review.status === 'passed' || review.status === 'due' || review.status === 'pending';
  if (plan.card && late)
    return {
      id: UNREVIEWED,
      label: `Feature #${review.feature}’s supervisor has not reviewed this plan`,
      detail: review.note,
      kind: 'note',
    };
  if (review.status !== 'concerns') return null;
  return {
    id: 'feature-review',
    label: `Feature #${review.feature}’s supervisor has concerns`,
    detail: review.note,
  };
}

/**
 * Appended to the planner's prompt, never interpolated: a doubt the planner settles alone is buried either way.
 * → docs/spec/feature-supervisor.md#the-plan
 */
export function conflictsNote(): string {
  return [
    '',
    '',
    '## Where the ticket is wrong',
    '',
    'The ticket can be out of date or wrong. Where it disagrees with what you find — the code, the module’s ' +
      'document, the feature’s notes, a source — say so in the plan’s `conflicts` field: what the ticket says, ' +
      'what you found, and where. Do not settle it yourself in either direction. "The ticket says X, so X" and ' +
      '"the ticket is wrong, so Y" both bury the doubt. The feature’s supervisor rules on each one before the ' +
      'operator sees the plan, and whoever builds it works to that ruling.',
    '',
    'Leaving `conflicts` out says you found none. That claim is checked against the feature and its module.',
    '',
    'What the plan depends on that nothing you read settles — a customer’s real need, a decision, a constraint ' +
      'nobody wrote down — goes in `openQuestions`, as specifically as you can. The feature’s supervisor searches ' +
      'the project’s sources for each one before the operator sees the plan.',
  ].join('\n');
}
