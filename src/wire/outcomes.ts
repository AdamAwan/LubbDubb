import type { ResearchNode, ResearchTicket } from '../types.js';

// → docs/spec/outcomes.md#in-the-cockpit

/** A linked tracker item, with what the tracker mirror knows of it; the mirror fields are null where it has never read it. */
export interface OutcomeTicket extends ResearchTicket {
  title: string | null;
  state: string | null;
  url: string | null;
  /** The items under it in the tracker: a link to a Feature covers its stories. */
  covers: number;
  /** Its module as the harness last placed it, a story by its Feature's; null where `supervisor.moduleExtension` is off. */
  module: OutcomeModule | null;
}

/** `known: false` where the harness never placed it; `name: null` where the `moduleOf` extension said it is in no module. */
export type OutcomeModule = { known: false } | { known: true; name: string | null };

/** The modules an outcome's tickets fall in: a roll-up of the tickets, never a module of its own. */
export interface OutcomeModules {
  names: string[];
  /** Tickets placed in no module. */
  inNoModule: number;
  /** Tickets the harness never placed. */
  notKnown: number;
}

export interface OutcomeNode extends ResearchNode {
  tickets: OutcomeTicket[];
}

/** One line of a drawn tree: a node at a depth, or an empty layer under one. */
export interface OutcomeRow {
  depth: number;
  /** The node's id; null on an empty-layer line. */
  id: string | null;
  /** The text of an empty-layer line; null on a node's line. */
  empty: string | null;
  /** The parent it is drawn under, with its fit; null at a root. */
  fit: string | null;
  /** The node's other parents, by title, each with its fit. */
  alsoUnder: { id: string; title: string; fit: string | null }[];
}

/** One outcome and the tree drawn under it. */
interface OutcomeTree {
  outcome: string;
  rows: OutcomeRow[];
  /** Null where `supervisor.moduleExtension` is off. */
  modules: OutcomeModules | null;
}

type OutcomeGapKind = 'no-reading' | 'no-work' | 'no-why';

/** Something the tree says is missing. A gap is shown, never acted on. */
interface OutcomeGap {
  kind: OutcomeGapKind;
  /** The node it is about; null where it is about a tracker item no node reaches. */
  node: string | null;
  ticket: number | null;
  text: string;
}

/** `GET /api/outcomes`: the last reading of the `research-tree` script, drawn. */
export interface OutcomesPage {
  /** `missing` where the project lists no `research-tree` script; `unknown` where the read could not tell. */
  status: 'answered' | 'unknown' | 'missing';
  /** Why it is `unknown` or `missing`; null when answered. */
  detail: string | null;
  readAt: string | null;
  /** The notes the script read, as it says. */
  seen: number | null;
  /** Rows the script answered that could not be read as a node. */
  dropped: number;
  nodes: OutcomeNode[];
  trees: OutcomeTree[];
  /** Nodes no outcome holds, drawn as their own trees. */
  loose: OutcomeRow[];
  gaps: OutcomeGap[];
}
