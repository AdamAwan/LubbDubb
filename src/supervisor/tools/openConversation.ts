import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { notBuilt, reasonField, type SupervisorToolFactory } from './context.js';

// → docs/spec/05-reaching-the-operator.md#a-conversation

const schema = z.object({
  why: z.string().trim().min(1).describe('What needs talking through, given to the session as its opening context.'),
  skill: z
    .string()
    .optional()
    .describe('The skill line the session runs. Defaults to supervisor.conversationSkill, or /lubbdubb:ask.'),
  reason: reasonField,
});

export const openConversation: SupervisorToolFactory = (ctx) => ({
  description:
    'Open a conversation with the operator about your goal, through the listen loop. If no chat is listening a ' +
    'card is raised instead, and the answer says which happened.',
  inputSchema: toolSchema(schema),
  handler: () => notBuilt(ctx, 'open_conversation'),
});
