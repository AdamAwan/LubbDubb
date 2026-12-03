import type { TurnOutcome } from '../agents/headlessTurn.js';
import { ReadingTurnBrain } from '../agents/readingTurn.js';
import type { RefreshInput, SignalsBrain } from './brain.js';

// → docs/spec/18-signals.md#the-turn

export class ClaudeSignalsBrain extends ReadingTurnBrain implements SignalsBrain {
  refresh(input: RefreshInput): Promise<TurnOutcome> {
    return this.turn(input.message);
  }
}
