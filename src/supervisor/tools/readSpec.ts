import { z } from 'zod';
import type { ReadSpec } from '../../types.js';

// → docs/spec/26-source-reads.md#a-read

const MAX_SINCE_MINUTES = 30 * 24 * 60;

export const readField = z
  .object({
    script: z.string().trim().min(1).optional().describe('A script by name. Give a script or a query, not both.'),
    args: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
      .optional()
      .describe('The script’s arguments, by name. Each reaches it as a variable’s value, never as command text.'),
    source: z.string().trim().min(1).optional().describe('For a query: the environment source it reads, by name.'),
    environment: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('For a query: the environment to ask; left out, the first that lets the harness read the source.'),
    query: z.string().trim().min(1).optional().describe('For a query: its text, bounded by {since}.'),
    discussion: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe(
        'An issue whose discussion file to read: its entries shared with agents, dated within sinceMinutes. ' +
          'A private inbox entry is never read.',
      ),
    presence: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('For a query: a query, bounded by {since}, whose rows prove the path ran. Nothing present is unknown.'),
    sinceMinutes: z
      .number()
      .int()
      .min(1)
      .max(MAX_SINCE_MINUTES)
      .optional()
      .describe('How far back {since} reaches, in minutes.'),
  })
  .describe('What to read: a script, a query with its presence query, or an issue’s discussion entries.');

export type ReadField = z.output<typeof readField>;

function hasQueryFields(raw: ReadField): boolean {
  return raw.source !== undefined || raw.presence !== undefined || raw.environment !== undefined;
}

function querySpecOf(raw: ReadField, sinceMinutes: number): ReadSpec | string {
  if (raw.query === undefined) return 'a read names a script, a query or a discussion';
  if (raw.args !== undefined) return 'a query takes no args';
  if (raw.source === undefined) return 'a query names the source it reads';
  if (raw.presence === undefined)
    return 'a query needs a presence query beside it: zero rows is indistinguishable from all well';
  return {
    kind: 'query',
    source: raw.source,
    environment: raw.environment ?? null,
    query: raw.query,
    presence: raw.presence,
    sinceMinutes,
  };
}

/** The read as the harness runs it, or why it is not one. */
export function readSpecOf(raw: ReadField, defaultSinceMinutes: number): ReadSpec | string {
  const sinceMinutes = raw.sinceMinutes ?? defaultSinceMinutes;
  const named = [raw.script, raw.query, raw.discussion].filter((v) => v !== undefined).length;
  if (named > 1) return 'a read is one of a script, a query or a discussion';
  if (raw.discussion !== undefined) {
    if (hasQueryFields(raw) || raw.args !== undefined)
      return 'a discussion read takes no source, environment, presence or args';
    return { kind: 'discussion', issue: raw.discussion, sinceMinutes };
  }
  if (raw.script !== undefined) {
    if (hasQueryFields(raw)) return 'a script read takes no source, environment or presence';
    return { kind: 'script', script: raw.script, args: raw.args ?? {}, sinceMinutes };
  }
  return querySpecOf(raw, sinceMinutes);
}
