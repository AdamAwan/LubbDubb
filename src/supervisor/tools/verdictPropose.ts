import { z } from 'zod';
import { issueOriginRef } from '../../issueOrigins.js';
import { toolSchema } from '../../mcp/schema.js';
import type { GoalEvidence, ProofLooksFor, ProofPlan } from '../../types.js';
import { looksFor } from '../proofPlans.js';
import {
  OUTCOME_SAID,
  provenShortfalls,
  reception,
  verdictTitle,
  VERDICT_SUPERSEDED,
  type Reception,
} from '../verdict.js';
import { settleHumanTask } from '../../humanTaskSettle.js';
import {
  done,
  feedRow,
  parseArgs,
  reasonField,
  refuse,
  type SupervisorToolContext,
  type SupervisorToolFactory,
} from './context.js';

// → docs/spec/post-merge.md#the-verdict

const schema = z.object({
  outcome: z.enum(['proven', 'not_proven', 'regressed']),
  summary: z.string().trim().min(1).describe('What the evidence shows, for the operator signing it off.'),
  reason: reasonField,
});

const RECEPTION_SAID: Record<Reception, string> = {
  met: 'usage met expectations',
  below: 'usage below expectations',
  unknown: 'usage not yet known',
  unmeasured: 'usage not measured',
};

const LOOKS_FOR_HEAD: Record<ProofLooksFor, string> = {
  harm: 'Harm — did anything go wrong:',
  effect: 'Effect — did it do the good it should:',
  usage: 'Usage — is it used:',
};

function evidenceLine(e: GoalEvidence): string {
  const where = e.environment === null ? '' : ` on ${e.environment}`;
  return `- ${e.item}${where}: ${e.verdict}, seen ${e.seen} — ${e.summary} (${e.createdAt})`;
}

function evidenceSections(plan: ProofPlan | null, evidence: readonly GoalEvidence[]): string[] {
  if (evidence.length === 0) return ['No evidence recorded.'];
  const lens = new Map((plan?.items ?? []).map((item) => [item.id, looksFor(item)]));
  const out: string[] = [];
  for (const key of ['effect', 'usage', 'harm'] as const) {
    const rows = evidence.filter((e) => (lens.get(e.item) ?? 'harm') === key);
    if (rows.length > 0) out.push('', LOOKS_FOR_HEAD[key], ...rows.map(evidenceLine));
  }
  return out.slice(1);
}

function goalTitle(ctx: SupervisorToolContext, goal: number): string | null {
  const { store } = ctx.deps;
  const open = store.world.getWorldBaseline()?.issues.find((i) => i.number === goal)?.title;
  return open ?? store.tickets.readTrackerItems([goal])[0]?.title ?? null;
}

export const verdictPropose: SupervisorToolFactory = (ctx) => ({
  description:
    "Propose your goal's verdict. `proven` is refused unless every harm and effect item of the accepted proof plan " +
    'has passing evidence, every usage item has a pass or fail reading, and every watch item saw the changed path ' +
    'run. The operator is told whether usage met expectations. A verdict closes nothing: the operator signs it off, unless they let verdicts of this kind of work go, when a proven one signs itself off and the result says so.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'verdict_propose', schema, args);
    if (!parsed.ok) return parsed.result;
    const { outcome, summary, reason } = parsed.value;
    const { deps, caller } = ctx;
    const goal = caller.goal;
    const evidence = deps.store.supervisor.listEvidence(goal);
    const plan = deps.store.supervisor.newestProofPlan(goal);
    if (outcome === 'proven') {
      const short = provenShortfalls({
        plan,
        evidence,
        watchStartedAt: deps.store.supervisor.get(goal)?.watchStartedAt ?? null,
      });
      if (short.length > 0) return refuse(ctx, 'verdict_propose', `proven needs evidence: ${short.join('; ')}`);
    }
    const said = OUTCOME_SAID[outcome];
    const usage = RECEPTION_SAID[reception(plan, evidence)];
    const title = goalTitle(ctx, goal);
    const named = title === null ? `#${goal}` : `#${goal} “${title}”`;
    const detail = [
      `The supervisor proposes that ${named} is ${said}; ${usage}.`,
      '',
      summary,
      '',
      ...evidenceSections(plan, evidence),
    ].join('\n');
    const humanTasks = deps.store.humanTasks;
    const originRef = issueOriginRef('root', goal);
    const recorded = humanTasks.recordHumanTask({
      kind: 'outcome',
      title: verdictTitle(named, outcome, usage),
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
        humanTasks.settleHumanTask(older.id, 'declined', VERDICT_SUPERSEDED);
    feedRow(ctx, 'decided', `verdict ${said}, ${usage}: ${summary} — ${reason}`);
    const signedBy = letVerdictGo(ctx, goal, outcome, task.id);
    return done({ outcome, usage, task: task.id, ...(signedBy === null ? {} : { signedOffBy: signedBy }) });
  },
});

/** A proven verdict signs itself off where its kind's switch says so; a regressed one takes the switch back. → docs/spec/autonomy.md#the-verdict */
function letVerdictGo(
  ctx: SupervisorToolContext,
  goal: number,
  outcome: keyof typeof OUTCOME_SAID,
  taskId: string,
): string | null {
  const { autonomy, store } = ctx.deps;
  if (outcome === 'regressed') {
    const kind = autonomy.kindOf(goal);
    if (kind !== null) autonomy.takeBack(kind, 'verdict', `#${goal}'s verdict is regressed`);
    return null;
  }
  const letGo = outcome === 'proven' ? autonomy.letGo(goal, 'verdict') : null;
  if (letGo === null) return null;
  const settled = settleHumanTask(store, { id: taskId, status: 'done', note: letGo.authority });
  if (!settled.ok) return null;
  autonomy.recordPass({
    kind: letGo.kind,
    signOff: 'verdict',
    goal,
    ref: `human_task:${taskId}:${settled.task.resolvedAt ?? settled.task.updatedAt}`,
    note: letGo.authority,
  });
  feedRow(ctx, 'decided', `verdict signed off: ${letGo.authority}`);
  return letGo.authority;
}
