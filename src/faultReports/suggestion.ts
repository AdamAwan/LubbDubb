import { HARNESS_AREAS, levelLines, type FleetCounts, type HarnessArea } from '../insights/fleetLook.js';
import { upstreamIssueLink, upstreamIssueUrl } from '../tickets/upstream.js';
import type { UpstreamSuggestion } from '../wire.js';
import { findLeak } from './compose.js';
import { numbersIn, scrubText } from './scrub.js';

// → docs/spec/25-insights.md#raising-it-on-lubbdubb

export interface SuggestionInput {
  subject: string;
  area: HarnessArea;
  why: string;
  counts: FleetCounts;
  /** The open LubbDubb issue the suggestion adds to, where it names one. */
  issue: number | null;
}

export interface SuggestionContext {
  /** Words a reason may keep: LubbDubb's source and its own docs. */
  vocabulary: ReadonlySet<string>;
  /** Words of this install that are not LubbDubb's source: one in the text withholds the reason, or the whole. */
  leaks: readonly string[];
  build: string;
}

/**
 * A harness suggestion as it may leave the machine: fixed words, LubbDubb's numbers, and the supervisor's reason
 * cut to LubbDubb's own words and the numbers already in its counts. A reason that still names something of the install is left out; text that does
 * even without it is withheld whole.
 */
export function composeSuggestion(input: SuggestionInput, ctx: SuggestionContext): UpstreamSuggestion {
  const head = { subject: input.subject, issue: input.issue };
  const reason = scrubText(input.why, ctx.vocabulary, numbersIn(levelLines(input.counts).join('\n')));
  const first = compose(input, ctx, reason);
  if (findLeak(`${first.title}\n${first.body}`, ctx.leaks) === null)
    return { ...head, ...first, url: urlOf(input, first), reasonLeftOut: false, withheld: null };
  const bare = compose(input, ctx, null);
  if (findLeak(`${bare.title}\n${bare.body}`, ctx.leaks) === null)
    return { ...head, ...bare, url: urlOf(input, bare), reasonLeftOut: true, withheld: null };
  return {
    ...head,
    title: '',
    body: '',
    url: null,
    reasonLeftOut: true,
    withheld: 'something specific to this install survived scrubbing, so nothing was composed',
  };
}

function urlOf(input: SuggestionInput, text: { title: string; body: string }): string {
  return input.issue === null ? upstreamIssueUrl(text.title, text.body) : upstreamIssueLink(input.issue);
}

function compose(
  input: SuggestionInput,
  ctx: SuggestionContext,
  reason: string | null,
): { title: string; body: string } {
  const area = HARNESS_AREAS[input.area];
  const lines = [
    input.issue === null
      ? '_Suggested by a LubbDubb fleet supervisor’s daily look._'
      : '_Another install’s fleet supervisor points at this issue from its daily look._',
    '_The numbers are LubbDubb’s own counts. Every word of the reason was checked against LubbDubb’s source and ' +
      'docs; anything else was removed before it left the machine._',
    '',
    `- **Area:** ${area.label} (\`${area.spec}\`)`,
    `- **Build:** \`${ctx.build}\``,
    '',
    '### Supervisor wakes, the last seven days',
    '',
    ...(input.counts.levels.length === 0 ? ['- None.'] : levelLines(input.counts)),
    '',
    '### The supervisor’s reason',
    '',
    reason === null || reason === '' ? '(Left out: it named something of the install that suggested it.)' : reason,
  ];
  if (reason?.includes('‹')) lines.push('', 'Words in ‹…› were withheld by the reporter.');
  return { title: `Fleet look: ${area.label}`, body: lines.join('\n') };
}
