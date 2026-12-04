import { oneLine } from '../asks/lines.js';
import type { SupervisorDeps } from './deps.js';
import { featureLive, notifyGoals } from './feature/features.js';
import { isModuleKey, moduleIdOf } from './module/moduleKey.js';
import { liveModuleOf, moduleFor, moduleLive, notifyFeatures } from './module/modules.js';

// → docs/spec/22-feature-supervisor.md#the-record-and-the-notes, docs/spec/24-module-supervisor.md#context-flows-down

export const NOTES_MAX = 4000;

type Deps = Pick<SupervisorDeps, 'store' | 'config' | 'events'>;

export type BossNotesWrite = { written: false; why: 'too_long' | 'unchanged' } | { written: true; told: number[] };

/** Whether `key` is a feature's or a module's supervisor that may still be woken: the bosses whose notes flow down. */
export function bossLive(deps: Pick<SupervisorDeps, 'store' | 'config'>, key: number): boolean {
  return isModuleKey(key) ? moduleLive(deps, key) : featureLive(deps, key);
}

function bossName(deps: Pick<SupervisorDeps, 'store'>, key: number): string {
  return isModuleKey(key) ? `module ${moduleFor(deps, key)?.name ?? moduleIdOf(key)}` : `feature #${key}`;
}

/** Tells a feature's live goals with a `feature_note`, and its live module with a `feature_changed`, that the feature changed. */
export function tellFeatureChanged(
  deps: Deps,
  feature: number,
  summary: string,
  payload: Record<string, unknown>,
  dedupe?: string,
): number[] {
  const told = notifyGoals(deps, feature, summary, {}, dedupe);
  const module = liveModuleOf(deps, feature);
  if (module !== null)
    deps.events.enqueue({
      goal: module,
      kind: 'feature_changed',
      summary,
      payload,
      ...(dedupe === undefined ? {} : { dedupeKey: `${dedupe}:module` }),
    });
  return told;
}

/**
 * Replaces a feature's or a module's notes and tells those below, and a feature's module, that they changed.
 * Written by the operator, the boss itself hears it with `notes_corrected`.
 */
export function writeBossNotes(
  deps: Deps,
  key: number,
  notes: string,
  reason: string,
  by: 'supervisor' | 'operator',
): BossNotesWrite {
  if (notes.length > NOTES_MAX) return { written: false, why: 'too_long' };
  const before = deps.store.supervisor.get(key)?.notes ?? '';
  if (before === notes) return { written: false, why: 'unchanged' };
  deps.store.supervisor.setNotes(key, notes);
  const who = bossName(deps, key);
  const summary = `${who}'s notes ${by === 'operator' ? 'corrected by the operator' : 'changed'}: ${oneLine(reason)}`;
  const told = isModuleKey(key)
    ? notifyFeatures(deps, key, summary, {})
    : tellFeatureChanged(deps, key, summary, { feature: key, notes });
  if (by === 'operator')
    deps.events.enqueue({
      goal: key,
      kind: 'notes_corrected',
      summary: `The operator corrected your notes: ${oneLine(reason)}`,
      payload: { before, notes, reason },
    });
  return { written: true, told };
}
