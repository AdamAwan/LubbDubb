import { z } from 'zod';
import { toolSchema } from '../../mcp/schema.js';
import type { ReadAnswer } from '../../sources/reads.js';
import { done, feedRow, parseArgs, reasonField, refuse, type SupervisorToolFactory } from './context.js';
import { readLabel } from '../../sources/condition.js';
import { readField, readSpecOf } from './readSpec.js';

// → docs/spec/26-source-reads.md#read-now

const ROWS_SHOWN = 50;
const DEFAULT_SINCE_MINUTES = 24 * 60;

const schema = z.object({ read: readField, reason: reasonField });

/** The reading as a tool's answer: what it says, and the rows it rests on. */
function readingPayload(answer: ReadAnswer): Record<string, unknown> {
  const { run } = answer;
  return {
    run: run.id,
    status: run.status,
    verdict: run.verdict,
    seen: run.seen,
    summary: run.summary,
    detail: run.detail,
    values: run.values,
    rowCount: run.rowCount,
    rows: answer.rows?.slice(0, ROWS_SHOWN) ?? null,
    at: run.startedAt,
    fromRecord: answer.cached,
  };
}

export const readTry: SupervisorToolFactory = (ctx) => ({
  description:
    'Run a read once, now, and get its reading: a script from the library, or a query on an environment source ' +
    'with a presence query beside it. A refusal or failure answers unknown with why, so you can fix it and try ' +
    'again. A fresh enough answer to the same read is returned from the record. Every run is recorded.',
  inputSchema: toolSchema(schema),
  handler: async (args) => {
    const parsed = parseArgs(ctx, 'read_try', schema, args);
    if (!parsed.ok) return parsed.result;
    const spec = readSpecOf(parsed.value.read, DEFAULT_SINCE_MINUTES);
    if (typeof spec === 'string') return refuse(ctx, 'read_try', spec);
    const answer = await ctx.deps.reads.run(ctx.caller.goal, spec);
    feedRow(
      ctx,
      'read',
      `read_try ${readLabel(spec)}: ${answer.run.status} — ${answer.run.summary}${answer.cached ? ' (from the record)' : ''} — ${parsed.value.reason}`,
    );
    return done(readingPayload(answer));
  },
});
