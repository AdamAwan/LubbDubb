import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { notBuilt, reasonField, type SupervisorToolFactory } from './context.js';

// → docs/spec/04-post-merge.md#the-verdict

const schema = z.object({
  outcome: z.enum(['proven', 'not_proven', 'regressed']),
  summary: z.string().trim().min(1).describe('What the evidence shows, for the operator signing it off.'),
  reason: reasonField,
});

export const verdictPropose: SupervisorToolFactory = (ctx) => ({
  description:
    "Propose your goal's verdict. `proven` is refused unless every item of the accepted proof plan has passing " +
    'evidence, and every watch item saw the changed path run. A verdict closes nothing: the operator signs it off.',
  inputSchema: toolSchema(schema),
  handler: () => notBuilt(ctx, 'verdict_propose'),
});
