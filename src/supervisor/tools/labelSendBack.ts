import { z } from 'zod';
import { checkChoice, labelChoiceFields, labelsText, settleChoice } from '../../insights/labels.js';
import { toolSchema } from '../../mcp/schema.js';
import { labelDepsOf } from '../labelling.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './context.js';

// → docs/spec/25-insights.md#labels

export const labelSendBack: SupervisorToolFactory = (ctx) => {
  const labels = labelDepsOf(ctx.deps);
  const list = labelsText(labels, 'send_back');
  const schema = z.object({
    sendBack: z.number().int().describe('The id of a send-back on your goal, as the wake message lists it.'),
    ...labelChoiceFields('send_back', list),
    reason: reasonField,
  });
  return {
    description:
      'Say why a send-back on your goal happened — the work came back for more — so the reasons can be counted. ' +
      `One label from the list (${list}) with one line saying what happened, or a proposed label. ` +
      'Labelling one again replaces its label.',
    inputSchema: toolSchema(schema),
    handler: (args) => {
      const parsed = parseArgs(ctx, 'label_send_back', schema, args);
      if (!parsed.ok) return parsed.result;
      const { sendBack: id, label, line, propose, reason } = parsed.value;
      const sendBack = ctx.deps.store.sendBacks.get(id);
      if (sendBack === null || sendBack.goal !== ctx.caller.goal)
        return refuse(ctx, 'label_send_back', `send-back ${id} is not one on #${ctx.caller.goal}`);
      const by = `supervisor of #${ctx.caller.goal}`;
      const checked = checkChoice(labels, 'send_back', { label, line, propose }, by);
      if (!checked.ok) return refuse(ctx, 'label_send_back', checked.error);
      const use = ctx.deps.store.labels.use({
        question: 'send_back',
        label: settleChoice(labels, checked.value),
        line: checked.value.line,
        goal: sendBack.goal,
        subject: `send_back:${id}`,
        by,
      });
      feedRow(ctx, 'decided', `send-back ${id} (${sendBack.kind}) labelled ${use.label}: ${use.line} — ${reason}`);
      return done({ sendBack: id, label: use.label });
    },
  };
};
