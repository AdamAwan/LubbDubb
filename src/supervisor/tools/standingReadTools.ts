import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import { conditionRefusal, conditionText, readLabel } from '../../sources/condition.js';
import type { ReadCondition, ReadSpec, StandingRead } from '../../types.js';
import {
  done,
  feedRow,
  parseArgs,
  reasonField,
  refuse,
  type SupervisorToolContext,
  type SupervisorToolFactory,
} from './context.js';
import { readField, readSpecOf } from './readSpec.js';
import { questionField } from './questionAsk.js';
import { isFeature } from '../feature/features.js';
import { isModuleKey } from '../module/moduleKey.js';

// → docs/spec/26-source-reads.md#standing-reads

const MAX_EVERY_MINUTES = 7 * 24 * 60;
const MAX_FOR_HOURS = 90 * 24;

export const conditionField = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('always') }),
    z.object({ kind: z.literal('changed') }),
    z.object({ kind: z.literal('verdict'), is: z.enum(['pass', 'fail']) }),
    z.object({ kind: z.literal('yes') }),
    z.object({
      kind: z.literal('number'),
      field: z.string().trim().min(1).describe('rows (the row count), seen, or a number the script prints.'),
      op: z.enum(['>', '>=', '<', '<=', '=', '!=']),
      value: z.number(),
    }),
  ])
  .describe(
    'When the reading has something to say. always: every reading (a report). changed: the summary differs from ' +
      'the last. verdict: a check’s pass or fail. number: a field against a number. An unknown reading matches none. ' +
      'Left out where the read has a prompt: it matches when the prompt answers yes.',
  );

const everyField = z
  .number()
  .int()
  .min(1)
  .max(MAX_EVERY_MINUTES)
  .describe('Minutes between readings: at least sources.minEveryMinutes, at most a week.');
const forField = z
  .number()
  .int()
  .min(1)
  .max(MAX_FOR_HOURS)
  .describe('Hours it runs for before it ends by itself, waking you once; left out, until you stop it.');
export const deliverField = z
  .enum(['wake', 'next'])
  .describe('wake: a match wakes you. next: a match waits for your next wake, causing none.');

const registerSchema = z.object({
  read: readField,
  everyMinutes: everyField,
  forHours: forField.optional(),
  prompt: questionField
    .optional()
    .describe('A fixed yes-or-no question a reading turn asks of what each reading finds; feature and module only.'),
  condition: conditionField.optional(),
  deliver: deliverField,
  reason: reasonField,
});

function untilAt(ctx: SupervisorToolContext, forHours: number | undefined): string | null {
  return forHours === undefined ? null : new Date(ctx.deps.now().getTime() + forHours * 3_600_000).toISOString();
}

function everyRefusal(ctx: SupervisorToolContext, every: number): string | null {
  const min = ctx.deps.config.sources.minEveryMinutes;
  return every < min ? `a standing read runs at most every ${String(min)} minutes` : null;
}

export const readRegister: SupervisorToolFactory = (ctx) => ({
  description:
    'Register a standing read: the harness runs it every everyMinutes with no model turn, and tells you only when ' +
    'its condition matches — once per episode until it clears — or when it ends. It is dry-run now and refused ' +
    'unless that reading answers. The operator sees it in the cockpit and can stop it.',
  inputSchema: toolSchema(registerSchema),
  handler: async (args) => {
    const parsed = parseArgs(ctx, 'read_register', registerSchema, args);
    if (!parsed.ok) return parsed.result;
    const { read, everyMinutes, forHours, deliver, reason } = parsed.value;
    const prompt = parsed.value.prompt ?? null;
    const condition: ReadCondition | undefined =
      parsed.value.condition ?? (prompt === null ? undefined : { kind: 'yes' });
    const { deps, caller } = ctx;
    const spec = readSpecOf(read, everyMinutes);
    if (typeof spec === 'string') return refuse(ctx, 'read_register', spec);
    if (condition === undefined) return refuse(ctx, 'read_register', 'a read without a prompt needs a condition');
    const why = registerRefusal(ctx, { spec, everyMinutes, prompt, condition });
    if (why !== null) return refuse(ctx, 'read_register', why);
    const dry = await deps.reads.run(caller.goal, spec, { reuse: false });
    if (dry.run.status !== 'answered')
      return refuse(ctx, 'read_register', `its dry run answered unknown: ${dry.run.detail ?? dry.run.summary}`);
    const standing = deps.store.reads.addStanding({
      owner: caller.goal,
      spec,
      everyMinutes,
      untilAt: untilAt(ctx, forHours),
      condition,
      deliver,
      reason,
      nextDueAt: new Date(deps.now().getTime() + everyMinutes * 60_000).toISOString(),
      lastRunId: dry.run.id,
      lastAnswered: dry.run.summary,
      prompt,
    });
    feedRow(
      ctx,
      'decided',
      `read_register #${String(standing.id)} ${readLabel(spec)} every ${String(everyMinutes)} min, ${conditionText(condition)}, ${deliver} — ${reason}`,
    );
    return done({ read: standing.id, dryRun: { status: dry.run.status, summary: dry.run.summary } });
  },
});

function registerRefusal(
  ctx: SupervisorToolContext,
  input: { spec: ReadSpec; everyMinutes: number; prompt: string | null; condition: ReadCondition },
): string | null {
  const { reads } = ctx.deps;
  const script = reads.script(input.spec);
  return (
    everyRefusal(ctx, input.everyMinutes) ??
    capRefusal(ctx) ??
    promptRefusal(ctx, input.prompt) ??
    (script?.personal === true ? 'a personal script is a lookup only, never the subject of a standing read' : null) ??
    reads.refusal(input.spec) ??
    conditionRefusal(input.condition, script, input.prompt)
  );
}

/** A goal asks no questions: it works from its feature's notes. */
function promptRefusal(ctx: SupervisorToolContext, prompt: string | null): string | null {
  if (prompt === null) return null;
  const { goal } = ctx.caller;
  return isModuleKey(goal) || isFeature(ctx.deps, goal)
    ? null
    : 'a goal asks no questions; its feature’s supervisor can';
}

function capRefusal(ctx: SupervisorToolContext): string | null {
  const cap = ctx.deps.config.sources.readsPerOwner;
  const held = ctx.deps.store.reads.ownActiveStandingCount(ctx.caller.goal);
  return held >= cap ? `you already hold ${String(held)} standing reads; the most is ${String(cap)}` : null;
}

/** The caller's own active read, or why it cannot touch it. */
function ownRead(ctx: SupervisorToolContext, id: number): StandingRead | string {
  const read = ctx.deps.store.reads.getStanding(id);
  if (read === null || read.owner !== ctx.caller.goal) return `you hold no standing read #${String(id)}`;
  if (read.status !== 'active') return `standing read #${String(id)} is ${read.status}`;
  return read;
}

const changeSchema = z.object({
  id: z.number().int().describe('The standing read, as read_register answered it.'),
  everyMinutes: everyField.optional(),
  forHours: forField.optional(),
  condition: conditionField.optional(),
  deliver: deliverField.optional(),
  reason: reasonField,
});

export const readChange: SupervisorToolFactory = (ctx) => ({
  description:
    'Change one of your standing reads: its cadence, its end (forHours from now), its condition or its delivery.',
  inputSchema: toolSchema(changeSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'read_change', changeSchema, args);
    if (!parsed.ok) return parsed.result;
    const { id, everyMinutes, forHours, condition, deliver, reason } = parsed.value;
    const read = ownRead(ctx, id);
    if (typeof read === 'string') return refuse(ctx, 'read_change', read);
    const why =
      (everyMinutes === undefined ? null : everyRefusal(ctx, everyMinutes)) ??
      (condition === undefined ? null : conditionRefusal(condition, ctx.deps.reads.script(read.spec), read.prompt));
    if (why !== null) return refuse(ctx, 'read_change', why);
    const change: Parameters<typeof ctx.deps.store.reads.changeStanding>[1] = {};
    if (everyMinutes !== undefined) {
      change.everyMinutes = everyMinutes;
      change.nextDueAt = new Date(ctx.deps.now().getTime() + everyMinutes * 60_000).toISOString();
    }
    if (forHours !== undefined) change.untilAt = untilAt(ctx, forHours);
    if (condition !== undefined) change.condition = condition as ReadCondition;
    if (deliver !== undefined) change.deliver = deliver;
    ctx.deps.store.reads.changeStanding(id, change);
    feedRow(ctx, 'decided', `read_change #${String(id)} ${readLabel(read.spec)} — ${reason}`);
    return done({ read: id });
  },
});

const stopSchema = z.object({ id: z.number().int().describe('The standing read to stop.'), reason: reasonField });

export const readStop: SupervisorToolFactory = (ctx) => ({
  description: 'Stop one of your standing reads. Its readings stay on record.',
  inputSchema: toolSchema(stopSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'read_stop', stopSchema, args);
    if (!parsed.ok) return parsed.result;
    const { id, reason } = parsed.value;
    const read = ownRead(ctx, id);
    if (typeof read === 'string') return refuse(ctx, 'read_stop', read);
    ctx.deps.store.reads.endStanding(id, 'stopped', `stopped by its owner: ${reason}`);
    feedRow(ctx, 'decided', `read_stop #${String(id)} ${readLabel(read.spec)} — ${reason}`);
    return done({ read: id, status: 'stopped' });
  },
});
