// → docs/spec/guidance.md

/** Where a supervisor says it got something. `judgement` is its own: nothing written says it. */
export type BasisFrom = 'feature' | 'story' | 'plan' | 'docs' | 'code' | 'source' | 'operator' | 'judgement';

/** One thing a supervisor relied on, in the record's own words. */
export interface Basis {
  from: BasisFrom;
  /** The ticket number, the file, the source and record; null for its own judgement. */
  where: string | null;
  quote: string;
  /** The harness found the quote there. False where it cannot read the place, never where it looked and missed. */
  checked: boolean;
}

/** `answer`: a question. `release`: a blocked goal. `brief`: a goal's planner. `send_back`: a plan. `note`: a goal it told. */
export type GuidanceKind = 'answer' | 'release' | 'brief' | 'send_back' | 'note';

/** One thing a supervisor told the work under it, and what that rests on. */
export interface Guidance {
  id: number;
  /** The supervisor's key: a goal, a feature, or a module's negative. */
  by: number;
  byName: string;
  goal: number;
  kind: GuidanceKind;
  asked: string | null;
  said: string;
  basis: Basis[];
  /** The agent it was typed to, where one asked. */
  agentId: string | null;
  at: string;
  correction: string | null;
  correctedAt: string | null;
}
