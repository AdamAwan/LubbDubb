import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { notBuilt, reasonField, type SupervisorToolFactory } from './context.js';

// → docs/spec/05-reaching-the-operator.md#a-card

const schema = z.object({
  prompt: z.string().trim().min(1).describe('The question, answerable in one tap.'),
  options: z.array(z.string().trim().min(1)).max(4).optional().describe('Up to four short answers.'),
  recommend: z.string().optional().describe('The option you would choose.'),
  reason: reasonField,
});

export const askOperator: SupervisorToolFactory = (ctx) => ({
  description:
    'Raise one card for the operator on your goal. The answer reaches you as an operator_answered event. ' +
    'A goal holds at most three open cards.',
  inputSchema: toolSchema(schema),
  handler: () => notBuilt(ctx, 'ask_operator'),
});
