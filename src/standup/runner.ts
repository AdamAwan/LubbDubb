import type { TurnOutcome } from '../agents/headlessTurn.js';
import { ReadingTurnBrain } from '../agents/readingTurn.js';
import type { StandupBrain, StandupInput } from './brain.js';

// → docs/spec/17-standup.md#the-turn

export class ClaudeStandupBrain extends ReadingTurnBrain implements StandupBrain {
  write(input: StandupInput): Promise<TurnOutcome> {
    return this.turn(input.message);
  }
}
