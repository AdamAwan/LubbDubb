import type { JSX } from 'react';
import { api } from '../api.js';
import { usePolled } from '../hooks.js';
import type { StandupsPage } from '../types.js';
import { AsyncButton } from './AsyncButton.js';
import { Card, CardHead } from './kit.js';
import { renderMarkdown } from './markdown.js';
import { copyText, relTime } from './util.js';

// → docs/spec/standup.md#in-the-cockpit

const REFRESH_MS = 30_000;

/** Today's standup: the newest update, to copy as it is, and a way to ask for one. */
export function StandupView({ now }: { now: number }): JSX.Element {
  const { reading, failed, reload } = usePolled(api.getStandups, REFRESH_MS);
  const latest = reading?.standups[0] ?? null;
  const newest = reading?.standups.find((s) => s.status === 'ok' && s.text !== null) ?? null;
  const writing = latest?.status === 'running';
  return (
    <Card>
      <CardHead
        title="Today’s standup"
        note={
          newest === null
            ? undefined
            : `Written ${relTime(newest.startedAt, now)} · covers since ${relTime(newest.since, now)}`
        }
      >
        {reading?.available === true && (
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
        {newest !== null && (
          <AsyncButton usage="standup.copy" size="small" tone="primary" onClick={() => copyText(newest.text ?? '')}>
            Copy to share
          </AsyncButton>
        )}
      </CardHead>
      <div className="su">
        {reading === null ? (
          <p className="su-note">{failed ? 'The standup updates could not be read.' : 'Reading standup updates…'}</p>
        ) : (
          <StandupBody reading={reading} text={newest?.text ?? null} />
        )}
      </div>
    </Card>
  );
}

function StandupBody({ reading, text }: { reading: StandupsPage; text: string | null }): JSX.Element {
  const latest = reading.standups[0] ?? null;
  return (
    <>
      <p className="su-note">
        A daily update from the supervisors and the orchestrator, styled by the project’s standup skill. Copy it and
        share it as it is.
      </p>
      {latest !== null && latest.status !== 'ok' && latest.status !== 'running' && (
        <p className="su-note">The last update was not written: {latest.why ?? 'no reason was given'}.</p>
      )}
      {text === null ? (
        <p className="su-note">
          {reading.available
            ? 'No update has been written yet. One is written each day at the configured time.'
            : 'No standup turn can be launched here.'}
        </p>
      ) : (
        renderMarkdown(text)
      )}
    </>
  );
}
