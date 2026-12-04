import { execFile } from 'node:child_process';
import { firstLine } from '../primitives.js';
import type { ReadArgValue, Reading, ReadRow, ScriptKind } from '../types.js';

// → docs/spec/26-source-reads.md#running-a-script

const READ_TIMEOUT_MS = 30_000;
const OUTPUT_MAX = 1024 * 1024;

export function unknownReading(detail: string): Reading {
  return { status: 'unknown', verdict: null, seen: null, summary: detail, rows: null, rowCount: 0, values: {}, detail };
}

/** `LUBBDUBB_ARG_<NAME>`: the argument's name upper-cased. */
function argVariable(name: string): string {
  return `LUBBDUBB_ARG_${name.toUpperCase()}`;
}

export interface ScriptCall {
  path: string;
  kind: ScriptKind;
  callId: string;
  args: Record<string, ReadArgValue>;
  since: string;
  until: string;
}

export interface ScriptRunner {
  run(call: ScriptCall): Promise<Reading>;
}

/** Runs a script with `node`, in `repoRoot`; its arguments reach it only as variables' values. */
export class NodeScriptRunner implements ScriptRunner {
  constructor(
    private readonly repoRoot: string,
    private readonly timeoutMs: number = READ_TIMEOUT_MS,
  ) {}

  run(call: ScriptCall): Promise<Reading> {
    const env: Record<string, string> = {
      ...process.env,
      LUBBDUBB_CALL_ID: call.callId,
      LUBBDUBB_SINCE: call.since,
      LUBBDUBB_UNTIL: call.until,
    };
    for (const [name, value] of Object.entries(call.args)) env[argVariable(name)] = String(value);
    return new Promise((resolve) => {
      execFile(
        process.execPath,
        [call.path],
        { cwd: this.repoRoot, env, timeout: this.timeoutMs, maxBuffer: OUTPUT_MAX, windowsHide: true },
        (err, stdout, stderr) => {
          if (err === null) return resolve(parseScriptOutput(stdout, call.kind, call.callId));
          const failure = err as Error & { killed?: boolean; signal?: string | null; code?: number | string };
          if (failure.killed === true || (failure.signal !== null && failure.signal !== undefined))
            return resolve(unknownReading(`the script was killed after ${String(this.timeoutMs / 1000)} seconds`));
          resolve(
            unknownReading(
              `the script exited ${String(failure.code ?? 'unknown')}: ${firstLine(stderr) ?? failure.message}`,
            ),
          );
        },
      );
    });
  }
}

const NOT_ECHOED = 'the script answered without the call it was given (its "callId" is not LUBBDUBB_CALL_ID)';

/**
 * A script's stdout held to its contract: one JSON object echoing the call id, a whole `seen`, a
 * `summary`; a `check` adds `verdict`, a lookup `rows`. Anything else is `unknown`, and so is a reading
 * that saw nothing, or a `pass` with `seen` at zero.
 */
function parseScriptOutput(stdout: string, kind: ScriptKind, callId: string): Reading {
  const text = stdout.trim();
  if (text === '') return unknownReading('the script exited 0 and printed nothing');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    return unknownReading(`the script did not print one JSON object: ${(err as Error).message}`);
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json))
    return unknownReading('the script printed something other than one JSON object');
  const out = json as Record<string, unknown>;
  if (out['callId'] !== callId) return unknownReading(NOT_ECHOED);
  const reading = contractReading(out, kind);
  if (typeof reading === 'string') return unknownReading(reading);
  if (reading.seen === 0)
    return { ...reading, status: 'unknown', verdict: kind === 'check' ? 'unknown' : null, detail: 'nothing was seen' };
  if (reading.verdict === 'unknown') return { ...reading, status: 'unknown', detail: 'the check could not tell' };
  return reading;
}

/** The output's fields as a reading, or what it lacks. */
function contractReading(out: Record<string, unknown>, kind: ScriptKind): Reading | string {
  const seen = out['seen'];
  if (typeof seen !== 'number' || !Number.isInteger(seen) || seen < 0)
    return 'the script answered no whole "seen": what proves it looked';
  const summary = out['summary'];
  if (typeof summary !== 'string') return 'the script answered no "summary"';
  const rows = readRows(out['rows'] ?? []);
  if (rows === null) return 'the script\'s "rows" is not a list of rows';
  const verdict = kind === 'check' ? out['verdict'] : null;
  if (kind === 'check' && verdict !== 'pass' && verdict !== 'fail' && verdict !== 'unknown')
    return 'a check answers a "verdict" of pass, fail or unknown';
  return {
    status: 'answered',
    verdict: verdict as Reading['verdict'],
    seen,
    summary: summary.slice(0, 500),
    rows,
    rowCount: rows.length,
    values: numbers(out),
    detail: null,
  };
}

function numbers(out: Record<string, unknown>): Record<string, number> {
  const values: Record<string, number> = {};
  for (const [key, value] of Object.entries(out))
    if (key !== 'seen' && typeof value === 'number' && Number.isFinite(value)) values[key] = value;
  return values;
}

function readRows(raw: unknown): ReadRow[] | null {
  if (!Array.isArray(raw)) return null;
  for (const row of raw) if (typeof row !== 'object' || row === null || Array.isArray(row)) return null;
  return raw as ReadRow[];
}
