import { z } from 'zod';
import { oneLine } from '../../asks/lines.js';
import { issueOriginRef } from '../../issueOrigins.js';
import { toolSchema } from '../../mcp/schema.js';
import { featureReplanLimit, freshReplanRefusal } from '../../plans/freshReplan.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from '../tools/context.js';

// → docs/spec/feature-supervisor.md#a-plan-the-code-has-moved-past

const WHY_MAX = 1000;

const replanSchema = z.object({
  goal: z.number().int().min(1).describe('A goal under this feature whose plan nothing has started on.'),
  why: z
    .string()
    .trim()
    .min(1)
    .max(WHY_MAX)
    .describe(
      'What has changed that the plan does not know: the merges, the decision, the code that moved. The new ' +
        'planner is given this and not the old plan.',
    ),
  reason: reasonField,
});

export const replanGoal: SupervisorToolFactory = (ctx) => ({
  description:
    'Send a goal under this feature back to be planned again from scratch, because the code or the feature has ' +
    'moved on since its plan was written. The planner is not shown the old plan, so nothing stale is carried ' +
    'forward; the new plan comes back to you to review and to the operator to approve. Only for a plan nothing ' +
    'has started on, at most once a day per plan and supervisor.featureReplansPerDay a day per feature — each one ' +
    'spends a planner, so use it where the plan is likely wrong, not merely old.',
  inputSchema: toolSchema(replanSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'replan_goal', replanSchema, args);
    if (!parsed.ok) return parsed.result;
    const { goal, why, reason } = parsed.value;
    const { deps, caller } = ctx;
    if (deps.store.features.featureOf(goal)?.feature !== caller.goal)
      return refuse(ctx, 'replan_goal', `#${goal} is not a goal under feature #${caller.goal}`);
    const plan = deps.store.plans.getPlanByOrigin(issueOriginRef('root', goal));
    if (plan === null)
      return refuse(ctx, 'replan_goal', `#${goal} has no plan yet; its planner will read the code as it is`);
    const refused = freshReplanRefusal(plan, deps.store.plans.listPlanParts(plan.id));
    if (refused !== null) return refuse(ctx, 'replan_goal', refused);
    const now = deps.now();
    const limit = featureReplanLimit(
      plan,
      caller.goal,
      deps.store.plans.listPlans(),
      deps.config.supervisor.featureReplansPerDay,
      now.getTime(),
    );
    if (limit !== null) return refuse(ctx, 'replan_goal', limit);
    deps.replan(plan, { by: `feature #${caller.goal}`, why, at: now.toISOString() });
    deps.triggerCycle();
    feedRow(ctx, 'decided', `sent #${goal}'s plan back to be planned from scratch: ${oneLine(why)} — ${reason}`);
    return done({
      replanned: goal,
      means: 'A planner writes a new plan from the code as it is now; it comes back to you as plan_proposed.',
    });
  },
});
