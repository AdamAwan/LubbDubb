import { typeAsOperator } from '../supervisor/stepIns/record.js';
import type { SupervisorDeps } from '../supervisor/deps.js';
import { z } from 'zod';
import type { AgentManager } from '../agents/agentManager.js';
import type { Config } from '../config/config.js';
import { submitBrief } from '../jobs/brief.js';
import { ticketFilingTarget } from '../tickets/target.js';
import { toolSchema } from './schema.js';
import type { DesktopToolFactory } from './desktopContext.js';
import { toolError, toolJson, type ToolCallResult } from './protocol.js';

// → docs/spec/tool-channel.md

const AGENT_ACTIONS = {
  respond: 'typed into the session; the agent carries on from it',
  interrupt: 'sent Ctrl-C; the agent stops what it is doing and stays at its prompt',
  complete: 'marked finished, as the operator saying the work is done',
  kill: 'stopped, and its process subtree reaped with it',
  extend_stall: 'given more time before its stall park settles itself',
  resume: 'taken out of its usage-limit park and re-opened',
} as const;

type AgentAction = keyof typeof AGENT_ACTIONS;

export const jobCreate: DesktopToolFactory = (deps) => ({
  description:
    'Put a piece of work to the harness in your own words. A `code` brief on a deployment with a tracker is ' +
    'filed as a watched ticket and goes through the same planning funnel as any other issue — it is not coded ' +
    'straight off this prompt, and the harness decides when to work it. A `desk` brief queues directly for an ' +
    'agent that reads and writes rather than one that changes code.',
  inputSchema: toolSchema(
    z.object({
      prompt: z
        .string()
        .describe(
          "What is wanted, in the operator's own words. This is the ticket body or the agent's whole brief, so " +
            'write what somebody picking it up cold would need.',
        ),
      title: z.string().describe("Optional. Defaults to the prompt's first line.").optional(),
      kind: z
        .enum(['code', 'desk'])
        .describe(
          '"code" is work on the repository, which is filed as a ticket where a tracker is configured. "desk" ' +
            'is reading, research or writing — it never touches a branch. Defaults to "code".',
        )
        .optional(),
      branch: z
        .string()
        .describe(
          'Only meaningful for a code brief that queues directly (no tracker configured); ignored otherwise. ' +
            'Refused if a live task already holds it.',
        )
        .optional(),
      type: z
        .string()
        .describe(
          'Optional, Azure DevOps only. The work item type to file a code brief as — "Bug", "Feature", ' +
            '"Tech Debt", whatever the project calls it, exactly as the project spells it. ticket_target lists ' +
            'the ones the config names. Defaults to its storyType.',
        )
        .optional(),
    }),
  ),
  handler: async (args) => {
    const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
    if (!prompt) return toolError('prompt required — say what the work actually is.');
    const kind = args.kind === 'desk' ? 'desk' : 'code';
    if (args.kind !== undefined && args.kind !== 'code' && args.kind !== 'desk')
      return toolError('kind must be "code" or "desk".');
    const title = trimmed(args.title);
    const branch = trimmed(args.branch);

    const config = deps.briefConfig();
    const outcome = await submitBrief(
      {
        store: deps.store,
        config,
        filing: deps.filing(),
        errors: deps.errors ?? { record: () => ({}) as never },
        renderTicketBody: (vars) => deps.renderTicketBody(vars),
      },
      { prompt, title, kind, branch, type: trimmed(args.type) },
    );
    if (!outcome.ok) return toolError(outcome.error);
    await deps.runCycle();
    if (outcome.kind === 'ticket') return filedAnswer(config, outcome.ticketRef, outcome.type);
    return toolJson({
      job: { id: outcome.job.id, title: outcome.job.title, kind: outcome.job.kind, status: outcome.job.status },
      means:
        'the brief is queued and will take the next free slot ahead of world-driven work. It is not running ' +
        'yet; queue_control can drop it while it is still queued.',
    });
  },
});

function trimmed(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function filedAnswer(config: Config, ticketRef: string, type: string | null): ToolCallResult {
  const target = ticketFilingTarget(config);
  return toolJson({
    filed: ticketRef,
    tracker: target.tracker,
    watchLabel: target.watchLabel,
    assignee: target.assignee,
    type,
    cautions: target.cautions,
    means:
      'a ticket was filed on that tracker carrying the watch tag and assignee the config names, as the type ' +
      'above, so the harness will appraise it, plan it and work its parts in its own order. Nothing has ' +
      'been dispatched by this call. Read fleet_status to see where it sits in the queue, and say the ' +
      'cautions out loud rather than promising a pickup they rule out.',
  });
}

export const agentControl: DesktopToolFactory = (deps) => ({
  description:
    'Act on one running agent: type an answer into it, interrupt it, mark it finished, stop it, buy it more ' +
    'time before a stall park settles, or take it out of a usage-limit park. Read it first with agent_read — ' +
    'these act on a live process, and stopping one loses whatever it had not written down.',
  inputSchema: toolSchema(
    z.object({
      agentId: z.string().describe('The agent id, from fleet_status or agent_read.'),
      action: z
        .enum(Object.keys(AGENT_ACTIONS))
        .describe(
          '"respond" types `text` into the session. "interrupt" sends Ctrl-C. "complete" records the work as ' +
            'finished. "kill" stops it and reaps its process subtree. "extend_stall" buys time on a stall park. ' +
            '"resume" re-opens a session parked on a usage limit.',
        ),
      text: z.string().describe('Required for "respond": what the agent reads.').optional(),
    }),
  ),
  handler: (args) => {
    const id = typeof args.agentId === 'string' ? args.agentId.trim() : '';
    if (!id) return toolError('agentId required — take it from fleet_status.');
    const action = args.action as AgentAction;
    if (typeof action !== 'string' || !(action in AGENT_ACTIONS))
      return toolError(`action must be one of: ${Object.keys(AGENT_ACTIONS).join(', ')}.`);
    const agent = deps.store.agents.getAgent(id);
    if (!agent) return toolError(`No agent "${id}". Call fleet_status for the ones that are running.`);

    return actOn({ store: deps.store, config: deps.briefConfig() }, deps.agents(), id, agent.status, action, args.text);
  },
});

function actOn(
  deps: Pick<SupervisorDeps, 'store' | 'config'>,
  fleet: AgentManager,
  id: string,
  status: string,
  action: AgentAction,
  rawText: unknown,
): ToolCallResult {
  if (action === 'respond') {
    const text = typeof rawText === 'string' ? rawText : '';
    if (!text.trim()) return toolError('text required for "respond" — it is typed into the agent verbatim.');
    if (!typeAsOperator(deps, fleet, id, text)) return toolError(notLive(status, 'typed into'));
    return toolJson({ agentId: id, action, means: AGENT_ACTIONS.respond });
  }
  if (action === 'interrupt') {
    if (!fleet.interrupt(id)) return toolError(notLive(status, 'interrupted'));
    return toolJson({ agentId: id, action, means: AGENT_ACTIONS.interrupt });
  }
  if (action === 'complete') {
    if (!fleet.complete(id)) return toolError(notLive(status, 'completed'));
    return toolJson({ agentId: id, action, means: AGENT_ACTIONS.complete });
  }
  if (action === 'kill') {
    if (!fleet.kill(id)) return toolError(notLive(status, 'stopped'));
    return toolJson({ agentId: id, action, means: AGENT_ACTIONS.kill });
  }
  if (action === 'extend_stall') {
    const result = fleet.extendStallPark(id);
    if (!result.ok) return toolError(result.error);
    return toolJson({ agentId: id, action, expiresAt: result.expiresAt, means: AGENT_ACTIONS.extend_stall });
  }
  const result = fleet.resumeParked(id);
  if (!result.ok) return toolError(result.error);
  return toolJson({ agentId: id, action, means: AGENT_ACTIONS.resume });
}

function notLive(status: string, verb: string): string {
  return (
    `This agent is "${status}" and holds no live session, so it cannot be ${verb}. An agent that has ended is ` +
    'a record: its transcript is still readable with agent_read, and there is nothing to act on.'
  );
}
