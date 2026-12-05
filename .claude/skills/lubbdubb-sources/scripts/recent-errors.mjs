#!/usr/bin/env node
// The errors the instance logged since LUBBDUBB_SINCE, grouped by source and message, as a `lookup`.
// LUBBDUBB_ARG_MATCH narrows it to messages containing that text. `seen` is the pulses that ran:
// with none, an empty list says nothing.
import process from 'node:process';
import { answer, openInstanceDb, sinceOf } from './db.mjs';

const match = process.env.LUBBDUBB_ARG_MATCH ?? '';
const since = sinceOf();
const { db, path } = await openInstanceDb();
if (db === null) {
  answer({ seen: 0, summary: `no LubbDubb database at ${path}: set LUBBDUBB_DB`, rows: [] });
  process.exit(0);
}
const pulses = Number(
  db.prepare(`SELECT count(DISTINCT cycle_id) AS n FROM decisions WHERE created_at > ?`).get(since).n,
);
const found = db
  .prepare(
    `SELECT source, message, count(*) AS times, max(created_at) AS last
     FROM error_events WHERE created_at > ? AND instr(message, ?) > 0
     GROUP BY source, message ORDER BY times DESC LIMIT 50`,
  )
  .all(since, match);
db.close();
const errors = found.reduce((n, r) => n + Number(r.times), 0);
answer({
  seen: pulses,
  summary: `${errors} errors${match ? ` containing "${match}"` : ''} in ${found.length} kinds over ${pulses} pulses since ${since}`,
  rows: found.map((r) => ({ ...r, text: `[${r.source}] ${r.message} (${r.times}×, last ${r.last})` })),
  errors,
  pulses,
});
