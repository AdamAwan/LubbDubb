import { HeadlessTurns, type TurnOutcome } from '../agents/headlessTurn.js';
import type { ProcessReaper } from '../agents/processTree.js';
import type { Spawner } from '../agents/streamJsonSession.js';
import { prioritiesArgs } from '../priorities/runner.js';
import type { StandupBrain, StandupInput } from './brain.js';
import type { StandupPolicy } from './policy.js';

// → docs/spec/17-standup.md#the-turn

interface StandupBrainDeps {
  command: string;
  cwd: string;
  policy: () => Pick<StandupPolicy, 'model' | 'effort' | 'mcpConfig'>;
  systemPrompt: () => string;
  spawn: Spawner;
  reap: ProcessReaper;
}

export class ClaudeStandupBrain implements StandupBrain {
  private readonly turns: HeadlessTurns;

  constructor(private readonly deps: StandupBrainDeps) {
    this.turns = new HeadlessTurns(deps);
  }

  async write(input: StandupInput): Promise<TurnOutcome> {
    let args: string[];
    try {
      args = prioritiesArgs(this.deps);
    } catch (err) {
      return { kind: 'failed', why: `could not read standup.mcpConfig: ${(err as Error).message}`, usage: null };
    }
    return this.turns.run(args, input.message);
  }

  stop(): void {
    this.turns.stop();
  }
}
