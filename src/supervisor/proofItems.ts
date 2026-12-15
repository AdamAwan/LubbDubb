import type { GoalEvidence, ProofItem, ProofPlan } from '../types.js';
import type { SupervisorDeps } from './deps.js';
import { proofPlanProblems } from './proofPlans.js';
import { featureReadRefusal } from './proofReads.js';

// → docs/spec/post-merge.md#the-operator-edits-or-reads-an-item

type Deps = Pick<SupervisorDeps, 'store' | 'reads' | 'events' | 'config' | 'now'>;

export interface ProofItemPatch {
  what: string;
  how: string;
  passWhen: string;
  seenWhen?: string;
}

type Refused = { ok: false; status: 404 | 409 | 400; error: string };

function acceptedItem(deps: Deps, goal: number, itemId: string): { plan: ProofPlan; item: ProofItem } | Refused {
  const plan = deps.store.supervisor.newestProofPlan(goal);
  if (plan === null) return { ok: false, status: 404, error: `#${String(goal)} has no proof plan` };
  const item = plan.items.find((i) => i.id === itemId);
  if (item === undefined)
    return { ok: false, status: 404, error: `#${String(goal)}'s proof plan has no item ${itemId}` };
  if (plan.status !== 'accepted')
    return {
      ok: false,
      status: 409,
      error: `#${String(goal)}'s proof plan v${String(plan.version)} is ${plan.status}: answer its card before editing an item`,
    };
  return { plan, item };
}

/** The operator rewrites one item of an accepted proof plan: a new version, accepted at once. */
export function editProofItem(
  deps: Deps,
  goal: number,
  itemId: string,
  patch: ProofItemPatch,
): { ok: true; plan: ProofPlan } | Refused {
  const found = acceptedItem(deps, goal, itemId);
  if ('ok' in found) return found;
  const { plan, item } = found;
  const seenWhen = patch.seenWhen?.trim();
  const edited: ProofItem = {
    ...item,
    what: patch.what.trim(),
    how: patch.how.trim(),
    passWhen: patch.passWhen.trim(),
    ...(seenWhen === undefined || seenWhen === '' ? {} : { seenWhen }),
  };
  if (seenWhen === '') delete edited.seenWhen;
  const items = plan.items.map((i) => (i.id === itemId ? edited : i));
  const before = new Set(proofPlanProblems(plan.items));
  const problems = [
    ...proofPlanProblems(items).filter((p) => !before.has(p)),
    ...(featureReadRefusal(deps, goal, edited) ?? []),
  ];
  if (problems.length > 0) return { ok: false, status: 400, error: problems.join('; ') };

  const { store } = deps;
  const next = store.supervisor.writeProofPlan({ goal, items, doneWhen: plan.doneWhen, cannotCheck: plan.cannotCheck });
  const note = `${itemId} edited by the operator`;
  store.supervisor.setProofPlanStatus(goal, next.version, 'accepted', note);
  deps.events.enqueue({
    goal,
    kind: 'operator_answered',
    summary: `The operator edited proof item ${itemId} (plan v${String(next.version)}, accepted)`,
    payload: {
      kind: 'proof_item_edited',
      item: itemId,
      version: next.version,
      note: changeSaid(item, edited),
    },
    dedupeKey: `proof_item_edited:${String(goal)}:${String(next.version)}`,
    held: true,
  });
  return { ok: true, plan: { ...next, status: 'accepted', note } };
}

function changeSaid(before: ProofItem, after: ProofItem): string {
  const fields = (['what', 'how', 'passWhen', 'seenWhen'] as const).filter((f) => before[f] !== after[f]);
  if (fields.length === 0) return `${after.id} was saved unchanged.`;
  return fields.map((f) => `${after.id}.${f}: "${before[f] ?? ''}" → "${after[f] ?? ''}"`).join('\n');
}

/**
 * Reads an item now: the harness's own read of it is made due at once, and an item no harness read
 * stands for is asked of the goal's supervisor, which wakes to have a worker read it.
 */
export function readProofItemNow(
  deps: Deps,
  goal: number,
  itemId: string,
): { ok: true; by: 'harness'; read: number } | { ok: true; by: 'supervisor' } | Refused {
  const found = acceptedItem(deps, goal, itemId);
  if ('ok' in found) return found;
  if (found.item.kind === 'local')
    return { ok: false, status: 409, error: `${itemId} is a local item: it runs on the branch, from the local queue` };
  const { store } = deps;
  const read = store.reads.proofReadOf(goal, itemId);
  if (read !== null && read.status === 'active') {
    store.reads.changeStanding(read.id, { nextDueAt: deps.now().toISOString() });
    return { ok: true, by: 'harness', read: read.id };
  }
  const row = store.supervisor.get(goal);
  if (row === null || row.status === 'retired')
    return { ok: false, status: 409, error: `#${String(goal)} has no live supervisor to take the reading` };
  deps.events.enqueue({
    goal,
    kind: 'operator_answered',
    summary: `The operator asked for a reading of proof item ${itemId} now: ${found.item.what}`,
    payload: { kind: 'proof_item_read_asked', item: itemId, version: found.plan.version },
    dedupeKey: `proof_item_read_asked:${String(goal)}:${itemId}:${deps.now().toISOString()}`,
  });
  return { ok: true, by: 'supervisor' };
}

/**
 * What a Discuss press is a note on: the item as one plan version words it, read up to its newest reading.
 * The route writes one note per key, so a second press on the same readings is the note already written.
 */
function proofItemKey(item: ProofItem, version: number, newest: GoalEvidence | undefined): string {
  const upTo = newest === undefined ? 'before any reading' : `up to reading #${String(newest.id)}`;
  return `_Proof item ${item.id} as plan v${String(version)} words it, ${upTo}._`;
}

/** The note a Discuss press writes, ending on its key: the item as it stands and its newest readings. */
export function proofItemNote(
  goal: number,
  version: number,
  item: ProofItem,
  evidence: readonly GoalEvidence[],
): { key: string; body: string } {
  const readings = evidence.filter((e) => e.item === item.id);
  const newest = readings.slice(-5).reverse();
  const key = proofItemKey(item, version, readings.at(-1));
  const body = [
    `Proof item **${item.id}** on #${String(goal)} (${item.kind}${item.environment === undefined ? '' : `, ${item.environment}`}), put to discussion from the Watch tab.`,
    '',
    `- **What:** ${item.what}`,
    `- **How:** \`${item.how}\``,
    `- **Passes when:** ${item.passWhen}`,
    ...(item.seenWhen === undefined ? [] : [`- **Seen when:** ${item.seenWhen}`]),
    '',
    newest.length === 0 ? 'No reading yet.' : '**Newest readings:**',
    ...newest.map((e) => `- ${e.createdAt}: ${e.verdict}, seen ${String(e.seen)} — ${e.summary}`),
    '',
    'Is this item reading the right thing? If it is too broad, say what to narrow it to; the operator can edit it on the Watch tab.',
    '',
    key,
  ].join('\n');
  return { key, body };
}
