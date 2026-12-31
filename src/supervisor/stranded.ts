import { issueOriginRef } from '../issueOrigins.js';
import { isActiveTask } from '../tasks.js';
import type { Escalation, SupervisorEvent } from '../types.js';
import type { SupervisorDeps } from './deps.js';
import { mayOutliveProblem } from '../escalation/settledPrAsks.js';
import { supervisorMark } from '../escalation/context.js';
import { cardNews, toldOf } from './cardNews.js';
import { WITHDRAWABLE_CARDS } from './cards.js';
import { openAsksOnGoal } from './goalBrief.js';
import { planProposalRef } from '../proposals/proposals.js';
import { currentPlanSummary } from '../plans/parts.js';
import { awaitsSignoff } from '../plans/supervisorSignoff.js';

// → docs/spec/supervisor.md#stranded

const STRANDED_WAKE_MINUTES = 60;
export const STRANDED_NOTE =
  'Safety net: your last wake ended with nothing that would wake you again: no timer, no open card or ' +
  'question for the operator, no question to your feature or module, no pending pick, no active worker ' +
  'and no standing read. Nobody is waiting on you. Act, ask the operator, or set a timer.';

export const RECHECK_NOTE =
  'Look again at your open cards: your last wake left one standing that names a pull request which has moved ' +
  'since you raised it, and nothing else will wake you. Take it down with card_withdraw if it no longer needs an ' +
  'answer, then move the goal on; leave it if it does.';

const NET_NOTES: ReadonlySet<string> = new Set([STRANDED_NOTE, RECHECK_NOTE]);

/** An own card left standing in the wake that was told news which may have answered it. */
function doubted(deps: SupervisorDeps, goal: number, events: readonly SupervisorEvent[], e: Escalation): boolean {
  const mark = supervisorMark(e.context);
  if (!events.some((n) => n.kind === 'world')) return false;
  if (mark === null || mark.goal !== goal || !WITHDRAWABLE_CARDS.has(mark.kind)) return false;
  const news = cardNews(deps.store, e);
  return news !== null && toldOf(events, news);
}

/** The goal's plan proposal its supervisor has not signed off, and the plan as it stands for it to judge. */
export function unsignedPlan(
  deps: Pick<SupervisorDeps, 'store'>,
  goal: number,
): { proposal: string; plan: string[] } | null {
  const { store } = deps;
  const origin = issueOriginRef('root', goal);
  const proposal = store.escalations.pendingProposalFor('plan', planProposalRef(origin));
  if (proposal === null || !awaitsSignoff(proposal)) return null;
  const plan = store.plans.getPlanByOrigin(origin);
  if (plan === null) return { proposal: proposal.id, plan: [] };
  const approach = plan.approach ? [`What it will do:\n${plan.approach}`] : [];
  return {
    proposal: proposal.id,
    plan: [...approach, currentPlanSummary(plan, store.plans.listPlanParts(plan.id), '#')],
  };
}

function wakesIt(deps: SupervisorDeps, goal: number, asks: readonly Escalation[]): string | null {
  const { store } = deps;
  if (store.supervisor.pendingTimers(goal).some((t) => !NET_NOTES.has(t.note))) return 'a timer';
  if (store.supervisor.countPendingPicks(goal) > 0) return 'a pending pick';
  if (asks.length > 0) return 'an open ask';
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
  const nets = store.supervisor.pendingTimers(goal).filter((t) => NET_NOTES.has(t.note));
  const asks = openAsksOnGoal(store, goal).filter((e) => !mayOutliveProblem(e));
  const standing = asks.filter((e) => !doubted(deps, goal, events, e));
  if (wakesIt(deps, goal, standing) !== null) {
    for (const t of nets) store.supervisor.markTimerFired(t.id);
    return;
  }
  if (nets.length > 0) return;
  const recheck = asks.length > standing.length;
  const strandedBefore = events.some((e) => e.kind === 'timer' && e.summary === STRANDED_NOTE);
  if (recheck || !strandedBefore) {
    const net = recheck
      ? { note: RECHECK_NOTE, why: 'a card it left open may already be settled' }
      : { note: STRANDED_NOTE, why: 'nothing would wake it again' };
    const dueAt = new Date(deps.now().getTime() + STRANDED_WAKE_MINUTES * 60_000).toISOString();
    store.supervisor.addTimer({ goal, dueAt, note: net.note });
    feed.append({
      goal,
      wakeId,
      kind: 'decided',
      text: `${net.why}: safety-net timer set for ${dueAt}`,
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
