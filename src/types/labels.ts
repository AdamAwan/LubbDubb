/** The questions a label answers. → docs/spec/insights.md#labels */
export type LabelQuestion = 'gap' | 'send_back' | 'review_comment' | 'source';

/** `core` and `project` are never stored; a proposal is `provisional` until the overseer decides. */
export type LabelStatus = 'core' | 'project' | 'provisional' | 'approved' | 'rejected';

export interface Label {
  question: LabelQuestion;
  name: string;
  status: LabelStatus;
  /** A proposal's suggested fold, or where a rejected label's uses went. */
  foldsInto: string | null;
  /** What the proposer said it is for. */
  line: string | null;
  proposedBy: string | null;
  proposedAt: string | null;
  decidedAt: string | null;
}

export interface LabelProposal {
  question: LabelQuestion;
  name: string;
  foldsInto: string;
  line: string;
  by: string;
}

/** One decision's label: the reason, from its question's list, with its line. */
export interface LabelUse {
  question: LabelQuestion;
  label: string;
  line: string;
  goal: number | null;
  /** What was labelled: `escalation:<id>`, `send_back:<id>`, `thread:<pr>:<thread>`, `instruct:<id>`, `plan:<id>`, `proof_plan:<goal>:<version>`, or a step-in's own (`docs/spec/step-ins.md`). */
  subject: string;
  at: string;
  by: string;
}

export type LabelUseInput = Omit<LabelUse, 'at'>;

/** A label the overseer is asked about on the Insights page. */
export interface LabelToDecide {
  question: LabelQuestion;
  name: string;
  /** `provisional`: approve or fold; `unused`: no use in thirty days, proposed for removal. */
  ask: 'provisional' | 'unused';
  foldsInto: string | null;
  line: string | null;
  proposedBy: string | null;
  uses: number;
  lastUsedAt: string | null;
  /** Where it may be folded: its question's labels, less itself and every provisional one. */
  folds: string[];
}
