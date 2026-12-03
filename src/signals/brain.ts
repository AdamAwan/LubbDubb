import type { TurnOutcome } from '../agents/headlessTurn.js';

// → docs/spec/18-signals.md#the-turn

export interface RefreshInput {
  refreshId: string;
  message: string;
}

export interface SignalsBrain {
  refresh(input: RefreshInput): Promise<TurnOutcome>;
  stop?(): void;
}
