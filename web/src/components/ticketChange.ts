import type { Escalation } from '../types.js';
import { decodeEntities } from './richText.js';

// → docs/spec/feature-supervisor.md#suggesting-a-change

type DiffLine = { kind: 'same' | 'removed' | 'added'; text: string } | { kind: 'gap'; count: number };

interface ChangePart {
  label: string;
  lines: DiffLine[];
}

export interface TicketChange {
  why: string;
  source: string;
  parts: ChangePart[];
  /** A module document's whole new text, which the operator commits themselves. */
  commit: { doc: string; text: string } | null;
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

export function ticketChangeOf(context: Escalation['context']): TicketChange | null {
  return storyChangeOf(context.change) ?? docChangeOf(context.docChange);
}

function docChangeOf(change: unknown): TicketChange | null {
  if (typeof change !== 'object' || change === null) return null;
  const c = change as Record<string, unknown>;
  const [doc, before, text] = [str(c.doc), str(c.before), str(c.text)];
  if (doc === null || before === null || text === null) return null;
  return {
    why: str(c.reason) ?? '',
    source: str(c.source) ?? '',
    parts: [{ label: doc, lines: foldSame(diffLines(before.trim(), text.trim())) }],
    commit: { doc, text },
  };
}

function storyChangeOf(change: unknown): TicketChange | null {
  if (typeof change !== 'object' || change === null) return null;
  const c = change as Record<string, unknown>;
  const sections = sectionsOf(str(c.before) ?? '');
  const parts = (
    [
      ['Title', str(c.beforeTitle) ?? '', str(c.title)],
      ['Description', sections.description, str(c.description)],
      ['Acceptance criteria', sections.acceptanceCriteria, str(c.acceptanceCriteria)],
    ] as const
  ).flatMap(([label, before, after]) =>
    after === null ? [] : [{ label, lines: foldSame(diffLines(plainText(before), plainText(after))) }],
  );
  if (parts.length === 0) return null;
  return { why: str(c.reason) ?? '', source: str(c.source) ?? '', parts, commit: null };
}

/** An Azure work item's composed body, split back into the parts a change names. */
function sectionsOf(body: string): { description: string; acceptanceCriteria: string } {
  if (!/^\s*<h3>/i.test(body)) return { description: body, acceptanceCriteria: '' };
  const found = new Map<string, string>();
  for (const m of body.matchAll(/<h3>([^<]*)<\/h3>([\s\S]*?)(?=<h3>|$)/gi))
    found.set(m[1]!.trim().toLowerCase(), m[2]!.trim());
  return {
    description: found.get('description') ?? found.get('repro steps') ?? '',
    acceptanceCriteria: found.get('acceptance criteria') ?? '',
  };
}

const BLOCK_BREAK: Record<string, string> = {
  br: '\n',
  li: '\n• ',
  '/p': '\n\n',
  '/ul': '\n\n',
  '/ol': '\n\n',
  '/table': '\n\n',
  '/pre': '\n\n',
  '/blockquote': '\n\n',
  '/div': '\n',
  '/tr': '\n',
  '/td': '  ',
  '/th': '  ',
};

const SKIPPED = new Set(['script', 'style']);

function textOf(html: string): string {
  let out = '';
  let skipping: string | null = null;
  for (const m of html.matchAll(/<(\/?)([a-z][a-z0-9]*)\b[^>]*>|[^<]+|</gi)) {
    const name = m[2]?.toLowerCase();
    if (name === undefined) {
      if (skipping === null) out += m[0];
    } else if (skipping !== null) {
      if (m[1] === '/' && name === skipping) skipping = null;
    } else if (m[1] === '' && SKIPPED.has(name)) skipping = name;
    else {
      const tag = `${m[1]}${name}`;
      out += BLOCK_BREAK[tag] ?? (/^\/h[1-6]$/.test(tag) ? '\n\n' : '');
    }
  }
  return out;
}

export function plainText(source: string): string {
  const stripped = textOf(source).replace(/\[\/?(?:b|i|u|s|code|quote|url|size|color|list|\*)(?:=[^\]]*)?\]/gi, '');
  return decodeEntities(stripped)
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const MAX_TABLE = 1_000_000;

/** Lines before against lines after: the common head and tail kept as they are, the middle by LCS. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before === '' ? [] : before.split('\n');
  const b = after === '' ? [] : after.split('\n');
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const same = (lines: string[]): DiffLine[] => lines.map((text) => ({ kind: 'same', text }));
  return [
    ...same(a.slice(0, head)),
    ...middle(a.slice(head, a.length - tail), b.slice(head, b.length - tail)),
    ...same(a.slice(a.length - tail)),
  ];
}

function middle(a: string[], b: string[]): DiffLine[] {
  const removed = (text: string): DiffLine => ({ kind: 'removed', text });
  const added = (text: string): DiffLine => ({ kind: 'added', text });
  if ((a.length + 1) * (b.length + 1) > MAX_TABLE) return [...a.map(removed), ...b.map(added)];
  const width = b.length + 1;
  const lcs = new Int32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i * width + j] =
        a[i] === b[j]
          ? lcs[(i + 1) * width + j + 1]! + 1
          : Math.max(lcs[(i + 1) * width + j]!, lcs[i * width + j + 1]!);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i++]! });
      j++;
    } else if (i < a.length && (j === b.length || lcs[(i + 1) * width + j]! >= lcs[i * width + j + 1]!)) {
      out.push(removed(a[i++]!));
    } else {
      out.push(added(b[j++]!));
    }
  }
  return out;
}

const KEEP = 2;

function foldSame(lines: DiffLine[]): DiffLine[] {
  const out: DiffLine[] = [];
  let run: DiffLine[] = [];
  const flush = (atEnd: boolean) => {
    const head = out.length === 0 ? 0 : KEEP;
    const tail = atEnd ? 0 : KEEP;
    if (run.length > head + tail + 1) {
      out.push(
        ...run.slice(0, head),
        { kind: 'gap', count: run.length - head - tail },
        ...run.slice(run.length - tail),
      );
    } else for (const line of run) out.push(line);
    run = [];
  };
  for (const line of lines) {
    if (line.kind === 'same') run.push(line);
    else {
      flush(false);
      out.push(line);
    }
  }
  flush(true);
  return out;
}
