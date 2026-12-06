import type { TurnOutcome } from '../agents/headlessTurn.js';
import { ReadingTurnBrain } from '../agents/readingTurn.js';
import type { PrioritiesBrain, RankInput } from './brain.js';

// → docs/spec/14-priorities.md#the-turn

export class ClaudePrioritiesBrain extends ReadingTurnBrain implements PrioritiesBrain {
  rank(input: RankInput): Promise<TurnOutcome> {
    return this.turn(input.message);
  }
}
