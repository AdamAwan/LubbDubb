import { z } from 'zod';
import { oneLine } from '../../asks/lines.js';
import { toolSchema } from '../../mcp/schema.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from '../tools/context.js';
import { basisField, checkBasis } from '../guidance/basis.js';
import { recordGuidance } from '../guidance/guidance.js';
import { openAskOf } from './briefs.js';

// → docs/spec/feature-supervisor.md#the-brief

const BRIEF_MAX = 2000;
const LEAVE_MAX = 1000;

const briefSchema = z.object({
  goal: z.number().int().min(1).describe('A goal under this feature.'),
  brief: z
    .string()
    .trim()
    .min(1)
    .max(BRIEF_MAX)
    .optional()
    .describe(
      'What you would tell a capable newcomer before they plan this: what it is really for and for whom, what a ' +
        'good outcome is, and the direction it has to fit. Not a copy of either ticket. Required unless `waitsOn`.',
    ),
  leaveBehind: z
    .string()
    .trim()
    .min(1)
    .max(LEAVE_MAX)
    .optional()
    .describe(
      'Only where this feature is deliberately moving away from how the code does it today: what not to copy, and ' +
        'what to do instead. Reuse is the default, so leave it out otherwise.',
    ),
  basis: basisField.optional(),
  waitsOn: z
    .union([z.string().trim().min(1), z.number().int()])
    .optional()
    .describe(
      'In place of `brief`: the card or question ask_operator just gave you, where the goal must not be planned ' +
        'until it is answered.',
    ),
  reason: reasonField,
});

export const briefGoal: SupervisorToolFactory = (ctx) => ({
  description:
    'Brief the planner of a goal under this feature before it plans: what the goal is really for, where the feature ' +
    'is heading, and any existing pattern it must not follow. The goal waits up to half an hour for it, or, with ' +
    '`waitsOn`, until the question you asked is answered. Its builders and reviewers read it too. ' +
    'Say with `basis` what it rests on, quoted, above all for a pattern to leave behind: the operator reads it.',
  inputSchema: toolSchema(briefSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'brief_goal', briefSchema, args);
    if (!parsed.ok) return parsed.result;
    const { goal, brief, leaveBehind, basis, waitsOn, reason } = parsed.value;
    const { deps, caller } = ctx;
    const feature = caller.goal;
    if (deps.store.features.featureOf(goal)?.feature !== feature)
      return refuse(ctx, 'brief_goal', `#${goal} is not a goal under feature #${feature}`);
    if (waitsOn !== undefined) {
      if (brief !== undefined) return refuse(ctx, 'brief_goal', 'give the brief or what it waits on, not both');
      const held = deps.store.features.briefOf(goal);
      if (held?.status !== 'due' && held?.status !== 'waiting')
        return refuse(ctx, 'brief_goal', `#${goal} is not waiting for a brief; nothing holds its planner now`);
      const ask = openAskOf(deps, feature, String(waitsOn));
      if (ask === null) return refuse(ctx, 'brief_goal', `${String(waitsOn)} is not an open question of yours`);
      deps.store.features.setBrief(goal, { feature, status: 'waiting', brief: null, waitsOn: ask });
      feedRow(ctx, 'decided', `#${goal} is not planned until ${ask} is answered — ${reason}`);
      return done({ goal, waitsOn: ask, means: 'You are woken with the answer; brief the goal then.' });
    }
    if (brief === undefined) return refuse(ctx, 'brief_goal', 'brief is required unless waitsOn is given');
    if (basis === undefined)
      return refuse(ctx, 'brief_goal', 'basis is required with brief: say what it rests on, quoted');
    const rests = checkBasis(deps, basis);
    if (!rests.ok) return refuse(ctx, 'brief_goal', rests.error);
    const text =
      leaveBehind === undefined ? brief : `${brief}\n\nDo not follow what the code does today here: ${leaveBehind}`;
    deps.store.features.setBrief(goal, { feature, status: 'given', brief: text, waitsOn: null });
    recordGuidance(deps, { by: feature, goal, kind: 'brief', said: text, basis: rests.basis });
    deps.events.enqueue({
      goal,
      kind: 'feature_note',
      summary: `feature #${feature} briefed your planner: ${oneLine(text)}`,
      payload: { feature, note: text },
      held: true,
    });
    deps.triggerCycle();
    feedRow(ctx, 'decided', `briefed #${goal}: ${oneLine(text)} — ${reason}`);
    return done({ briefed: goal, means: 'Its planner, its builders and their reviewers are handed it.' });
  },
});
