import type { StepIn } from '../types.js';

// → docs/spec/step-ins.md#in-the-cockpit

export interface StepInCause {
  /** A `gap` label; `nothing-missing` where a person was always going to be needed. */
  label: string;
  line: string;
  /** Where it should have been written, a `source` label. */
  source: string | null;
  by: string;
}

export interface StepInView extends Omit<StepIn, 'id'> {
  key: string;
  ownerName: string;
  /** Null until its supervisor says why. */
  cause: StepInCause | null;
  /** When the same cause was last said to be fixed, before this happened. */
  cameBackAfter: string | null;
}

export interface StepInsPayload {
  days: number;
  /** Newest first. */
  stepIns: StepInView[];
}
