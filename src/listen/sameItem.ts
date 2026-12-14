import type { ListenItem, ListenerView } from '../types.js';

// → docs/spec/needs-you.md#the-wait

export function sameItem(a: ListenItem, b: ListenItem): boolean {
  switch (a.kind) {
    case 'ask':
      return b.kind === 'ask' && a.id === b.id;
    case 'pr':
      return b.kind === 'pr' && a.number === b.number;
    case 'goal':
      return b.kind === 'goal' && a.goal === b.goal;
    case 'prompt':
      return b.kind === 'prompt' && a.prompt.trim() === b.prompt.trim();
  }
}

/** Whether the listening chat holds this item: working it, or handed it and not yet done. */
export function inChat(listener: ListenerView, item: ListenItem): boolean {
  if (listener.on !== null && sameItem(listener.on, item)) return true;
  return listener.sent.some((entry) => sameItem(entry.item, item));
}

/** Whether the chat is on this item now or has it queued: a second send would only be a duplicate. */
export function heldByChat(listener: Pick<ListenerView, 'on' | 'queue'>, item: ListenItem): 'on' | 'queued' | null {
  if (listener.on !== null && sameItem(listener.on, item)) return 'on';
  return listener.queue.some((q) => sameItem(q, item)) ? 'queued' : null;
}

/** Whether anything of a goal's — an ask or a pull request — is in the listening chat. */
export function goalInChat(
  listener: ListenerView,
  goal: { asks: readonly { id: string }[]; prs: readonly { number: number }[] },
): boolean {
  return [
    ...goal.asks.map((a): ListenItem => ({ kind: 'ask', id: a.id })),
    ...goal.prs.map((pr): ListenItem => ({ kind: 'pr', number: pr.number })),
  ].some((item) => inChat(listener, item));
}
