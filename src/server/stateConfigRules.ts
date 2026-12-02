import type { Config } from '../config/config.js';
import { effectivePickupStates } from '../dispatcher/issuePickup.js';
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
