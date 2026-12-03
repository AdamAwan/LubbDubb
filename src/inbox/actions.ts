import { DISCUSSION_AUTHORS, type DiscussionFiles } from '../discussions/discussionFile.js';
import { knownDiscussionSubject } from '../discussions/subject.js';
import type { DiscussionKind, InboxDrop, InboxItem, InboxItemKind, Issue } from '../types.js';
import type { InboxFiles } from './inboxFiles.js';

// → docs/spec/16-inbox.md#checking-what-it-found

export type ItemAction = 'accept' | 'park' | 'drop' | 'ticketed' | 'reopen';

export type LaterAction = 'move' | 'drop' | 'not-related';

type Done<T> = { ok: true; value: T } | { ok: false; status: 400 | 404 | 409; error: string };

export interface InboxActionDeps {
  inbox: InboxFiles;
  discussions: DiscussionFiles;
  issues: readonly Issue[];
  containerTypes: readonly string[] | undefined;
}

const ENTRY_KIND: Record<InboxItemKind, DiscussionKind> = {
  work: 'idea',
  feedback: 'note',
  decision: 'decision',
  preference: 'note',
};

function entryBody(kind: InboxItemKind, title: string, detail: string, from: string | null): string {
  const lead = kind === 'preference' ? `Preference: ${title}` : title;
  const quote = detail.trim() === '' ? '' : `\n\n${detail.trim()}`;
  return `${lead}${quote}\n\nFrom the inbox${from ? ` · ${from}` : ''}.`;
}

function quoted(text: string): string {
  return text.trim() === '' ? '' : text.trim().replace(/^/gm, '> ');
}

function writeToDiscussion(
  deps: InboxActionDeps,
  number: number,
  kind: InboxItemKind,
  body: string,
): { ok: true } | { ok: false; status: 404 | 409; error: string } {
  const found = knownDiscussionSubject(deps.discussions, deps.issues, number, deps.containerTypes);
  if (!found.ok) return { ok: false, status: 404, error: found.error };
  const written = deps.discussions.add(found.subject, {
    kind: ENTRY_KIND[kind],
    body,
    author: DISCUSSION_AUTHORS.inbox,
  });
  return written.ok ? { ok: true } : { ok: false, status: 409, error: written.error };
}

export function actOnItem(
  deps: InboxActionDeps,
  dropId: string,
  itemId: string,
  action: ItemAction,
  home: number | undefined,
): Done<InboxDrop> {
  const drop = deps.inbox.get(dropId);
  const item = drop?.items.find((i) => i.id === itemId);
  if (!drop || !item) return { ok: false, status: 404, error: 'There is no such item in the inbox.' };
  const next = settle(deps, drop, item, action, home);
  if (!next.ok) return next;
  const saved = { ...drop, items: drop.items.map((i) => (i.id === itemId ? next.value : i)) };
  deps.inbox.save(saved);
  return { ok: true, value: saved };
}

function settle(
  deps: InboxActionDeps,
  drop: InboxDrop,
  item: InboxItem,
  action: ItemAction,
  home: number | undefined,
): Done<InboxItem> {
  if (action === 'reopen') return reopen(deps, item);
  if (item.state !== 'open') return { ok: false, status: 409, error: 'That item is already settled; undo it first.' };
  if (action === 'drop') return { ok: true, value: { ...item, state: 'dropped', outcome: 'Dropped' } };
  if (action === 'ticketed')
    return { ok: true, value: { ...item, state: 'ticketed', outcome: 'Filed as a ticket in Claude' } };
  if (action === 'park') {
    const later = deps.inbox.park({
      kind: item.kind,
      title: item.title,
      body: quoted(item.quote),
      from: drop.from,
      about: item.home ?? drop.about,
    });
    return { ok: true, value: { ...item, state: 'parked', outcome: 'Parked in Later', laterId: later.id } };
  }
  const number = home ?? item.home;
  if (number === null) return { ok: false, status: 400, error: 'Name a story or feature to add it to.' };
  const written = writeToDiscussion(
    deps,
    number,
    item.kind,
    entryBody(item.kind, item.title, quoted(item.quote), drop.from),
  );
  if (!written.ok) return written;
  return { ok: true, value: { ...item, state: 'accepted', home: number, outcome: `Added to #${number}’s discussion` } };
}

function reopen(deps: InboxActionDeps, item: InboxItem): Done<InboxItem> {
  if (item.state === 'accepted')
    return {
      ok: false,
      status: 409,
      error: `It is already written to #${item.home ?? '?'}’s discussion file; change it there.`,
    };
  if (item.state === 'parked' && item.laterId !== null && !deps.inbox.unpark(item.laterId))
    return {
      ok: false,
      status: 409,
      error: 'It has already left Later — moved into a discussion or dropped there; change it there.',
    };
  return { ok: true, value: { ...item, state: 'open', outcome: null, laterId: null } };
}

/** Sets a drop back to `new` for sorting again, while none of its items is settled. */
export function resortDrop(inbox: InboxFiles, id: string): Done<null> {
  const drop = inbox.get(id);
  if (!drop) return { ok: false, status: 404, error: 'There is no such drop.' };
  if (drop.items.some((i) => i.state !== 'open'))
    return { ok: false, status: 409, error: 'Some items are already settled; sorting again would lose them.' };
  inbox.save({ ...drop, status: 'new', failure: null, items: [] });
  return { ok: true, value: null };
}

export function actOnLater(
  deps: InboxActionDeps,
  id: string,
  action: LaterAction,
  number: number | undefined,
): Done<null> {
  const item = deps.inbox.readLater().find((i) => i.id === id);
  if (item === undefined) return { ok: false, status: 404, error: 'There is no such item in Later.' };
  if (action === 'drop') {
    deps.inbox.unpark(id);
    return { ok: true, value: null };
  }
  if (number === undefined) return { ok: false, status: 400, error: 'Name the story or feature.' };
  if (action === 'not-related') {
    deps.inbox.notRelated(id, number);
    return { ok: true, value: null };
  }
  const written = writeToDiscussion(deps, number, item.kind, entryBody(item.kind, item.title, item.body, item.from));
  if (!written.ok) return written;
  deps.inbox.unpark(id);
  return { ok: true, value: null };
}
