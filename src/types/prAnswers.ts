// → docs/spec/41-answers-on-a-pull-request.md

/** The four questions a reviewer must be able to answer, in the order the block draws them. */
export type PrAnswerQuestion = 'asked-for' | 'undone' | 'missing' | 'reach';

/** How much an answer needs reading: the agent picks it, the harness draws the light. */
export type PrAnswerLevel = 'clear' | 'look' | 'stop';

/**
 * One question's answer: what it is and what it rests on, or `unknown` with why. `level` and
 * `verdict` are absent only on a row recorded before they existed. `fix`, only on an
 * answer short of `clear`, is a change on the branch that would make it `clear`, where one is worth making.
 */
export type PrAnswer =
  | { kind: 'answer'; answer: string; restsOn: string; level?: PrAnswerLevel; verdict?: string; fix?: string }
  | { kind: 'unknown'; why: string };

export interface PrAnswers {
  prNumber: number;
  /** The head commit the answers were written for. */
  headSha: string;
  answers: Readonly<Record<PrAnswerQuestion, PrAnswer>>;
  /** Paths, files or folders, a reviewer should read closely; empty where the answers named none. */
  lookAt: string[];
  agentId: string | null;
  answeredAt: string;
  /** When the block went onto the pull request; null while it is owed. */
  pushedAt: string | null;
}

export type PrAnswersInput = Omit<PrAnswers, 'answeredAt' | 'pushedAt'>;

/** A watched, described pull request whose head commit has no answers yet. */
export interface PrAnswersOwed {
  prNumber: number;
  headSha: string;
  /** The issue its plan, ruling and signals are read from; null where it maps to none. */
  issueNumber: number | null;
  /** The part that opened it; null for a pull request the harness did not open. */
  partOrigin: string | null;
}

/** One answer short of `clear` that names a fix the branch can make. */
export interface PrAnswerGap {
  question: PrAnswerQuestion;
  level: Exclude<PrAnswerLevel, 'clear'>;
  verdict: string;
  answer: string;
  fix: string;
}

/** A pull request the harness opened whose answers on its current head name fixes. */
export interface PrAnswerGaps {
  prNumber: number;
  headSha: string;
  gaps: PrAnswerGap[];
}
