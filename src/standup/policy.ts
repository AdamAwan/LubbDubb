// → docs/spec/17-standup.md#configuration

export interface StandupPolicy {
  enabled: boolean;
  time: string;
  weekdaysOnly: boolean;
  model: string;
  effort: string;
  skill: string;
  mcpConfig: string;
}

export const DEFAULT_STANDUP: StandupPolicy = {
  enabled: true,
  time: '09:00',
  weekdaysOnly: true,
  model: 'sonnet',
  effort: 'medium',
  skill: 'lubbdubb-standup',
  mcpConfig: '',
};

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function standupMinuteOfDay(time: string): number {
  const m = TIME.exec(time);
  if (m === null) throw new Error(`not a time of day: ${time}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

export function validateStandupPolicy(policy: StandupPolicy): void {
  for (const key of ['enabled', 'weekdaysOnly'] as const) {
    if (typeof policy[key] !== 'boolean')
      throw new Error(`standup.${key}: must be true or false. Got ${JSON.stringify(policy[key])}.`);
  }
  if (typeof policy.time !== 'string' || !TIME.test(policy.time))
    throw new Error(
      `standup.time: must be a local time of day as HH:MM, e.g. "09:00". Got ${JSON.stringify(policy.time)}.`,
    );
  for (const key of ['model', 'skill'] as const) {
    if (typeof policy[key] !== 'string' || policy[key].trim() === '')
      throw new Error(`standup.${key}: must be a non-empty string. Got ${JSON.stringify(policy[key])}.`);
  }
  if (typeof policy.effort !== 'string')
    throw new Error(
      `standup.effort: must be an effort level, or empty for no --effort. Got ${JSON.stringify(policy.effort)}.`,
    );
  if (typeof policy.mcpConfig !== 'string')
    throw new Error(`standup.mcpConfig: must be a path, or empty. Got ${JSON.stringify(policy.mcpConfig)}.`);
}
