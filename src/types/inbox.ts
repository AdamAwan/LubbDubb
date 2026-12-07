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

export interface TeamsScanStatus extends Omit<TeamsScanState, 'seen'> {
  chats: string[];
  everyMinutes: number;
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
  /** The words it shares with the goal, or empty where it matched on its `about` or a match turn judged it. */
  shared: string[];
  /** The match turn's reason, where a model judged it related; null otherwise. */
  why: string | null;
}

/** One match turn's verdict for one goal, kept in `matches.json` beside the drops. */
export interface LaterJudgement {
  /** The goal's and its feature's titles when judged; a change to either judges again. */
  goal: string;
  /** Each Later item there was when judged, as `<id>:<digest of its title and body>`. */
  seen: string[];
  related: { id: string; why: string }[];
  judgedAt: string;
  failure: string | null;
}
