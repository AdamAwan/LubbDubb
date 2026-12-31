import type { FeatureQuestionStatus, FeatureReviewStatus, LabelUse, OwnerCounts, OwnerLayer } from '../types.js';
import { within } from './agentTime.js';
import type { WakeFact } from './supervisorSpend.js';

// → docs/spec/insights.md#what-the-feature-layer-adds

export interface OwnerFacts {
  /** Goals placed under a feature that has a supervisor. */
  underFeature: ReadonlySet<number>;
  questions: readonly { status: FeatureQuestionStatus; at: number }[];
  /** Every ruling a feature settled on a plan (`review`) or its whole (`check`), each kept when a later one replaces it. */
  rulings: readonly { which: 'review' | 'check'; status: FeatureReviewStatus; at: number }[];
  /** When each fleet review that found departures was told to its feature. */
  departures: readonly number[];
}

interface Span {
  from: number;
  to: number;
}

interface Read {
  wakes: readonly WakeFact[];
  labelUses: readonly LabelUse[];
  owners: OwnerFacts;
}

function tally<S extends string>(statuses: readonly S[]): (s: S) => number {
  const counts = new Map<S, number>();
  for (const s of statuses) counts.set(s, (counts.get(s) ?? 0) + 1);
  return (s) => counts.get(s) ?? 0;
}

function countIn(read: Read, span: Span): OwnerCounts {
  const inSpan = (at: string | number): boolean =>
    within(typeof at === 'number' ? at : Date.parse(at), span.from, span.to);
  const goals = new Set(read.wakes.flatMap((w) => (w.level === 'goal' && inSpan(w.at) ? [w.owner] : [])));
  const settled = (which: 'review' | 'check') =>
    tally(read.owners.rulings.flatMap((x) => (x.which === which && inSpan(x.at) ? [x.status] : [])));
  const q = tally(read.owners.questions.flatMap((x) => (inSpan(x.at) ? [x.status] : [])));
  const r = settled('review');
  const c = settled('check');
  return {
    goals: goals.size,
    underFeature: [...goals].filter((g) => read.owners.underFeature.has(g)).length,
    answered: q('answered'),
    passedUp: q('passed_up'),
    forwarded: q('forwarded'),
    open: q('open'),
    endorsed: r('endorsed'),
    sentBack: r('sent_back'),
    concerns: r('concerns'),
    unreviewed: r('passed'),
    undeclared: read.labelUses.filter(
      (u) => u.question === 'send_back' && u.subject.startsWith('plan:') && inSpan(u.at),
    ).length,
    aligned: c('aligned'),
    misaligned: c('misaligned'),
    unchecked: c('passed'),
    departures: read.owners.departures.filter(inSpan).length,
  };
}

export function buildOwnerLayer(read: Read, window: Span, before: Span): OwnerLayer {
  return { now: countIn(read, window), before: countIn(read, before) };
}
