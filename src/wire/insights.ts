import type { PoolStatus } from '../pool/poolDesk.js';
import type {
  AssessedBotPr,
  FindingActed,
  InsightsPage,
  BotPrRiskStanding,
  BotPrsReading,
  PoolFleetReading,
  Retrospective,
  ScratchEntry,
} from '../types.js';

export interface RetrospectivePayload {
  retrospective: Retrospective | null;
}

export interface ScratchpadPayload {
  padRef: string;
  entries: ScratchEntry[];
}

export interface BotPrsPayload extends BotPrsReading {
  pullRequests: AssessedBotPr[];
  risk: BotPrRiskStanding;
}

export interface PoolStatePayload {
  status: PoolStatus | null;
  fleets: PoolFleetReading[];
}

export interface InsightsPagePayload {
  page: InsightsPage;
}

export interface FindingActedPayload {
  ok: true;
  acted: FindingActed;
  ticketRef: string | null;
}

export interface LabelDecidedPayload {
  ok: true;
  relabelled: number;
}
