import type { AppErrorDetail, AppErrorEnvironmentView, AppErrorGroupView, AppErrorsPayload } from '../types.js';
import { isMoved, perDay } from './appErrors.js';

// → docs/spec/app-errors.md#copying-an-error

const KEY = /\berr:[a-z0-9._-]+:[0-9a-f]{8}\b/;
const STACK_LINES = 60;

/** The first error key a piece of text names, or null. */
export function errorKeyIn(...texts: readonly (string | undefined)[]): string | null {
  for (const t of texts) {
    const m = t === undefined ? null : KEY.exec(t);
    if (m !== null) return m[0];
  }
  return null;
}

export interface ErrorReportSource {
  env: AppErrorEnvironmentView;
  group: AppErrorGroupView;
  /** Every environment the key is seen on, this one included. */
  seenOn: string[];
}

const names = (text: string, environment: string): boolean =>
  new RegExp(`(^|[^\\w])${environment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w])`).test(text);

/** The group a key names: on the environment `where` names when it names one, else the most moved and busiest. */
export function errorReportSource(
  payload: AppErrorsPayload,
  key: string,
  where: string | null = null,
): ErrorReportSource | null {
  const held = payload.environments.flatMap((env) =>
    env.groups.filter((g) => g.key === key).map((group) => ({ env, group })),
  );
  const ranked = [...held].sort(
    (a, b) => Number(isMoved(b.group.state)) - Number(isMoved(a.group.state)) || b.group.count - a.group.count,
  );
  const pick = ranked.find((h) => where !== null && names(where, h.env.environment)) ?? ranked[0];
  if (pick === undefined) return null;
  return { ...pick, seenOn: held.map((h) => h.env.environment) };
}

const n = (v: number): string => v.toLocaleString('en-US');

function at(iso: string | null): string {
  if (iso === null) return 'unknown';
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : iso;
}

function deploy(env: AppErrorEnvironmentView): string | null {
  const head = env.head;
  if (head === null) return null;
  const range = head.previousSha === null ? head.sha : `${head.previousSha.slice(0, 7)} → ${head.sha.slice(0, 7)}`;
  return head.changedAt === null ? `${range} (no deploy time on record)` : `${range}, noticed ${at(head.changedAt)}`;
}

function headline({ env, group }: ErrorReportSource): string {
  const where = env.environment;
  switch (group.state) {
    case 'new':
      return env.head?.changedAt
        ? `New error on ${where} since the deploy at ${at(env.head.changedAt)}: it was never seen before it.`
        : `New error on ${where}: first seen in the last day.`;
    case 'spiking':
      return group.spike === null
        ? `Error spiking on ${where}.`
        : `Error spiking on ${where}: ${perDay(group.spike.perDay)}/day since the deploy against ${perDay(group.spike.baselinePerDay)}/day usual (${perDay(group.spike.perDay / group.spike.baselinePerDay)}x).`;
    case 'returned':
      return `Error back on ${where} after going quiet: returned ${at(group.returnedAt)}.`;
    case 'steady':
      return `Known error on ${where}, at its usual rate.`;
    case 'gone':
      return `Error on ${where} not seen for three days.`;
  }
}

function linkLine(group: AppErrorGroupView): string {
  const link = group.link;
  if (link === null) return 'not linked';
  const candidates = link.candidates === null ? 'unknown' : String(link.candidates);
  return `${link.goalRef ?? 'no goal'}: ${link.why} (goals in the deploy window: ${candidates})`;
}

function ticketLine(group: AppErrorGroupView): string {
  const t = group.tracker;
  if (t === null || t.status === 'none') return 'none filed';
  if (t.status === 'unknown') return 'search failed, unknown';
  return `${t.status}${t.ticketRef === null ? '' : ` ${t.ticketRef}`}`;
}

function indented(text: string, limit = Infinity): string[] {
  const lines = text.split('\n');
  const shown = lines.slice(0, limit).map((l) => `  ${l}`);
  return lines.length > limit ? [...shown, `  … ${lines.length - limit} more lines`] : shown;
}

/**
 * An error as plain text for someone who has never opened the cockpit: what it is, where, how far it
 * moved off normal and since which deploy, then the evidence.
 */
export function errorReport(source: ErrorReportSource, detail: AppErrorDetail | 'failed' | null): string {
  const { env, group, seenOn } = source;
  const others = seenOn.filter((e) => e !== env.environment);
  const days = group.daily.map((d) => d.count);
  const fields: [string, string | null][] = [
    ['Error', group.title],
    ['Key', group.key],
    ['Environment', others.length === 0 ? env.environment : `${env.environment} (also on ${others.join(', ')})`],
    ['State', group.state],
    ['Count', `${n(group.count)} over the last ${days.length} days`],
    ['Per day', `${days.map(n).join(' ')} (oldest to today)`],
    ['First seen', at(group.firstSeen)],
    ['Last seen', at(group.lastSeen)],
    ['Deploy', deploy(env)],
    ['Operation', group.operation],
    ['Version', group.version],
    ['Linked work', linkLine(group)],
    ['Ticket', ticketLine(group)],
    ['Telemetry', group.url],
    ['Query', env.reading?.queryLink ?? null],
  ];
  const lines = [headline(source), ''];
  for (const [label, value] of fields) if (value !== null) lines.push(`${`${label}:`.padEnd(13)}${value}`);
  const note = group.triage?.note ?? null;
  if (note !== null) lines.push('', 'What an agent found (read the code, not verified):', ...indented(note));
  if (group.frames.length > 0) lines.push('', 'Top frames:', ...group.frames.map((f) => `  ${f}`));
  if (detail === 'failed') lines.push('', 'Message and stack: could not be read, see Telemetry');
  else if (detail !== null) {
    if (detail.message !== null) lines.push('', 'Message:', ...indented(detail.message));
    if (detail.stack !== null) lines.push('', 'Stack:', ...indented(detail.stack, STACK_LINES));
  }
  return lines.join('\n');
}
