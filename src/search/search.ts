import { groupBy } from '../primitives.js';
import type { SearchGroup, SearchHit, SearchPayload } from '../wire.js';
import type { SearchRecord } from './records.js';

// → docs/spec/search.md#matching

const GROUP_LIMIT = 25;
const HIT_LIMIT = 6;
const LEAD_HIT_LIMIT = 40;
const SNIPPET_LENGTH = 180;
const SNIPPET_LEAD = 50;

type NumberKind = 'ticket' | 'pr';

interface NumberQuery {
  value: string;
  kinds: readonly NumberKind[];
  mention: RegExp;
}

interface Query {
  words: string[];
  phrase: string;
  number: NumberQuery | null;
}

const NUMBERED = /^(?:(pr|pull request|pull)|(ticket|issue|story|bug|feature|ab))?\s*([#!])?\s*(\d{1,9})$/;

export function parseQuery(q: string): Query {
  const phrase = q.trim().replace(/\s+/g, ' ').toLowerCase();
  const words = [...new Set(phrase.split(' ').filter((word) => word !== ''))];
  const found = NUMBERED.exec(phrase);
  if (found === null) return { words, phrase, number: null };
  const value = String(Number(found[4]));
  const pr = found[1] !== undefined || found[3] === '!';
  const named = pr || found[2] !== undefined || found[3] !== undefined;
  return {
    words: [value],
    phrase: value,
    number: {
      value,
      kinds: pr ? ['pr'] : found[2] !== undefined ? ['ticket'] : ['ticket', 'pr'],
      mention: named
        ? new RegExp(`(?:[#!]|/|\\b(?:pr|pull request|ticket|issue|story|bug|feature)\\s)${value}(?![\\w]|\\.\\d)`, 'i')
        : new RegExp(`(?<![\\w.])${value}(?![\\w]|\\.\\d)`),
    },
  };
}

interface Match {
  record: SearchRecord;
  score: number;
  snippet: string | null;
}

/** The line around the first of `at`, cut to length; a run of whitespace reads as one space. */
function excerpt(text: string, at: number): string {
  const start = text.lastIndexOf('\n', at - 1) + 1;
  const stop = text.indexOf('\n', at);
  const line = text.slice(start, stop === -1 ? undefined : stop);
  const hit = at - start;
  const lead = line.length <= SNIPPET_LENGTH ? 0 : Math.max(0, hit - SNIPPET_LEAD);
  const word = line.indexOf(' ', lead) + 1;
  const from = lead > 0 && word > 0 && word <= hit ? word : lead;
  const cut = line
    .slice(from, from + SNIPPET_LENGTH)
    .replace(/\s+/g, ' ')
    .trim();
  return `${from > 0 ? '…' : ''}${cut}${from + SNIPPET_LENGTH < line.length ? '…' : ''}`;
}

function opening(record: SearchRecord): string | null {
  const text = record.text.find((part) => part.trim() !== record.title);
  return text === undefined ? null : excerpt(text.trimStart(), 0);
}

function matchWords(record: SearchRecord, query: Query): Match | null {
  const title = record.title.toLowerCase();
  const text = record.text.map((part) => part.toLowerCase());
  if (!query.words.every((word) => title.includes(word) || text.some((part) => part.includes(word)))) return null;

  const spot = (needle: string): string | null => {
    const part = text.findIndex((each) => each.includes(needle));
    return part === -1 ? null : excerpt(record.text[part]!, text[part]!.indexOf(needle));
  };
  if (title.includes(query.phrase)) return { record, score: 4, snippet: spot(query.phrase) ?? opening(record) };
  const whole = spot(query.phrase);
  if (query.words.every((word) => title.includes(word))) return { record, score: 3, snippet: whole ?? opening(record) };
  if (whole !== null) return { record, score: 2, snippet: whole };
  const missing = query.words.find((word) => !title.includes(word)) ?? query.words[0]!;
  return { record, score: 1, snippet: spot(missing) };
}

const NAMED = 10;
const TIED = 5;

function numberedGroups(records: readonly SearchRecord[], number: NumberQuery): Set<string> {
  return new Set(records.filter((r) => isNamed(r, number)).flatMap((r) => (r.group === null ? [] : [r.group])));
}

function isNamed(record: SearchRecord, number: NumberQuery): boolean {
  return record.id === number.value && number.kinds.some((kind) => kind === record.kind);
}

function matchNumber(record: SearchRecord, number: NumberQuery, tied: ReadonlySet<string>): Match | null {
  if (isNamed(record, number)) return { record, score: NAMED, snippet: opening(record) };
  const mentions = (text: string): boolean => text.includes(number.value) && number.mention.test(text);
  const part = record.text.find(mentions);
  const mentioned = part === undefined ? null : excerpt(part, number.mention.exec(part)!.index);
  if (record.group !== null && tied.has(record.group))
    return { record, score: TIED, snippet: mentioned ?? opening(record) };
  if (mentions(record.title)) return { record, score: 2, snippet: mentioned ?? opening(record) };
  return mentioned === null ? null : { record, score: 1, snippet: mentioned };
}

const KIND_ORDER: readonly SearchHit['kind'][] = [
  'ticket',
  'pr',
  'plan',
  'ask',
  'decision',
  'investigation',
  'verdict',
  'review',
  'evidence',
  'retro',
  'note',
  'job',
  'run',
];

function byRank(a: Match, b: Match): number {
  return (
    b.score - a.score ||
    KIND_ORDER.indexOf(a.record.kind) - KIND_ORDER.indexOf(b.record.kind) ||
    (b.record.at ?? '').localeCompare(a.record.at ?? '')
  );
}

function newest(matches: readonly Match[]): string {
  return matches.reduce((latest, { record }) => ((record.at ?? '') > latest ? record.at! : latest), '');
}

function hitOf({ record, snippet }: Match): SearchHit {
  const { kind, id, ref, title, state, at, agentId } = record;
  return { kind, id, ref, title, snippet: snippet === title ? null : snippet, state, at, agentId };
}

export function runSearch(records: readonly SearchRecord[], q: string): Omit<SearchPayload, 'refUrls'> {
  const query = parseQuery(q);
  if (query.words.length === 0) return { q, terms: [], groups: [], more: 0 };
  const { number } = query;
  const tied = number === null ? new Set<string>() : numberedGroups(records, number);
  const matches = records.flatMap((record) => {
    const match = number === null ? matchWords(record, query) : matchNumber(record, number, tied);
    return match === null ? [] : [match];
  });
  const titles = new Map(
    records.filter((r) => `${r.kind === 'pr' ? 'pr' : 'issue'}:${r.id}` === r.group).map((r) => [r.group, r.title]),
  );

  const ranked = [...groupBy(matches, (match) => match.record.group)]
    .map(([ref, found]) => ({ ref, found: [...found].sort(byRank), at: newest(found) }))
    .sort(
      (a, b) =>
        Number(a.ref === null) - Number(b.ref === null) ||
        b.found[0]!.score - a.found[0]!.score ||
        b.at.localeCompare(a.at),
    );
  const groups = ranked.slice(0, GROUP_LIMIT).map(({ ref, found }): SearchGroup => {
    const limit = ref !== null && tied.has(ref) ? LEAD_HIT_LIMIT : HIT_LIMIT;
    return {
      ref,
      title: titles.get(ref) ?? null,
      hits: found.slice(0, limit).map(hitOf),
      more: Math.max(0, found.length - limit),
    };
  });
  return { q, terms: query.words, groups, more: ranked.length - groups.length };
}
