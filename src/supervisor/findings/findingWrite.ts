import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { moduleLook } from '../../insights/moduleCounts.js';
import { readInsightsPage, readModuleCounts } from '../../insights/readInsights.js';
import { done, feedRow, parseArgs, refuse, type SupervisorToolFactory } from '../tools/context.js';
import { supervisorName } from '../fleet.js';
import { moduleFor } from '../module/modules.js';
import { findingOwner } from './owner.js';

// → docs/spec/25-insights.md#who-counts-and-who-judges

const WHY_MAX = 600;
const ACTIONS_MAX = 3;

const schema = z.object({
  subject: z
    .string()
    .trim()
    .min(1)
    .describe(
      'The finding’s subject, exactly as the count_tripped event names it: `goal:412`, `module:billing`, `asks`.',
    ),
  why: z
    .string()
    .trim()
    .min(1)
    .max(WHY_MAX)
    .describe(
      `Why it matters and what you would do, in one paragraph of at most ${WHY_MAX} characters, for the operator.`,
    ),
  actions: z
    .array(z.string().trim().min(1))
    .max(ACTIONS_MAX)
    .optional()
    .describe(
      'The ids of the finding’s actions you would have the operator take, best first, from those the event lists. ' +
        'Omit to leave LubbDubb’s.',
    ),
});

export const findingWrite: SupervisorToolFactory = (ctx) => ({
  description:
    'Judge a count that tripped and is yours (a count_tripped event): say why it matters, in one paragraph, and pick ' +
    'which of its actions the operator should take. It is drawn on Insights under your name, beside LubbDubb’s ' +
    'numbers; you never change a number. A module supervisor may also file on its own module (`module:<its name>`) ' +
    'what its weekly counts show and no count tripped.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'finding_write', schema, args);
    if (!parsed.ok) return parsed.result;
    const { subject, why } = parsed.value;
    if (/\n\s*\n/.test(why)) return refuse(ctx, 'finding_write', 'why is one paragraph');
    const { deps, caller } = ctx;
    const now = deps.now().getTime();
    const module = moduleFor(deps, caller.goal);
    const own = module !== null && subject === `module:${module.name}`;
    const finding = readInsightsPage(deps.store, deps.config, now, false).findings.find((f) => f.subject === subject);
    let offered: string[];
    if (finding !== undefined) {
      const owner = findingOwner(deps, subject);
      if (owner !== caller.goal)
        return refuse(
          ctx,
          'finding_write',
          `${subject} is not yours to judge: it is ${owner === null ? 'nobody’s' : `${supervisorName(owner)}’s`}`,
        );
      offered = finding.actions.map((a) => a.id);
    } else if (own) {
      offered = moduleLook(readModuleCounts(deps.store, deps.config, now, module.name), why).actions.map((a) => a.id);
    } else return refuse(ctx, 'finding_write', `no count has tripped on ${subject} now`);
    const actions = parsed.value.actions ?? [];
    const unknown = actions.filter((id) => !offered.includes(id));
    if (unknown.length > 0)
      return refuse(
        ctx,
        'finding_write',
        `${subject} offers no action ${unknown.join(', ')}; it offers ${offered.join(', ')}`,
      );
    const filing = deps.store.findings.recordFiling({ filer: caller.goal, subject, why, actions });
    feedRow(ctx, 'action', `finding_write ${subject}: ${why}`);
    return done({ filed: filing.id, subject, actions });
  },
});
