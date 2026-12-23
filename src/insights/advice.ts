import type { AdviceKind, AdviceRecord, AdviceSplit, AdviceTally, Escalation, SupervisorLevel } from '../types.js';
import { dismissalOf, supervisorMark } from '../escalation/context.js';
import { proofPlanAnswer } from '../supervisor/proofPlans.js';
import { action, line, type Detected, type Draft } from './findingParts.js';
import type { FindingsInput } from './findings.js';

// → docs/spec/insights.md#is-the-advice-any-good

const DAY = 24 * 3_600_000;
/** A suggestion nobody answered for this long has gone stale. */
const STALE_MS = 7 * DAY;
const MIN_SETTLED = 5;
const DECLINED_SHARE = 2 / 3;
const NAMED = 5;

const ADVICE_KINDS: readonly AdviceKind[] = ['story_change', 'doc_change', 'proof_plan', 'recommendation'];
const LEVELS: readonly SupervisorLevel[] = ['fleet', 'module', 'feature', 'goal'];

const KIND_NAME: Record<AdviceKind, string> = {
  story_change: 'story changes',
  doc_change: 'document changes',
  proof_plan: 'proof plans',
  recommendation: 'recommended answers',
};

const LEVEL_NAME: Record<SupervisorLevel, string> = {
  fleet: 'The fleet supervisor',
  module: 'Module supervisors',
  feature: 'Feature supervisors',
  goal: 'Goal supervisors',
};

const ACCEPT = /^\s*accept/i;

function same(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** What became of a card: accepted, declined (another answer, or dismissed) or still open. */
function cardOutcome(e: Escalation, accepted: (response: string) => boolean): AdviceRecord['outcome'] {
  if (e.status === 'open') return 'open';
  if (e.status === 'dismissed' || e.response === null) return 'declined';
  return accepted(e.response) ? 'accepted' : 'declined';
}

/** Every suggestion a supervisor put to a person, read from its card: story and document changes, proof plans, and each card recommending an answer. */
export function adviceRecords(input: {
  escalations: readonly Escalation[];
  levelOf: (key: number) => SupervisorLevel;
}): AdviceRecord[] {
  const out: AdviceRecord[] = [];
  for (const e of input.escalations) {
    const read = adviceOutcome(e);
    if (read === null) continue;
    const { kind, mark, outcome } = read;
    out.push({
      kind,
      level: input.levelOf(mark.goal),
      owner: mark.goal,
      title: e.prompt.split('\n')[0]!.trim(),
      raisedAt: e.createdAt,
      settledAt: outcome === 'open' ? null : (e.answeredAt ?? e.createdAt),
      outcome,
    });
  }
  return out;
}

/** Whether a settled card that suggested something was settled as it suggested; null for a card that suggested nothing, or is still open. */
export function adviceTaken(e: Escalation): { kind: AdviceKind; taken: boolean } | null {
  const read = adviceOutcome(e);
  return read === null || read.outcome === 'open' ? null : { kind: read.kind, taken: read.outcome === 'accepted' };
}

function adviceOutcome(
  e: Escalation,
): { kind: AdviceKind; mark: { goal: number }; outcome: AdviceRecord['outcome'] } | null {
  const mark = supervisorMark(e.context);
  if (mark === null || dismissalOf(e.context)?.by === 'supervisor') return null;
  const recommend = typeof e.context.recommend === 'string' ? e.context.recommend : null;
  const kind = adviceKind(mark.kind, recommend);
  if (kind === null) return null;
  const outcome = cardOutcome(e, (r) =>
    kind === 'recommendation' ? same(r, recommend!) : kind === 'proof_plan' ? planAccepted(r) : ACCEPT.test(r),
  );
  return { kind, mark, outcome };
}

function adviceKind(mark: string, recommend: string | null): AdviceKind | null {
  if (mark === 'story_change' || mark === 'doc_change' || mark === 'proof_plan') return mark;
  return mark === 'card' && recommend !== null ? 'recommendation' : null;
}

function planAccepted(response: string): boolean {
  return proofPlanAnswer(response).status === 'accepted';
}

/** The suggestions a window counts: accepted or declined in it, or gone stale in it, still unanswered at its end. */
function inWindow(r: AdviceRecord, from: number, to: number): keyof AdviceTally | null {
  if (r.outcome !== 'open' && r.settledAt !== null) {
    const at = Date.parse(r.settledAt);
    return at > from && at <= to ? r.outcome : null;
  }
  if (r.outcome !== 'open') return null;
  const staleAt = Date.parse(r.raisedAt) + STALE_MS;
  return staleAt > from && staleAt <= to ? 'stale' : null;
}

function tally(records: readonly AdviceRecord[], from: number, to: number): AdviceTally {
  const t: AdviceTally = { accepted: 0, declined: 0, stale: 0 };
  for (const r of records) {
    const part = inWindow(r, from, to);
    if (part !== null) t[part] += 1;
  }
  return t;
}

function settled(t: AdviceTally): number {
  return t.accepted + t.declined + t.stale;
}

/** The window's suggestions by kind, against the week before, and by the level of supervisor that made them. */
export function buildAdviceSplit(
  records: readonly AdviceRecord[],
  window: { from: number; to: number },
  before: { from: number; to: number },
): AdviceSplit {
  return {
    byKind: ADVICE_KINDS.map((kind) => {
      const of = records.filter((r) => r.kind === kind);
      return { kind, ...tally(of, window.from, window.to), before: tally(of, before.from, before.to) };
    }),
    byLevel: LEVELS.map((level) => ({
      level,
      ...tally(
        records.filter((r) => r.level === level),
        window.from,
        window.to,
      ),
    })).filter((l) => settled(l) > 0),
  };
}

/** One level's suggestions of one kind, declined or left stale two times in three over at least five. */
export function adviceDeclined(input: FindingsInput): Detected {
  const { from, to } = input.window;
  const counted = input.advice.some((r) => inWindow(r, from, to) !== null);
  if (!counted) return { counted: false, found: [] };
  const found: Draft[] = [];
  for (const level of LEVELS)
    for (const kind of ADVICE_KINDS) {
      const of = input.advice.filter((r) => r.level === level && r.kind === kind);
      const t = tally(of, from, to);
      const n = settled(t);
      const missed = t.declined + t.stale;
      if (n < MIN_SETTLED || missed < n * DECLINED_SHARE) continue;
      const names = of.filter((r) => {
        const part = inWindow(r, from, to);
        return part === 'declined' || part === 'stale';
      });
      const what = `${LEVEL_NAME[level]}' ${KIND_NAME[kind]}`.replace("supervisor' ", "supervisor's ");
      const sentence = `${what} were turned down ${missed} of ${n} times.`;
      const detail =
        `${t.declined} declined, ${t.stale} left a week unanswered, ${t.accepted} accepted.` +
        ` Most recent: ${names
          .slice(-NAMED)
          .map((r) => `“${r.title}”`)
          .join('; ')}.`;
      found.push({
        subject: `advice:${level}:${kind}`,
        goal: null,
        lines: [line('advice_declined', sentence, detail)],
        cost: { agentMs: 0, costUsd: null, kind: 'agent', note: `${missed} turned down` },
        actions: [
          action('open_goal', 'Open a goal to find what they lack', {
            ticket: {
              title: `Find what ${what.charAt(0).toLowerCase()}${what.slice(1)} are missing`,
              body: [
                sentence,
                '',
                detail,
                '',
                'A suggestion turned down is usually one made without something the person knew: a decision, a ' +
                  'customer, a constraint. Find what these lacked and connect that source, or say in the ' +
                  'supervisor’s project skill why they should not be made.',
                '',
                'Filed from Insights by LubbDubb.',
              ].join('\n'),
            },
          }),
        ],
      });
    }
  return { counted: true, found };
}

/** The suggestions of one level and kind declined or gone stale in the window: a before-and-after's count. */
export function adviceMissed(input: FindingsInput, name: string): number {
  const [level, kind] = name.split(':');
  const t = tally(
    input.advice.filter((r) => r.level === level && r.kind === kind),
    input.window.from,
    input.window.to,
  );
  return t.declined + t.stale;
}
