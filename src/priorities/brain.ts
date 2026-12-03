import type { TurnOutcome } from '../supervisor/brain.js';

// → docs/spec/14-priorities.md#the-turn

export interface RankInput {
  rankingId: string;
  message: string;
}

export interface PrioritiesBrain {
  rank(input: RankInput): Promise<TurnOutcome>;
  stop?(): void;
}
