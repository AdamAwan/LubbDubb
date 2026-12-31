import { REVIEW_WAIT_MS } from '../../plans/featureReview.js';
import { issueOriginRef } from '../../issueOrigins.js';
import { supervisorMark } from '../../escalation/context.js';
import type { FeatureBrief, Issue, SupervisorEvent } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';
import { featureLive, liveFeatureOf } from './features.js';

// → docs/spec/feature-supervisor.md#the-brief

type Reads = Pick<SupervisorDeps, 'store' | 'config'>;
type Deps = Reads & Pick<SupervisorDeps, 'events' | 'feed' | 'now' | 'triggerCycle'>;

const TICKET_MAX = 2000;

/** Asks a feature for a brief on a goal newly placed under it, where the goal has no plan yet. */
export function askForBrief(deps: Pick<SupervisorDeps, 'store'>, feature: number, goal: number): void {
  if (deps.store.plans.getPlanByOrigin(issueOriginRef('root', goal)) !== null) return;
  const held = deps.store.features.briefOf(goal);
  if (held?.feature === feature && held.status === 'given') return;
  deps.store.features.setBrief(goal, { feature, status: 'due', brief: null, waitsOn: null });
}

const cardRef = (id: string): string => `card:${id}`;
const questionRef = (id: number): string => `question:${id}`;

/** What `waitsOn` names, as it is stored, or null where it is no open ask of this feature's own. */
export function openAskOf(deps: Pick<SupervisorDeps, 'store'>, feature: number, id: string): string | null {
  const card = deps.store.escalations.getEscalation(id);
  if (card !== null && card.status === 'open' && supervisorMark(card.context)?.goal === feature) return cardRef(id);
  const question = /^\d+$/.test(id) ? deps.store.modules.question(Number(id)) : null;
  return question?.status === 'open' && question.feature === feature && question.goal === null
    ? questionRef(question.id)
    : null;
}

/** A question its module passed on is open for as long as the card it became. */
function askOpen(deps: Pick<SupervisorDeps, 'store'>, waitsOn: string | null): boolean {
  if (waitsOn === null) return false;
  const [kind, id] = [waitsOn.slice(0, waitsOn.indexOf(':')), waitsOn.slice(waitsOn.indexOf(':') + 1)];
  const cardOpen = (card: string | null): boolean =>
    card !== null && deps.store.escalations.getEscalation(card)?.status === 'open';
  if (kind === 'card') return cardOpen(id);
  const question = deps.store.modules.question(Number(id));
  return question !== null && (question.status === 'open' || cardOpen(question.escalationId));
}

/** Why a goal is not planned yet: its feature has not said what it is really for. Lapses by itself. */
export function briefHoldFor(deps: Reads): (goal: number, now: string) => string | null {
  return (goal, now) => {
    const held = deps.store.features.briefOf(goal);
    if (held === null || held.feature !== liveFeatureOf(deps, goal)) return null;
    const who = `Held: the supervisor of feature #${held.feature}`;
    // The desk starts the half hour once the answer is in, so an old `at` never lets one through before it.
    if (held.status === 'waiting') return `${who} asked a question that has to be answered before this is planned.`;
    if (held.status !== 'due') return null;
    return Date.parse(now) - Date.parse(held.at) < REVIEW_WAIT_MS ? `${who} is writing its planner a brief.` : null;
  };
}

/** Asks again for a brief whose question was answered, with a fresh half hour, and passes on one nobody is going to write. */
export function settleBriefs(deps: Deps): void {
  const due = deps.now().getTime() - REVIEW_WAIT_MS;
  for (const held of deps.store.features.openBriefs()) {
    if (!featureLive(deps, held.feature)) pass(deps, held, 'its feature has no live supervisor');
    else if (held.status === 'waiting') {
      if (!askOpen(deps, held.waitsOn)) askAgain(deps, held);
    } else if (Date.parse(held.at) <= due)
      pass(deps, held, `its feature supervisor did not write one within ${REVIEW_WAIT_MS / 60_000} minutes`);
  }
}

function askAgain(deps: Deps, held: FeatureBrief): void {
  deps.store.features.setBrief(held.goal, { ...held, status: 'due', waitsOn: null });
  deps.events.enqueue({
    goal: held.feature,
    kind: 'goal_joined',
    summary: `what #${held.goal}'s brief waited on is settled; brief it, and it is planned`,
    payload: { goal: held.goal },
    dedupeKey: `brief_due:${held.goal}:${held.waitsOn ?? ''}`,
  });
}

/** A feature turn that was told of a new goal and ended without briefing it lets the goal be planned. */
export function passOnUnbriefed(deps: Deps, events: readonly SupervisorEvent[]): void {
  for (const event of events) {
    if (event.kind !== 'goal_joined' || typeof event.payload.goal !== 'number') continue;
    const held = deps.store.features.briefOf(event.payload.goal);
    if (held?.status === 'due' && held.feature === event.goal) pass(deps, held, 'its turn ended without one');
  }
}

function pass(deps: Deps, held: FeatureBrief, why: string): void {
  deps.store.features.setBrief(held.goal, { ...held, status: 'passed', waitsOn: null });
  deps.feed.append({
    goal: held.feature,
    wakeId: null,
    kind: 'action',
    text: `#${held.goal} goes to its planner without a brief: ${why}`,
  });
  deps.triggerCycle();
}

/** What a feature's wake shows of the goals nobody has planned yet. */
export function briefLines(
  deps: Pick<SupervisorDeps, 'store'>,
  feature: number,
  issue: (goal: number) => Issue | null,
): string[] {
  const open = deps.store.features.openBriefs(feature);
  if (open.length === 0) return [];
  return [
    '## Goals to brief',
    '',
    'These are about to be planned. A planner sees one ticket and the code, so it does what a capable newcomer does: ' +
      'finds how the code does it today and does the same. That is usually right. You know what it cannot see: who ' +
      'wants this and why, what good looks like, and where the feature is heading. Tell it with brief_goal before it ' +
      'starts:',
    '',
    '- What this goal is really for, beyond its ticket, and what would make it a success for the customer.',
    '- The direction it has to fit, and what the goals beside it are doing.',
    '- Reuse is the default, and needs no saying. In `leaveBehind`, name an existing way of doing it only where this ' +
      'feature is deliberately moving away from it, with what to do instead: however many places do it, the planner ' +
      'must not copy it. Where the feature is not changing how something is done, leave it out.',
    '',
    'Say what you know, not what you guess. Where the direction is not settled by the ticket, your notes or a source, ' +
      'ask with ask_operator, then call brief_goal with `waitsOn`: the goal is not planned until that is answered. ' +
      'Direction that holds for every goal belongs on the feature’s ticket, so suggest_change it as well.',
    '',
    ...open.flatMap((held) => {
      const ticket = issue(held.goal);
      const body = ticket?.body.trim() ?? '';
      return [
        `### #${held.goal} ${ticket?.title ?? '(title unknown)'}`,
        '',
        ...(held.status === 'waiting' ? [`Waits on what you asked (${held.waitsOn ?? '?'}).`, ''] : []),
        body === '' ? '(no description)' : body.length > TICKET_MAX ? `${body.slice(0, TICKET_MAX)}…` : body,
        '',
      ];
    }),
  ];
}
