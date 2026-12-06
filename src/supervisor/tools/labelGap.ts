import { z } from 'zod';
import { checkGap, gapChoiceFields, gapLabelsText, settleGap } from '../../insights/labels.js';
import { toolSchema } from '../../mcp/schema.js';
import { declineOn } from '../declines.js';
import { labelDepsOf } from '../labelling.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './context.js';

// → docs/spec/25-insights.md#from-a-declined-plan

export const labelGap: SupervisorToolFactory = (ctx) => {
  const labels = labelDepsOf(ctx.deps);
  const list = gapLabelsText(labels, true);
  const schema = z.object({
    subject: z
      .string()
      .trim()
      .min(1)
      .describe(
        'A declined plan on your goal, as the wake message lists it: `plan:<id>` or `proof_plan:<goal>:<version>`.',
      ),
    ...gapChoiceFields(labels, true),
    reason: reasonField,
  });
  return {
    description:
      'Say what was missing when the operator turned down a plan on your goal, so the gaps can be counted. ' +
      `One gap label from the list (${list}) with one line saying what the operator knew that the plan did not, ` +
      'or a proposed label; `nothing-missing` when the decline was a judgement call, not missing knowledge. ' +
      'Labelling one again replaces its label.',
    inputSchema: toolSchema(schema),
    handler: (args) => {
      const parsed = parseArgs(ctx, 'label_gap', schema, args);
      if (!parsed.ok) return parsed.result;
      const { subject, reason, ...gap } = parsed.value;
      const { goal } = ctx.caller;
      const decline = declineOn(ctx.deps.store, goal, subject);
      if (decline === null) return refuse(ctx, 'label_gap', `${subject} is not a declined plan on #${goal}`);
      const by = `supervisor of #${goal}`;
      const checked = checkGap(labels, gap, by, true);
      if (!checked.ok) return refuse(ctx, 'label_gap', checked.error);
      const use = settleGap(labels, subject, goal, checked.value, by);
      feedRow(ctx, 'decided', `declined ${decline.what} (${subject}) labelled ${use.label}: ${use.line} — ${reason}`);
      return done({ subject, label: use.label, source: checked.value.source });
    },
  };
};
