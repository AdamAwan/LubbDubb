import { loadConfig as loadProductConfig, type Config } from '../../src/config/config.js';

// The suite was written against the rule pipeline deciding; a test of the supervisor names it.
export function loadConfig(overrides: Partial<Config> = {}): Config {
  return loadProductConfig({ decider: 'rules', ...overrides });
}
