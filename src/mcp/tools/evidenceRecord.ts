import { z } from 'zod';
import { toolError } from '../protocol.js';
import { toolSchema } from '../schema.js';
import type { ToolFactory } from './context.js';

// → docs/spec/04-post-merge.md#evidence

const DETAIL_MAX = 64 * 1024;

export const evidenceRecord: ToolFactory = () => ({
  description:
    "Record one reading against an item of your goal's proof plan: the verdict, how many times the changed " +
    'path was seen running, a one-line summary, and the raw output it rests on. The goal is your own; a reading ' +
    'with nothing under it is refused. Evidence is append-only, so a later reading never overwrites this one.',
  inputSchema: toolSchema(
    z.object({
      item: z.string().trim().min(1).describe('The proof-plan item this reading is for, by its id.'),
      verdict: z.enum(['pass', 'fail', 'unknown']).describe('`unknown` when the check could not tell.'),
      seen: z
        .number()
        .int()
        .min(0)
        .describe('How many times the changed path was observed running. 0 when it was not.'),
      summary: z.string().describe('One line a person can read.'),
      detail: z
        .string()
        .min(1)
        .max(DETAIL_MAX)
        .describe('The raw output the verdict rests on — a reading script’s JSON object, passed through.'),
      environment: z.string().optional().describe('Where the reading was taken, when the project has more than one.'),
      capture: z.string().optional().describe("A file already in the goal's validation directory."),
    }),
  ),
  handler: () => toolError('evidence_record is not built yet.'),
});
