import { z } from 'zod';
import { openPrForIssue } from '../../dispatcher/issuePickup.js';
import { toolSchema } from '../../mcp/schema.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './context.js';

// → docs/spec/37-the-local-queue.md#the-entry

const schema = z.object({
  items: z
    .array(z.string().trim().min(1))
    .optional()
    .describe('The `local` proof plan items to run, by id. Leave out to run every `local` item.'),
  reason: reasonField,
});

export const localQueueAdd: SupervisorToolFactory = (ctx) => ({
  description:
    'Ask for your goal to be tested on the machine’s one local environment. It joins the local queue, which the ' +
    'environment supervisor puts in order; the harness runs it on your open pull request’s branch with the ' +
    'integration branch merged in, or on the integration branch once your work has merged. Each item’s reading ' +
    'reaches you as an `evidence` event, and the run’s end as a `local_queue` event. Asking again while it waits ' +
    'updates the items and keeps its place.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'local_queue_add', schema, args);
    if (!parsed.ok) return parsed.result;
    const { goal } = ctx.caller;
    const { store, config } = ctx.deps;
    if (!config.localQueue.on)
      return refuse(
        ctx,
        'local_queue_add',
        'the local queue is off here (localQueue.on); run a `local` item with run_agent { readOnly: true }',
      );
    const local = (store.supervisor.newestProofPlan(goal)?.items ?? []).filter((i) => i.kind === 'local');
    const asked = parsed.value.items ?? [];
    const unknown = asked.filter((id) => !local.some((i) => i.id === id));
    if (unknown.length > 0)
      return refuse(ctx, 'local_queue_add', `your proof plan has no \`local\` item ${unknown.join(', ')}`);
    const world = store.world.getWorldBaseline();
    const issue = world?.issues.find((i) => i.number === goal) ?? null;
    const branch =
      issue === null || world === null ? null : (openPrForIssue(issue, world.pullRequests)?.branch ?? null);
    const { entry, created } = ctx.deps.localQueue().request({
      goal,
      kind: 'test',
      items: asked,
      ref: branch ?? config.defaultBranch,
      askedBy: 'supervisor',
      why: parsed.value.reason,
    });
    feedRow(ctx, 'action', `${created ? 'queued' : 'updated'} a local run on ${entry.ref} — ${parsed.value.reason}`);
    return done({ entry: entry.id, status: entry.status, position: entry.position, ref: entry.ref });
  },
});
