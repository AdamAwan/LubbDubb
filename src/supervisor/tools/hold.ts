import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { done, feedRow, parseArgs, reasonField, type SupervisorToolFactory } from './context.js';

// → docs/spec/03-moves.md#picking

const schema = z.object({ reason: reasonField });

export const hold: SupervisorToolFactory = (ctx) => ({
  description:
    'Decide to do nothing now, and say why. Doing nothing is a choice, and this is how it is recorded: ' +
    'you are woken again by the next event or timer.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'hold', schema, args);
    if (!parsed.ok) return parsed.result;
    feedRow(ctx, 'decided', `hold: ${parsed.value.reason}`);
    return done({ held: true });
  },
});
