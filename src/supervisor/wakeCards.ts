import { isReserved } from './fleet.js';
import { supervisorMark } from '../escalation/context.js';
import type { SupervisorDeps } from './deps.js';

// → docs/spec/supervisor.md#the-wake

export function openCards(
  deps: Pick<SupervisorDeps, 'store'>,
  goal: number,
): { id: string; prompt: string; kind: string }[] {
  return deps.store.escalations.listOpenEscalations().flatMap((e) => {
    const mark = supervisorMark(e.context);
    return mark !== null && mark.goal === goal ? [{ id: e.id, prompt: e.prompt, kind: mark.kind }] : [];
  });
}

const ASK_TOOLS = ['ask_operator', 'open_conversation'];
const FEED_SCANNED = 200;

/** The asks of the operator the goal's previous wake had refused and did not make good later in that wake. */
export function refusedAsks(deps: Pick<SupervisorDeps, 'store'>, goal: number, wakeId: string): string[] {
  const store = deps.store.supervisor;
  const last = store.listWakes(goal, 2).find((w) => w.wakeId !== wakeId);
  if (last === undefined) return [];
  const rows = store
    .listFeed({ limit: FEED_SCANNED, goal, reserved: isReserved(goal) })
    .filter((r) => r.wakeId === last.wakeId)
    .reverse();
  return rows
    .filter((r) => r.kind === 'refused' && ASK_TOOLS.some((t) => r.text.startsWith(`${t}:`)))
    .filter((r) => !rows.some((later) => later.kind === 'asked' && later.id > r.id))
    .map((r) => r.text);
}
