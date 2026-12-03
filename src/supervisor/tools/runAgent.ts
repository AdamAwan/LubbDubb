import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import { parseActions } from '../../dispatcher/actions.js';
import { issueBranch, openPrForIssue } from '../../dispatcher/issuePickup.js';
import { issueOriginRef } from '../../issueOrigins.js';
import { toolSchema } from '../../mcp/schema.js';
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

// → docs/spec/03-moves.md#free-moves

const schema = z.object({
  kind: z
    .enum(['code', 'desk'])
    .describe(
      '`code`: a worktree on the goal’s branch (read-only when readOnly); a `local` proof item runs here. ' +
        '`desk`: a scratch directory.',
    ),
  title: z.string().trim().min(1).describe('A short title for the worker, shown in the cockpit.'),
  brief: z.string().trim().min(1).describe('The worker’s prompt. It usually names a project skill to run.'),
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
    const { actions, rejected } = parseActions([runAction(ctx, parsed.value)]);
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

function preamble(goal: number, captures: string, id: string, checkout: string | null): string {
  return (
    `You are a worker gathering evidence for goal #${goal}, briefed by that goal's supervisor.\n\n` +
    '- When your brief asks you to check something, report what you found with the `evidence_record` tool, ' +
    'one call per thing checked, whether it passed or not.\n' +
    `- Save any screenshot or video under \`${join(captures, id)}\` (create it) and pass its name relative to ` +
    `\`${captures}\` (\`${id}/<file>\`) as \`capture\`. Give anything you start its own free port, never a fixed one.\n` +
    (checkout === null ? '' : `- Your checkout is of \`${checkout}\`.\n`) +
    '- End your turn normally when the brief is done; nobody is waiting on a reply in this session.\n\n' +
    '## Your brief\n\n'
  );
}

function runAction(ctx: SupervisorToolContext, args: z.output<typeof schema>): Record<string, unknown> {
  const { goal } = ctx.caller;
  const { store, config } = ctx.deps;
  const id = randomBytes(4).toString('hex');
  const world = store.world.getWorldBaseline();
  const issue = world?.issues.find((i) => i.number === goal) ?? null;
  const working = issue === null || world === null ? null : (openPrForIssue(issue, world.pullRequests)?.branch ?? null);
  const checkout =
    args.kind === 'desk'
      ? null
      : args.readOnly === true
        ? (working ?? config.defaultBranch)
        : (working ?? issueBranch(goal));
  const common = {
    title: args.title,
    prompt:
      preamble(goal, validationGoalDir(config.validationRoot, issueOriginRef('root', goal)), id, checkout) + args.brief,
    originRef: issueOriginRef('run', goal, id),
    originTitle: issue?.title ?? null,
    rule: 'supervisor-run',
    reason: args.reason,
  };
  if (checkout === null) return { type: 'dispatch_desk_agent', ...common };
  if (args.readOnly === true)
    return {
      type: 'dispatch_code_agent',
      branch: `run/issue/${goal}/${id}`,
      base: checkout,
      readOnly: true,
      ...common,
    };
  return { type: 'dispatch_code_agent', branch: checkout, ...common };
}
