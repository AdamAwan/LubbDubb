// → docs/spec/44-needs-you.md

/** Why the harness sent a pull request by itself: a review asked of the operator, or one of theirs ready. */
export type AutoSendWhy = 'review' | 'ready';

/**
 * What is handed to a listening Claude chat: one ask or one pull request from the Needs you page, or a
 * goal its supervisor wants to talk through. → docs/spec/05-reaching-the-operator.md#a-conversation
 */
export type ListenItem =
  | { kind: 'ask'; id: string }
  | { kind: 'pr'; number: number; why?: AutoSendWhy }
  | { kind: 'goal'; goal: number; why: string; skill: string; title: string };

export type ListenerState = 'listening' | 'busy' | 'off';

export interface ListenerView {
  state: ListenerState;
  /** The item the chat is working inline while `busy`; null otherwise. */
  on: ListenItem | null;
  /** Items sent and not yet handed to the chat. */
  queued: number;
  /** Items handed to the chat that still stand, newest first, each with when it was sent. */
  sent: { item: ListenItem; sentAt: string }[];
}
