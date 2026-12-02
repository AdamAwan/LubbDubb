import { loadConfig as loadProductConfig, type Config } from '../../src/config/config.js';
import { DEFAULT_SUPERVISOR } from '../../src/supervisor/policy.js';

const EVERY_ACTION_TYPE = [
  'dispatch_code_agent',
  'dispatch_desk_agent',
  'escalate_to_human',
  'respond_to_agent',
  'reply_on_pr',
  'merge_pr',
  'propose_plan',
  'propose_validation_plan',
  'propose_plan_amendment',
  'propose_shortfall',
  'update_pr_branch',
  'requeue_ci_check',
  'set_work_item_state',
  'no_op',
];

// Most tests drive the rule pipeline, so every action passes through; a test of the supervisor uses loadSupervisedConfig.
export function loadConfig(overrides: Partial<Config> = {}): Config {
  return loadProductConfig({
    ...overrides,
    supervisor: overrides.supervisor ?? { ...DEFAULT_SUPERVISOR, passThrough: EVERY_ACTION_TYPE },
  });
}

export function loadSupervisedConfig(overrides: Partial<Config> = {}): Config {
  return loadProductConfig(overrides);
}
