import type { AppState, GoalWatchView } from '../types.js';
import { goalObligations } from './goalPage.js';
import { watchFold } from './goalStages.js';
import { plural } from './plural.js';

// → docs/spec/needs-you.md#the-lighthouse

/** What a goal's open watch windows say together. */
export interface ReleaseWatch {
  /** One line per open window: where, until when, and what it has read so far. */
  said: string[];
  /** The same in a few words, for the goal's row: how it is going and how long is left. */
  short: string;
  /** The worst of its windows, folded as the Watch stage folds one. */
  reading: ReturnType<typeof watchFold>;
  /** The share of its checks whose latest reading is clean, 0 to 1. */
  clean: number;
  /** The share of its time that has passed, 0 to 1, by the window that ends last. */
  passed: number;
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

function timeLeft(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes <= 0) return 'due to end';
  return minutes < 60 ? `${String(minutes)}m left` : `${String(Math.round(minutes / 60))}h left`;
}

const READING_ORDER = ['regressed', 'not read', 'clean'] as const;

function watchOf(windows: readonly GoalWatchView[], now: number): ReleaseWatch {
  const folds = windows.map(watchFold);
  const reading = READING_ORDER.find((r) => folds.includes(r)) ?? 'not read';
  const checks = windows.flatMap((w) => w.checks);
  const clean = checks.filter((c) => c.reading?.verdict === 'clean').length;
  const last = windows.reduce((a, b) => (Date.parse(b.settlesAt) > Date.parse(a.settlesAt) ? b : a));
  const [from, to] = [Date.parse(last.openedAt), Date.parse(last.settlesAt)];
  const going =
    reading === 'regressed'
      ? 'release regressed'
      : reading === 'clean'
        ? 'release clean so far'
        : clean === 0
          ? 'release not read yet'
          : `release: ${String(clean)} of ${plural(checks.length, 'check')} clean`;
  return {
    said: windows.map(windowSaid),
    short: `${going} · ${timeLeft(to - now)}`,
    reading,
    clean: clean / checks.length,
    passed: to > from ? Math.min(1, Math.max(0, (now - from) / (to - from))) : 1,
  };
}

/** Each goal with a watch window open now, by ref. A window counts as the Watch stage counts it: watched, with checks. */
export function releaseWatches(
  state: Pick<AppState, 'goalWatchWindows'> & { config: Pick<AppState['config'], 'environments'> },
  now: number,
): ReadonlyMap<string, ReleaseWatch> {
  const watched = goalObligations(state.config.environments).watch;
  const open = new Map<string, GoalWatchView[]>();
  for (const window of state.goalWatchWindows ?? []) {
    if (window.settledAt !== null || window.checks.length === 0 || !watched.includes(window.environment)) continue;
    open.set(window.goalRef, [...(open.get(window.goalRef) ?? []), window]);
  }
  return new Map([...open].map(([ref, windows]) => [ref, watchOf(windows, now)]));
}
