import { openCardLines, type OpenCard } from './cardNews.js';
import { z } from 'zod';
import { oneLine } from '../asks/lines.js';
import type { McpTool } from '../mcp/protocol.js';
import { toolSchema } from '../mcp/schema.js';
import type { LocalQueueEntry, SupervisorEvent, SupervisorTimer } from '../types.js';
import type { SupervisorDeps } from './deps.js';
import { askOperator } from './tools/askOperator.js';
import {
  done,
  feedRow,
  parseArgs,
  reasonField,
  refuse,
  type SupervisorCaller,
  type SupervisorToolFactory,
} from './tools/context.js';
import { cardWithdraw } from './tools/cardWithdraw.js';
import { hold } from './tools/hold.js';
import { notesWrite } from './tools/notesWrite.js';
import { timerSet } from './tools/timerSet.js';
import { eventLines, timerLines } from './wakeMessage.js';

// → docs/spec/local-queue.md#the-environment-supervisor

export const ENVIRONMENT_TOOL_NAMES = [
  'local_queue_read',
  'local_queue_order',
  'local_queue_drop',
  'local_queue_requeue',
  'notify_supervisor',
  'ask_operator',
  'card_withdraw',
  'timer_set',
  'notes_write',
  'hold',
] as const;

export type EnvironmentToolName = (typeof ENVIRONMENT_TOOL_NAMES)[number];

const RECENT = 10;
const NOTE_MAX = 1000;

function entryView(entry: LocalQueueEntry, titles: ReadonlyMap<number, string>): Record<string, unknown> {
  return {
    id: entry.id,
    goal: entry.goal,
    title: titles.get(entry.goal) ?? null,
    kind: entry.kind,
    items: entry.items,
    ref: entry.ref,
    askedBy: entry.askedBy,
    why: entry.why,
    position: entry.position,
    orderReason: entry.orderReason,
    status: entry.status,
    commit: entry.commit,
    kills: entry.kills,
    steps: entry.steps,
    requestedAt: entry.requestedAt,
    startedAt: entry.startedAt,
    endedAt: entry.endedAt,
    endReason: entry.endReason,
    limit: entry.limit,
  };
}

/** The queue as the environment supervisor reads it, with the priorities ranking beside it. */
function queueView(deps: SupervisorDeps): Record<string, unknown> {
  const { store } = deps;
  const titles = new Map((store.world.getWorldBaseline()?.issues ?? []).map((i) => [i.number, i.title]));
  const running = store.localQueue.running();
  return {
    on: deps.config.localQueue.on,
    running: running === null ? null : entryView(running, titles),
    queued: store.localQueue.queued().map((e) => entryView(e, titles)),
    recent: store.localQueue.recent(RECENT).map((e) => entryView(e, titles)),
    priorities: store.rankings.currentRanking()?.entries.slice(0, 30) ?? [],
  };
}

const read: SupervisorToolFactory = (ctx) => ({
  description:
    'Read the local queue: what is running and its steps, what is queued in order with each reason, what ' +
    'settled recently and why, and the latest priorities ranking of the fleet’s work.',
  inputSchema: toolSchema(z.object({})),
  handler: () => {
    const view = queueView(ctx.deps);
    feedRow(ctx, 'read', `the local queue: ${(view.queued as unknown[]).length} waiting`);
    return done(view);
  },
});

const orderSchema = z.object({
  entries: z
    .array(
      z.object({
        id: z.string().min(1).describe('A queued entry’s id.'),
        reason: z.string().trim().min(1).max(200).describe('One line on why it is in this place; shown on the page.'),
      }),
    )
    .min(1)
    .describe(
      'Queued entries in the order they should run, first first. Entries left out keep their order after these.',
    ),
  reason: reasonField,
});

const order: SupervisorToolFactory = (ctx) => ({
  description:
    'Put the queued entries in order, each with a one-line reason the operator reads on the page. You order ' +
    'only; the harness starts the head when the environment is free.',
  inputSchema: toolSchema(orderSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'local_queue_order', orderSchema, args);
    if (!parsed.ok) return parsed.result;
    const queued = new Set(ctx.deps.store.localQueue.queued().map((e) => e.id));
    const unknown = parsed.value.entries.filter((e) => !queued.has(e.id)).map((e) => e.id);
    if (unknown.length > 0)
      return refuse(ctx, 'local_queue_order', `not queued now: ${unknown.join(', ')}. Read the queue again.`);
    ctx.deps.localQueue().order(parsed.value.entries);
    feedRow(ctx, 'decided', `reordered the local queue — ${parsed.value.reason}`);
    return done({ ordered: parsed.value.entries.length });
  },
});

const dropSchema = z.object({ id: z.string().min(1), reason: reasonField });

const drop: SupervisorToolFactory = (ctx) => ({
  description:
    'Take a queued entry out of the queue. Its goal’s supervisor is told why and can ask again. Only a queued ' +
    'entry; a running one ends by its own report or a hard limit.',
  inputSchema: toolSchema(dropSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'local_queue_drop', dropSchema, args);
    if (!parsed.ok) return parsed.result;
    const { id, reason } = parsed.value;
    if (!ctx.deps.localQueue().drop(id, reason, 'the environment supervisor'))
      return refuse(ctx, 'local_queue_drop', `${id} is not queued`);
    feedRow(ctx, 'decided', `dropped ${id} from the local queue — ${reason}`);
    return done({ dropped: id });
  },
});

const requeueSchema = z.object({ id: z.string().min(1), reason: reasonField });

const requeue: SupervisorToolFactory = (ctx) => ({
  description:
    'Put an entry that ended back at the end of the queue: one a hard limit killed, or one blocked by something ' +
    'that has since cleared. An entry killed twice on the same commit only the operator may put back; ask them.',
  inputSchema: toolSchema(requeueSchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'local_queue_requeue', requeueSchema, args);
    if (!parsed.ok) return parsed.result;
    const { id, reason } = parsed.value;
    const result = ctx.deps.localQueue().requeue(id, reason, false);
    if (!result.ok) return refuse(ctx, 'local_queue_requeue', result.why);
    feedRow(ctx, 'decided', `put ${id} back in the local queue — ${reason}`);
    return done({ requeued: id });
  },
});

const notifySchema = z.object({
  goal: z.number().int().min(1).describe('The issue number of the goal whose supervisor should hear this.'),
  note: z.string().trim().min(1).max(NOTE_MAX).describe('What that supervisor should know about its local run.'),
  reason: reasonField,
});

const notify: SupervisorToolFactory = (ctx) => ({
  description:
    'Tell one goal’s supervisor something about its local run: why it waits, why it was killed, what to fix ' +
    'before asking again. It decides what to do; you never act on its goal.',
  inputSchema: toolSchema(notifySchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'notify_supervisor', notifySchema, args);
    if (!parsed.ok) return parsed.result;
    const { goal, note, reason } = parsed.value;
    const supervisor = ctx.deps.store.supervisor.get(goal);
    if (supervisor === null || supervisor.status === 'retired')
      return refuse(ctx, 'notify_supervisor', `#${goal} has no live supervisor`);
    ctx.deps.events.enqueue({
      goal,
      kind: 'local_queue',
      summary: oneLine(note),
      payload: { from: 'environment' },
    });
    feedRow(ctx, 'decided', `told #${goal}: ${oneLine(note)} — ${reason}`);
    return done({ told: goal });
  },
});

const TOOLS: Record<EnvironmentToolName, SupervisorToolFactory> = {
  local_queue_read: read,
  local_queue_order: order,
  local_queue_drop: drop,
  local_queue_requeue: requeue,
  notify_supervisor: notify,
  ask_operator: askOperator,
  card_withdraw: cardWithdraw,
  timer_set: timerSet,
  notes_write: notesWrite,
  hold,
};

export function buildEnvironmentTools(deps: SupervisorDeps, caller: SupervisorCaller): McpTool[] {
  const ctx = { deps, caller };
  return ENVIRONMENT_TOOL_NAMES.map((name) => ({ name, ...TOOLS[name](ctx) }));
}

interface EnvironmentWakeInput {
  events: readonly SupervisorEvent[];
  cards: readonly OpenCard[];
  timers: readonly SupervisorTimer[];
  notes: string;
  renewed: boolean;
}

const CLOSING =
  'Call local_queue_read for the queue as it stands. Then choose: put the queue in order, drop or requeue an ' +
  'entry, tell a goal’s supervisor about its run, raise a card, set a timer, or hold. Give each a one-line ' +
  'reason for the operator, and end your turn.';

export function renderEnvironmentWakeMessage(input: EnvironmentWakeInput): string {
  const cards = openCardLines(input.cards);
  return [
    '# Wake: the local environment',
    '',
    ...(input.renewed
      ? [
          '## You are resuming from notes',
          '',
          'This is a fresh session. Your notes below are what you kept of the earlier one. Read the queue before you choose.',
          '',
        ]
      : []),
    `## What happened (${input.events.length})`,
    '',
    ...eventLines(input.events),
    '',
    '## Your cards',
    '',
    ...(cards.length > 0 ? cards : ['- None open.']),
    '',
    '## Your timers',
    '',
    ...timerLines(input.timers),
    '',
    '## Your notes',
    '',
    input.notes.trim() === '' ? '(none yet)' : input.notes.trim(),
    '',
    CLOSING,
  ].join('\n');
}
