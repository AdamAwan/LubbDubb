import { z } from 'zod';
import { toolError } from '../protocol.js';
import { toolSchema } from '../schema.js';
import type { AgentAsk, AgentAskQuestion } from '../../types.js';
import type { ToolFactory } from './context.js';
import { readBrief, readFrameLines } from '../humanTasks.js';

// → docs/spec/tool-channel.md, docs/spec/needs-you.md#what-an-author-must-say

const MAX_QUESTIONS = 10;
const MAX_QUESTION_LENGTH = 160;

function readOptions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((o): o is string => typeof o === 'string' && o.trim() !== '').map((o) => o.trim());
}

function readQuestions(value: unknown): AgentAskQuestion[] {
  if (!Array.isArray(value)) return [];
  const out: AgentAskQuestion[] = [];
  for (const raw of value.slice(0, MAX_QUESTIONS)) {
    if (typeof raw !== 'object' || raw === null) continue;
    const entry = raw as Record<string, unknown>;
    const question = typeof entry.question === 'string' ? entry.question.trim() : '';
    if (!question) continue;
    const detail = typeof entry.detail === 'string' && entry.detail.trim() ? entry.detail.trim() : undefined;
    const options = readOptions(entry.options);
    out.push({ question, ...(detail ? { detail } : {}), ...(options.length > 0 ? { options } : {}) });
  }
  return out;
}

const SCHEMA = z.object({
  question: z.string().describe('One line, at most 160 characters: what you need decided. It is the card headline.'),
  situation: z
    .string()
    .describe(
      'Required. What the issue is, for a reader who has not seen your transcript: what you were doing, ' +
        'what you found, and what is at stake. Two or three plain sentences, at most 600 characters. ' +
        'Drawn on the card as "The issue".',
    ),
  expected: z
    .string()
    .describe(
      'Required. One line saying what the person must do: "Pick A or B", "Approve the new schema", ' +
        '"Reply with the staging URL". Drawn on the card as "From you".',
    ),
  why_you: z
    .string()
    .describe(
      'Required. One line on why a person has to decide this rather than you: "the spec says nothing about ' +
        'retries and both readings are defensible". Drawn on the card under the headline.',
    ),
  blocking: z
    .string()
    .describe(
      'One line on what else waits on the answer, beyond you being parked: "parts B and C build on this ' +
        'schema". Omit it when nothing else does.',
    )
    .optional(),
  kind: z
    .enum(['approve', 'choose', 'clarify', 'review'])
    .describe('What sort of decision this is. Drives how the cockpit files it.')
    .optional(),
  options: z.array(z.string()).describe('Concrete answers the human can pick with one click.').optional(),
  detail: z
    .string()
    .describe(
      'Optional background the human needs to decide. Markdown — the cockpit renders it, so ' +
        'use headings and lists for structure and a fenced code block for errors or output.',
    )
    .optional(),
  questions: z
    .array(
      z.object({
        question: z.string().describe('What this one asks.'),
        detail: z.string().describe('Background for this question alone. Markdown.').optional(),
        options: z
          .array(z.string())
          .describe('Concrete answers; picking one fills this question’s box, still editable.')
          .optional(),
      }),
    )
    .max(MAX_QUESTIONS)
    .describe(
      'Use this when you need several things settled at once, instead of writing them all ' +
        'into `detail`. Each entry gets its own options and its own answer box, and the human ' +
        'answers them together. Keep `question` as the headline that says what this is about.',
    )
    .optional(),
});

/** The question, the frame and the asks it carries, or what is wrong with them. */
function readAsk(args: Record<string, unknown>): { ok: true; ask: AgentAsk } | { ok: false; error: string } {
  const question = typeof args.question === 'string' ? args.question.trim() : '';
  if (!question) return { ok: false, error: 'escalate requires a non-empty question.' };
  if (question.includes('\n') || question.length > MAX_QUESTION_LENGTH)
    return {
      ok: false,
      error: `question must be one line of at most ${MAX_QUESTION_LENGTH} characters — it is the card headline. Put the rest in detail.`,
    };
  const frame = readFrameLines(args, true);
  if (!frame.ok) return frame;
  const brief = readBrief(args, true);
  if (!brief.ok) return brief;
  const options = readOptions(args.options);
  const questions = readQuestions(args.questions);
  return {
    ok: true,
    ask: {
      question,
      kind: typeof args.kind === 'string' ? args.kind : undefined,
      options: options.length > 0 ? options : undefined,
      detail: typeof args.detail === 'string' && args.detail.trim() ? args.detail.trim() : undefined,
      questions: questions.length > 0 ? questions : undefined,
      ...(frame.whyYou === null ? {} : { whyYou: frame.whyYou }),
      ...(frame.blocking === null ? {} : { blocking: frame.blocking }),
      situation: brief.situation,
      ...(brief.expected === null ? {} : { expected: brief.expected }),
    },
  };
}

export const escalate: ToolFactory = ({ deps, agent, ok }) => ({
  description:
    'Ask what you cannot settle yourself and park until it is answered. The supervisor above your goal, which knows ' +
    'the feature and why it exists, hears it first; what it cannot settle goes to the human, and so does anything ' +
    'of `kind` approve. The answer says who gave it and what it rests on. Prefer this over printing the ' +
    'waiting sentinel: you can state what kind of decision you need and offer concrete ' +
    'options, which the cockpit renders as one-click answers. Several things to settle go in ' +
    '`questions` as one ask, answered together — do not park three times, and do not bury three ' +
    'questions in `detail`. Returns immediately — the reply arrives as your next message.',
  inputSchema: toolSchema(SCHEMA),
  handler: (args) => {
    const read = readAsk(args);
    if (!read.ok) return toolError(read.error);
    const { ask } = read;
    const result = deps.agents.ask(agent.id, ask);
    if (!result.ok) return toolError(result.error);
    return ok({
      parked: result.escalationId !== null || result.withSupervisor,
      escalationId: result.escalationId,
      ...(ask.questions === undefined ? {} : { questionsFiled: ask.questions.length }),
      note: result.withSupervisor
        ? 'Parked. The supervisor above your goal has it first. Continue when the answer arrives as your next message.'
        : result.escalationId === null
          ? 'Auto-answered by an operator whitelist rule; continue without waiting.'
          : 'Parked. Continue when the answer arrives as your next message.',
    });
  },
});
