import type { AppState, OfferedMove, PlanPart, PlanView, QueueItem } from '../types.js';
import { pushCovers } from './pushCovers.js';
import { standsFor } from './goalRefs.js';
import { PART_GROUP } from './partGroups.js';

// → docs/spec/cockpit.md#what-a-part-is-waiting-on

/** Why a part is not moving, in one line, and what the harness said about it where it said something. */
export interface PartStall {
  says: string;
  detail: string | null;
  /** Since when, where the reading has a start. */
  since: string | null;
}

type Hold = Exclude<QueueItem['status'], 'dispatching' | 'waiting'> | 'review';

const HOLD: Record<Hold, string> = {
  cooldown: 'tried recently, waiting out its cooldown',
  capped: 'at its limit',
  unapproved: 'the plan waits on your approval',
  superseded: 'another move on this goal goes first',
  sequenced: 'waits on an earlier part or story',
  questions: 'waits on open questions to you',
  briefing: 'waits for its feature’s brief',
  review: 'the supervisor has to decide the review across the goal’s pull requests first',
};

function holdWords(held: string): string {
  return HOLD[held as Hold] ?? held;
}

/** The queue's and the menu's rows, each keyed by the work it stands for — built once per page. */
export interface StallIndex {
  queued: Map<string, QueueItem>;
  offered: Map<string, OfferedMove>;
  at: string | null;
}

export function stallIndex(state: AppState): StallIndex {
  const key = (origin: string): string => standsFor(state, origin) ?? origin;
  const queued = new Map<string, QueueItem>();
  for (const q of state.upcoming?.items ?? []) if (!queued.has(key(q.origin))) queued.set(key(q.origin), q);
  const offered = new Map<string, OfferedMove>();
  for (const o of state.upcoming?.offered ?? [])
    if (o.origin !== undefined && !offered.has(key(o.origin))) offered.set(key(o.origin), o);
  return { queued, offered, at: state.upcoming?.at ?? null };
}

function stall(says: string, detail: string | null = null, since: string | null = null): PartStall {
  return { says, detail, since };
}

function first<T>(map: Map<string, T>, origins: ReadonlySet<string>): T | undefined {
  for (const origin of origins) {
    const found = map.get(origin);
    if (found !== undefined) return found;
  }
  return undefined;
}

function queueStall(item: QueueItem, at: string | null): PartStall {
  const says = item.status === 'waiting' ? 'Queued: waiting for a free agent slot' : `Held: ${holdWords(item.status)}`;
  return stall(says, item.reason, at);
}

function offerStall(move: OfferedMove): PartStall {
  return stall(
    'Offered to the goal’s supervisor, not picked yet',
    move.held === undefined ? move.summary : `${move.summary} — held: ${holdWords(move.held)}`,
    move.since,
  );
}

/** What the plan itself says: its approval, the parts it stacks on, a dispatch nothing is working. */
function planStall(plan: PlanView | null, part: PlanPart, siblings: readonly PlanPart[]): PartStall {
  if (plan !== null && plan.status === 'awaiting_approval') return stall(`Held: ${HOLD.unapproved}`);
  const open = part.dependsOn.filter((slug) => {
    const dep = siblings.find((p) => p.slug === slug);
    return dep !== undefined && PART_GROUP[dep.status] !== 'merged' && dep.prNumber === null;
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
  index: StallIndex,
  plan: PlanView | null,
  part: PlanPart,
  agentLive: boolean,
  siblings: readonly PlanPart[],
  origins: ReadonlySet<string>,
): PartStall | null {
  const group = PART_GROUP[part.status];
  if (group === null || group === 'merged' || agentLive) return null;
  if (group === 'held') return stall('Blocked', part.blockedReason ?? 'nothing recorded why', part.updatedAt);
  const queued = first(index.queued, origins);
  if (queued !== undefined) return queued.status === 'dispatching' ? null : queueStall(queued, index.at);
  const offered = first(index.offered, origins);
  if (offered !== undefined) return offerStall(offered);
  if (part.prNumber !== null && state.world.pullRequests.some((pr) => pr.number === part.prNumber)) return null;
  return planStall(plan, part, siblings);
}

/**
 * What a part's push names: its own dispatch while that is what is queued, else its pull request's
 * next work once it has one. → docs/spec/cockpit.md#pushing-a-part-through
 */
function partPushKeys(state: AppState, goalRef: string, part: PlanPart): string[] {
  const own = `${goalRef}:part:${part.slug}`;
  if (part.prNumber === null) return [own];
  const pr = `pr:${String(part.prNumber)}`;
  const ownQueued = (state.upcoming?.items ?? []).some((q) => (standsFor(state, q.origin) ?? q.origin) === own);
  return ownQueued ? [own, pr] : [pr, own];
}

function pushedStall(state: AppState, key: string, since: string, under: PartStall | null): PartStall {
  const queued = (state.upcoming?.items ?? []).find((q) => pushCovers(key, standsFor(state, q.origin) ?? q.origin));
  if (queued?.status === 'dispatching') return stall('Pushed: starting now', queued.reason, since);
  if (queued !== undefined && queued.status !== 'waiting')
    return stall(`Pushed, still held: ${holdWords(queued.status)}`, queued.reason, since);
  if (under !== null) return { ...under, says: `Pushed, but: ${under.says}` };
  return stall(
    'Pushed, but nothing proposes work on this yet',
    'No rule queued anything for it this cycle. The push stands and starts it the cycle something does.',
    since,
  );
}

/** A part's push and the line it draws with it; a part that is moving or merged keeps its own line. */
export function withPush(
  state: AppState,
  goalRef: string,
  part: PlanPart,
  found: PartStall | null,
  moving: boolean,
): { stall: PartStall | null; push: { key: string; on: boolean } | null } {
  const keys = partPushKeys(state, goalRef, part);
  const pushed = (state.upcoming?.pushed ?? []).find((p) => keys.includes(p.origin));
  const key = pushed?.origin ?? keys[0] ?? '';
  if (moving || PART_GROUP[part.status] === 'merged') return { stall: found, push: null };
  return {
    stall: pushed === undefined ? found : pushedStall(state, key, pushed.since, found),
    push: { key, on: pushed !== undefined },
  };
}
