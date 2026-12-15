import { z } from 'zod';
import { issueOriginId } from '../../issueOrigins.js';
import { interfaceChanges } from '../../plans/interfaces.js';
import { issueOrigin } from '../../plans/planning.js';
import { padOriginFor } from '../../scratch/pad.js';
import { toolError } from '../protocol.js';
import { toolSchema } from '../schema.js';
import type { ToolFactory } from './context.js';

// → docs/spec/planning.md#the-prototype-and-the-interfaces

export const planPrototype: ToolFactory = ({ deps, task, ok }) => ({
  description:
    "Read the planner's prototype of the whole change your part belongs to, the interfaces the parts meet on, " +
    'and every change a sibling part has recorded to them since. The prototype is a rough diff with no tests: ' +
    'a guide to the shape, not code to copy.',
  inputSchema: toolSchema(z.object({})),
  handler: () => {
    const part = issueOriginId('part', task.originRef);
    if (part === null)
      return toolError(
        `plan_prototype is for an agent building one part of a plan. This task's origin is ` +
          `${task.originRef ?? '(none)'}, which is not a part.`,
      );
    const plan = deps.store.plans.getPlanByOrigin(issueOrigin(part.issueNumber));
    if (plan === null) return toolError(`Issue #${part.issueNumber} has no plan.`);
    const prototype = deps.store.plans.getPlanPrototype(plan.id);
    const pad = padOriginFor(task.originRef);
    const changes = pad === null ? [] : interfaceChanges(deps.store.scratch.listScratchEntries(pad));
    return ok({
      part: part.id,
      interfaces: plan.interfaces ?? [],
      prototype,
      ...(prototype === null ? { note: 'The planner handed in no prototype for this plan.' } : {}),
      changes: changes.map((e) => ({ at: e.createdAt, by: e.authorOriginRef, note: e.note })),
    });
  },
});
