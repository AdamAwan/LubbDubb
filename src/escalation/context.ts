import type { AgentAsk, EscalationContext, EscalationType } from '../types.js';

// → docs/spec/dispatch.md

const SENTINEL = /@@LUBBDUBB_(?:DONE|WAITING:[^@]*)@@/g;

export function escalationTypeForAsk(kind: string | undefined): EscalationType {
  switch (kind) {
    case 'approve':
      return 'approve_change';
    case 'choose':
    case 'clarify':
      return 'resolve_ambiguity';
    case 'review':
      return 'review_reply';
    default:
      return 'answer_question';
  }
}

export function recentOutputExcerpt(transcript: string, maxLines = 12, maxChars = 1200): string {
  const lines = transcript
    .replace(SENTINEL, '')
    .split('\n')
    .map((l) => l.replace(/\r$/, '').trimEnd())
    .filter((l) => l.trim().length > 0);
  const tail = lines.slice(-maxLines).join('\n');
  return tail.length > maxChars ? tail.slice(tail.length - maxChars) : tail;
}

/**
 * The supervisor an escalation was raised for, when one was: its answer is an event for that
 * supervisor and never reaches a worker. → docs/spec/reaching-the-operator.md#the-answer
 */
export function supervisorMark(context: EscalationContext): { goal: number; kind: string } | null {
  const mark = context.supervisor;
  if (typeof mark !== 'object' || mark === null) return null;
  const { goal, kind } = mark as Record<string, unknown>;
  if (typeof goal !== 'number' || !Number.isInteger(goal) || typeof kind !== 'string') return null;
  return { goal, kind };
}

/** Who took an escalation down without an answer, and why; `by` is absent where its agent simply died. */
export function dismissalOf(context: EscalationContext): { by: string | null; reason: string } | null {
  const said = context.dismissal;
  if (typeof said !== 'object' || said === null) return null;
  const { by, reason } = said as Record<string, unknown>;
  return { by: typeof by === 'string' ? by : null, reason: typeof reason === 'string' ? reason : '' };
}

/** What an agent's ask adds to its escalation's context. */
export function askContext(ask: AgentAsk | undefined): Partial<EscalationContext> {
  if (ask === undefined) return {};
  return {
    ...(ask.options ? { options: ask.options } : {}),
    ...(ask.detail ? { detail: ask.detail } : {}),
    ...(ask.questions ? { questions: ask.questions } : {}),
    ...(ask.whyYou ? { whyYou: ask.whyYou } : {}),
    ...(ask.blocking ? { blocking: ask.blocking } : {}),
    ...(ask.situation ? { situation: ask.situation } : {}),
    ...(ask.expected ? { expected: ask.expected } : {}),
  };
}
