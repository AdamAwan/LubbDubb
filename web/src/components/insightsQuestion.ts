import type { InsightsKind, InsightsQuestion } from '../cockpit/place.js';
import type { AutonomyPayload, InsightsPagePayload } from '../types.js';

// → docs/spec/insights.md#the-four-questions

type Page = InsightsPagePayload['page'];
type VitalKey = keyof Page['vitals'];
export type KindAutonomy = AutonomyPayload['kinds'][number];
export type SignOff = KindAutonomy['switches'][number]['signOff'];
type SwitchState = KindAutonomy['switches'][number]['state'];

/** Where Insights' drill-downs and kind pages go: places, never component state. */
export interface InsightsNav {
  openQuestion(question: InsightsQuestion | null): void;
  openKind(kind: InsightsKind | null): void;
}

/** What the kind page's buttons do; each reads the autonomy again once the server has it. */
export interface AutonomyHandlers {
  setSwitch(kind: InsightsKind, signOff: SignOff, state: SwitchState): Promise<void>;
  /** `seen`: the newest pass shown, so one recorded since is not marked checked unseen. */
  spotChecked(seen: number | null): Promise<void>;
  sendBack(id: number, note: string): Promise<void>;
}

export const QUESTION_TITLES: Readonly<Record<InsightsQuestion, string>> = {
  right_work: 'Right work?',
  done_right: 'Done right?',
  time: 'Your time well spent?',
  capacity: 'Capacity going far?',
};

export const QUESTION_WHY: Readonly<Record<InsightsQuestion, string>> = {
  right_work:
    'Whether agent time goes on the goals that matter: ones that trace to an opportunity on the Outcomes page, and the ones you ranked first.',
  done_right:
    'Whether what merges holds: merged without a send-back, shipped with something to show it works, and review looking where the faults are.',
  time: 'Whether what reaches you is worth your time: how long asks wait on you, which you always settle as suggested, and whether the advice is any good.',
  capacity:
    'Whether the allowance goes far: what a shipped goal costs, where its clock goes, and what each layer of the fleet spends.',
};

/** Each question's own vitals, in the order its drill-down draws them; worse if any is. */
export const QUESTION_VITALS: Readonly<Record<InsightsQuestion, readonly VitalKey[]>> = {
  right_work: [],
  done_right: ['mergedClean', 'shippedChecked'],
  time: ['askWaitMs'],
  capacity: ['agentMsPerShippedGoal', 'allowanceRunsOut'],
};

export function questionWorse(question: InsightsQuestion, vitals: Page['vitals']): boolean {
  return QUESTION_VITALS[question].some((key) => vitals[key].worse);
}

export const KIND_TITLES: Readonly<Record<InsightsKind, string>> = {
  feature: 'New features',
  bug: 'Bug fixes',
  tech_debt: 'Tech debt',
};

export const SIGN_OFF_TITLES: Readonly<Record<SignOff, string>> = {
  proof_plan: 'Proof plan',
  merge: 'Merge',
  verdict: 'Verdict',
};
