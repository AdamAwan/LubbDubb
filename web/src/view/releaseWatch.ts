import type { AppState, GoalWatchView } from '../types.js';
import { goalObligations } from './goalPage.js';
import { watchFold } from './goalStages.js';
import { plural } from './plural.js';

// → docs/spec/needs-you.md#the-lighthouse

/** What a goal's open watch windows say together. */
export interface ReleaseWatch {
  /** One line per open window: where, until when, and what it has read so far. */
  said: string[];
  regressed: boolean;
}

const until = (iso: string): string =>
  new Date(iso).toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

function windowSaid(window: GoalWatchView): string {
  const read = watchFold(window);
  const wrong = window.checks.filter((c) => c.reading?.verdict === 'regressed').map((c) => c.title);
  const reading =
    read === 'regressed'
      ? `regressed: ${wrong.join(', ')}`
      : read === 'clean'
        ? 'clean so far'
        : 'not every check has a reading yet';
  const checks = plural(window.checks.length, 'check');
  return `Watching the release on ${window.environment} until ${until(window.settlesAt)}, ${checks} — ${reading}`;
}

/** Each goal with a watch window open now, by ref. A window counts as the Watch stage counts it: watched, with checks. */
export function releaseWatches(
  state: Pick<AppState, 'goalWatchWindows'> & { config: Pick<AppState['config'], 'environments'> },
): ReadonlyMap<string, ReleaseWatch> {
  const watched = goalObligations(state.config.environments).watch;
  const out = new Map<string, ReleaseWatch>();
  for (const window of state.goalWatchWindows ?? []) {
    if (window.settledAt !== null || window.checks.length === 0 || !watched.includes(window.environment)) continue;
    const before = out.get(window.goalRef);
    out.set(window.goalRef, {
      said: [...(before?.said ?? []), windowSaid(window)],
      regressed: before?.regressed === true || watchFold(window) === 'regressed',
    });
  }
  return out;
}
