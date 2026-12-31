// → docs/spec/step-ins.md

/**
 * `corrected`: something a supervisor said, or its notes. `answered`: a question that reached the operator.
 * `answered_first`: one still with a supervisor. `note`: words left on a goal. `typed`: words typed to an agent.
 * `declined`: a plan turned down.
 */
export type StepInKind = 'corrected' | 'answered' | 'answered_first' | 'note' | 'typed' | 'declined';

/** `suggested`: a change to a ticket or document. `notes`: kept in its notes. `operator`: only the operator can close it. */
export type StepInFixHow = 'suggested' | 'notes' | 'operator';

interface StepInFix {
  how: StepInFixHow;
  line: string;
  at: string;
}

/** One time the operator had to step in. */
export interface StepIn {
  id: number;
  /** The supervisor that has to say why: a goal, a feature, or a module's negative key. */
  owner: number;
  goal: number | null;
  kind: StepInKind;
  /** The label-use subject its cause is recorded on. */
  subject: string;
  asked: string | null;
  said: string;
  at: string;
  fix: StepInFix | null;
}
