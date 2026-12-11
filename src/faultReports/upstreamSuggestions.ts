import type { Config } from '../config/config.js';
import { isHarnessArea, parseFleetSubject } from '../insights/fleetLook.js';
import { readFleetCounts } from '../insights/readInsights.js';
import type { Store } from '../store/store.js';
import type { ProjectSkills } from '../skills/projectSkills.js';
import { FLEET_GOAL } from '../supervisor/fleet.js';
import type { UpstreamIssues } from '../tickets/upstream.js';
import type { UpstreamSuggestion } from '../wire.js';
import type { FaultReporter } from './sources.js';
import { composeSuggestion } from './suggestion.js';

// → docs/spec/25-insights.md#raising-it-on-lubbdubb

const WEEK_MS = 7 * 24 * 3_600_000;

interface Deps {
  store: Store;
  config: Config;
  reporter: FaultReporter | null;
  skills: ProjectSkills;
  now: number;
}

/** Words of this install beyond its config: its tracker's titles and labels, its modules and its skills. */
function installTerms(store: Store, skills: ProjectSkills): string[] {
  const issues = store.world.getWorldBaseline()?.issues ?? [];
  return [
    ...issues.flatMap((i) => [i.title, ...i.labels]),
    ...store.modules.list().map((m) => m.name),
    ...skills.list(),
  ];
}

/** The fleet's latest harness suggestion on a subject, composed as it may leave the machine; or why it cannot be. */
export async function readUpstreamSuggestion(
  deps: Deps,
  subject: string,
): Promise<{ ok: true; suggestion: UpstreamSuggestion } | { ok: false; status: 404 | 409; error: string }> {
  const parsed = parseFleetSubject(subject);
  if (parsed?.target !== 'harness' || !isHarnessArea(parsed.area))
    return { ok: false, status: 404, error: 'that is not a suggestion about LubbDubb' };
  if (deps.reporter === null)
    return {
      ok: false,
      status: 409,
      error: 'LubbDubb is not running from a git checkout, so it cannot check the text against its own source',
    };
  const filing = deps.store.findings
    .filingsSince(new Date(deps.now - WEEK_MS).toISOString())
    .filter((f) => f.filer === FLEET_GOAL && f.subject === subject)
    .at(-1);
  if (filing === undefined) return { ok: false, status: 404, error: 'no such suggestion this week' };
  const comment = filing.actions.map((a) => /^comment:(\d+)$/.exec(a)?.[1]).find((n) => n !== undefined);
  const ctx = await deps.reporter.suggestionContext(installTerms(deps.store, deps.skills));
  return {
    ok: true,
    suggestion: composeSuggestion(
      {
        subject,
        area: parsed.area,
        why: filing.why,
        counts: readFleetCounts(deps.store, deps.config, deps.now),
        issue: comment === undefined ? null : Number(comment),
      },
      ctx,
    ),
  };
}

/** Files the composed suggestion on LubbDubb's tracker, as a new issue or a comment on the one it names. */
export async function sendUpstreamSuggestion(
  upstream: Pick<UpstreamIssues, 'create' | 'comment'>,
  suggestion: UpstreamSuggestion,
): Promise<string> {
  if (suggestion.issue !== null) return (await upstream.comment(suggestion.issue, suggestion.body)).url;
  return (await upstream.create({ title: suggestion.title, body: suggestion.body, labels: [] })).url;
}
