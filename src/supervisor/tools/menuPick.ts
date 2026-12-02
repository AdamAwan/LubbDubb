import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { notBuilt, reasonField, type SupervisorToolFactory } from './context.js';

// → docs/spec/03-moves.md#picking

const schema = z.object({
  key: z.string().trim().min(1).describe('The key of a move on your goal’s menu now, as goal_read lists it.'),
  note: z
    .string()
    .optional()
    .describe(
      'Guidance for the worker the move dispatches, appended to its prompt under a heading naming it as yours.',
    ),
  reason: reasonField,
});

export const menuPick: SupervisorToolFactory = (ctx) => ({
  description:
    'Choose a move the harness offers for your goal. It stands until it is executed, rejected, skipped or leaves ' +
    'the menu, and you are told which.',
  inputSchema: toolSchema(schema),
  handler: () => notBuilt(ctx, 'menu_pick'),
});
