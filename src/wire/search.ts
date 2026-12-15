// → docs/spec/search.md

export type SearchKind =
  | 'ticket'
  | 'pr'
  | 'plan'
  | 'ask'
  | 'decision'
  | 'investigation'
  | 'verdict'
  | 'review'
  | 'evidence'
  | 'retro'
  | 'note'
  | 'job'
  | 'run';

export interface SearchHit {
  kind: SearchKind;
  id: string;
  /** What the record is about: `issue:<n>`, `pr:<n>`, or null where it names neither. */
  ref: string | null;
  title: string;
  /** The line that matched, or the record's first line where it was found by its number. */
  snippet: string | null;
  state: string | null;
  at: string | null;
  agentId: string | null;
}

export interface SearchGroup {
  /** The goal, as `issue:<n>`; a pull request no goal owns, as `pr:<n>`; null for work tied to neither. */
  ref: string | null;
  title: string | null;
  hits: SearchHit[];
  /** Matches in the group beyond `hits`. */
  more: number;
}

export interface SearchPayload {
  q: string;
  /** The words to mark in a title or snippet. */
  terms: string[];
  groups: SearchGroup[];
  /** Groups that matched beyond `groups`. */
  more: number;
  refUrls: Record<string, string>;
}
