// → docs/spec/09-configuration.md

export type Decider = 'supervisor' | 'rules';

export interface SupervisorPolicy {
  model: string;
  effort: string;
  maxWakes: number;
  wakesPerHour: number;
  fleetWakesPerHour: number;
  turnsPerSession: number;
  skill: string;
  conversationSkill: string;
  passThrough: string[];
  maxWatchMs: number;
  feedRetentionDays: number;
}

export const DEFAULT_DECIDER: Decider = 'supervisor';

export const DEFAULT_SUPERVISOR: SupervisorPolicy = {
  model: 'sonnet',
  effort: 'medium',
  maxWakes: 2,
  wakesPerHour: 12,
  fleetWakesPerHour: 60,
  turnsPerSession: 40,
  skill: 'lubbdubb-supervisor',
  conversationSkill: '',
  passThrough: ['set_work_item_state', 'respond_to_agent', 'no_op'],
  maxWatchMs: 21 * 24 * 60 * 60 * 1000,
  feedRetentionDays: 30,
};

export function validateDecider(decider: unknown): void {
  if (decider === 'supervisor' || decider === 'rules') return;
  throw new Error(
    `Refusing to start: decider is ${JSON.stringify(decider)}, and the only deciders are "supervisor" (a ` +
      `supervisor per goal chooses every move, the default) and "rules" (the v1 rule pipeline decides).`,
  );
}

const WHOLE_AT_LEAST_ONE = [
  'maxWakes',
  'wakesPerHour',
  'fleetWakesPerHour',
  'turnsPerSession',
  'maxWatchMs',
  'feedRetentionDays',
] as const;

export function validateSupervisorPolicy(policy: SupervisorPolicy): void {
  for (const key of WHOLE_AT_LEAST_ONE) {
    const value = policy[key];
    if (!Number.isInteger(value) || value < 1)
      throw new Error(`supervisor.${key}: must be a whole number of at least 1. Got ${JSON.stringify(value)}.`);
  }
  for (const key of ['model', 'effort', 'skill'] as const) {
    if (typeof policy[key] !== 'string' || policy[key].trim() === '')
      throw new Error(`supervisor.${key}: must be a non-empty string. Got ${JSON.stringify(policy[key])}.`);
  }
  if (typeof policy.conversationSkill !== 'string')
    throw new Error(
      `supervisor.conversationSkill: must be a string, empty for /lubbdubb:ask. Got ${JSON.stringify(policy.conversationSkill)}.`,
    );
  if (!Array.isArray(policy.passThrough) || !policy.passThrough.every((t) => typeof t === 'string' && t !== ''))
    throw new Error(
      `supervisor.passThrough: must be a list of action types. Got ${JSON.stringify(policy.passThrough)}.`,
    );
}
