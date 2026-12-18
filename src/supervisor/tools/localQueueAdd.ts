import { z } from 'zod';
import { goalPullRequests, queueRefFor } from '../../localQueue/goalPrs.js';
import { toolSchema } from '../../mcp/schema.js';
import {
  done,
  feedRow,
  parseArgs,
  reasonField,
  refuse,
  type SupervisorToolContext,
  type SupervisorToolFactory,
} from './context.js';

// → docs/spec/local-queue.md#the-entry

const schema = z.object({
  items: z
    .array(z.string().trim().min(1))
    .optional()
    .describe('The `local` proof plan items to run, by id. Leave out to run every `local` item.'),
  pr: z
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      'Which of your goal’s open pull requests to test on, by number. Needed when it has more than one and the ' +
        'items do not name their branch.',
    ),
  reason: reasonField,
});

type Chosen = { ok: true; ref: string; pr: number | null; moved: string | null } | { ok: false; why: string };

/** The branch the items run on, refused rather than guessed. → docs/spec/local-queue.md#which-branch */
function chosenRef(ctx: SupervisorToolContext, asked: readonly string[], pr: number | null): Chosen {
  const { goal } = ctx.caller;
  const { store, config } = ctx.deps;
  const local = (store.supervisor.newestProofPlan(goal)?.items ?? []).filter((i) => i.kind === 'local');
  if (local.length === 0)
    return { ok: false, why: 'your proof plan has no `local` item, so there is nothing to run on the branch' };
  const unknown = asked.filter((id) => !local.some((i) => i.id === id));
  if (unknown.length > 0) return { ok: false, why: `your proof plan has no \`local\` item ${unknown.join(', ')}` };
  const resolved = queueRefFor({
    goal,
    items: asked.length === 0 ? local : local.filter((i) => asked.includes(i.id)),
    pr,
    prs: goalPullRequests(store, goal, store.world.getWorldBaseline()),
    landings: store.environments.listGoalLandings(),
    integrationBranch: config.defaultBranch,
  });
  if (!resolved.ok) return resolved;
  const open = store.localQueue.openForGoal(goal, 'test');
  if (open !== null && open.status === 'running' && open.ref !== resolved.ref)
    return {
      ok: false,
      why: `your goal's test entry is running on \`${open.ref}\` now; a goal has one at a time, so ask for \`${resolved.ref}\` once it has ended`,
    };
  const moved = open !== null && open.status === 'queued' && open.ref !== resolved.ref ? open.ref : null;
  return { ...resolved, moved };
}

function checkLine(ref: string, pr: number | null, moved: string | null): string {
  const what =
    pr === null ? ', the integration branch, because the work has landed there' : `, pull request #${pr}'s branch`;
  const from = moved === null ? '' : ` Your queued entry was on \`${moved}\` and now runs here instead.`;
  return `It runs on \`${ref}\`${what}.${from} If that is not the branch you meant, ask again with \`pr\` while it is still queued.`;
}

export const localQueueAdd: SupervisorToolFactory = (ctx) => ({
  description:
    'Ask for your goal to be tested on the machine’s one local environment. It joins the local queue, which the ' +
    'environment supervisor puts in order; the harness runs it on a pull request’s branch with the integration ' +
    'branch merged in, or on the integration branch once that work has landed. With more than one open pull ' +
    'request, name one with `pr`, or have the items name their `branch` in the proof plan; it refuses rather than ' +
    'guess. The reply carries the `ref` it will run on: check it is the branch you meant. Each item’s reading ' +
    'reaches you as an `evidence` event, and the run’s end as a `local_queue` event. Asking again while it waits ' +
    'updates the items, the branch and keeps its place; while one runs, asking for another branch is refused.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'local_queue_add', schema, args);
    if (!parsed.ok) return parsed.result;
    const { goal } = ctx.caller;
    if (!ctx.deps.config.localQueue.on)
      return refuse(
        ctx,
        'local_queue_add',
        'the local queue is off here (localQueue.on); run a `local` item with run_agent { readOnly: true }',
      );
    const asked = parsed.value.items ?? [];
    const resolved = chosenRef(ctx, asked, parsed.value.pr ?? null);
    if (!resolved.ok) return refuse(ctx, 'local_queue_add', resolved.why);
    const { moved } = resolved;
    const { entry, created } = ctx.deps.localQueue().request({
      goal,
      kind: 'test',
      items: asked,
      ref: resolved.ref,
      askedBy: 'supervisor',
      why: parsed.value.reason,
    });
    feedRow(ctx, 'action', `${created ? 'queued' : 'updated'} a local run on ${entry.ref} — ${parsed.value.reason}`);
    return done({
      entry: entry.id,
      status: entry.status,
      position: entry.position,
      ref: entry.ref,
      pr: resolved.pr,
      check: checkLine(entry.ref, resolved.pr, moved),
    });
  },
});
