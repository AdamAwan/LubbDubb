import { z } from 'zod';
import { checkGap, gapChoiceFields, NOTHING_MISSING, settleGap } from '../../insights/labels.js';
import { toolSchema } from '../../mcp/schema.js';
import { whoSays } from '../guidance/guidance.js';
import { labelDepsOf } from '../labelling.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from '../tools/context.js';
import { cameBackAfter, mendedCauses } from './causes.js';

// → docs/spec/step-ins.md#the-cause

const LINE_MAX = 300;

export const explainStepIn: SupervisorToolFactory = (ctx) => {
  const labels = labelDepsOf(ctx.deps);
  const schema = z.object({
    step_in: z.number().int().describe('The id of the step-in, as the wake message lists it.'),
    ...gapChoiceFields(labels, true),
    fix: z
      .object({
        how: z
          .enum(['suggested', 'notes', 'operator'])
          .describe(
            '`suggested`: you suggested the change to the ticket or document. `notes`: it is in your notes. ' +
              '`operator`: only the operator can close it, such as a source to connect or a fault in LubbDubb.',
          ),
        line: z
          .string()
          .trim()
          .min(1)
          .max(LINE_MAX)
          .describe('What you did, or what the operator has to, in one line.'),
      })
      .optional()
      .describe(`What was done so it is not needed again. Required unless the label is \`${NOTHING_MISSING}\`.`),
    reason: reasonField,
  });
  return {
    description:
      'Say why the operator had to step in, and what was done so they do not have to again. Fix the cause first: ' +
      'this records it and changes nothing. The operator reads it, and sees when the same cause comes back after ' +
      'you said it was fixed. Explaining one again replaces what you said.',
    inputSchema: toolSchema(schema),
    handler: (args) => {
      const parsed = parseArgs(ctx, 'explain_step_in', schema, args);
      if (!parsed.ok) return parsed.result;
      const { step_in: id, fix, reason, ...gap } = parsed.value;
      const { store } = ctx.deps;
      const stepIn = store.stepIns.get(id);
      if (stepIn === null || stepIn.owner !== ctx.caller.goal)
        return refuse(ctx, 'explain_step_in', `step-in ${id} is not one of yours to explain`);
      const by = whoSays(ctx.deps, ctx.caller.goal);
      const checked = checkGap(labels, gap, by, true);
      if (!checked.ok) return refuse(ctx, 'explain_step_in', checked.error);
      const nothing = checked.value.choice.label === NOTHING_MISSING;
      if (nothing && fix !== undefined)
        return refuse(ctx, 'explain_step_in', `"${NOTHING_MISSING}" takes no fix: there was nothing to fix`);
      if (!nothing && fix === undefined)
        return refuse(ctx, 'explain_step_in', 'say with `fix` what was done so the operator is not needed again');
      const use = settleGap(labels, stepIn.subject, stepIn.goal, checked.value, by);
      store.stepIns.fix(id, fix ?? null);
      const back = cameBackAfter(store, mendedCauses(store), stepIn);
      feedRow(ctx, 'decided', `why the operator stepped in: ${use.label}, ${use.line} — ${reason}`);
      return done({
        step_in: id,
        label: use.label,
        source: checked.value.source,
        ...(back === null
          ? {}
          : {
              cameBack: `This same cause was said to be fixed at ${back}. That did not hold: fix it somewhere it will.`,
            }),
      });
    },
  };
};
