// → docs/spec/14-priorities.md#configuration

export interface PrioritiesPolicy {
  enabled: boolean;
  model: string;
  effort: string;
  skill: string;
  mcpConfig: string;
  wakesPerHour: number;
  refreshMinutes: number;
}

export const DEFAULT_PRIORITIES: PrioritiesPolicy = {
  enabled: true,
  model: 'sonnet',
  effort: 'low',
  skill: 'lubbdubb-priorities',
  mcpConfig: '',
  wakesPerHour: 6,
  refreshMinutes: 60,
};

export function validatePrioritiesPolicy(policy: PrioritiesPolicy): void {
  if (typeof policy.enabled !== 'boolean')
    throw new Error(`priorities.enabled: must be true or false. Got ${JSON.stringify(policy.enabled)}.`);
  for (const key of ['wakesPerHour', 'refreshMinutes'] as const) {
    const value = policy[key];
    if (!Number.isInteger(value) || value < 1)
      throw new Error(`priorities.${key}: must be a whole number of at least 1. Got ${JSON.stringify(value)}.`);
  }
  for (const key of ['model', 'skill'] as const) {
    if (typeof policy[key] !== 'string' || policy[key].trim() === '')
      throw new Error(`priorities.${key}: must be a non-empty string. Got ${JSON.stringify(policy[key])}.`);
  }
  if (typeof policy.effort !== 'string')
    throw new Error(
      `priorities.effort: must be an effort level, or empty for no --effort. Got ${JSON.stringify(policy.effort)}.`,
    );
  if (typeof policy.mcpConfig !== 'string')
    throw new Error(`priorities.mcpConfig: must be a path, or empty. Got ${JSON.stringify(policy.mcpConfig)}.`);
}
