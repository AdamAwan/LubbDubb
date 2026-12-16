import type { ReadRow, ResearchKind, ResearchMetric, ResearchNode, ResearchParent, ResearchTicket } from '../types.js';

// → docs/spec/outcomes.md#the-rows

const KINDS: readonly ResearchKind[] = ['outcome', 'group', 'opportunity', 'solution', 'assumption', 'experiment'];
const TEXT_MAX = 300;

interface ParsedRows {
  nodes: ResearchNode[];
  dropped: number;
}

/** Reads the script's rows as nodes. A row without a known kind, an id or a title is dropped and counted; a repeated id is one node. */
export function parseResearchRows(rows: readonly ReadRow[]): ParsedRows {
  const byId = new Map<string, ResearchNode>();
  let dropped = 0;
  for (const row of rows) {
    const node = parseRow(row as Record<string, unknown>);
    if (node === null) {
      dropped++;
      continue;
    }
    const kept = byId.get(node.id);
    if (kept === undefined) byId.set(node.id, node);
    else mergeCopy(kept, node);
  }
  return { nodes: [...byId.values()], dropped };
}

/** A second file with the same id: its links and parents are kept with the first's, never lost. */
function mergeCopy(kept: ResearchNode, copy: ResearchNode): void {
  kept.files += copy.files;
  for (const p of copy.parents) if (!kept.parents.some((k) => k.id === p.id)) kept.parents.push(p);
  for (const t of copy.tickets) if (!kept.tickets.some((k) => k.number === t.number)) kept.tickets.push(t);
}

function parseRow(row: Record<string, unknown>): ResearchNode | null {
  const kind = text(row.kind)?.toLowerCase();
  const id = text(row.id);
  const title = text(row.title);
  if (kind === undefined || !KINDS.includes(kind as ResearchKind) || id === undefined || title === undefined)
    return null;
  return {
    id,
    kind: kind as ResearchKind,
    label: ownWord(text(row.label), kind),
    title,
    parents: parents(structured(row.parents), structured(row.fit)),
    tickets: tickets(structured(row.tickets)),
    metric: kind === 'outcome' ? metric(structured(row.metric)) : null,
    status: text(row.status) ?? null,
    link: safeLink(text(row.link)),
    updated: text(row.updated) ?? null,
    files: fileCount(row.files),
  };
}

const LINK_SCHEMES = ['http:', 'https:', 'obsidian:', 'file:'];

/** The note's link, only where it opens a page or a note: never a script. */
function safeLink(link: string | undefined): string | null {
  if (link === undefined) return null;
  const scheme = /^([a-z][a-z0-9+.-]*:)/i.exec(link)?.[1]?.toLowerCase();
  return scheme !== undefined && LINK_SCHEMES.includes(scheme) ? link : null;
}

/** The vault's own word for a node, or null where it is only the kind's name. */
function ownWord(label: string | undefined, kind: string): string | null {
  return label === undefined || label.toLowerCase() === kind ? null : label;
}

function fileCount(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 1 ? value : 1;
}

/** A list or object field arrives as itself, or as JSON text: rows are flat in the reads' record. */
function structured(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed.startsWith('[') && !trimmed.startsWith('{')) return value;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return value;
  }
}

function parents(value: unknown, fits: unknown): ResearchParent[] {
  const fitOf = isRecord(fits) ? fits : {};
  const list = typeof value === 'string' ? [value] : Array.isArray(value) ? value : [];
  const seen = new Set<string>();
  const out: ResearchParent[] = [];
  for (const item of list) {
    const id = isRecord(item) ? text(item.id) : text(item);
    if (id === undefined || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, fit: (isRecord(item) ? text(item.fit) : undefined) ?? text(fitOf[id]) ?? null });
  }
  return out;
}

function tickets(value: unknown): ResearchTicket[] {
  const list = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  const seen = new Set<number>();
  const out: ResearchTicket[] = [];
  for (const item of list) {
    const number = ticketNumber(isRecord(item) ? item.number : item);
    if (number === null || seen.has(number)) continue;
    seen.add(number);
    out.push({ number, level: (isRecord(item) ? text(item.level) : undefined) ?? null });
  }
  return out;
}

function ticketNumber(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value.replace(/^#/, '')) : value;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : null;
}

function metric(value: unknown): ResearchMetric | null {
  if (typeof value === 'string')
    return text(value) === undefined ? null : { text: clip(value), owner: null, script: null };
  if (!isRecord(value)) return null;
  const words = text(value.text);
  if (words === undefined) return null;
  return { text: words, owner: text(value.owner) ?? null, script: text(value.script) ?? null };
}

function text(value: unknown): string | undefined {
  if (typeof value === 'number') return String(value);
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : clip(trimmed);
}

function clip(value: string): string {
  return value.length > TEXT_MAX ? `${value.slice(0, TEXT_MAX - 1)}…` : value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
