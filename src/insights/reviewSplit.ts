import { authorKind } from '../review/authors.js';
import type { LabelCount, LabelUse, PrThreadLabel, ReviewSplit } from '../types.js';
import { within } from './agentTime.js';
import { threadSubject } from './labels.js';

// → docs/spec/25-insights.md#people-and-bots

const SPLIT_MS = 14 * 24 * 3_600_000;

/** The review-comment kinds that are a reviewer's taste rather than a fault in the change. */
const PICKY_KINDS: readonly string[] = ['naming', 'style', 'docs'];

const NOWHERE = 'nowhere';

export interface ReviewSplitInput {
  now: number;
  threadLabels: readonly PrThreadLabel[];
  labelUses: readonly LabelUse[];
  botAuthors: readonly string[];
}

interface Counted {
  who: 'bot' | 'person';
  at: number;
  kind: string;
  source: string | null;
}

function counted(input: ReviewSplitInput): Counted[] {
  const kinds = new Map<string, string>();
  const sources = new Map<string, string>();
  for (const u of input.labelUses) {
    if (u.question === 'review_comment') kinds.set(u.subject, u.label);
    else if (u.question === 'source') sources.set(u.subject, u.label);
  }
  const out: Counted[] = [];
  for (const t of input.threadLabels) {
    const subject = threadSubject(t.prNumber, t.threadId);
    const kind = kinds.get(subject);
    if (kind === undefined) continue;
    out.push({
      who: authorKind(t.author, t.authorIsBot, input.botAuthors),
      at: Date.parse(t.answeredAt),
      kind,
      source: sources.get(subject) ?? null,
    });
  }
  return out;
}

function tally(values: readonly string[]): LabelCount[] {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

const isKnown = (c: Counted): boolean => c.source !== null && c.source !== NOWHERE;

/** Labelled review threads over the last fortnight against the one before, people and bots apart. */
export function buildReviewSplit(input: ReviewSplitInput): ReviewSplit {
  const to = input.now;
  const from = to - SPLIT_MS;
  const all = counted(input);
  const now = all.filter((c) => within(c.at, from, to));
  const before = all.filter((c) => within(c.at, from - SPLIT_MS, from));
  const people = now.filter((c) => c.who === 'person');
  const bots = now.filter((c) => c.who === 'bot');
  const peopleBefore = before.filter((c) => c.who === 'person');
  const botsBefore = before.filter((c) => c.who === 'bot');
  const picky = (cs: readonly Counted[]): number => cs.filter((c) => PICKY_KINDS.includes(c.kind)).length;
  return {
    window: { from: new Date(from).toISOString(), to: new Date(to).toISOString() },
    pickyKinds: [...PICKY_KINDS],
    people: {
      total: people.length,
      picky: picky(people),
      before: { total: peopleBefore.length, picky: picky(peopleBefore) },
      labels: tally(people.map((c) => c.kind)),
    },
    bots: {
      total: bots.length,
      known: bots.filter(isKnown).length,
      before: { total: botsBefore.length, known: botsBefore.filter(isKnown).length },
      labels: tally(bots.map((c) => c.kind)),
      sources: tally(bots.filter(isKnown).map((c) => c.source!)),
    },
  };
}
