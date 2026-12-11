import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { prState } from '../../pr/prHealth.js';
import { prGoals } from '../sources.js';
import type { PullRequest } from '../../types.js';
import {
  done,
  feedRow,
  parseArgs,
  reasonField,
  refuse,
  type SupervisorToolContext,
  type SupervisorToolFactory,
} from './context.js';

// → docs/spec/42-previews.md#the-decision

const schema = z.object({
  pr: z.number().int().positive().describe('The pull request it is for: one of your goal’s open pull requests.'),
  worth: z.boolean().describe('true to preview it on the local environment, false not to.'),
  show: z
    .string()
    .trim()
    .max(600)
    .optional()
    .describe('For a yes: what to show, in a sentence or two — the pages, the flow, the states worth a screenshot.'),
  reason: reasonField.describe(
    'Required. One line for the operator: why it is, or is not, worth previewing. The feed and the goal page show it.',
  ),
});

type Args = z.output<typeof schema>;

function openPr(ctx: SupervisorToolContext, number: number): PullRequest | null {
  const { store } = ctx.deps;
  const world = store.world.getWorldBaseline();
  const goalOf = prGoals(store, world ?? { issues: [] });
  const pr = (world?.pullRequests ?? []).find((p) => p.number === number && prState(p) === 'open');
  return pr !== undefined && goalOf(number) === ctx.caller.goal ? pr : null;
}

/** Asks the local queue for a yes, or says why it is not run. */
function runFor(
  ctx: SupervisorToolContext,
  pr: PullRequest,
  args: Args,
): { entry: string | null; skipped: string | null } {
  if (!args.worth) return { entry: null, skipped: null };
  if (!ctx.deps.config.localQueue.on)
    return { entry: null, skipped: 'the local queue is off here (localQueue.on), so nothing runs it' };
  const { entry } = ctx.deps.localQueue().request({
    goal: ctx.caller.goal,
    kind: 'preview',
    items: [],
    ref: pr.branch,
    askedBy: 'supervisor',
    why: `preview #${pr.number}: ${args.reason}`,
  });
  return { entry: entry.id, skipped: null };
}

export const previewDecide: SupervisorToolFactory = (ctx) => ({
  description:
    'Decide whether an open pull request of your goal is worth previewing: run from a checkout on the local ' +
    'environment for screenshots and a video, for whoever reviews and describes it. This is separate from the ' +
    `proof plan and proves nothing. Use the project’s \`${ctx.deps.config.supervisor.previewSkill}\` skill to decide where it has one; otherwise ` +
    'preview a change a person can see or click through, and skip one with nothing to see or whose changed path ' +
    'needs something the local environment cannot run. A yes joins the local queue. Decide again after a push ' +
    'only if it changed what a person would see.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'preview_decide', schema, args);
    if (!parsed.ok) return parsed.result;
    const { pr: number, worth, reason } = parsed.value;
    const pr = openPr(ctx, number);
    if (pr === null) return refuse(ctx, 'preview_decide', `#${number} is not one of your goal’s open pull requests`);
    const { entry, skipped } = runFor(ctx, pr, parsed.value);
    const preview = ctx.deps.store.localQueue.previews.record({
      goal: ctx.caller.goal,
      pr: number,
      head: pr.headSha ?? null,
      worth,
      why: reason,
      show: worth ? (parsed.value.show ?? '') || null : null,
      entry,
      skipped,
    });
    const notRun = skipped === null ? '' : ` (not run: ${skipped})`;
    feedRow(ctx, 'action', `preview #${number}: ${worth ? 'yes' : 'no'} — ${reason}${notRun}`);
    return done({ preview: preview.id, entry, ...(skipped === null ? {} : { notRun: skipped }) });
  },
});
