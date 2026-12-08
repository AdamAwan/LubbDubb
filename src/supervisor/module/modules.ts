import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SupervisedModule, SupervisorEventKind } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';
import { featureLive, liveFeatureOf } from '../feature/features.js';
import { isModuleKey, moduleIdOf, moduleKey } from './moduleKey.js';

// → docs/spec/24-module-supervisor.md

/** The only events a module supervisor hears; any other source's news for its key is dropped. */
export const MODULE_EVENT_KINDS: ReadonlySet<SupervisorEventKind> = new Set([
  'goal_opened',
  'feature_joined',
  'feature_question',
  'feature_changed',
  'inbox_shared',
  'operator_answered',
  'pr_merged',
  'arrived',
  'timer',
  'source_changed',
  'read_matched',
  'read_failing',
  'read_ended',
  'question_answered',
  'count_tripped',
  'check_ended',
  'notes_corrected',
  'doc_change_asked',
]);

/** The most of a module's document a wake carries; past it, the supervisor reads the file itself. */
export const DOC_MAX = 8000;

type Deps = Pick<SupervisorDeps, 'store' | 'config'>;

/** The module a supervisor key stands for, where it is one. */
export function moduleFor(deps: Pick<SupervisorDeps, 'store'>, key: number): SupervisedModule | null {
  return isModuleKey(key) ? deps.store.modules.get(moduleIdOf(key)) : null;
}

/** Whether a module supervisor is on and may still be woken. */
export function moduleLive(deps: Deps, key: number): boolean {
  if (!deps.config.supervisor.module || moduleFor(deps, key) === null) return false;
  const row = deps.store.supervisor.get(key);
  return row !== null && row.status !== 'retired';
}

/** The key of the live module supervisor a feature answers to, or null. */
export function liveModuleOf(deps: Deps, feature: number): number | null {
  const id = deps.store.modules.moduleOf(feature)?.module ?? null;
  if (id === null) return null;
  const key = moduleKey(id);
  return moduleLive(deps, key) ? key : null;
}

/** The features a module supervisor speaks for: placed under it, with a live feature supervisor. */
export function liveFeaturesOf(deps: Deps, key: number): number[] {
  return deps.store.modules.featuresOf(moduleIdOf(key)).filter((feature) => featureLive(deps, feature));
}

/** What a feature's wake carries of its module: its name, its document's path and its supervisor's notes. */
export function moduleContextFor(deps: Deps, feature: number): { name: string; doc: string; notes: string } | null {
  const key = liveModuleOf(deps, feature);
  const module = key === null ? null : moduleFor(deps, key);
  if (key === null || module === null) return null;
  return { name: module.name, doc: module.doc, notes: deps.store.supervisor.get(key)?.notes ?? '' };
}

/** Tells every live feature under a module something its module supervisor decided. */
export function notifyFeatures(
  deps: Pick<SupervisorDeps, 'store' | 'config' | 'events'>,
  key: number,
  summary: string,
  payload: Record<string, unknown>,
): number[] {
  const features = liveFeaturesOf(deps, key);
  for (const feature of features)
    deps.events.enqueue({ goal: feature, kind: 'module_note', summary, payload: { module: key, ...payload } });
  return features;
}

/** Hands a goal's news to the module its feature belongs to, where both have live supervisors. */
export function tellModuleOfGoal(
  deps: Pick<SupervisorDeps, 'store' | 'config' | 'events'>,
  goal: number,
  event: { kind: 'pr_merged' | 'arrived'; summary: string; payload: Record<string, unknown>; dedupeKey: string },
): void {
  const feature = liveFeatureOf(deps, goal);
  const key = feature === null ? null : liveModuleOf(deps, feature);
  if (key === null) return;
  deps.events.enqueue({
    goal: key,
    kind: event.kind,
    summary: `#${goal} (feature #${feature}): ${event.summary}`,
    payload: { goal, feature, ...event.payload },
    dedupeKey: `module:${key}:${event.dedupeKey}`,
  });
}

export type ModuleDoc =
  { kind: 'read'; text: string; cut: boolean } | { kind: 'missing' } | { kind: 'unreadable'; why: string };

/** The module's document as the repository holds it now: read fresh on every wake, never copied. */
export function readModuleDoc(repoRoot: string, doc: string, max = DOC_MAX): ModuleDoc {
  let text: string;
  try {
    text = readFileSync(join(repoRoot, doc), 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'missing' };
    return { kind: 'unreadable', why: err instanceof Error ? err.message : String(err) };
  }
  return text.length > max ? { kind: 'read', text: text.slice(0, max), cut: true } : { kind: 'read', text, cut: false };
}
