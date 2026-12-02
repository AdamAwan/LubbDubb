import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { notBuilt, reasonField, type SupervisorToolFactory } from './context.js';

// → docs/spec/04-post-merge.md#the-proof-plan

const item = z.object({
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]*$/)
    .describe('A short slug, unique in the plan.'),
  kind: z.enum(['test', 'watch']).describe('`test`: run once after release. `watch`: read repeatedly.'),
  what: z.string().trim().min(1).describe('What is being shown, in one sentence.'),
  how: z.string().trim().min(1).describe('The project skill or script that shows it.'),
  passWhen: z.string().trim().min(1).describe('What counts as a pass.'),
  seenWhen: z.string().optional().describe('What counts as the changed path having run. Required for a `watch`.'),
  environment: z.string().optional().describe('Where, when the project has more than one environment.'),
});

const schema = z.object({
  items: z.array(item).min(1),
  doneWhen: z.string().trim().min(1).describe('When the goal counts as proven, in one sentence.'),
  reason: reasonField,
});

export const proofPlanWrite: SupervisorToolFactory = (ctx) => ({
  description:
    "Propose your goal's proof plan: what must be shown once it is released, and how. A new call is a new " +
    'version, and only the newest counts. The operator accepts it or sends it back.',
  inputSchema: toolSchema(schema),
  handler: () => notBuilt(ctx, 'proof_plan_write'),
});
