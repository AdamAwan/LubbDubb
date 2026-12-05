import type { InboxItemKind, LaterItem } from '../types.js';

// → docs/spec/16-inbox.md#later

const LATER_HEADER =
  '# Later\n\nParked items from the LubbDubb inbox. Each comes back on a goal it looks related to. ' +
  'Edit freely; keep each heading’s `^id`.\n';

const KIND_WORD: Record<InboxItemKind, string> = {
  work: 'Work',
  feedback: 'Feedback',
  decision: 'Decision',
  preference: 'Preference',
};

const WORD_KIND = new Map(Object.entries(KIND_WORD).map(([kind, word]) => [word.toLowerCase(), kind as InboxItemKind]));

const HEADING = /^## (\w+)(?: · (\d{4}-\d{2}-\d{2}))?.*\^(l-[0-9a-f]+)\s*$/;

interface Section {
  heading: RegExpExecArray | null;
  start: number;
  end: number;
}

function sections(lines: readonly string[]): Section[] {
  const found: Section[] = [];
  lines.forEach((line, index) => {
    if (!line.startsWith('## ')) return;
    const last = found.at(-1);
    if (last) last.end = index;
    found.push({ heading: HEADING.exec(line), start: index, end: lines.length });
  });
  return found;
}

export function parseLater(text: string): LaterItem[] {
  const lines = text.split('\n');
  const items: LaterItem[] = [];
  for (const section of sections(lines)) {
    const match = section.heading;
    const kind = match ? WORD_KIND.get(match[1]!.toLowerCase()) : undefined;
    if (!match || kind === undefined) continue;
    items.push(readBody(match[3]!, kind, match[2] ?? null, lines.slice(section.start + 1, section.end)));
  }
  return items;
}

function readBody(id: string, kind: InboxItemKind, date: string | null, body: string[]): LaterItem {
  let from: string | null = null;
  let about: number | null = null;
  let notRelated: number[] = [];
  const rest: string[] = [];
  for (const line of body) {
    if (line.startsWith('From: ')) from = line.slice(6).trim() || null;
    else if (line.startsWith('About: ')) about = numbersIn(line)[0] ?? null;
    else if (line.startsWith('Not related: ')) notRelated = numbersIn(line);
    else rest.push(line);
  }
  const text = rest.join('\n').trim();
  const [title = '', ...more] = text.split('\n');
  return { id, kind, date, title: title.trim(), body: more.join('\n').trim(), from, about, notRelated };
}

function numbersIn(line: string): number[] {
  return [...line.matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function formatLater(item: LaterItem): string {
  const lines = [
    `## ${KIND_WORD[item.kind]}${item.date ? ` · ${item.date}` : ''} ^${item.id}`,
    '',
    oneLine(item.title),
  ];
  if (item.body.trim() !== '') lines.push('', item.body.trim());
  const meta: string[] = [];
  if (item.from && oneLine(item.from) !== '') meta.push(`From: ${oneLine(item.from)}`);
  if (item.about !== null) meta.push(`About: #${item.about}`);
  if (item.notRelated.length > 0) meta.push(`Not related: ${item.notRelated.map((n) => `#${n}`).join(', ')}`);
  if (meta.length > 0) lines.push('', ...meta);
  return `${lines.join('\n')}\n`;
}

export function appendLater(text: string, item: LaterItem): string {
  const base = text.trim() === '' ? LATER_HEADER : text.replace(/\s*$/, '\n');
  return `${base}\n${formatLater(item)}`;
}

/** Replaces or removes the section with `id`, keeping every other line as written; null where there is none. */
export function rewriteLater(text: string, id: string, next: LaterItem | null): string | null {
  const lines = text.split('\n');
  const section = sections(lines).find((s) => s.heading?.[3] === id);
  if (section === undefined) return null;
  const replacement = next === null ? [] : formatLater(next).split('\n');
  return [...lines.slice(0, section.start), ...replacement, ...lines.slice(section.end)].join('\n');
}
