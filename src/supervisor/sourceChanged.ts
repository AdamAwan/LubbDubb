import type { Config } from '../config/config.js';
import type { ChangedEntry } from '../store/signals.js';
import type { Store } from '../store/store.js';
import { scopeLabel } from '../signals/entries.js';
import type { SupervisorEvents } from './events.js';
import { featureLive } from './feature/features.js';
import { moduleKey } from './module/moduleKey.js';
import { moduleLive } from './module/modules.js';

// → docs/spec/20-signals.md#who-it-wakes

type Deps = { store: Store; config: Config; events: SupervisorEvents };

function liveModules(deps: Deps): number[] {
  return deps.store.modules
    .list()
    .map((m) => moduleKey(m.id))
    .filter((key) => moduleLive(deps, key));
}

function liveFeatures(deps: Deps): number[] {
  return deps.store.features.features().filter((feature) => featureLive(deps, feature));
}

/** The live supervisors an entry concerns. */
function ownersOf(deps: Deps, entry: ChangedEntry['entry']): number[] {
  if (entry.feature !== null) return featureLive(deps, entry.feature) ? [entry.feature] : [];
  if (entry.module !== null) {
    const module = deps.store.modules.byName(entry.module);
    const key = module === null ? null : moduleKey(module.id);
    return key !== null && moduleLive(deps, key) ? [key] : [];
  }
  const modules = liveModules(deps);
  return modules.length > 0 ? modules : liveFeatures(deps);
}

/** Wakes each changed entry's owner once with its headline; answers how many events were enqueued. */
export function tellSourceChanged(deps: Deps, refreshId: string, changed: readonly ChangedEntry[]): number {
  let told = 0;
  for (const { signal, entry } of changed)
    for (const owner of ownersOf(deps, entry))
      if (
        deps.events.enqueue({
          goal: owner,
          kind: 'source_changed',
          summary: `${signal} (${scopeLabel(entry)}): ${entry.summary}`,
          payload: { signal, feature: entry.feature, module: entry.module },
          dedupeKey: `source_changed:${refreshId}:${signal}:${scopeLabel(entry)}:${owner}`,
        })
      )
        told++;
  return told;
}

/** Whether any feature or module supervisor lives to be told of a source changing. */
export function anyBossLive(deps: Omit<Deps, 'events'>): boolean {
  return (
    deps.store.features.features().some((feature) => featureLive(deps, feature)) ||
    deps.store.modules.list().some((m) => moduleLive(deps, moduleKey(m.id)))
  );
}
