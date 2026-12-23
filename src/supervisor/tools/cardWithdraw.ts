import { z } from 'zod';
import { oneLine } from '../../asks/lines.js';
import { supervisorMark } from '../../escalation/context.js';
import { toolSchema } from '../../mcp/schema.js';
import { WITHDRAWABLE_CARDS } from '../cards.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './context.js';

// → docs/spec/reaching-the-operator.md#taking-a-card-down

const schema = z.object({
  card: z.string().trim().min(1).describe('The id of the card, as your wake message lists it.'),
  reason: reasonField,
});

export const cardWithdraw: SupervisorToolFactory = (ctx) => ({
  description:
    'Take down a card you raised that no longer needs an answer: what it asked for has happened, or no longer ' +
    'matters. It leaves Needs you. A card you still want answered is left alone.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'card_withdraw', schema, args);
    if (!parsed.ok) return parsed.result;
    const { card: id, reason } = parsed.value;
    const card = ctx.deps.store.escalations.getEscalation(id);
    const mark = card === null ? null : supervisorMark(card.context);
    if (card === null || mark === null || mark.goal !== ctx.caller.goal)
      return refuse(ctx, 'card_withdraw', `${id} is not a card of yours`);
    if (card.status !== 'open') return refuse(ctx, 'card_withdraw', `${id} is already ${card.status}`);
    if (!WITHDRAWABLE_CARDS.has(mark.kind))
      return refuse(ctx, 'card_withdraw', `${id} is a ${mark.kind} card, which only its own answer settles`);
    ctx.deps.escalations.withdraw(card, reason);
    feedRow(ctx, 'decided', `card withdrawn: ${oneLine(card.prompt)} — ${reason}`);
    return done({ withdrawn: id });
  },
});
