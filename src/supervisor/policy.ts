import { validateModelArgs } from '../agents/agentProtocol.js';
import { validateSkillName } from '../skills/projectSkills.js';

// → docs/spec/configuration.md

export interface SupervisorPolicy {
  model: string;
  effort: string;
  maxWakes: number;
  wakesPerHour: number;
  fleetWakesPerHour: number;
  turnsPerSession: number;
  skill: string;
  proofPlanSkill: string;
  previewSkill: string;
  conversationSkill: string;
  passThrough: string[];
  maxWatchMs: number;
  feedRetentionDays: number;
  shelveAfterMinutes: number;
  fleet: boolean;
  feature: boolean;
  featureWakesPerHour: number;
  featureReplansPerDay: number;
  stalePlanMerges: number;
  featureExtension: boolean;
  module: boolean;
  moduleWakesPerHour: number;
  moduleExtension: boolean;
}

export const DEFAULT_SUPERVISOR: SupervisorPolicy = {
  model: 'haiku',
  effort: 'medium',
  maxWakes: 2,
  wakesPerHour: 12,
  fleetWakesPerHour: 60,
  turnsPerSession: 40,
  skill: 'lubbdubb-supervisor',
  proofPlanSkill: 'proof-plan',
  previewSkill: 'preview',
  conversationSkill: '',
  passThrough: ['set_work_item_state', 'respond_to_agent', 'no_op'],
  maxWatchMs: 21 * 24 * 60 * 60 * 1000,
  feedRetentionDays: 30,
  shelveAfterMinutes: 30,
  fleet: true,
  feature: true,
  featureWakesPerHour: 6,
  featureReplansPerDay: 2,
  stalePlanMerges: 5,
  featureExtension: false,
  module: true,
  moduleWakesPerHour: 4,
  moduleExtension: false,
};

const WHOLE_AT_LEAST_ONE = [
  'maxWakes',
  'wakesPerHour',
  'fleetWakesPerHour',
  'featureWakesPerHour',
  'moduleWakesPerHour',
  'turnsPerSession',
  'maxWatchMs',
  'feedRetentionDays',
] as const;

function validateZeroForNever(policy: SupervisorPolicy): void {
  for (const key of ['featureReplansPerDay', 'stalePlanMerges'] as const)
    if (!Number.isInteger(policy[key]) || policy[key] < 0)
      throw new Error(`supervisor.${key}: must be a whole number, 0 for never. Got ${JSON.stringify(policy[key])}.`);
}

export function validateSupervisorPolicy(policy: SupervisorPolicy): void {
  for (const key of WHOLE_AT_LEAST_ONE) {
    const value = policy[key];
    if (!Number.isInteger(value) || value < 1)
      throw new Error(`supervisor.${key}: must be a whole number of at least 1. Got ${JSON.stringify(value)}.`);
  }
  validateModelArgs('supervisor', policy);
  if (typeof policy.skill !== 'string' || policy.skill.trim() === '')
    throw new Error(`supervisor.skill: must be a non-empty string. Got ${JSON.stringify(policy.skill)}.`);
  validateSkillName('supervisor.proofPlanSkill', policy.proofPlanSkill);
  validateSkillName('supervisor.previewSkill', policy.previewSkill);
  if (!Number.isInteger(policy.shelveAfterMinutes) || policy.shelveAfterMinutes < 0)
    throw new Error(
      `supervisor.shelveAfterMinutes: must be a whole number of minutes, 0 to never offer a shelf. Got ${JSON.stringify(policy.shelveAfterMinutes)}.`,
    );
  validateZeroForNever(policy);
  if (typeof policy.fleet !== 'boolean')
    throw new Error(`supervisor.fleet: must be true or false. Got ${JSON.stringify(policy.fleet)}.`);
  for (const key of ['feature', 'featureExtension', 'module', 'moduleExtension'] as const)
    if (typeof policy[key] !== 'boolean')
      throw new Error(`supervisor.${key}: must be true or false. Got ${JSON.stringify(policy[key])}.`);
  if (typeof policy.conversationSkill !== 'string')
    throw new Error(
      `supervisor.conversationSkill: must be a string, empty for /lubbdubb:ask. Got ${JSON.stringify(policy.conversationSkill)}.`,
    );
  if (!Array.isArray(policy.passThrough) || !policy.passThrough.every((t) => typeof t === 'string' && t !== ''))
    throw new Error(
      `supervisor.passThrough: must be a list of action types. Got ${JSON.stringify(policy.passThrough)}.`,
    );
}
