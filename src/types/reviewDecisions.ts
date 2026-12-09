// → docs/spec/43-review-across-parts.md

/** A goal's open pull requests and the unhandled review threads across them, while it has two or more. */
export interface ReviewRound {
  goal: number;
  prs: number[];
  /** Each unhandled thread's signal ref: the thread and the id of its newest message. */
  threads: { pr: number; ref: string }[];
}

export interface ReviewDecision {
  id: number;
  goal: number;
  decisions: string;
  /** The round's thread refs when the decisions were recorded. */
  covers: string[];
  reason: string;
  decidedAt: string;
}
