import type { Config } from '../config/config.js';
import type { Harness } from '../harness.js';
import { TownKeeper } from '../town/keeper.js';
import type { Foundation } from './systemFoundation.js';

// → docs/spec/robot-town.md

export function wireTown(config: Config, base: Foundation, harness: Harness): TownKeeper {
  const { store, errors } = base;
  const town = new TownKeeper(store, {
    enabled: config.town.enabled,
    modules: config.supervisor.module && config.supervisor.moduleExtension,
    pickupStates: config.issuePickupStates,
    containerTypes: config.issueContainerTypes,
  });
  harness.on('cycle:end', () => {
    try {
      town.scan();
    } catch (err) {
      errors.record({ source: 'cycle', message: `Robot Town scan failed: ${(err as Error).message}` });
    }
  });
  return town;
}
