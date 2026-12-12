#!/usr/bin/env node
// How many accounts used a feature since LUBBDUBB_SINCE, as a `lookup`. Replace runQuery() with your source.
import process from 'node:process';

const feature = process.env.LUBBDUBB_ARG_FEATURE ?? '';
const since = process.env.LUBBDUBB_SINCE ?? '';
const callId = process.env.LUBBDUBB_CALL_ID;

async function runQuery() {
  // <YOUR QUERY>: return [{ account, uses }] for the feature since `since`.
  return null;
}

function answer(out) {
  process.stdout.write(`${JSON.stringify({ callId, ...out })}\n`);
}

const rows = await runQuery();
if (rows === null) {
  answer({ seen: 0, summary: 'the query is not configured', rows: [] });
} else {
  const uses = rows.reduce((n, r) => n + r.uses, 0);
  answer({
    seen: rows.length,
    summary: `${rows.length} accounts used ${feature} ${uses} times since ${since}`,
    rows,
    accounts: rows.length,
    uses,
  });
}
