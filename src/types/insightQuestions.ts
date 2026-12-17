import type { GoalKind } from './goals.js';
import type { Effort, Finding } from './insights.js';

// → docs/spec/insights.md#the-four-questions

/** The four questions the page is built around; every finding and check answers exactly one. → docs/spec/insights.md#the-four-questions */
export type InsightQuestion = 'right_work' | 'done_right' | 'time' | 'capacity';

/** A finding as the page ships it: tagged with the question its first line's check answers. */
export interface PageFinding extends Finding {
  question: InsightQuestion;
}

/** One kind of work over one week. → docs/spec/insights.md#kinds-of-work */
export interface KindWeek {
  /** Goals of this kind with a merge in the week. */
  shipped: number;
  /** Of those, merged without a send-back: held the first time. */
  clean: number;
  /** The median agent time and cost each shipped goal holds; null with none shipped. */
  agentMsPerShipped: number | null;
  costPerShippedUsd: number | null;
  /** Asks about goals of this kind settled in the week, those that suggested an answer, and those settled as suggested. */
  asksSettled: number;
  asksSuggested: number;
  asksTaken: number;
}

export interface KindStats {
  kind: GoalKind;
  now: KindWeek;
  before: KindWeek;
}

/** Whether the Outcomes page's tree was read: off, on with no kept reading, or read. */
type TraceState = 'off' | 'no_reading' | 'read';

export interface UntracedGoal extends Effort {
  goal: number;
  title: string | null;
  rank: number | null;
}

/** Whether agent time went on goals that trace to an opportunity, and on the goals ranked first. → docs/spec/insights.md#right-work */
export interface RightWork {
  trace: TraceState;
  /** When the kept reading was taken; null unless `read`. */
  readAt: string | null;
  /** Agent time on goals in the window: the whole the shares are of. */
  goalMs: number;
  /** The share on goals reached from an opportunity; null unless `read` with goal time to share. */
  traced: number | null;
  /** The share on the goals ranked in the top five; null with no goal time. */
  top: number | null;
  /** The goals with the most agent time that no opportunity reaches; empty unless `read`. */
  untraced: UntracedGoal[];
}
