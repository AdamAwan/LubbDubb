import type { FeatureQuestionStatus, FeatureReviewStatus, OwnerCounts, OwnerLayer } from '../types.js';
import { within } from './agentTime.js';

// → docs/spec/insights.md#what-the-feature-layer-adds

interface Dated {
  at: number;
}

export interface OwnerFacts {
  /** Goal supervisors' wakes: the goal and when. */
  goalWakes: readonly (Dated & { goal: number })[];
  /** Goals placed under a feature that has a supervisor. */
  underFeature: ReadonlySet<number>;
  questions: readonly (Dated & { status: FeatureQuestionStatus })[];
  reviews: readonly (Dated & { status: FeatureReviewStatus })[];
  checks: readonly (Dated & { status: FeatureReviewStatus })[];
  undeclared: readonly Dated[];
  departures: readonly Dated[];
}

interface Span {
  from: number;
  to: number;
}

function countIn(facts: OwnerFacts, span: Span): OwnerCounts {
  const inSpan = <T extends Dated>(xs: readonly T[]): T[] => xs.filter((x) => within(x.at, span.from, span.to));
  const goals = new Set(inSpan(facts.goalWakes).map((w) => w.goal));
  const questions = inSpan(facts.questions);
  const reviews = inSpan(facts.reviews);
  const checks = inSpan(facts.checks);
  const q = (s: FeatureQuestionStatus): number => questions.filter((x) => x.status === s).length;
  const r = (s: FeatureReviewStatus): number => reviews.filter((x) => x.status === s).length;
  const c = (s: FeatureReviewStatus): number => checks.filter((x) => x.status === s).length;
  return {
    goals: goals.size,
    underFeature: [...goals].filter((g) => facts.underFeature.has(g)).length,
    answered: q('answered'),
    passedUp: q('passed_up'),
    forwarded: q('forwarded'),
    open: q('open'),
    endorsed: r('endorsed'),
    concerns: r('concerns'),
    unreviewed: r('passed'),
    undeclared: inSpan(facts.undeclared).length,
    aligned: c('aligned'),
    misaligned: c('misaligned'),
    unchecked: c('passed'),
    departures: inSpan(facts.departures).length,
  };
}

export function buildOwnerLayer(facts: OwnerFacts, window: Span, before: Span): OwnerLayer {
  return { now: countIn(facts, window), before: countIn(facts, before) };
}
