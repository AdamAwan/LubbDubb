import { watchSources } from '../environments/watchSource.js';
import type { EnvironmentConfig } from '../environments/policy.js';
import type { ReadRun, SourceScript, StandingRead } from '../types.js';
import { conditionText, readLabel } from './condition.js';

// → docs/spec/26-source-reads.md#in-the-wake-message

export interface ReadsWakeInput {
  scripts: readonly SourceScript[];
  environments: readonly EnvironmentConfig[];
  /** Whether this supervisor may run a read now, with read_try. */
  readsNow: boolean;
  /** Its own active standing reads, each with its last reading. */
  standing: readonly { read: StandingRead; last: ReadRun | null }[];
}

function standingLine({ read, last }: { read: StandingRead; last: ReadRun | null }): string {
  const until = read.untilAt === null ? '' : `, until ${read.untilAt}`;
  const reading = last === null ? 'no reading yet' : `last ${last.status} at ${last.startedAt}: ${last.summary}`;
  const whence =
    read.proofItem !== null
      ? ` (proof item ${read.proofItem}, each reading is evidence)`
      : read.handedFrom !== null
        ? ` (handed up from #${String(read.handedFrom)})`
        : '';
  return `- #${String(read.id)} ${readLabel(read.spec)}${whence}${read.prompt === null ? '' : ` asking "${read.prompt}"`}, every ${String(read.everyMinutes)} min${until}, ${conditionText(read.condition)}, deliver ${read.deliver} — ${reading}`;
}

function scriptLine(s: SourceScript): string {
  const args = s.args.length === 0 ? '' : ` (${s.args.map((a) => `${a.name}: ${a.type}`).join(', ')})`;
  const marks = [s.kind, s.origin, ...(s.personal ? ['personal'] : [])].join(', ');
  return `- ${s.name}${args} — ${s.description} [${marks}]`;
}

/** What it may read without a model turn per reading: the library and each environment's sources. Appended to the wake message, never a placeholder. */
export function readsWakeLines(input: ReadsWakeInput): string[] {
  const sources = input.environments.flatMap((e) =>
    watchSources(e.watch)
      .filter((s) => s.runBy === 'harness')
      .map((s) => `- \`${s.name}\` on ${e.name} (${s.language})`),
  );
  if (input.scripts.length === 0 && sources.length === 0 && !input.readsNow && input.standing.length === 0) return [];
  return [
    '',
    '## Reading sources through the harness',
    '',
    input.readsNow
      ? 'read_try runs a script, a query or a discussion read now and returns its reading; script_write adds a script; ' +
        'question_ask asks a fixed question of what a read found, answered later by a question_answered event. ' +
        'Every run is recorded.'
      : 'Your reads run through the harness; every run is recorded.',
    'A query carries {since} and a presence query beside it; a reading that saw nothing is unknown, never all well.',
    '',
    '### Your standing reads',
    '',
    'read_register sets one up, run by the harness with no model turn; read_change and read_stop change or end it.' +
      (input.readsNow
        ? ''
        : ' A watch item of an accepted proof plan whose how names a check script is read by the harness, each ' +
          'reading recorded as evidence; once your verdict is signed off, read_hand_up hands a read to your feature.'),
    '',
    ...(input.standing.length > 0 ? input.standing.map(standingLine) : ['- None.']),
    '',
    '### Scripts',
    '',
    ...(input.scripts.length > 0 ? input.scripts.map(scriptLine) : ['- None yet.']),
    '',
    '### Sources a query may read',
    '',
    ...(sources.length > 0 ? sources : ['- None declared.']),
  ];
}
