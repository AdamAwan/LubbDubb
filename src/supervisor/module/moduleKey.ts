import { ENVIRONMENT_GOAL } from '../environment.js';

// → docs/spec/24-module-supervisor.md#one-more-supervisor

/** A module supervisor's row in every supervisor table: the negative of its module's id, never an issue's number. */
export function moduleKey(id: number): number {
  return -id;
}

export function isModuleKey(goal: number): boolean {
  return goal < 0 && goal !== ENVIRONMENT_GOAL;
}

/** The id of the module whose supervisor this key is. */
export function moduleIdOf(key: number): number {
  return -key;
}
