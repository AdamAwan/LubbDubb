import { issueOriginRef } from '../issueOrigins.js';
import { isActiveTask } from '../tasks.js';
import type { SupervisorEvent } from '../types.js';
import type { SupervisorDeps } from './deps.js';
import { escalationOnGoal } from './goalBrief.js';
import { planProposalRef } from '../proposals/proposals.js';
import { awaitsSignoff } from '../plans/supervisorSignoff.js';

// → docs/spec/02-supervisor.md#stranded

const STRANDED_WAKE_MINUTES = 60;
export const STRANDED_NOTE =
  'Safety net: your last wake ended with nothing that would wake you again: no timer, no open card or ' +
  'question for the operator, no question to your feature or module, no pending pick, no active worker ' +
  'and no standing read. Nobody is waiting on you. Act, ask the operator, or set a timer.';

/** The id of the goal's plan proposal on the operator's card that its supervisor has not signed off. */
export function unsignedPlanId(deps: Pick<SupervisorDeps, 'store'>, goal: number): string | null {
  const proposal = deps.store.escalations.pendingProposalFor('plan', planProposalRef(issueOriginRef('root', goal)));
  return proposal !== null && awaitsSignoff(proposal) ? proposal.id : null;
}

function wakesIt(deps: SupervisorDeps, goal: number): string | null {
  const { store } = deps;
  if (store.supervisor.pendingTimers(goal).some((t) => t.note !== STRANDED_NOTE)) return 'a timer';
  if (store.supervisor.countPendingPicks(goal) > 0) return 'a pending pick';
  if (store.escalations.listOpenEscalations().some((e) => escalationOnGoal(store, goal, e))) return 'an open ask';
  if (store.features.openQuestionsOfGoal(goal).length > 0) return 'a question to its feature';
  if (store.modules.openQuestionsAsking(goal).length > 0) return 'a question to its module';
  if (store.reads.activeStanding(goal).length > 0) return 'a standing read';
  if (store.tasks.listGoalTasks(issueOriginRef('root', goal), []).some(isActiveTask)) return 'an active worker';
  return null;
}

/** After a goal's clean wake: a supervisor left with nothing to wake it gets one timer, and if it strands again, a card. */
export function catchStranded(
  deps: SupervisorDeps,
  goal: number,
  wakeId: string,
  events: readonly SupervisorEvent[],
): void {
  const { store, feed } = deps;
  const issue = store.world.getWorldBaseline()?.issues.find((i) => i.number === goal);
  if (issue?.state !== 'open') return;
  const nets = store.supervisor.pendingTimers(goal).filter((t) => t.note === STRANDED_NOTE);
  if (wakesIt(deps, goal) !== null) {
    for (const t of nets) store.supervisor.markTimerFired(t.id);
    return;
  }
  if (nets.length > 0) return;
  const again = events.some((e) => e.kind === 'timer' && e.summary === STRANDED_NOTE);
  if (!again) {
    const dueAt = new Date(deps.now().getTime() + STRANDED_WAKE_MINUTES * 60_000).toISOString();
    store.supervisor.addTimer({ goal, dueAt, note: STRANDED_NOTE });
    feed.append({
      goal,
      wakeId,
      kind: 'decided',
      text: `nothing would wake it again: safety-net timer set for ${dueAt}`,
    });
    return;
  }
  deps.escalations.create({
    type: 'answer_question',
    prompt: `The supervisor for #${goal} is waiting on nothing`,
    context: {
      supervisor: { goal, kind: 'stranded' },
      detail:
        'It ended two wakes in a row with no timer, no open ask, no pending pick, no active worker and no ' +
        'standing read, so nothing will move the goal on. Tell it what to do next.',
    },
  });
  feed.append({ goal, wakeId, kind: 'decided', text: 'stranded twice in a row: raised a card' });
}
