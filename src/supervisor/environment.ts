// → docs/spec/37-the-local-queue.md#the-environment-supervisor

/** The environment supervisor's row in every supervisor table: neither an issue's number, the fleet's 0, nor a module's key. */
export const ENVIRONMENT_GOAL = Number.MIN_SAFE_INTEGER;

export function isEnvironment(goal: number): boolean {
  return goal === ENVIRONMENT_GOAL;
}
