import type { TurnOutcome } from '../agents/headlessTurn.js';
import { ReadingTurnBrain } from '../agents/readingTurn.js';

// → docs/spec/26-source-reads.md#questions

/** The reading turn a question is asked in; tests inject a scripted one. */
export interface QuestionBrain {
  ask(message: string): Promise<TurnOutcome>;
  stop?(): void;
}

export class ClaudeQuestionBrain extends ReadingTurnBrain implements QuestionBrain {
  ask(message: string): Promise<TurnOutcome> {
    return this.turn(message);
  }
}
