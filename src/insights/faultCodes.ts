import type { ErrorLogEntry } from '../types.js';

// → docs/spec/observability.md#fault-codes

type FaultSource = ErrorLogEntry['source'];

type FaultCause =
  | 'rate-limit'
  | 'auth'
  | 'network'
  | 'timeout'
  | 'server-error'
  | 'not-found'
  | 'push-rejected'
  | 'git'
  | 'disk-full'
  | 'database'
  | 'permission'
  | 'parse'
  | 'agent-exit'
  | 'event-loop'
  | 'other';

const FAULT_SOURCES: readonly FaultSource[] = ['cycle', 'provider', 'agent', 'server', 'boot', 'runtime'];

/** Tried in order; the first that matches names the cause. A rate limit is tried before auth, because one answers 403. */
const CAUSES: readonly { cause: Exclude<FaultCause, 'other'>; label: string; test: RegExp }[] = [
  { cause: 'rate-limit', label: 'Rate limited', test: /rate.?limit|too many requests|\b429\b|abuse detection/i },
  {
    cause: 'auth',
    label: 'Not signed in, or the credentials were refused',
    test: /\b401\b|unauthori[sz]ed|bad credentials|not logged in|log ?in (has )?(expired|lapsed)|authenticat|token (has )?(expired|is invalid)/i,
  },
  { cause: 'disk-full', label: 'Out of disk space', test: /ENOSPC|no space left/i },
  {
    cause: 'network',
    label: 'Could not reach the host',
    test: /ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EPIPE|socket hang up|fetch failed|network (error|is unreachable)/i,
  },
  { cause: 'timeout', label: 'Timed out', test: /ETIMEDOUT|timed? ?out|timeout/i },
  {
    cause: 'server-error',
    label: 'The service answered with a server error',
    test: /\b50[0-4]\b|bad gateway|service unavailable|internal server error/i,
  },
  {
    cause: 'push-rejected',
    label: 'A push was rejected: the branch moved',
    test: /non-fast-forward|\[rejected\]|failed to push|fetch first|merge conflict/i,
  },
  { cause: 'database', label: 'The local database refused', test: /SQLITE_|database is locked/i },
  {
    cause: 'permission',
    label: 'Permission denied on this machine',
    test: /EACCES|EPERM|permission denied|\b403\b|forbidden/i,
  },
  { cause: 'not-found', label: 'Something it expected was not there', test: /\b404\b|not found|ENOENT|no such file/i },
  { cause: 'git', label: 'A git command failed', test: /\bgit\b|fatal:/i },
  {
    cause: 'parse',
    label: 'Could not read an answer',
    test: /JSON|unexpected token|does not parse|could not parse|malformed/i,
  },
  {
    cause: 'agent-exit',
    label: 'An agent process stopped',
    test: /exited with code|exit code|SIGTERM|SIGKILL|spawn|was killed/i,
  },
  { cause: 'event-loop', label: 'The harness was blocked', test: /event loop was blocked/i },
];

const CAUSE_LABEL = new Map<FaultCause, string>([
  ...CAUSES.map((c) => [c.cause, c.label] as const),
  ['other', 'Not yet given a code'],
]);

/** The cause of one fault, read from what it said: many messages telling the same thing come to one cause. */
function faultCauseOf(entry: Pick<ErrorLogEntry, 'message' | 'detail'>): FaultCause {
  const text = entry.detail === null ? entry.message : `${entry.message}\n${entry.detail}`;
  return CAUSES.find((c) => c.test.test(text))?.cause ?? 'other';
}

/** `<source>.<cause>`: both halves closed vocabularies, so two fleets' codes compare. */
export function faultCodeOf(entry: Pick<ErrorLogEntry, 'source' | 'message' | 'detail'>): string {
  return `${entry.source}.${faultCauseOf(entry)}`;
}

export function isFaultCode(key: string): boolean {
  const [source, cause, ...rest] = key.split('.');
  return rest.length === 0 && FAULT_SOURCES.includes(source as FaultSource) && CAUSE_LABEL.has(cause as FaultCause);
}

export function faultCodeLabel(key: string): string {
  const cause = key.split('.')[1] as FaultCause;
  return CAUSE_LABEL.get(cause) ?? key;
}
