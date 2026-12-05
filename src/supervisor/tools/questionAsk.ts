import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { readLabel } from '../../sources/condition.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './context.js';
import { readField, readSpecOf } from './readSpec.js';

// → docs/spec/26-source-reads.md#questions

const DEFAULT_SINCE_MINUTES = 24 * 60;

export const questionField = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .describe('A fixed yes-or-no question about the items the read finds: what they say, never what a number means.');

const schema = z.object({ read: readField, question: questionField, reason: reasonField });

export const questionAsk: SupervisorToolFactory = (ctx) => ({
  description:
    'Ask a fixed question of what a read finds — a transcript, a document, discussion entries — for what no code ' +
    'can answer. The read runs, then a cheap reading turn answers yes, no or unknown with quotes and links. It ' +
    'answers later, as a question_answered event; the same question over the same items is answered from the record.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'question_ask', schema, args);
    if (!parsed.ok) return parsed.result;
    const { read, question, reason } = parsed.value;
    const spec = readSpecOf(read, DEFAULT_SINCE_MINUTES);
    if (typeof spec === 'string') return refuse(ctx, 'question_ask', spec);
    const why = ctx.deps.questions.refusal(spec);
    if (why !== null) return refuse(ctx, 'question_ask', why);
    const asked = ctx.deps.questions.ask(ctx.caller.goal, spec, question, reason);
    feedRow(ctx, 'read', `question_ask #${String(asked.id)} on ${readLabel(spec)}: "${question}" — ${reason}`);
    return done({ question: asked.id, status: 'asking', answersAs: 'a question_answered event' });
  },
});
