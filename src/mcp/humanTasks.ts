import type { HumanTaskInput } from '../types.js';

// → docs/spec/11-mcp-tools.md, docs/spec/11-needs-you.md#what-an-author-must-say

const MAX_TITLE_LENGTH = 160;
const MAX_DETAIL_LENGTH = 2000;
const MAX_FRAME_LENGTH = 200;

/**
 * What is wrong with one of a card's frame lines, or null. Shared by every tool that raises a card,
 * so each refuses the same way. → docs/spec/11-needs-you.md#what-an-author-must-say
 */
function frameLineError(field: 'why_you' | 'blocking', value: string, required: boolean): string | null {
  if (value === '')
    return required ? `${field} is required — say in one line why a person, not an agent, has to do this.` : null;
  if (value.includes('\n')) return `${field} must be one line — it is drawn on the card under the headline.`;
  if (value.length > MAX_FRAME_LENGTH) return `${field} must be at most ${MAX_FRAME_LENGTH} characters.`;
  return null;
}

export function validateHumanTask(args: unknown): { ok: true; input: HumanTaskInput } | { ok: false; error: string } {
  const raw = (args ?? {}) as Record<string, unknown>;

  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (title.length === 0) return { ok: false, error: 'title is required — say in one line what a person must do.' };
  if (title.includes('\n'))
    return {
      ok: false,
      error: 'title must be one line — an operator scans it in a list. Put the instructions in detail.',
    };
  if (title.length > MAX_TITLE_LENGTH)
    return {
      ok: false,
      error: `title must be at most ${MAX_TITLE_LENGTH} characters — it is a headline. Put the rest in detail.`,
    };

  if (raw.detail !== undefined && typeof raw.detail !== 'string')
    return { ok: false, error: 'detail must be a string of markdown, or omitted.' };
  const detail = typeof raw.detail === 'string' && raw.detail.trim().length > 0 ? raw.detail.trim() : null;
  if (detail !== null && detail.length > MAX_DETAIL_LENGTH)
    return { ok: false, error: `detail must be at most ${MAX_DETAIL_LENGTH} characters.` };

  const frame = readFrameLines(raw, false);
  if (!frame.ok) return frame;
  return { ok: true, input: { title, detail, whyYou: frame.whyYou, blocking: frame.blocking } };
}

/** A tool's `why_you` and `blocking`, trimmed and checked; an absent one is null. */
export function readFrameLines(
  raw: Record<string, unknown>,
  whyRequired: boolean,
): { ok: true; whyYou: string | null; blocking: string | null } | { ok: false; error: string } {
  const whyYou = typeof raw.why_you === 'string' ? raw.why_you.trim() : '';
  const blocking = typeof raw.blocking === 'string' ? raw.blocking.trim() : '';
  const error = frameLineError('why_you', whyYou, whyRequired) ?? frameLineError('blocking', blocking, false);
  if (error !== null) return { ok: false, error };
  return { ok: true, whyYou: whyYou === '' ? null : whyYou, blocking: blocking === '' ? null : blocking };
}
