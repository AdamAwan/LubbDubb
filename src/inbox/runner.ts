import { STREAM_TRANSPORT_ARGS } from '../agents/agentProtocol.js';
import { DISALLOWED_TOOLS, HeadlessTurns, type TurnOutcome } from '../agents/headlessTurn.js';
import type { ProcessReaper } from '../agents/processTree.js';
import type { Spawner } from '../agents/streamJsonSession.js';

// → docs/spec/16-inbox.md#sorting-a-drop

const INBOX_SORT_MODEL = 'sonnet';
const INBOX_SORT_EFFORT = 'low';

export interface InboxBrain {
  sort(input: { message: string; readable: string }): Promise<TurnOutcome>;
  stop?(): void;
}

function inboxSortArgs(systemPrompt: string, readable: string): string[] {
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
    '--model',
    INBOX_SORT_MODEL,
    '--effort',
    INBOX_SORT_EFFORT,
  ];
}

export class ClaudeInboxBrain implements InboxBrain {
  private readonly turns: HeadlessTurns;

  constructor(
    private readonly deps: {
      command: string;
      cwd: string;
      systemPrompt: () => string;
      spawn: Spawner;
      reap: ProcessReaper;
    },
  ) {
    this.turns = new HeadlessTurns(deps);
  }

  sort(input: { message: string; readable: string }): Promise<TurnOutcome> {
    return this.turns.run(inboxSortArgs(this.deps.systemPrompt(), input.readable), input.message);
  }

  stop(): void {
    this.turns.stop();
  }
}
