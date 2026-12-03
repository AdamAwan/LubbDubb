import type { InboxDrop, LaterItem, LaterMatch } from '../types.js';

// → docs/spec/16-http-api.md, docs/spec/16-inbox.md

export interface InboxPayload {
  /** False where `discussionsDir` is unset. */
  enabled: boolean;
  /** False where no sorting turn may launch; drops then wait unsorted. */
  sorter: boolean;
  drops: InboxDrop[];
  later: LaterItem[];
}

export interface LaterMatchesPayload {
  matches: LaterMatch[];
}
