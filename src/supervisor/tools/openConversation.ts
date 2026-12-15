import { z } from 'zod';
import { oneLine } from '../../asks/lines.js';
import { inChat } from '../../listen/sameItem.js';
import { toolSchema } from '../../mcp/schema.js';
import type { ListenItem } from '../../types.js';
import { chaseRefusal, raiseCard } from '../cards.js';
import { conversationSkill, goalItemStands } from '../conversation.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './context.js';

// → docs/spec/reaching-the-operator.md#a-conversation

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
  handler: (args) => {
    const parsed = parseArgs(ctx, 'open_conversation', schema, args);
    if (!parsed.ok) return parsed.result;
    const { why, skill, reason } = parsed.value;
    const { deps, caller } = ctx;
    const { goal } = caller;
    const chase = chaseRefusal(deps, goal, [why]);
    if (chase !== null) return refuse(ctx, 'open_conversation', chase);
    const view = deps.listener.view((item) => item.kind !== 'goal' || goalItemStands(deps.store, item.goal));

    if (view.state === 'off') {
      const card = raiseCard(ctx, {
        tool: 'open_conversation',
        kind: 'conversation_fallback',
        prompt: `${why}\n\nThe supervisor for #${goal} wanted to talk this through with you, but no Claude chat was listening.`,
        reason,
        feedText: `card, as no chat is listening: ${oneLine(why)}`,
      });
      if (!card.ok) return card.result;
      return done({
        opened: 'card',
        card: card.escalation.id,
        means: 'No chat was listening, so nothing was sent and a card was raised instead.',
      });
    }

    const item: ListenItem = {
      kind: 'goal',
      goal,
      why,
      skill: conversationSkill(deps.config, goal, skill),
      title: `Talk through #${goal}`,
    };
    if (inChat(view, item) || !deps.listener.send(item).sent)
      return refuse(ctx, 'open_conversation', `a conversation about #${goal} is already open`);
    feedRow(ctx, 'asked', `conversation: ${oneLine(why)} — ${reason}`);
    return done({
      opened: 'conversation',
      skill: item.skill,
      title: item.title,
      means: 'Sent to the listening chat; its outcome reaches you as a note on the goal.',
    });
  },
});
