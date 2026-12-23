import { isReserved } from './fleet.js';
import { supervisorMark } from '../escalation/context.js';
import type { Escalation } from '../types.js';
import { cardNews, type OpenCard } from './cardNews.js';
import { WITHDRAWABLE_CARDS } from './cards.js';
import type { SupervisorDeps } from './deps.js';

// → docs/spec/supervisor.md#the-wake

type SupervisorCard = OpenCard & { kind: string };

function marked(deps: Pick<SupervisorDeps, 'store'>, goal: number): { card: SupervisorCard; raised: Escalation }[] {
  return deps.store.escalations.listOpenEscalations().flatMap((raised) => {
    const mark = supervisorMark(raised.context);
    if (mark === null || mark.goal !== goal) return [];
    return [{ raised, card: { id: raised.id, prompt: raised.prompt, kind: mark.kind } }];
  });
}

export function openCards(deps: Pick<SupervisorDeps, 'store'>, goal: number): SupervisorCard[] {
  return marked(deps, goal).map(({ card }) => card);
}

/** The same cards as a wake is shown them, each with what may have answered it since. → docs/spec/reaching-the-operator.md#taking-a-card-down */
export function cardsWithNews(deps: Pick<SupervisorDeps, 'store'>, goal: number): SupervisorCard[] {
  return marked(deps, goal).map(({ card, raised }) => {
    const news = WITHDRAWABLE_CARDS.has(card.kind) ? cardNews(deps.store, raised) : null;
    return news === null ? card : { ...card, news: news.summary };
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
