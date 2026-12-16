import type { PoolStatus } from '../pool/poolDesk.js';
import type {
  AssessedBotPr,
  FindingActed,
  InsightsPage,
  PoolInsights,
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
  /** The same questions answered from every fleet in the pool; null where this fleet is in none, or has not yet published. */
  pool: PoolInsights | null;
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

/** A fleet suggestion about LubbDubb itself, as it may leave the machine. → docs/spec/insights.md#raising-it-on-lubbdubb */
export interface UpstreamSuggestion {
  subject: string;
  /** The open LubbDubb issue it is a comment on; null where it is a new issue. */
  issue: number | null;
  title: string;
  body: string;
  /** A new issue's prefilled form, or the issue to comment on; null where withheld. */
  url: string | null;
  /** Whether the supervisor's reason was left out because it named something of the install. */
  reasonLeftOut: boolean;
  withheld: string | null;
}

export interface UpstreamSuggestionPayload {
  suggestion: UpstreamSuggestion | null;
  /** Why nothing could be composed: not a git checkout, or no such suggestion. */
  unavailable: string | null;
}

export interface UpstreamSentPayload {
  ok: true;
  url: string;
}
