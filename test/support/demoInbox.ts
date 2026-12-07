import type { DiscussionEntry, InboxDrop, InboxItem, LaterItem } from '../../src/types.js';
import type { DiscussionReading, InboxPayload, LaterMatchesPayload } from '../../src/wire.js';
import type { DemoRoutes } from './demoRoutes.js';

const MIN = 60_000;

function dropId(now: number, minsAgo: number, tail: string): string {
  const d = new Date(now - minsAgo * MIN);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}-${tail}`;
}

function item(id: string, fields: Partial<InboxItem> & Pick<InboxItem, 'kind' | 'title' | 'quote' | 'why'>): InboxItem {
  return { id, home: null, state: 'open', outcome: null, laterId: null, ...fields };
}

function drops(now: number): InboxDrop[] {
  const at = (mins: number) => new Date(now - mins * MIN).toISOString();
  return [
    {
      id: dropId(now, 4, 'a1f3'),
      createdAt: at(4),
      from: 'Priya (support)',
      about: null,
      text: 'Three customers this morning asked why the Save button vanished after they logged out. One said she lost a list of twelve books. Also — can the search box remember what I last typed? People keep retyping the same author.',
      images: [],
      status: 'sorting',
      failure: null,
      items: [],
    },
    {
      id: dropId(now, 38, '7c20'),
      createdAt: at(38),
      from: 'Sam (product)',
      about: 300,
      text: 'Call notes, search review:\n- Series should rank above single titles when the query matches a series name exactly.\n- We agreed: no fuzzy matching on ISBNs. Exact or nothing.\n- Sam prefers the price filter as a slider, not two boxes.\n- Gift cards in search? Not now — maybe after Christmas.',
      images: [],
      status: 'sorted',
      failure: null,
      items: [
        item('i1', {
          kind: 'work',
          title: 'Rank a series above single titles on an exact series match',
          quote: 'Series should rank above single titles when the query matches a series name exactly.',
          home: 300,
          why: 'A change to how search ranks results — part of Finding a book.',
        }),
        item('i2', {
          kind: 'decision',
          title: 'No fuzzy matching on ISBNs',
          quote: 'We agreed: no fuzzy matching on ISBNs. Exact or nothing.',
          home: 300,
          why: 'A decision on search behaviour that every search story should keep to.',
          state: 'accepted',
          outcome: 'Written to the discussion for #300 as a decision, private until shared.',
        }),
        item('i3', {
          kind: 'preference',
          title: 'Price filter as a slider, not two boxes',
          quote: 'Sam prefers the price filter as a slider, not two boxes.',
          home: 332,
          why: 'How the price filter in #332 should look.',
        }),
        item('i4', {
          kind: 'work',
          title: 'Gift cards in search results',
          quote: 'Gift cards in search? Not now — maybe after Christmas.',
          why: 'No story covers gift cards yet, and it was put off.',
          state: 'parked',
          outcome: 'Parked in Later.',
          laterId: 'later-gift-cards',
        }),
      ],
    },
    {
      id: dropId(now, 140, 'e9b4'),
      createdAt: at(140),
      from: null,
      about: null,
      text: 'Transcript — checkout review, 54 minutes. [Long transcript pasted from the meeting recorder]',
      images: [],
      status: 'failed',
      failure: 'The sorting turn ran out of time before it answered.',
      items: [],
    },
    {
      id: dropId(now, 26 * 60, '03d8'),
      createdAt: at(26 * 60),
      from: 'Jordan',
      about: null,
      text: 'From the Monday stand-up: the refund emails go out before the money has actually moved. Finance would like a receipt only once the provider confirms. Also the admin header still wraps on a laptop.',
      images: [],
      status: 'sorted',
      failure: null,
      teams: { chat: 'Inkwell — ops' },
      items: [
        item('i1', {
          kind: 'feedback',
          title: 'Send the refund receipt only once the provider confirms',
          quote: 'Finance would like a receipt only once the provider confirms.',
          home: 390,
          why: 'Feedback on the refund receipt work in Move checkout to the new payment provider.',
          state: 'ticketed',
          outcome: 'Filed as #431 under #390.',
        }),
        item('i2', {
          kind: 'feedback',
          title: 'The admin header still wraps on a laptop',
          quote: 'the admin header still wraps on a laptop',
          home: 396,
          why: 'About the admin header bar work.',
          state: 'dropped',
          outcome: 'Dropped.',
        }),
      ],
    },
  ];
}

function later(now: number): LaterItem[] {
  const day = (n: number) => new Date(now - n * 24 * 60 * MIN).toISOString().slice(0, 10);
  return [
    {
      id: 'later-gift-cards',
      kind: 'work',
      date: day(0),
      title: 'Gift cards in search results',
      body: 'Gift cards in search? Not now — maybe after Christmas.',
      from: 'Sam (product)',
      about: 300,
      notRelated: [],
    },
    {
      id: 'later-wishlist-share',
      kind: 'work',
      date: day(3),
      title: 'Share a saved-books list with a friend',
      body: 'A customer asked whether she could send her saved books to her sister as a gift list.',
      from: 'Priya (support)',
      about: null,
      notRelated: [],
    },
    {
      id: 'later-dark-mode',
      kind: 'preference',
      date: day(9),
      title: 'The shop in dark mode',
      body: 'Several readers browse at night and asked for a dark theme.',
      from: null,
      about: null,
      notRelated: [],
    },
  ];
}

function laterMatches(url: URL, now: number): LaterMatchesPayload {
  const number = Number(url.pathname.split('/').pop());
  const all = later(now);
  if (number === 300) return { matches: [{ item: all[0]!, shared: [], why: null }] };
  if (number === 333)
    return { matches: [{ item: all[1]!, shared: [], why: 'Asks for the saved books this goal lists' }] };
  return { matches: [] };
}

function entry(fields: Partial<DiscussionEntry> & Pick<DiscussionEntry, 'kind' | 'heading' | 'body'>): DiscussionEntry {
  return {
    state: null,
    date: null,
    author: 'operator',
    id: null,
    answer: null,
    supersedes: [],
    unreadable: false,
    private: false,
    ...fields,
  };
}

function discussion(url: URL, now: number): DiscussionReading {
  const number = Number(url.pathname.split('/').pop());
  const day = (n: number) => new Date(now - n * 24 * 60 * MIN).toISOString().slice(0, 10);
  const empty: DiscussionReading = {
    enabled: true,
    number,
    kind: null,
    title: null,
    path: null,
    obsidianUrl: null,
    entries: [],
    related: [],
  };
  if (number !== 300) return empty;
  return {
    ...empty,
    kind: 'feature',
    title: 'Finding a book',
    path: 'inkwell-books/300-finding-a-book.md',
    obsidianUrl: null,
    entries: [
      entry({
        kind: 'decision',
        state: 'accepted',
        date: day(0),
        author: 'operator (via the inbox)',
        id: 'isbn-exact',
        heading: 'No fuzzy matching on ISBNs',
        body: 'We agreed: no fuzzy matching on ISBNs. Exact or nothing.',
        private: true,
      }),
      entry({
        kind: 'decision',
        state: 'accepted',
        date: day(12),
        id: 'authors-indexed',
        heading: 'Author names are searched alongside titles',
        body: 'A query matches an author as readily as a title; neither outranks the other.',
      }),
      entry({
        kind: 'question',
        state: 'open',
        date: day(2),
        id: 'no-match-line',
        heading: 'Should “no exact match” suggest the nearest series?',
        body: 'When nothing matches exactly, do we show the nearest series or just the nearest titles?',
      }),
      entry({
        kind: 'idea',
        state: 'parked',
        date: day(20),
        id: 'voice-search',
        heading: 'Search by voice on a phone',
        body: 'Worth trying once search itself is settled.',
      }),
    ],
  };
}

export const demoInboxRoutes: DemoRoutes = {
  '/api/inbox': (_url, now): InboxPayload => ({
    enabled: true,
    sorter: true,
    drops: drops(now),
    later: later(now),
    teams: {
      chats: ['Inkwell — ops', 'Inkwell — support'],
      everyMinutes: 30,
      scanning: false,
      lastScanAt: new Date(now - 12 * MIN).toISOString(),
      lastTriedAt: new Date(now - 12 * MIN).toISOString(),
      failure: null,
    },
  }),
  '/api/inbox/related/:n': laterMatches,
  '/api/discussions/:n': discussion,
};
