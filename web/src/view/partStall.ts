import type { AppState, OfferedMove, PlanPart, PlanView, QueueItem } from '../types.js';
import type { PartGroup } from '../types.js';
import { standsFor } from './goalRefs.js';

// → docs/spec/cockpit.md#what-a-part-is-waiting-on

/** Why a part is not moving, in one line, and what the harness said about it where it said something. */
export interface PartStall {
  says: string;
  detail: string | null;
  /** Since when, where the reading has a start. */
  since: string | null;
  /** The reconciler blocked it: nothing will move it until something changes. */
  blocked: boolean;
}

const QUEUE_SAYS: Record<Exclude<QueueItem['status'], 'dispatching'>, string> = {
  waiting: 'Queued: waiting for a free agent slot',
  cooldown: 'Tried recently: waiting out its cooldown',
  capped: 'Held: at its limit',
  unapproved: 'Held: the plan waits on your approval',
  superseded: 'Held: another move on this goal goes first',
  sequenced: 'Held: waits on an earlier part or story',
  questions: 'Held: waits on open questions to you',
};

const OFFER_HELD: Record<string, string> = {
  cooldown: 'it is waiting out a cooldown',
  capped: 'it is at its limit',
  unapproved: 'the plan waits on your approval',
  superseded: 'another move on this goal goes first',
  sequenced: 'it waits on an earlier part or story',
  questions: 'it waits on open questions to you',
  review: 'the supervisor has to decide the review across the goal’s pull requests first',
};

function settled(part: PlanPart): boolean {
  return part.status === 'merged' || part.status === 'concluded';
}

function stall(says: string, detail: string | null = null, since: string | null = null): PartStall {
  return { says, detail, since, blocked: false };
}

/** What the dispatch queue or the supervisor's menu says about it; `null` where it is starting now. */
function harnessStall(state: AppState, origins: ReadonlySet<string>): PartStall | null | undefined {
  const ours = (origin: string | undefined): boolean =>
    origin !== undefined && origins.has(standsFor(state, origin) ?? origin);

  const queued: QueueItem | undefined = (state.upcoming?.items ?? []).find((q) => ours(q.origin));
  if (queued?.status === 'dispatching') return null;
  if (queued) return stall(QUEUE_SAYS[queued.status], queued.reason, state.upcoming?.at ?? null);

  const offered: OfferedMove | undefined = (state.upcoming?.offered ?? []).find((o) => ours(o.origin));
  if (!offered) return undefined;
  const held = offered.held === undefined ? null : (OFFER_HELD[offered.held] ?? offered.held);
  return stall(
    'Offered to the goal’s supervisor, not picked yet',
    held === null ? offered.summary : `${offered.summary} — held: ${held}`,
    offered.since,
  );
}

/** What the plan itself says: its approval, the parts it stacks on, a dispatch nothing is working. */
function planStall(plan: PlanView | null, part: PlanPart, siblings: readonly PlanPart[]): PartStall {
  if (plan !== null && plan.status === 'awaiting_approval') return stall('Held: the plan waits on your approval');
  const open = part.dependsOn.filter((slug) => {
    const dep = siblings.find((p) => p.slug === slug);
    return dep !== undefined && !settled(dep) && dep.prNumber === null;
  });
  if (open.length > 0) return stall(`Waits on ${open.join(', ')}`);
  if (part.status === 'dispatched')
    return stall('Dispatched, but no agent is running and no pull request is open', null, part.updatedAt);
  return stall(
    'Nothing has offered this part this cycle',
    'No rule queued it and no move for it is on the supervisor’s menu.',
  );
}

export function partStall(
  state: AppState,
  plan: PlanView | null,
  part: PlanPart,
  group: PartGroup,
  agentLive: boolean,
  siblings: readonly PlanPart[],
  origins: ReadonlySet<string>,
): PartStall | null {
  if (group === 'merged' || agentLive) return null;
  if (group === 'held')
    return {
      says: 'Blocked',
      detail: part.blockedReason ?? 'nothing recorded why',
      since: part.updatedAt,
      blocked: true,
    };
  const said = harnessStall(state, origins);
  if (said !== undefined) return said;
  if (part.prNumber !== null && state.world.pullRequests.some((pr) => pr.number === part.prNumber)) return null;
  return planStall(plan, part, siblings);
}
