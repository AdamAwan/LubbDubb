import { z } from 'zod';
import { issueOriginRef } from '../../issueOrigins.js';
import { toolSchema } from '../../mcp/schema.js';
import { planProposalRef } from '../../proposals/proposals.js';
import { CARD_CHECK } from '../../plans/planCard.js';
import { awaitsSignoff, signedOff } from '../../plans/supervisorSignoff.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './context.js';

// → docs/spec/moves.md#a-plan-goes-straight-to-the-operator

const schema = z.object({
  verdict: z.enum(['endorse', 'concerns']),
  concerns: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('Required with verdict concerns: what the operator should weigh before approving, in a few lines.'),
  reason: reasonField,
});

export const planSignoff: SupervisorToolFactory = (ctx) => ({
  description:
    'Give your view of your goal’s plan, which is already on the operator’s card. endorse removes the warning that ' +
    'you have not signed it off; concerns puts your concerns on the card, for the operator to tick before approving. ' +
    `${CARD_CHECK} ` +
    'The operator decides either way: to have the plan redone, say so in your concerns.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'plan_signoff', schema, args);
    if (!parsed.ok) return parsed.result;
    const { verdict, concerns, reason } = parsed.value;
    if (verdict === 'concerns' && concerns === undefined)
      return refuse(ctx, 'plan_signoff', 'concerns is required with verdict concerns');
    const { store } = ctx.deps;
    const goal = ctx.caller.goal;
    const proposal = store.escalations.pendingProposalFor('plan', planProposalRef(issueOriginRef('root', goal)));
    if (proposal === null) return refuse(ctx, 'plan_signoff', `#${goal} has no plan waiting on the operator`);
    if (!awaitsSignoff(proposal)) return refuse(ctx, 'plan_signoff', `#${goal}’s plan is already signed off`);
    store.escalations.setProposalAction(
      proposal.id,
      signedOff(proposal, goal, verdict === 'concerns' ? concerns! : null),
    );
    feedRow(
      ctx,
      'decided',
      `plan_signoff: ${verdict === 'endorse' ? 'endorsed the plan' : 'raised concerns'}: ${reason}`,
    );
    return done({ proposal: proposal.id, verdict });
  },
});
