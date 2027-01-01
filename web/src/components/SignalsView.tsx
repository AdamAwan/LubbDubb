import { useState, type JSX } from 'react';
import { api } from '../api.js';
import { usePolled } from '../hooks.js';
import type { SignalsPage } from '../types.js';
import { AsyncButton } from './AsyncButton.js';
import { Card, CardHead } from './kit.js';
import { Ref } from './refs.js';
import { Tag } from './tag.js';
import { fmtUsd, relAge, relTime, timeLeft } from './util.js';

// → docs/spec/signals.md#in-the-cockpit

const REFRESH_MS = 30_000;

type Refresh = SignalsPage['refreshes'][number];
type Entry = SignalsPage['signals'][number]['entries'][number];

function Scope({ entry }: { entry: Entry }): JSX.Element {
  if (entry.feature !== null)
    return (
      <>
        Feature <Ref to={`issue:${entry.feature}`} />
      </>
    );
  if (entry.module !== null)
    return (
      <>
        Module <code>{entry.module}</code>
      </>
    );
  return <>Everyone</>;
}

function Entries({ entries }: { entries: readonly Entry[] }): JSX.Element | null {
  if (entries.length === 0) return null;
  return (
    <ul className="sg-entries">
      {entries.map((e) => (
        <li key={e.feature !== null ? `f${e.feature}` : e.module !== null ? `m${e.module}` : 'everyone'}>
          <span className="sg-scope">
            <Scope entry={e} />
          </span>
          <span>{e.summary}</span>
        </li>
      ))}
    </ul>
  );
}

function LastRefresh({ refresh, now }: { refresh: Refresh; now: number }): JSX.Element {
  const cost = refresh.costUsd === null ? '' : ` · ${fmtUsd(refresh.costUsd)}`;
  if (refresh.status === 'running')
    return <p className="sg-last">Refreshing since {relTime(refresh.startedAt, now)}…</p>;
  if (refresh.status === 'ok')
    return (
      <p className="sg-last">
        Last refreshed {relTime(refresh.startedAt, now)}
        {cost}: {refresh.summary ?? 'no summary was given'}
      </p>
    );
  return (
    <p className="ib-problem sg-last">
      The last refresh, {relTime(refresh.startedAt, now)},{' '}
      {refresh.status === 'limited'
        ? 'hit a usage limit'
        : refresh.status === 'unauthenticated'
          ? 'was refused at sign-in'
          : 'failed'}
      {cost}: {refresh.summary ?? 'no reason was given'}. The summaries below stand.
    </p>
  );
}

export function SignalsView({ now }: { now: number }): JSX.Element {
  const { reading, failed, reload } = usePolled(api.getSignals, REFRESH_MS);
  const [refused, setRefused] = useState<string | null>(null);
  if (failed && reading === null) return <p className="empty">The project signals could not be read.</p>;
  if (reading === null) return <p className="empty">Reading the project signals…</p>;
  const latest = reading.refreshes[0] ?? null;
  const refreshing = latest?.status === 'running';
  return (
    <>
      <p className="src-lede">
        Summaries of the project’s slow-moving signals, named by its signals skill. The ranking and standup turns read
        these headlines instead of fetching them; an entry that changes wakes the feature or module supervisor it names.
        A stale one is refreshed when one of them needs it soon.
      </p>
      {refused !== null && <p className="ib-problem">{refused}</p>}
      <Card className="src-list">
        <CardHead title="Project signals" count={reading.signals.length}>
          {reading.available && (
            <AsyncButton
              usage="project-signals.refresh"
              size="small"
              tone="secondary"
              disabled={refreshing}
              onRefused={setRefused}
              onClick={() => {
                setRefused(null);
                return api.refreshSignals().then(reload);
              }}
            >
              {refreshing ? 'Refreshing…' : 'Refresh now'}
            </AsyncButton>
          )}
        </CardHead>
        {latest !== null && <LastRefresh refresh={latest} now={now} />}
        {reading.signals.length === 0 ? (
          <p className="empty">
            {reading.available
              ? 'No signal is stored yet. One is fetched once a ranking or standup turn needs it.'
              : 'No signals turn can be launched here.'}
          </p>
        ) : (
          reading.signals.map((s) => (
            <article key={s.name} className="src-row">
              <header className="src-row-head">
                <code>{s.name}</code>
                <span className="src-facts">
                  {s.script !== null && (
                    <>
                      Kept by the <code>{s.script}</code> script ·{' '}
                    </>
                  )}
                  Fetched {relAge(s.fetchedAt, now)}
                  {!s.stale && ` · stale ${timeLeft(s.freshUntil, now)}`}
                </span>
                {s.stale && <Tag tone="amber">Stale</Tag>}
              </header>
              <p className="sg-summary">{s.summary}</p>
              <Entries entries={s.entries} />
            </article>
          ))
        )}
      </Card>
    </>
  );
}
