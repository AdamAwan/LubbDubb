import type { SupervisorDeps } from '../deps.js';
import { featureLive } from '../feature/features.js';
import { FLEET_GOAL } from '../fleet.js';
import { moduleKey } from '../module/moduleKey.js';
import { moduleLive } from '../module/modules.js';

// → docs/spec/25-insights.md#who-counts-and-who-judges

type Deps = Pick<SupervisorDeps, 'store' | 'config'>;

/**
 * The supervisor that judges a finding: a goal's feature, else that feature's module; a module's own
 * supervisor; else the fleet's. Null where none is on to hear it.
 */
export function findingOwner(deps: Deps, subject: string): number | null {
  const goal = /^goal:(\d+)$/.exec(subject)?.[1];
  if (goal !== undefined) {
    const feature = deps.store.features.featureOf(Number(goal))?.feature ?? null;
    if (feature !== null) {
      if (featureLive(deps, feature)) return feature;
      const module = moduleOfFeature(deps, feature);
      if (module !== null) return module;
    }
  }
  const name = /^module:(.+)$/.exec(subject)?.[1];
  if (name !== undefined) {
    const module = deps.store.modules.byName(name);
    if (module !== null && moduleLive(deps, moduleKey(module.id))) return moduleKey(module.id);
  }
  return deps.config.supervisor.fleet ? FLEET_GOAL : null;
}

function moduleOfFeature(deps: Deps, feature: number): number | null {
  const id = deps.store.modules.moduleOf(feature)?.module ?? null;
  if (id === null) return null;
  return moduleLive(deps, moduleKey(id)) ? moduleKey(id) : null;
}
