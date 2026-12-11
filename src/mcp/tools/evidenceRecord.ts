import { existsSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { issueOriginId, issueOriginRef, issueSubtreeNumber } from '../../issueOrigins.js';
import { validationGoalDir } from '../../validation/resources.js';
import type { ProofPlan } from '../../types.js';
import { toolError } from '../protocol.js';
import { toolSchema } from '../schema.js';
import type { ToolFactory } from './context.js';

// → docs/spec/04-post-merge.md#evidence

const DETAIL_MAX = 64 * 1024;

const schema = z.object({
  item: z.string().trim().min(1).describe('The proof-plan item this reading is for, by its id.'),
  verdict: z.enum(['pass', 'fail', 'unknown']).describe('`unknown` when the check could not tell.'),
  seen: z.number().int().min(0).describe('How many times the changed path was observed running. 0 when it was not.'),
  summary: z.string().describe('One line a person can read.'),
  detail: z
    .string()
    .min(1)
    .max(DETAIL_MAX)
    .describe('The raw output the verdict rests on — a reading script’s JSON object, passed through.'),
  environment: z.string().optional().describe('Where the reading was taken, when the project has more than one.'),
  capture: z.string().optional().describe("A file already in the goal's validation directory."),
});

function captureWithin(dir: string, capture: string): { ok: true; name: string } | { ok: false; error: string } {
  const root = resolve(dir);
  const refused = {
    ok: false,
    error: `capture "${capture}" is not a file in the goal's validation directory, ${root}`,
  } as const;
  const target = isAbsolute(capture) ? resolve(capture) : resolve(root, capture);
  if (!target.startsWith(root + sep) || !existsSync(target) || !existsSync(root)) return refused;
  const real = realpathSync(target);
  const realRoot = realpathSync(root);
  if (!real.startsWith(realRoot + sep) || !statSync(real).isFile()) return refused;
  return { ok: true, name: relative(realRoot, real) };
}

function captureOf(
  validationRoot: string | undefined,
  goal: number,
  capture: string | undefined,
): { ok: true; name: string | null } | { ok: false; error: string } {
  if (capture === undefined || capture.trim() === '') return { ok: true, name: null };
  if (validationRoot === undefined) return { ok: false, error: 'no validation directory is configured' };
  return captureWithin(validationGoalDir(validationRoot, issueOriginRef('root', goal)), capture.trim());
}

function unknownItemNote(plan: ProofPlan | null, goal: number, item: string): { note?: string } {
  if (plan === null) return { note: `Recorded, but #${goal} has no proof plan yet, so no item "${item}" exists.` };
  if (plan.items.some((i) => i.id === item)) return {};
  return { note: `Recorded, but version ${plan.version} of the proof plan has no item "${item}".` };
}

export const evidenceRecord: ToolFactory = ({ deps, agent, task, ok }) => ({
  description:
    "Record one reading against an item of your goal's proof plan: the verdict, how many times the changed " +
    'path was seen running, a one-line summary, and the raw output it rests on. The goal is your own; a reading ' +
    'with nothing under it is refused. Evidence is append-only, so a later reading never overwrites this one.',
  inputSchema: toolSchema(schema),
  handler: (args) => {
    const parsed = schema.safeParse(args);
    if (!parsed.success)
      return toolError(parsed.error.issues.map((i) => `${i.path.join('.') || 'arguments'}: ${i.message}`).join('; '));
    const input = parsed.data;
    const goal = issueSubtreeNumber(task.originRef);
    if (goal === null)
      return toolError('evidence_record: your task belongs to no goal, so there is nowhere to record it.');
    const run = issueOriginId('localQueue', task.originRef);
    if (run !== null && deps.store.localQueue.forRun(run.id)?.kind === 'preview')
      return toolError(
        'evidence_record: you are running a preview, and a preview records no evidence — it proves nothing. ' +
          'Save the screenshots and video, then finish with `local_queue_report`.',
      );
    if (input.detail.trim() === '')
      return toolError('evidence_record: detail is empty; a reading with nothing under it is refused.');
    const capture = captureOf(deps.postMerge?.validationRoot, goal, input.capture);
    if (!capture.ok) return toolError(`evidence_record: ${capture.error}`);
    const evidence = deps.store.supervisor.recordEvidence({
      goal,
      item: input.item,
      environment: input.environment?.trim() || null,
      verdict: input.verdict,
      seen: input.seen,
      summary: input.summary.trim(),
      detail: input.detail,
      capture: capture.name,
      byAgent: agent.id,
    });
    deps.postMerge?.events.enqueue({
      goal,
      kind: 'evidence',
      summary: `${evidence.item}: ${evidence.verdict}, seen ${evidence.seen} — ${evidence.summary}`,
      payload: { evidence: evidence.id, item: evidence.item, verdict: evidence.verdict, seen: evidence.seen },
      dedupeKey: `evidence:${evidence.id}`,
    });
    return ok({
      recorded: evidence.id,
      goal,
      item: evidence.item,
      ...unknownItemNote(deps.store.supervisor.newestProofPlan(goal), goal, input.item),
    });
  },
});
