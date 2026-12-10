// → docs/spec/41-answers-on-a-pull-request.md#configuration

export interface PrAnswersPolicy {
  enabled: boolean;
  skill: string;
  maxAnswerChars: number;
  maxVerdictChars: number;
  maxRestsOnChars: number;
}

/** The bounds `pr_answers` refuses past, and the prompt states. */
export type PrAnswerBounds = Pick<PrAnswersPolicy, 'maxAnswerChars' | 'maxVerdictChars' | 'maxRestsOnChars'>;

export const DEFAULT_PR_ANSWERS: PrAnswersPolicy = {
  enabled: true,
  skill: 'lubbdubb-pr-answers',
  maxAnswerChars: 240,
  maxVerdictChars: 40,
  maxRestsOnChars: 120,
};

const BOUNDS = ['maxAnswerChars', 'maxVerdictChars', 'maxRestsOnChars'] as const;

export function validatePrAnswersPolicy(policy: PrAnswersPolicy): void {
  if (typeof policy.enabled !== 'boolean')
    throw new Error(`prAnswers.enabled: must be true or false. Got ${JSON.stringify(policy.enabled)}.`);
  if (typeof policy.skill !== 'string' || policy.skill.trim() === '')
    throw new Error(`prAnswers.skill: must be a non-empty string. Got ${JSON.stringify(policy.skill)}.`);
  for (const key of BOUNDS) {
    const value = policy[key];
    if (!Number.isInteger(value) || value < 1)
      throw new Error(
        `prAnswers.${key}: must be a whole number of characters, 1 or more. Got ${JSON.stringify(value)}.`,
      );
  }
}
