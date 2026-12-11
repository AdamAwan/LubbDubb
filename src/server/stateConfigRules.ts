import type { Config } from '../config/config.js';
import { effectivePickupStates } from '../dispatcher/issuePickup.js';
import { watchSourceDeclarations } from '../environments/watchSource.js';
import type { CockpitState } from '../wire.js';

// → docs/spec/16-http-api.md

export function workItemStateRules(config: Config): CockpitState['config']['stateRules'] {
  const pickup = effectivePickupStates({
    pickupStates: config.issuePickupStates,
    inProgressState: config.issueInProgressState,
  });
  if (pickup === undefined || pickup.length === 0) return null;
  return {
    pickup,
    inProgress: config.issueInProgressState ?? null,
    inReview: config.issueInReviewState ?? null,
    returnsTo: config.issuePickupStates?.[0] ?? null,
  };
}

export function trackerName(provider: string): CockpitState['config']['trackerName'] {
  if (provider === 'github') return 'GitHub';
  if (provider === 'azure') return 'ADO';
  return null;
}

/* The declaration, in promotion order, and never a goal's reading of it: the goal page's
   obligation tabs are the deployment's shape, so a goal that has reached nothing draws the
   same row as one that has arrived everywhere.
   → docs/spec/17-cockpit.md#the-panes */
export function cockpitEnvironments(config: Config): CockpitState['config']['environments'] {
  return config.environments.map((env) => ({
    name: env.name,
    opens: [...(env.arrival?.opens ?? [])],
    watched: env.watch !== undefined,
    watchSources: watchSourceDeclarations(env.watch),
    validates: env.validate !== undefined,
  }));
}
