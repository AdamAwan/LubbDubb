import { z } from 'zod';
import { CAVEAT_KINDS } from '../plans/caveatRules.js';

// → docs/spec/dispatch.md

const base = {
  reason: z.string().min(1),
  rule: z.string().nullable().default(null),
  admission: z.string().nullable().default(null),
};

const origin = {
  originTitle: z.string().nullable().default(null),
  originSummary: z.string().nullable().default(null),
};

const job = {
  jobId: z.string().nullable().default(null),
};

const part = {
  partId: z.string().nullable().default(null),
  base: z.string().min(1).nullable().default(null),
};

const checkout = {
  readOnly: z.boolean().default(false),
};

const pin = {
  profile: z.string().min(1).nullable().default(null),
};

const extraTools = {
  mcpServers: z
    .array(
      z.object({
        key: z.string().regex(/^[a-z][a-z0-9-]*$/, 'an MCP server key is lower-case letters, digits and hyphens'),
        command: z.string().min(1),
        args: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  localValidation: z
    .object({ id: z.string().min(1), as: z.enum(['validation', 'fix']) })
    .nullable()
    .default(null),
  /** The open run row this dispatch claims — the conditional flip is the store's, not the caller's. */
  remoteRun: z
    .object({ id: z.string().min(1) })
    .nullable()
    .default(null),
  /** The app error triage run this dispatch claims, `remoteRun`'s shape. → docs/spec/app-errors.md#agent-triage */
  appErrorTriageRun: z
    .object({ id: z.string().min(1) })
    .nullable()
    .default(null),
  /** The repo-lesson draft this dispatch claims, `remoteRun`'s shape. → docs/spec/repo-lessons.md#drafting-a-lesson */
  lessonDraft: z
    .object({ id: z.string().min(1) })
    .nullable()
    .default(null),
};

/** The operator pushed this item: the executor starts it over the concurrency cap. → docs/spec/dispatch.md#pushing-one-item-through */
const pushed = {
  pushed: z.boolean().optional(),
};

/** The shelf this dispatch resumes. → docs/spec/shelving.md#resuming */
const shelfClaim = {
  shelf: z
    .object({ id: z.string().min(1) })
    .nullable()
    .default(null),
};

const ActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('dispatch_code_agent'),
    branch: z.string().min(1),
    title: z.string().min(1),
    prompt: z.string().min(1),
    originRef: z.string().nullable().default(null),
    signalRefs: z.array(z.string()).optional(),
    ciChecks: z.array(z.string()).optional(),
    ...origin,
    ...job,
    ...part,
    ...pin,
    ...checkout,
    ...extraTools,
    ...shelfClaim,
    ...pushed,
    ...base,
  }),
  z.object({
    type: z.literal('dispatch_desk_agent'),
    title: z.string().min(1),
    prompt: z.string().min(1),
    originRef: z.string().nullable().default(null),
    /** The risk run this dispatch claims, `remoteRun`'s shape. → docs/spec/bot-prs.md#the-risk-summary */
    botPrRiskRun: z
      .object({ id: z.string().min(1) })
      .nullable()
      .default(null),
    ...origin,
    ...job,
    ...pin,
    ...shelfClaim,
    ...pushed,
    ...base,
  }),
  z.object({
    type: z.literal('escalate_to_human'),
    escalationType: z.enum(['approve_change', 'answer_question', 'resolve_ambiguity', 'review_reply']),
    prompt: z.string().min(1),
    context: z.record(z.string(), z.unknown()).default({}),
    taskId: z.string().nullable().default(null),
    agentId: z.string().nullable().default(null),
    ...base,
  }),
  z.object({
    type: z.literal('respond_to_agent'),
    agentId: z.string().min(1),
    response: z.string().min(1),
    originRefs: z.array(z.string()).optional(),
    ...base,
  }),
  z.object({
    type: z.literal('reply_on_pr'),
    prNumber: z.number().int(),
    commentId: z.string().nullable().default(null),
    edits: z.string().nullable().default(null),
    draft: z.string().min(1),
    resolve: z.boolean().default(false),
    originRef: z.string().nullable().default(null),
    ...base,
  }),
  z.object({
    type: z.literal('merge_pr'),
    prNumber: z.number().int(),
    method: z.enum(['merge', 'squash', 'rebase']).default('squash'),
    title: z.string().optional(),
    approvals: z.array(z.object({ by: z.string(), at: z.string().optional() })).optional(),
    ...base,
  }),
  z.object({
    type: z.literal('propose_plan'),
    planId: z.string().min(1),
    originRef: z.string().min(1),
    detail: z.string().min(1).nullable().default(null),
    caveats: z
      .array(
        z.object({
          id: z.string().min(1),
          label: z.string().min(1),
          detail: z.string().min(1).nullable().default(null),
          kind: z.enum(CAVEAT_KINDS).optional(),
          options: z.array(z.object({ label: z.string().min(1), detail: z.string().nullable() })).optional(),
          recommended: z.string().min(1).optional(),
        }),
      )
      .default([]),
    // Whether the plan has a card, which decides if an unsigned plan is held or only noted.
    card: z.boolean().default(false),
    prompt: z.string().min(1),
    ...base,
  }),
  z.object({
    type: z.literal('propose_validation_plan'),
    originRef: z.string().min(1),
    issueNumber: z.number().int(),
    checks: z.number().int().nonnegative(),
    note: z.string().min(1).nullable().default(null),
    hint: z.string().min(1).nullable().default(null),
    // The set as it was put to the operator. Carried on the action rather than re-read at draw time,
    // `propose_plan`'s caveats' own rule: the verdict is on what was proposed.
    set: z
      .array(
        z.object({
          letter: z.string().min(1),
          title: z.string().min(1),
          expect: z.string(),
          proof: z.string().default(''),
          rationale: z.string().default(''),
          steps: z
            .array(
              z.object({
                kind: z.enum(['browser', 'suite', 'screenshot', 'state', 'signal', 'measure', 'manual']),
                do: z.string(),
                actor: z.enum(['human', 'fleet']),
                why: z.string().nullable().default(null),
              }),
            )
            .default([]),
          fleetCandidate: z.boolean().default(false),
          candidateWhy: z.string().nullable().default(null),
          fleetBlocked: z.boolean().default(false),
          carriesQuery: z.boolean().default(false),
        }),
      )
      .default([]),
    prompt: z.string().min(1),
    ...base,
  }),
  z.object({
    type: z.literal('propose_plan_amendment'),
    amendmentId: z.string().min(1),
    planId: z.string().min(1),
    originRef: z.string().min(1),
    prompt: z.string().min(1),
    ...base,
  }),
  z.object({
    type: z.literal('propose_shortfall'),
    originRef: z.string().min(1),
    issueNumber: z.number().int(),
    planId: z.string().min(1),
    cause: z.enum(['plan', 'part']),
    partSlug: z.string().min(1).nullable().default(null),
    summary: z.string().min(1),
    detail: z.string().min(1).nullable().default(null),
    prompt: z.string().min(1),
    ...base,
  }),
  z.object({
    type: z.literal('update_pr_branch'),
    prNumber: z.number().int(),
    base: z.string().min(1),
    branch: z.string().min(1),
    originRef: z.string().min(1),
    ...base,
  }),
  z.object({
    type: z.literal('requeue_ci_check'),
    prNumber: z.number().int(),
    checks: z.array(z.object({ name: z.string().min(1), requeueRef: z.string().min(1) })).min(1),
    originRef: z.string().min(1),
    ...base,
  }),
  z.object({
    type: z.literal('set_work_item_state'),
    number: z.number().int(),
    state: z.string().min(1),
    ...base,
  }),
  z.object({ type: z.literal('no_op'), ...base }),
]);

export const ACTION_TYPES: readonly string[] = ActionSchema.options.map((o) => o.shape.type.value);

export type ValidatedAction = z.infer<typeof ActionSchema>;

export interface ParseResult {
  actions: ValidatedAction[];
  rejected: { raw: unknown; error: string }[];
}

export function parseActions(raw: unknown): ParseResult {
  const arr = Array.isArray(raw) ? raw : [];
  const actions: ValidatedAction[] = [];
  const rejected: { raw: unknown; error: string }[] = [];
  for (const item of arr) {
    const result = ActionSchema.safeParse(item);
    if (result.success) actions.push(result.data);
    else
      rejected.push({
        raw: item,
        error: result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      });
  }
  return { actions, rejected };
}
