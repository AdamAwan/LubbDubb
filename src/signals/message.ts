import type { ProjectSignal } from '../types.js';

// → docs/spec/18-signals.md#what-it-is-shown

export interface SignalsView {
  why: string;
  now: Date;
  signals: readonly ProjectSignal[];
  /** Asked for by the operator: every signal, the fresh ones too. */
  all?: boolean;
}

export function isStale(signal: ProjectSignal, now: Date): boolean {
  return Date.parse(signal.freshUntil) <= now.getTime();
}

function ageText(fromIso: string, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(fromIso)) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h`;
  return `${Math.round(minutes / (24 * 60))} d`;
}

export function projectSignalLines(signals: readonly ProjectSignal[], now: Date, none: string): string[] {
  const stale = signals.filter((s) => isStale(s, now)).length;
  const lines = ['', `## Project signals (${signals.length}; ${stale} stale)`, '', `It is ${now.toISOString()}.`];
  if (signals.length === 0) lines.push('', `- None stored yet. ${none}`);
  for (const s of signals) {
    const state = isStale(s, now) ? `**stale** since ${s.freshUntil}` : `fresh until ${s.freshUntil}`;
    lines.push(
      '',
      `### \`${s.name}\``,
      '',
      `Fetched ${s.fetchedAt} (${ageText(s.fetchedAt, now)} ago); ${state}.`,
      '',
      s.summary,
    );
  }
  return lines;
}

export function renderSignalsMessage(view: SignalsView): string {
  const stale = view.signals.filter((s) => isStale(s, view.now)).length;
  const lines = [
    `You were woken because ${view.why}.`,
    '',
    `It is ${view.now.toISOString()}.`,
    '',
    `## The signals you keep (${view.signals.length}; ${stale} stale)`,
    '',
  ];
  if (view.signals.length === 0) lines.push('- None yet. Fetch every signal your skill names.');
  for (const s of view.signals) {
    const state = isStale(s, view.now)
      ? `**stale** since ${s.freshUntil}`
      : `fresh until ${s.freshUntil}${view.all === true ? '' : ', leave it out'}`;
    lines.push(
      `### \`${s.name}\``,
      '',
      `Fetched ${s.fetchedAt} (${ageText(s.fetchedAt, view.now)} ago); ${state}.`,
      '',
    );
    lines.push(s.summary, '');
  }
  lines.push(
    view.all === true
      ? 'The operator asked for every signal now: refresh every signal your skill names, the fresh ones too. A signal you cannot reach keeps the summary above.'
      : 'Refresh the stale signals, and any your skill names that are not listed. A signal you leave out keeps the summary above.',
    '',
    'Answer with the JSON object your instructions describe.',
  );
  return lines.join('\n');
}
