import type { ProjectSignal } from '../types.js';
import { scopeLabel } from './entries.js';

// → docs/spec/signals.md#what-it-is-shown

/** The live feature and module supervisors an entry can be scoped to. */
export interface SignalOwners {
  features: readonly { number: number; title: string | null }[];
  modules: readonly string[];
}

export interface SignalsView {
  why: string;
  now: Date;
  signals: readonly ProjectSignal[];
  /** Asked for by the operator: every signal, the fresh ones too. */
  all?: boolean;
  owners: SignalOwners;
  /** Signals a project script keeps, which the turn leaves out. → docs/spec/signals.md#a-signal-a-script-keeps */
  keptByScripts?: readonly string[];
}

export function isStale(signal: ProjectSignal, now: Date): boolean {
  return Date.parse(signal.freshUntil) <= now.getTime();
}

export function ageText(fromIso: string, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(fromIso)) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h`;
  return `${Math.round(minutes / (24 * 60))} d`;
}

function staleCount(signals: readonly ProjectSignal[], now: Date): number {
  return signals.filter((s) => isStale(s, now)).length;
}

function signalBlock(s: ProjectSignal, now: Date, freshSuffix: string, after: readonly string[]): string[] {
  const state = isStale(s, now) ? `**stale** since ${s.freshUntil}` : `fresh until ${s.freshUntil}${freshSuffix}`;
  return [
    `### \`${s.name}\``,
    '',
    `Fetched ${s.fetchedAt} (${ageText(s.fetchedAt, now)} ago); ${state}.`,
    '',
    s.summary,
    ...after,
  ];
}

/** For the signals turn: each entry in full where it is to refresh the signal, so an unchanged one keeps its words. */
function entryLines(s: ProjectSignal, now: Date, all: boolean): string[] {
  if (s.entries.length === 0) return [];
  if (!all && !isStale(s, now)) return ['', `Split into entries for: ${s.entries.map(scopeLabel).join(', ')}.`];
  return ['', 'Its entries:', '', ...s.entries.map((e) => `- **${scopeLabel(e)}**: ${e.summary}`)];
}

/** For the ranking and standup turns: the headline, and what concerns everyone where it says more. */
function everyoneLines(s: ProjectSignal): string[] {
  const everyone = s.entries.find((e) => e.feature === null && e.module === null);
  return everyone === undefined || everyone.summary === s.summary ? [] : ['', everyone.summary];
}

export function projectSignalLines(signals: readonly ProjectSignal[], now: Date, none: string): string[] {
  const lines = [
    '',
    `## Project signals (${signals.length}; ${staleCount(signals, now)} stale)`,
    '',
    `It is ${now.toISOString()}.`,
  ];
  if (signals.length === 0) lines.push('', `- None stored yet. ${none}`);
  for (const s of signals) lines.push('', ...signalBlock(s, now, '', everyoneLines(s)));
  return lines;
}

const ENTRIES =
  'Where your skill splits a signal by feature or module, give that signal `entries` beside its `summary`: ' +
  '`[{ "feature": <the Feature\'s number>, "summary": "..." }, { "module": "<the module\'s name>", "summary": "..." }, ' +
  '{ "summary": "what concerns everyone" }]` — each feature or module once, at most one entry with neither. ' +
  'The `summary` is then the one-line headline the ranking and standup turns read. A refreshed signal keeps only ' +
  'the entries you give it now; an entry whose text changed wakes the supervisor that owns it, so where ' +
  'nothing an entry says has changed, give it word for word as listed above.';

function ownerLines(owners: SignalOwners): string[] {
  const lines = ['## Who an entry can name', ''];
  if (owners.features.length === 0 && owners.modules.length === 0)
    return [...lines, 'No feature or module has a live supervisor: an entry scoped to one wakes no one.', ''];
  lines.push('An entry scoped to one of these wakes its supervisor; one scoped to anything else wakes no one.', '');
  for (const f of owners.features) lines.push(`- feature ${f.number}${f.title === null ? '' : `: ${f.title}`}`);
  for (const m of owners.modules) lines.push(`- module \`${m}\``);
  return [...lines, ''];
}

export function renderSignalsMessage(view: SignalsView): string {
  const lines = [
    `You were woken because ${view.why}.`,
    '',
    `It is ${view.now.toISOString()}.`,
    '',
    `## The signals you keep (${view.signals.length}; ${staleCount(view.signals, view.now)} stale)`,
    '',
  ];
  if (view.signals.length === 0) lines.push('- None yet. Fetch every signal your skill names.');
  const freshSuffix = view.all === true ? '' : ', leave it out';
  for (const s of view.signals)
    lines.push(...signalBlock(s, view.now, freshSuffix, entryLines(s, view.now, view.all === true)), '');
  const scripted = view.keptByScripts ?? [];
  if (scripted.length > 0) {
    const them = scripted.length === 1 ? 'it' : 'them';
    lines.push(
      `## Kept by a script, not by you`,
      '',
      `A project script keeps ${scripted.map((n) => `\`${n}\``).join(', ')} on the pulse. Leave ${them} out of your answer, even where your skill names ${them}: what you give for ${them} is dropped.`,
      '',
    );
  }
  lines.push(
    ...ownerLines(view.owners),
    view.all === true
      ? 'The operator asked for every signal now: refresh every signal your skill names, the fresh ones too. A signal you cannot reach keeps the summary above.'
      : 'Refresh the stale signals, and any your skill names that are not listed. A signal you leave out keeps the summary above.',
    '',
    ENTRIES,
    '',
    'Answer with the JSON object your instructions describe.',
  );
  return lines.join('\n');
}
