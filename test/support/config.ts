import { loadConfig as loadProductConfig, type Config } from '../../src/config/config.js';
import { ACTION_TYPES } from '../../src/dispatcher/actions.js';
import { DEFAULT_SUPERVISOR } from '../../src/supervisor/policy.js';

// Most tests drive the rule pipeline, so every action passes through; a test of the supervisor uses loadSupervisedConfig.
export function loadConfig(overrides: Partial<Config> = {}): Config {
  return loadProductConfig({
    ...overrides,
    supervisor: { ...DEFAULT_SUPERVISOR, passThrough: [...ACTION_TYPES], ...overrides.supervisor },
  });
}

export function loadSupervisedConfig(overrides: Partial<Config> = {}): Config {
  return loadProductConfig(overrides);
}
