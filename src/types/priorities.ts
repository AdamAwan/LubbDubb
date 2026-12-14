// → docs/spec/priorities.md

export type RankingStatus = 'running' | 'ok' | 'failed' | 'unauthenticated' | 'limited';

export interface RankingEntry {
  origin: string;
  rank: number;
  reason: string;
}

/** An ask the ranking was shown, and why it should be handled first where it said it should. */
export interface RankingAsk {
  askId: string;
  reason: string | null;
}

export interface PriorityRanking {
  id: string;
  startedAt: string;
  endedAt: string | null;
  status: RankingStatus;
  summary: string | null;
  shown: number;
  costUsd: number | null;
  entries: RankingEntry[];
  asks: RankingAsk[];
}
