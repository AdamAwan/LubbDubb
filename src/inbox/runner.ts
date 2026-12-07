import { modelArgs, STREAM_TRANSPORT_ARGS } from '../agents/agentProtocol.js';
import { DISALLOWED_TOOLS, HeadlessTurns, type TurnOutcome } from '../agents/headlessTurn.js';
import type { ProcessReaper } from '../agents/processTree.js';
import type { Spawner } from '../agents/streamJsonSession.js';
import type { InboxPolicy } from './policy.js';

// → docs/spec/16-inbox.md#sorting-a-drop

export interface InboxBrain {
  sort(input: { message: string; readable: string }): Promise<TurnOutcome>;
  /** → docs/spec/16-inbox.md#coming-back */
  judge(input: { message: string }): Promise<TurnOutcome>;
  stop?(): void;
}

function inboxSortArgs(systemPrompt: string, readable: string, policy: InboxPolicy): string[] {
  return [
    ...STREAM_TRANSPORT_ARGS,
    '--append-system-prompt',
    systemPrompt,
    '--strict-mcp-config',
    '--add-dir',
    readable,
    '--allowedTools',
    'Read',
    '--disallowedTools',
    DISALLOWED_TOOLS.join(','),
    ...modelArgs(policy.model, policy.effort),
  ];
}

function inboxMatchArgs(systemPrompt: string, policy: InboxPolicy): string[] {
  return [
    ...STREAM_TRANSPORT_ARGS,
    '--append-system-prompt',
    systemPrompt,
    '--strict-mcp-config',
    '--disallowedTools',
    [...DISALLOWED_TOOLS, 'Read'].join(','),
    ...modelArgs(policy.model, policy.effort),
  ];
}

export class ClaudeInboxBrain implements InboxBrain {
  private readonly turns: HeadlessTurns;

  constructor(
    private readonly deps: {
      command: string;
      cwd: string;
      systemPrompt: () => string;
      matchPrompt: () => string;
      policy: InboxPolicy;
      spawn: Spawner;
      reap: ProcessReaper;
    },
  ) {
    this.turns = new HeadlessTurns(deps);
  }

  sort(input: { message: string; readable: string }): Promise<TurnOutcome> {
    return this.turns.run(inboxSortArgs(this.deps.systemPrompt(), input.readable, this.deps.policy), input.message);
  }

  judge(input: { message: string }): Promise<TurnOutcome> {
    return this.turns.run(inboxMatchArgs(this.deps.matchPrompt(), this.deps.policy), input.message);
  }

  stop(): void {
    this.turns.stop();
  }
}
