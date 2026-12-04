import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './context.js';

// → docs/spec/14-priorities.md#the-owners-case

const CASE_MAX = 1000;

const schema = z.object({
  case: z
    .string()
    .trim()
    .min(1)
    .describe(
      `How much your work matters now and why, replacing the whole of what was there, at most ${CASE_MAX} ` +
        'characters. Name the sources and records it rests on. A claim the project’s signals do not show must say why.',
    ),
  reason: reasonField,
});

export const caseWrite: SupervisorToolFactory = (ctx) => ({
  description:
    `Replace your case for the ranking whole, at most ${CASE_MAX} characters. The fleet’s ranking turn is handed it, ` +
    'with its age, for every waiting item under you, and ranks from it. Rewrite it when what is riding on your ' +
    'work changes; a rewrite re-ranks the queue.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'case_write', schema, args);
    if (!parsed.ok) return parsed.result;
    const { case: text, reason } = parsed.value;
    if (text.length > CASE_MAX)
      return refuse(ctx, 'case_write', `the case is ${text.length} characters; the most is ${CASE_MAX}`);
    if (!ctx.deps.store.supervisor.setCase(ctx.caller.goal, text))
      return done({ written: false, means: 'The case already reads that way; nothing is re-ranked.' });
    feedRow(ctx, 'decided', `case for the ranking rewritten: ${reason}`);
    return done({ written: true, length: text.length });
  },
});
