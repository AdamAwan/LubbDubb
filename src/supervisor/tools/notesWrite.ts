import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './context.js';

// → docs/spec/02-supervisor.md#notes

const NOTES_MAX = 4000;

const schema = z.object({
  notes: z
    .string()
    .describe(
      `Your memory of this goal, replacing the whole of what was there, at most ${NOTES_MAX} characters: what ` +
        'was decided and why, not a transcript. A renewed session starts from these.',
    ),
  reason: reasonField,
});

export const notesWrite: SupervisorToolFactory = (ctx) => ({
  description: `Replace this goal's notes whole. At most ${NOTES_MAX} characters.`,
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'notes_write', schema, args);
    if (!parsed.ok) return parsed.result;
    const { notes, reason } = parsed.value;
    if (notes.length > NOTES_MAX)
      return refuse(ctx, 'notes_write', `the notes are ${notes.length} characters; the most is ${NOTES_MAX}`);
    ctx.deps.store.supervisor.setNotes(ctx.caller.goal, notes);
    feedRow(ctx, 'decided', `notes rewritten: ${reason}`);
    return done({ written: true, length: notes.length });
  },
});
