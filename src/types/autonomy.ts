import type { GoalKind } from './goals.js';

// → docs/spec/autonomy.md

/** A sign-off the operator can let go, per kind of work. The goal and the plan are never one of them. */
export type SignOff = 'proof_plan' | 'merge' | 'verdict';

/** `ask` is today's behaviour: the sign-off waits on a person. */
export type SwitchState = 'ask' | 'let_go';

/** Who turned a switch: the operator, or the harness taking one back. The harness never lets one go. */
export type SwitchBy = 'operator' | 'harness';

/** One turn of one switch, as the change log keeps it; the newest per kind and sign-off is its state. */
export interface SwitchChange {
  id: number;
  kind: GoalKind;
  signOff: SignOff;
  state: SwitchState;
  by: SwitchBy;
  reason: string | null;
  at: string;
}

/** A switch as it stands: `since` and `by` are null for one never turned. */
export interface SignOffSwitch {
  signOff: SignOff;
  state: SwitchState;
  since: string | null;
  by: SwitchBy | null;
  reason: string | null;
}

/** What the record says of one sign-off for one kind over the counted weeks. */
export interface Earned {
  signOff: SignOff;
  earned: boolean;
  /** Settled in the counted weeks. */
  counted: number;
  /** Of those, the ones settled as suggested. */
  asSuggested: number;
  /** Why it is not earned, in a line; null when earned. */
  short: string | null;
}

/** A sign-off a switch let through without a click, until it is spot-checked. */
export interface AutonomyPass {
  id: number;
  kind: GoalKind;
  signOff: SignOff;
  goal: number;
  /** What it settled: `proof_plan:12:3`, `pr:42:merge`, `human_task:7`. */
  ref: string;
  /** The authority, as the settled record's note names it. */
  note: string;
  at: string;
  sentBackAt: string | null;
}

export interface KindAutonomy {
  kind: GoalKind;
  switches: SignOffSwitch[];
  earned: Earned[];
}

export interface AutonomyReading {
  kinds: KindAutonomy[];
  /** Whether the project declares a `release-gate` script; without one the merge switch lets nothing through. */
  releaseGate: boolean;
  lastSpotCheckAt: string | null;
  /** Every pass since the last spot-check, newest first. */
  sinceSpotCheck: AutonomyPass[];
}
