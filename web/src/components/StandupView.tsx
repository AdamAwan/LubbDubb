import type { JSX } from 'react';
import { api } from '../api.js';
import { usePolled } from '../hooks.js';
import type { StandupsPage } from '../types.js';
import { AsyncButton } from './AsyncButton.js';
import { renderMarkdown } from './markdown.js';
import { copyText, relTime } from './util.js';

// → docs/spec/17-standup.md#in-the-cockpit

const REFRESH_MS = 30_000;
const EARLIER = 4;

type Standup = StandupsPage['standups'][number];

function Update({ standup, now, newest }: { standup: Standup; now: number; newest: boolean }): JSX.Element {
  const text = standup.text ?? '';
  return (
    <article className={newest ? 'su-update su-newest' : 'su-update'}>
      <header className="su-head">
        <span className="sf-faint">
          Written {relTime(standup.startedAt, now)} · covers since {relTime(standup.since, now)}
        </span>
        <AsyncButton
          usage="standup.copy"
          size="small"
          tone={newest ? 'primary' : 'secondary'}
          onClick={() => copyText(text)}
        >
          Copy to share
        </AsyncButton>
      </header>
      <div className="su-body">{renderMarkdown(text)}</div>
    </article>
  );
}

/** The daily updates, newest first; `count` is how many are drawn. */
export function StandupView({ now, count = EARLIER + 1 }: { now: number; count?: number }): JSX.Element {
  const { reading, failed, reload } = usePolled(api.getStandups, REFRESH_MS);
  if (failed && reading === null) return <p className="empty">The standup updates could not be read.</p>;
  if (reading === null) return <p className="empty">Reading standup updates…</p>;
  const latest = reading.standups[0] ?? null;
  const written = reading.standups.filter((s) => s.status === 'ok' && s.text !== null);
  const writing = latest?.status === 'running';
  return (
    <div className="su">
      <div className="bp-strip">
        <span>
          A daily update from the supervisors and the orchestrator, styled by the project’s standup skill. Copy it and
          share it as it is.
        </span>
        {reading.available && (
          <AsyncButton
            usage="standup.create"
            size="small"
            tone="secondary"
            disabled={writing}
            onClick={() => api.writeStandup().then(reload)}
          >
            {writing ? 'Writing…' : 'Write one now'}
          </AsyncButton>
        )}
      </div>
      {latest !== null && latest.status !== 'ok' && latest.status !== 'running' && (
        <p className="empty">The last update was not written: {latest.why ?? 'no reason was given'}.</p>
      )}
      {written.length === 0 ? (
        <p className="empty">
          {reading.available
            ? 'No update has been written yet. One is written each day at the configured time.'
            : 'No standup turn can be launched here.'}
        </p>
      ) : (
        written.slice(0, count).map((s, i) => <Update key={s.id} standup={s} now={now} newest={i === 0} />)
      )}
    </div>
  );
}
