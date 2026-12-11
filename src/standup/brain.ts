import type { TurnOutcome } from '../agents/headlessTurn.js';

// → docs/spec/standup.md#the-turn

export interface StandupInput {
  standupId: string;
  message: string;
}

export interface StandupBrain {
  write(input: StandupInput): Promise<TurnOutcome>;
  stop?(): void;
}
