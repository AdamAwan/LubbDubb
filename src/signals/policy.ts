// → docs/spec/18-signals.md#configuration

export interface SignalsPolicy {
  enabled: boolean;
  model: string;
  effort: string;
  skill: string;
  mcpConfig: string;
  wakesPerHour: number;
  minFreshMinutes: number;
  maxFreshMinutes: number;
  dropAfterDays: number;
}

export const DEFAULT_SIGNALS: SignalsPolicy = {
  enabled: true,
  model: 'sonnet',
  effort: 'low',
  skill: 'lubbdubb-signals',
  mcpConfig: '',
  wakesPerHour: 4,
  minFreshMinutes: 15,
  maxFreshMinutes: 10_080,
  dropAfterDays: 14,
};

export function validateSignalsPolicy(policy: SignalsPolicy): void {
  if (typeof policy.enabled !== 'boolean')
    throw new Error(`signals.enabled: must be true or false. Got ${JSON.stringify(policy.enabled)}.`);
  for (const key of ['wakesPerHour', 'minFreshMinutes', 'maxFreshMinutes', 'dropAfterDays'] as const) {
    const value = policy[key];
    if (!Number.isInteger(value) || value < 1)
      throw new Error(`signals.${key}: must be a whole number of at least 1. Got ${JSON.stringify(value)}.`);
  }
  if (policy.maxFreshMinutes < policy.minFreshMinutes)
    throw new Error(
      `signals.maxFreshMinutes: must be at least signals.minFreshMinutes (${policy.minFreshMinutes}). Got ${policy.maxFreshMinutes}.`,
    );
  for (const key of ['model', 'skill'] as const) {
    if (typeof policy[key] !== 'string' || policy[key].trim() === '')
      throw new Error(`signals.${key}: must be a non-empty string. Got ${JSON.stringify(policy[key])}.`);
  }
  if (typeof policy.effort !== 'string')
    throw new Error(
      `signals.effort: must be an effort level, or empty for no --effort. Got ${JSON.stringify(policy.effort)}.`,
    );
  if (typeof policy.mcpConfig !== 'string')
    throw new Error(`signals.mcpConfig: must be a path, or empty. Got ${JSON.stringify(policy.mcpConfig)}.`);
}
