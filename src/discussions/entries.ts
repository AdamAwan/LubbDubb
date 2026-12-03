import type { DiscussionEntry } from '../types.js';

// → docs/spec/40-discussions.md#what-agents-read, docs/spec/16-inbox.md#private-until-shared

export const INBOX_PRIVATE_AUTHOR = 'operator (via the inbox)';

/** An entry the inbox wrote, which no agent is handed until the operator shares it. */
export function isPrivateEntry(entry: DiscussionEntry): boolean {
  return entry.private;
}

/** What an agent may be handed: every entry but the private inbox ones. */
export function sharedEntries(entries: readonly DiscussionEntry[]): DiscussionEntry[] {
  return entries.filter((entry) => !isPrivateEntry(entry));
}

export function standingDecisions(entries: readonly DiscussionEntry[]): DiscussionEntry[] {
  const superseded = new Set(entries.flatMap((entry) => (entry.kind === 'decision' ? entry.supersedes : [])));
  return entries.filter((entry) => entry.kind === 'decision' && (entry.id === null || !superseded.has(entry.id)));
}

export function openQuestions(entries: readonly DiscussionEntry[]): DiscussionEntry[] {
  return entries.filter((entry) => entry.kind === 'question' && entry.state === 'open');
}

export function answeredQuestions(entries: readonly DiscussionEntry[]): DiscussionEntry[] {
  return entries.filter((entry) => entry.kind === 'question' && entry.state === 'answered');
}

export function acceptedIdeas(entries: readonly DiscussionEntry[]): DiscussionEntry[] {
  return entries.filter((entry) => entry.kind === 'idea' && entry.state === 'accepted');
}

export function notesNewestFirst(entries: readonly DiscussionEntry[]): DiscussionEntry[] {
  return entries.filter((entry) => entry.kind === 'note').reverse();
}
