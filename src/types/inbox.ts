// → docs/spec/16-inbox.md

export type InboxItemKind = 'work' | 'feedback' | 'decision' | 'preference';

type InboxItemState = 'open' | 'accepted' | 'parked' | 'dropped' | 'ticketed';

type InboxDropStatus = 'new' | 'sorting' | 'sorted' | 'failed';

interface InboxImage {
  name: string;
  mime: string;
  /** The file's name inside the drop's folder. */
  file: string;
}

export interface InboxItem {
  id: string;
  kind: InboxItemKind;
  title: string;
  quote: string;
  /** The story or feature the sorter suggests it belongs to, or null to park it. */
  home: number | null;
  why: string;
  state: InboxItemState;
  /** What the operator's choice did, in a line. */
  outcome: string | null;
  /** The Later entry a parked item became. */
  laterId: string | null;
}

export interface InboxDrop {
  id: string;
  createdAt: string;
  from: string | null;
  about: number | null;
  text: string;
  images: InboxImage[];
  status: InboxDropStatus;
  failure: string | null;
  items: InboxItem[];
  /** Set where the Teams scan saved it, rather than the operator pasting it. */
  teams?: { chat: string };
}

/** What the Teams scan keeps between runs, in `teams.json` beside the drops. */
export interface TeamsScanState {
  /** When the last scan that answered started; the next one reads messages after it. */
  lastScanAt: string | null;
  lastTriedAt: string | null;
  failure: string | null;
  /** Message ids already saved as drops, newest last. */
  seen: string[];
}

export interface TeamsScanStatus {
  chats: string[];
  everyMinutes: number;
  lastScanAt: string | null;
  lastTriedAt: string | null;
  failure: string | null;
  scanning: boolean;
}

export interface LaterItem {
  id: string;
  kind: InboxItemKind;
  date: string | null;
  title: string;
  body: string;
  from: string | null;
  about: number | null;
  /** Goals the operator said this is not about, so it is not offered to them again. */
  notRelated: number[];
}

export interface LaterMatch {
  item: LaterItem;
  /** The words it shares with the goal, or empty where it matched on its `about`. */
  shared: string[];
}
