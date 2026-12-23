import { oneLine } from '../asks/lines.js';
import { supervisorMark } from '../escalation/context.js';
import { storedGoalOfOrigin } from './sources.js';
import type { Store } from '../store/store.js';
import type { Escalation, SupervisorEvent, WorldEvent } from '../types.js';

// → docs/spec/reaching-the-operator.md#taking-a-card-down

const PR_NAMED = /(?:\b(?<said>PR|pull request)\s*[#!]?|[#!])(?<n>\d+)/gi;

/** Each pull request the card's text names, and whether it calls it one: a bare `#12` may be an issue. */
function namedPrs(card: Escalation): ReadonlyMap<string, boolean> {
  const { situation, expected, blocking } = card.context;
  const said = [card.prompt, situation, expected, blocking].filter((t) => typeof t === 'string').join('\n');
  const out = new Map<string, boolean>();
  for (const { groups } of said.matchAll(PR_NAMED)) {
    const ref = `pr:${groups!.n}`;
    out.set(ref, out.get(ref) === true || groups!.said !== undefined);
  }
  return out;
}

/** The latest news, since the card was raised, that may have answered it: a pull request it names ended, or its CI passes. */
export function cardNews(store: Store, card: Escalation): WorldEvent | null {
  const named = namedPrs(card);
  const moved = store.world.listWorldEventsSince(card.createdAt, [...named.keys()]);
  if (moved.length === 0) return null;
  const goal = supervisorMark(card.context)?.goal;
  const events = moved.filter((e) => named.get(e.ref ?? '') === true || storedGoalOfOrigin(store, e.ref) === goal);
  const ended = events.find((e) => e.kind === 'pr_merged' || e.kind === 'pr_closed');
  if (ended !== undefined) return ended;
  const ci = events.filter((e) => e.kind === 'pr_ci');
  if (ci.length === 0) return null;
  const prs = store.world.getWorldBaseline()?.pullRequests ?? [];
  return ci.find((e) => prs.some((pr) => `pr:${pr.number}` === e.ref && pr.ciStatus === 'passing')) ?? null;
}

/** Whether a wake was handed this very news, so the card was left standing in the face of it. */
export function toldOf(events: readonly SupervisorEvent[], news: WorldEvent): boolean {
  return events.some((e) => e.kind === 'world' && e.payload.ref === news.ref && e.payload.kind === news.kind);
}

export interface OpenCard {
  id: string;
  prompt: string;
  /** What has happened since that may have answered it. */
  news?: string;
}

export function cardNewsNote(card: OpenCard): string {
  return card.news === undefined
    ? ''
    : ` — since you raised it: ${card.news}. If it no longer needs an answer, take it down with card_withdraw.`;
}

/** The open cards of a supervisor above a goal, one line each. */
export function openCardLines(cards: readonly OpenCard[]): string[] {
  return cards.map(
    (c) => `- Card ${c.id} to the operator, unanswered: ${oneLine(c.prompt.split('\n')[0] ?? '')}${cardNewsNote(c)}`,
  );
}
