import { z } from 'zod';
import { findingWrite } from './findings/findingWrite.js';
import { oneLine } from '../asks/lines.js';
import type { McpTool } from '../mcp/protocol.js';
import { toolSchema } from '../mcp/schema.js';
import type { AppErrorsPayload } from '../wire.js';
import type { SupervisorDeps } from './deps.js';
import { isIssueKey } from './fleet.js';
import { fleetSuggest } from './fleetLook.js';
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

// → docs/spec/fleet-supervisor.md#tools

export const FLEET_TOOL_NAMES = [
  'fleet_read',
  'notify_supervisor',
  'ask_operator',
  'card_withdraw',
  'timer_set',
  'notes_write',
  'finding_write',
  'fleet_suggest',
  'hold',
] as const;

export type FleetToolName = (typeof FLEET_TOOL_NAMES)[number];

const NOTE_MAX = 1000;
const ERRORS_MAX = 30;

function movedUnlinked(payload: AppErrorsPayload): unknown[] {
  const out: unknown[] = [];
  for (const view of payload.environments)
    for (const g of view.groups) {
      if (g.ignored || g.onGoal !== null || !['new', 'returned', 'spiking'].includes(g.state)) continue;
      out.push({
        environment: view.environment,
        key: g.key,
        title: g.title,
        state: g.state,
        count: g.count,
        lastSeen: g.lastSeen,
        link: g.link === null ? null : { why: g.link.why, tied: g.link.tied },
        triage: g.triage?.verdict == null ? null : { verdict: g.triage.verdict, goal: g.triage.goalRef },
        tracker: g.tracker?.status ?? null,
      });
    }
  return out.slice(0, ERRORS_MAX);
}

function supervisorsView(deps: SupervisorDeps): unknown[] {
  const titles = new Map((deps.store.world.getWorldBaseline()?.issues ?? []).map((i) => [i.number, i.title]));
  return deps.store.supervisor
    .list()
    .filter((s) => isIssueKey(s.goal) && !deps.store.features.isFeature(s.goal) && s.status !== 'retired')
    .map((s) => ({
      goal: s.goal,
      title: titles.get(s.goal) ?? null,
      status: s.status,
      failedWakes: s.failedWakes,
      lastWakeAt: s.lastWakeAt,
      queuedEvents: deps.store.supervisor.countUndeliveredEvents(s.goal),
      watch: s.watchStartedAt === null ? null : { startedAt: s.watchStartedAt, limitAt: s.watchLimitAt },
    }));
}

const fleetRead: SupervisorToolFactory = (ctx) => ({
  description:
    'Read the fleet: every live goal supervisor and how it is doing, the moved app errors no goal is ' +
    'linked to, and what each environment runs now.',
  inputSchema: toolSchema(z.object({})),
  handler: async () => {
    const { deps } = ctx;
    const supervisors = supervisorsView(deps);
    const errors = movedUnlinked(await deps.appErrors.read(deps.now().getTime()));
    feedRow(ctx, 'read', `the fleet: ${supervisors.length} supervisors, ${errors.length} errors on no goal`);
    return done({
      supervisors,
      errorsOnNoGoal: errors,
      environments: deps.store.environments.listEnvironmentHeads(),
      openAsks: deps.store.escalations.listOpenEscalations().length,
    });
  },
});

const notifySchema = z.object({
  goal: z.number().int().min(1).describe('The issue number of the goal whose supervisor should hear this.'),
  note: z
    .string()
    .trim()
    .min(1)
    .max(NOTE_MAX)
    .describe('What that supervisor should know, in a few lines. It decides what to do about it.'),
  reason: reasonField,
});

const notifySupervisor: SupervisorToolFactory = (ctx) => ({
  description:
    'Tell one goal’s supervisor something it should weigh: an error no link put on its goal, a pattern across ' +
    'goals. It is woken with a fleet_note event and decides for itself; you never act on its goal.',
  inputSchema: toolSchema(notifySchema),
  handler: (args) => {
    const parsed = parseArgs(ctx, 'notify_supervisor', notifySchema, args);
    if (!parsed.ok) return parsed.result;
    const { goal, note, reason } = parsed.value;
    const supervisor = ctx.deps.store.supervisor.get(goal);
    if (supervisor === null || supervisor.status === 'retired')
      return refuse(ctx, 'notify_supervisor', `#${goal} has no live supervisor`);
    ctx.deps.events.enqueue({ goal, kind: 'fleet_note', summary: oneLine(note), payload: { from: 'fleet' } });
    feedRow(ctx, 'decided', `told #${goal}: ${oneLine(note)} — ${reason}`);
    return done({ told: goal });
  },
});

const FLEET_TOOLS: Record<FleetToolName, SupervisorToolFactory> = {
  fleet_read: fleetRead,
  notify_supervisor: notifySupervisor,
  ask_operator: askOperator,
  card_withdraw: cardWithdraw,
  timer_set: timerSet,
  notes_write: notesWrite,
  finding_write: findingWrite,
  fleet_suggest: fleetSuggest,
  hold,
};

export function buildFleetTools(deps: SupervisorDeps, caller: SupervisorCaller): McpTool[] {
  const ctx = { deps, caller };
  return FLEET_TOOL_NAMES.map((name) => ({ name, ...FLEET_TOOLS[name](ctx) }));
}
