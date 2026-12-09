// → docs/spec/41-answers-on-a-pull-request.md#configuration

export interface PrAnswersPolicy {
  enabled: boolean;
  skill: string;
}

export const DEFAULT_PR_ANSWERS: PrAnswersPolicy = {
  enabled: true,
  skill: 'lubbdubb-pr-answers',
};

export function validatePrAnswersPolicy(policy: PrAnswersPolicy): void {
  if (typeof policy.enabled !== 'boolean')
    throw new Error(`prAnswers.enabled: must be true or false. Got ${JSON.stringify(policy.enabled)}.`);
  if (typeof policy.skill !== 'string' || policy.skill.trim() === '')
    throw new Error(`prAnswers.skill: must be a non-empty string. Got ${JSON.stringify(policy.skill)}.`);
}
