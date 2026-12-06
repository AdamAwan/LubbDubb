import type { ErrorRecorder } from '../errorLog.js';
import type { SupervisorDeps } from './deps.js';
import type { SupervisorEvents } from './events.js';
import { listenForProofPlanAnswers } from './proofPlans.js';
import { TimerDesk } from './timers.js';

// → docs/spec/04-post-merge.md

export interface PostMerge {
  events: SupervisorEvents;
  timers: TimerDesk;
  validationRoot: string;
}

export function wirePostMerge(deps: SupervisorDeps, errors: ErrorRecorder): PostMerge {
  listenForProofPlanAnswers(deps, deps.escalations, errors);
  return { events: deps.events, timers: new TimerDesk(deps, errors), validationRoot: deps.config.validationRoot };
}
