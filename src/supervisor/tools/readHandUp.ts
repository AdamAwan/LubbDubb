import { z } from 'zod';
import { issueOriginRef } from '../../issueOrigins.js';
import { toolSchema } from '../../mcp/schema.js';
import { conditionRefusal, conditionText, readLabel } from '../../sources/condition.js';
import type { ReadCondition, StandingRead } from '../../types.js';
import { liveFeatureOf } from '../feature/features.js';
import {
  done,
  feedRow,
  parseArgs,
  reasonField,
  refuse,
  type SupervisorToolContext,
  type SupervisorToolFactory,
} from './context.js';
import { conditionField, deliverField } from './standingReadTools.js';

// → docs/spec/26-source-reads.md#handing-a-read-up

const schema = z.object({
  id: z.number().int().describe('Your standing read to hand up.'),
  condition: conditionField.optional().describe('Its condition from now on; left out, it keeps its own.'),
  deliver: deliverField.optional(),
  reason: reasonField,
});

function signedOff(ctx: SupervisorToolContext): boolean {
  const originRef = issueOriginRef('root', ctx.caller.goal);
  return ctx.deps.store.humanTasks
    .listHumanTasksOfKind('outcome')
    .some((t) => t.originRef === originRef && t.status === 'done');
}

/** A proof read is a report delivered `next`; handed up, it is news only when its check fails. */
function conditionAfter(read: StandingRead, given: ReadCondition | undefined): ReadCondition {
  if (given !== undefined) return given;
  return read.proofItem !== null ? { kind: 'verdict', is: 'fail' } : read.condition;
}

export const readHandUp: SupervisorToolFactory = (ctx) => ({
  description:
    'Hand one of your standing reads up to your feature’s supervisor, once your verdict is signed off: ongoing ' +
    'health has no end, and your goal does. It runs past your maximum watch until the feature stops it or retires. ' +
    'A proof read stops recording evidence and, unless you give a condition, is news when its check fails.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'read_hand_up', schema, args);
    if (!parsed.ok) return parsed.result;
    const { id, deliver, reason } = parsed.value;
    const { deps, caller } = ctx;
    const read = deps.store.reads.getStanding(id);
    if (read === null || read.owner !== caller.goal)
      return refuse(ctx, 'read_hand_up', `you hold no standing read #${String(id)}`);
    if (read.status !== 'active') return refuse(ctx, 'read_hand_up', `standing read #${String(id)} is ${read.status}`);
    if (!signedOff(ctx)) return refuse(ctx, 'read_hand_up', 'your verdict is not signed off yet');
    const feature = liveFeatureOf(deps, caller.goal);
    if (feature === null) return refuse(ctx, 'read_hand_up', 'your goal has no live feature supervisor to take it');
    const condition = conditionAfter(read, parsed.value.condition as ReadCondition | undefined);
    const why = conditionRefusal(condition, deps.reads.script(read.spec), read.prompt);
    if (why !== null) return refuse(ctx, 'read_hand_up', why);
    deps.store.reads.changeStanding(id, {
      owner: feature,
      handedFrom: caller.goal,
      untilAt: null,
      condition,
      deliver: deliver ?? (read.proofItem !== null ? 'wake' : read.deliver),
      proofItem: null,
    });
    feedRow(
      ctx,
      'decided',
      `read_hand_up #${String(id)} ${readLabel(read.spec)} to #${String(feature)}, ${conditionText(condition)} — ${reason}`,
    );
    return done({ read: id, owner: feature });
  },
});
