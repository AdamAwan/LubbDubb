import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import { parseActions } from '../../dispatcher/actions.js';
import { issueBranch } from '../../dispatcher/issuePickup.js';
import { issueOriginRef } from '../../issueOrigins.js';
import { partBranch, partIsHuman } from '../../plans/parts.js';
import { goalPullRequests, openPrChoice } from '../../localQueue/goalPrs.js';
import { toolSchema } from '../../mcp/schema.js';
import type { WorldSnapshot } from '../../types.js';
import { validationGoalDir } from '../../validation/resources.js';
import {
  done,
  feedRow,
  parseArgs,
  reasonField,
  refuse,
  type SupervisorToolContext,
  type SupervisorToolFactory,
} from './context.js';
import { pickRoomRefusal } from './picks.js';

// → docs/spec/moves.md#free-moves

const schema = z.object({
  kind: z
    .enum(['code', 'desk'])
    .describe(
      '`code`: a worktree on the branch of one of your goal’s open pull requests (read-only when readOnly). ' +
        '`desk`: a scratch directory.',
    ),
  title: z.string().trim().min(1).describe('A short title for the worker, shown in the cockpit.'),
  brief: z.string().trim().min(1).describe('The worker’s prompt. It usually names a project skill to run.'),
  pr: z
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      'For a `code` worker, which of your goal’s open pull requests to check out, by number. Needed when it has ' +
        'more than one.',
    ),
  readOnly: z.boolean().optional().describe('For a `code` worker, a read-only checkout.'),
  reason: reasonField,
});

export const runAgent: SupervisorToolFactory = (ctx) => ({
  description:
    'A move of your own: dispatch one worker with your brief, under the rule supervisor-run, whose tools ' +
    'include evidence_record. Ranked and cut to headroom with every other move.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'run_agent', schema, args);
    if (!parsed.ok) return parsed.result;
    const full = pickRoomRefusal(ctx);
    if (full !== null) return refuse(ctx, 'run_agent', full);
    const world = ctx.deps.store.world.getWorldBaseline();
    const checkout = checkoutFor(ctx, parsed.value, world);
    if (!checkout.ok) return refuse(ctx, 'run_agent', checkout.why);
    const { actions, rejected } = parseActions([runAction(ctx, parsed.value, checkout, world)]);
    const action = actions[0];
    if (action === undefined) return refuse(ctx, 'run_agent', rejected[0]?.error ?? 'the worker could not be built');
    const { goal } = ctx.caller;
    const { reason, title } = parsed.value;
    const pick = ctx.deps.store.supervisor.addPick({
      goal,
      key: null,
      action,
      note: null,
      reason,
      wakeId: ctx.caller.wakeId,
    });
    feedRow(ctx, 'action', `run a worker: ${title} — ${reason}`);
    ctx.deps.triggerCycle();
    return done({ picked: pick.id, origin: 'originRef' in action ? action.originRef : null });
  },
});

type Resolved = { branch: string | null; pr: number | null };
type Checkout = ({ ok: true } & Resolved) | { ok: false; why: string };

/**
 * The branch a `code` worker checks out: the pull request named, else the goal's only open one. Never a guess
 * between several, and never `issue/<n>` for a goal with a plan unless its parts are on that branch.
 */
function checkoutFor(ctx: SupervisorToolContext, args: z.output<typeof schema>, world: WorldSnapshot | null): Checkout {
  const { goal } = ctx.caller;
  const { store, config } = ctx.deps;
  if (args.kind === 'desk') {
    if (args.pr !== undefined) return { ok: false, why: 'a `desk` worker has no checkout; name `pr` for a `code` one' };
    return { ok: true, branch: null, pr: null };
  }
  const choice = openPrChoice(goalPullRequests(store, goal, world), args.pr ?? null);
  if (choice !== null) return choice.ok ? { ok: true, branch: choice.ref, pr: choice.pr } : choice;
  if (args.readOnly === true) return { ok: true, branch: config.defaultBranch, pr: null };
  const flat = issueBranch(goal);
  const plan = store.plans.getPlanByOrigin(issueOriginRef('root', goal));
  const parts = plan === null ? [] : store.plans.listPlanParts(plan.id).filter((p) => !partIsHuman(p));
  const onFlat = parts.length > 0 && parts.every((p) => (p.branch ?? partBranch(goal, p.slug)) === flat);
  if (plan !== null && plan.status !== 'abandoned' && !onFlat)
    return {
      ok: false,
      why:
        `your goal has a plan, so its work is on its parts' branches, and none has an open pull request; ` +
        `a part's work is its plan-part move, and a read-only worker checks out ${config.defaultBranch}`,
    };
  return { ok: true, branch: flat, pr: null };
}

function preamble(goal: number, captures: string, id: string, checkout: Resolved): string {
  const { branch, pr } = checkout;
  return (
    `You are a worker gathering evidence for goal #${goal}, briefed by that goal's supervisor.\n\n` +
    '- When your brief asks you to check something, report what you found with the `evidence_record` tool, ' +
    'one call per thing checked, whether it passed or not.\n' +
    `- Save any screenshot or video under \`${join(captures, id)}\` (create it) and pass its name relative to ` +
    `\`${captures}\` (\`${id}/<file>\`) as \`capture\`. Give anything you start its own free port, never a fixed one.\n` +
    (branch === null
      ? ''
      : `- Your checkout is of \`${branch}\`${pr === null ? '' : `, pull request #${pr}'s branch`}.\n`) +
    '- End your turn normally when the brief is done; nobody is waiting on a reply in this session.\n\n' +
    '## Your brief\n\n'
  );
}

function runAction(
  ctx: SupervisorToolContext,
  args: z.output<typeof schema>,
  checkout: Resolved,
  world: WorldSnapshot | null,
): Record<string, unknown> {
  const { goal } = ctx.caller;
  const { config } = ctx.deps;
  const id = randomBytes(4).toString('hex');
  const issue = world?.issues.find((i) => i.number === goal) ?? null;
  const common = {
    title: args.title,
    prompt:
      preamble(goal, validationGoalDir(config.validationRoot, issueOriginRef('root', goal)), id, checkout) + args.brief,
    originRef: issueOriginRef('run', goal, id),
    originTitle: issue?.title ?? null,
    rule: 'supervisor-run',
    reason: args.reason,
  };
  if (checkout.branch === null) return { type: 'dispatch_desk_agent', ...common };
  if (args.readOnly === true)
    return {
      type: 'dispatch_code_agent',
      branch: `run/issue/${goal}/${id}`,
      base: checkout.branch,
      readOnly: true,
      ...common,
    };
  return { type: 'dispatch_code_agent', branch: checkout.branch, ...common };
}
