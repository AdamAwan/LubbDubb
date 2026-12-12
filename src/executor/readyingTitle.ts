import type { ValidatedAction } from '../dispatcher/actions.js';

/** What the readying strip calls an action while the executor works on it. */
export function readyingTitle(action: ValidatedAction): string {
  switch (action.type) {
    case 'dispatch_code_agent':
    case 'dispatch_desk_agent':
      return action.title;
    case 'merge_pr':
      return `Merging pull request #${action.prNumber}`;
    case 'reply_on_pr':
      return `Replying on pull request #${action.prNumber}`;
    case 'escalate_to_human':
      return 'Putting a question to you';
    case 'respond_to_agent':
      return `Answering agent ${action.agentId}`;
    case 'propose_plan':
      return 'Putting a plan to you';
    case 'propose_validation_plan':
      return 'Putting a validation check set to you';
    case 'propose_plan_amendment':
      return 'Putting a change to a plan to you';
    case 'propose_shortfall':
      return 'Putting a shortfall to you';
    default:
      return action.type.replace(/_/g, ' ');
  }
}
