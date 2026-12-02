import { z } from 'zod';
import { issueOriginRef } from '../../issueOrigins.js';
import { toolSchema } from '../../mcp/schema.js';
import type { GoalEvidence } from '../../types.js';
import { provenShortfalls } from '../verdict.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './context.js';

// → docs/spec/04-post-merge.md#the-verdict

const schema = z.object({
  outcome: z.enum(['proven', 'not_proven', 'regressed']),
  summary: z.string().trim().min(1).describe('What the evidence shows, for the operator signing it off.'),
  reason: reasonField,
});

const OUTCOME_SAID = { proven: 'proven', not_proven: 'not proven', regressed: 'regressed' } as const;

function evidenceLine(e: GoalEvidence): string {
  const where = e.environment === null ? '' : ` on ${e.environment}`;
  return `- ${e.item}${where}: ${e.verdict}, seen ${e.seen} — ${e.summary} (${e.createdAt})`;
}

export const verdictPropose: SupervisorToolFactory = (ctx) => ({
  description:
    "Propose your goal's verdict. `proven` is refused unless every item of the accepted proof plan has passing " +
    'evidence, and every watch item saw the changed path run. A verdict closes nothing: the operator signs it off.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'verdict_propose', schema, args);
    if (!parsed.ok) return parsed.result;
    const { outcome, summary, reason } = parsed.value;
    const { deps, caller } = ctx;
    const goal = caller.goal;
    const evidence = deps.store.supervisor.listEvidence(goal);
    if (outcome === 'proven') {
      const short = provenShortfalls({
        plan: deps.store.supervisor.newestProofPlan(goal),
        evidence,
        watchStartedAt: deps.store.supervisor.get(goal)?.watchStartedAt ?? null,
      });
      if (short.length > 0) return refuse(ctx, 'verdict_propose', `proven needs evidence: ${short.join('; ')}`);
    }
    const said = OUTCOME_SAID[outcome];
    const detail = [
      `The supervisor proposes that #${goal} is ${said}.`,
      '',
      summary,
      '',
      evidence.length === 0 ? 'No evidence was recorded.' : 'Evidence:',
      ...evidence.map(evidenceLine),
    ].join('\n');
    const humanTasks = deps.store.humanTasks;
    const originRef = issueOriginRef('root', goal);
    const recorded = humanTasks.recordHumanTask({
      kind: 'outcome',
      title: `Sign off the verdict on #${goal}: ${said}`,
      detail,
      originRef,
      agentId: null,
      taskId: null,
    });
    const task =
      !recorded.created && recorded.task.status !== 'open'
        ? (humanTasks.reopenHumanTask(recorded.task.id, detail) ?? recorded.task)
        : recorded.task;
    for (const older of humanTasks.listHumanTasksOfKind('outcome'))
      if (older.originRef === originRef && older.id !== task.id && older.status === 'open')
        humanTasks.settleHumanTask(older.id, 'declined', 'A newer verdict was proposed.');
    feedRow(ctx, 'decided', `verdict ${said}: ${summary} — ${reason}`);
    return done({ outcome, task: task.id });
  },
});
