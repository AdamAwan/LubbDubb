import type { Store } from '../store/store.js';
import type { MenuItem, OfferedMove, ReviewRound, SupervisorPick } from '../types.js';
import type { UpcomingPlan } from '../wire.js';
import type { MenuReader } from './deps.js';

// → docs/spec/moves.md#the-menu

export class SupervisorMenus implements MenuReader {
  private menus: ReadonlyMap<number, MenuItem[]> = new Map();
  private since = new Map<string, string>();
  private rounds: ReadonlyMap<number, ReviewRound> = new Map();

  menuFor(goal: number): MenuItem[] {
    return this.menus.get(goal) ?? [];
  }

  /** The goal's review round as the last cycle worked it out. → docs/spec/review-across-parts.md#the-round */
  roundFor(goal: number): ReviewRound | null {
    return this.rounds.get(goal) ?? null;
  }

  replaceRounds(next: ReadonlyMap<number, ReviewRound>): void {
    this.rounds = next;
  }

  /** `at` is the cycle's time: an item keeps the time it was first offered for as long as it stays on the menu. */
  replace(next: ReadonlyMap<number, MenuItem[]>, at: string): void {
    const since = new Map<string, string>();
    for (const [goal, menu] of next)
      for (const item of menu) {
        const key = menuKey(goal, item.key);
        since.set(key, this.since.get(key) ?? at);
      }
    this.menus = next;
    this.since = since;
  }

  /** Every goal's menu items that no pending pick has chosen. */
  offered(pending: readonly SupervisorPick[]): OfferedMove[] {
    const chosen = new Set(pending.map((p) => menuKey(p.goal, p.key)));
    return [...this.menus].flatMap(([goal, menu]) =>
      menu
        .filter((item) => !chosen.has(menuKey(goal, item.key)))
        .map((item) => ({ goal, ...item, since: this.since.get(menuKey(goal, item.key)) ?? null })),
    );
  }
}

function menuKey(goal: number, key: string | null): string {
  return `${goal}\n${key}`;
}

/** Up next with each goal's unpicked menu beside it. → docs/spec/moves.md#the-arbiter */
export function withOffered(plan: UpcomingPlan | null, store: Store): UpcomingPlan | null {
  if (plan === null) return plan;
  return {
    ...plan,
    offered: supervisorMenus(store).offered(store.supervisor.pendingPicks()),
    pushed: store.priority.listPushes(),
  };
}

const boards = new WeakMap<Store, SupervisorMenus>();

/** The one menu board of the system built on this store: the dispatcher writes it, the supervisor's tools read it. */
export function supervisorMenus(store: Store): SupervisorMenus {
  let board = boards.get(store);
  if (board === undefined) {
    board = new SupervisorMenus();
    boards.set(store, board);
  }
  return board;
}
