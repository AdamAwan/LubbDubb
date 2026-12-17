import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { issueOriginRef } from '../../issueOrigins.js';
import type { ProofItem } from '../../types.js';
import { featureReadRefusal } from '../proofReads.js';
import { openProofPlanCards, proofPlanProblems, proofPlanPrompt } from '../proofPlans.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './context.js';

// → docs/spec/post-merge.md#the-proof-plan

const item = z.object({
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]*$/)
    .describe('A short slug, unique in the plan.'),
  kind: z
    .enum(['local', 'test', 'watch'])
    .describe(
      '`local`: run once on the goal’s branch before merge, the app started from a checkout. ' +
        '`test`: run once after release. `watch`: read repeatedly.',
    ),
  looksFor: z
    .enum(['harm', 'effect', 'usage'])
    .describe(
      '`harm`: something going wrong (errors, failures, slowness) stays normal. `effect`: the good the change ' +
        'should do is seen (the failure it fixes stopped, the step got faster, more people finish). `usage`: how ' +
        'much the changed thing is used (runs, distinct users), against what passWhen expects; always a watch.',
    ),
  what: z.string().trim().min(1).describe('What is being shown, in one sentence.'),
  how: z
    .string()
    .trim()
    .min(1)
    .describe(
      'The project skill or script that shows it. A watch item may instead name your feature’s standing read ' +
        'of a check script, as `read:#<id>`, rather than inventing its own.',
    ),
  passWhen: z.string().trim().min(1).describe('What counts as a pass.'),
  seenWhen: z.string().optional().describe('What counts as the changed path having run. Required for a `watch`.'),
  environment: z
    .string()
    .optional()
    .describe('Where, when the project has more than one environment. Never on a `local` item.'),
  branch: z
    .string()
    .optional()
    .describe(
      'A `local` item only, when your goal has more than one pull request: the branch of the pull request whose ' +
        'work it tests. The harness queues it on the integration branch only once that pull request has landed.',
    ),
});

const schemaFor = (skill: string) =>
  z.object({
    items: z.array(item).min(1),
    doneWhen: z.string().trim().min(1).describe('When the goal counts as proven, in one sentence.'),
    cannotCheck: z
      .string()
      .optional()
      .describe(
        `What this plan cannot check, and why. Required when the project has no \`${skill}\` skill, so the ` +
          'operator knows what a generic plan leaves unproven.',
      ),
    reason: reasonField,
  });

function cleanItem(raw: z.output<typeof item>): ProofItem {
  const seenWhen = raw.seenWhen?.trim();
  const environment = raw.environment?.trim();
  const branch = raw.branch?.trim();
  return {
    id: raw.id,
    kind: raw.kind,
    looksFor: raw.looksFor,
    what: raw.what,
    how: raw.how,
    passWhen: raw.passWhen,
    ...(seenWhen ? { seenWhen } : {}),
    ...(environment ? { environment } : {}),
    ...(branch ? { branch } : {}),
  };
}

export const proofPlanWrite: SupervisorToolFactory = (ctx) => {
  const skill = ctx.deps.config.supervisor.proofPlanSkill;
  const schema = schemaFor(skill);
  return {
    description:
      "Propose your goal's proof plan: what must be shown on its branch before merge and once it is released, " +
      'and how. Look for good as well as harm: at least one item must look for the effect the change should ' +
      'have or how much it is used. A new call is a new version, and only the newest counts. The operator accepts it or sends it back, unless they let proof plans of this kind of work go: then it is accepted as written, and the result says so.',
    inputSchema: toolSchema(schema),
    handler: (args) => {
      const parsed = parseArgs(ctx, 'proof_plan_write', schema, args);
      if (!parsed.ok) return parsed.result;
      const items = parsed.value.items.map(cleanItem);
      const { deps, caller } = ctx;
      const problems = [
        ...proofPlanProblems(items),
        ...items.flatMap((i) => featureReadRefusal(deps, caller.goal, i) ?? []),
      ];
      if (problems.length > 0) return refuse(ctx, 'proof_plan_write', problems.join('; '));
      const cannotCheck = parsed.value.cannotCheck?.trim() || null;
      if (cannotCheck === null && !deps.skills.has(skill))
        return refuse(
          ctx,
          'proof_plan_write',
          `this project has no ${skill} skill, so the plan is generic: say in cannotCheck what it cannot check, and why`,
        );
      const goal = caller.goal;
      const older = openProofPlanCards(deps.store.escalations.listOpenEscalations(), goal);
      const plan = deps.store.supervisor.writeProofPlan({ goal, items, doneWhen: parsed.value.doneWhen, cannotCheck });
      for (const card of older)
        deps.escalations.dismiss(card.id, `Superseded by version ${plan.version} of the proof plan.`);
      const letGo = deps.autonomy.letGo(goal, 'proof_plan');
      if (letGo !== null) {
        deps.store.supervisor.setProofPlanStatus(goal, plan.version, 'accepted', letGo.authority);
        const ref = `proof_plan:${goal}:${plan.version}`;
        deps.autonomy.recordPass({ kind: letGo.kind, signOff: 'proof_plan', goal, ref, note: letGo.authority });
        feedRow(
          ctx,
          'decided',
          `proof plan v${plan.version} written and accepted (${letGo.authority}), ${items.length} item${items.length === 1 ? '' : 's'}: ${parsed.value.reason}`,
        );
        return done({ version: plan.version, status: 'accepted', card: null, acceptedBy: letGo.authority });
      }
      const card = deps.escalations.create({
        type: 'approve_change',
        prompt: proofPlanPrompt({
          goal,
          version: plan.version,
          items,
          doneWhen: plan.doneWhen,
          cannotCheck: plan.cannotCheck,
        }),
        context: {
          originRef: issueOriginRef('root', goal),
          supervisor: { goal, kind: 'proof_plan', version: plan.version },
          options: ['Accept', 'Send back'],
        },
      });
      feedRow(
        ctx,
        'decided',
        `proof plan v${plan.version} proposed, ${items.length} item${items.length === 1 ? '' : 's'}: ${parsed.value.reason}`,
      );
      return done({ version: plan.version, status: plan.status, card: card.id });
    },
  };
};
