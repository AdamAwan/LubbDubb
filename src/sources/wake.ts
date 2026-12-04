import { watchSources } from '../environments/watchSource.js';
import type { EnvironmentConfig } from '../environments/policy.js';
import type { SourceScript } from '../types.js';

// → docs/spec/26-source-reads.md#in-the-wake-message

export interface ReadsWakeInput {
  scripts: readonly SourceScript[];
  environments: readonly EnvironmentConfig[];
  /** Whether this supervisor may run a read now, with read_try. */
  readsNow: boolean;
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
  if (input.scripts.length === 0 && sources.length === 0 && !input.readsNow) return [];
  return [
    '',
    '## Reading sources through the harness',
    '',
    input.readsNow
      ? 'read_try runs a script or a query now and returns its reading; script_write adds a script. Every run is recorded.'
      : 'Your reads run through the harness; every run is recorded.',
    'A query carries {since} and a presence query beside it; a reading that saw nothing is unknown, never all well.',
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
