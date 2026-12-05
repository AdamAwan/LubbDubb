#!/usr/bin/env node
// How much agents called each tool on LubbDubb's channel since LUBBDUBB_SINCE, as a `lookup`.
// LUBBDUBB_ARG_TOOL narrows it to tools whose name contains that text.
import process from 'node:process';
import { answer, openInstanceDb, sinceOf } from './db.mjs';

const tool = process.env.LUBBDUBB_ARG_TOOL ?? '';
const since = sinceOf();
const { db, path } = await openInstanceDb();
if (db === null) {
  answer({ seen: 0, summary: `no LubbDubb database at ${path}: set LUBBDUBB_DB`, rows: [] });
  process.exit(0);
}
const found = db
  .prepare(
    `SELECT tool, count(*) AS calls, count(DISTINCT agent_id) AS agents, sum(ok = 0) AS refused
     FROM mcp_calls WHERE created_at > ? AND instr(tool, ?) > 0
     GROUP BY tool ORDER BY calls DESC`,
  )
  .all(since, tool);
db.close();
const calls = found.reduce((n, r) => n + Number(r.calls), 0);
const refused = found.reduce((n, r) => n + Number(r.refused), 0);
answer({
  seen: calls,
  summary: `${calls} calls to ${found.length} tools${tool ? ` matching "${tool}"` : ''} since ${since}, ${refused} refused`,
  rows: found.map((r) => ({
    ...r,
    text: `${r.tool}: ${r.calls} calls by ${r.agents} agents, ${r.refused} refused`,
  })),
  calls,
  refused,
});
