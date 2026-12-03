// → docs/spec/14-priorities.md

export type RankingStatus = 'running' | 'ok' | 'failed' | 'limited';

export interface RankingEntry {
  origin: string;
  rank: number;
  reason: string;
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
}
