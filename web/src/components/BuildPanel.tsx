import type { JSX } from 'react';
import type { BuildReading, UpgradeAction } from '../types.js';
import { AsyncButton } from './AsyncButton.js';
import { relTime } from './util.js';
import { Card, CardHead } from './kit.js';
import { upgradeHeadline } from '../view/updateAsks.js';

// → docs/spec/cockpit.md

export function BuildPanel({
  build,
  project,
  now,
  onUpgrade,
  onCheck,
  onPull,
}: {
  build: BuildReading;
  project: string;
  now: number;
  onUpgrade: (action: UpgradeAction, opts?: { interrupt?: boolean }) => Promise<unknown> | unknown;
  onCheck: () => Promise<unknown> | unknown;
  onPull: () => Promise<unknown> | unknown;
}) {
  const { standing } = build;
  return (
    <>
      <Card>
        <CardHead
          title={upgradeHeadline(build)}
          note={
            <>
              {standing.head ? (
                <>
                  running <code>{standing.head.slice(0, 7)}</code>
                  {standing.branch ? ` on ${standing.branch}` : ' (detached)'} ·{' '}
                </>
              ) : null}
              checked {relTime(standing.checkedAt, now)}
            </>
          }
        >
          <AsyncButton ghost size="small" usage="upgrade.refresh" onClick={() => onCheck()}>
            Check now
          </AsyncButton>
        </CardHead>

        {/* The reason, whenever there is one. It covers both "nothing to take" and
          every refusal, so an operator never reads a screen with no controls and no
          account of why. */}
        {build.blocked && <p className="pn-note">{build.blocked}</p>}

        <Commits commits={standing.commits} behind={standing.behind} />

        {build.upgradable && <Controls build={build} onUpgrade={onUpgrade} />}
      </Card>

      <Project build={build} name={project} now={now} onPull={onPull} />
    </>
  );
}

function Commits({
  commits,
  behind,
}: {
  commits: BuildReading['standing']['commits'];
  behind: number;
}): JSX.Element | null {
  if (commits.length === 0) return null;
  return (
    <ol className="pn-list build-commits">
      {commits.map((c) => (
        <li key={c.sha} className="pn-row">
          <code>{c.sha}</code>
          <span>{c.subject}</span>
        </li>
      ))}
      {/* The list is capped, and a cap that does not say so reads as the whole
          history — which would make a long-neglected deployment look current. */}
      {behind > commits.length && <li className="pn-row">…and {behind - commits.length} more</li>}
    </ol>
  );
}

function Project({
  build,
  name,
  now,
  onPull,
}: {
  build: BuildReading;
  name: string;
  now: number;
  onPull: () => Promise<unknown> | unknown;
}): JSX.Element {
  const standing = build.project;
  const canPull = !build.projectAutoPull && build.projectPull.can;
  return (
    <Card>
      <CardHead
        title={name}
        note={
          <>
            {projectLine(standing, name)}
            {standing !== null && ` · checked ${relTime(standing.checkedAt, now)}`}
          </>
        }
      >
        {canPull && (
          <AsyncButton
            tone={build.upgradable ? undefined : 'primary'}
            size="small"
            usage="project.accept"
            onClick={() => onPull()}
          >
            Pull
          </AsyncButton>
        )}
      </CardHead>

      {/* Why there is no Pull, whenever there is something to take and it cannot be
          taken. The server's own sentence, quoted: it words all four refusals — a
          dirty tree, the wrong branch, a clone with commits of its own, a checkout
          it could not read — and a second wording here would be a fifth to keep in
          step. */}
      {!canPull && standing !== null && standing.behind > 0 && build.projectPull.blocked !== null && (
        <p className="pn-note">{build.projectPull.blocked}</p>
      )}

      {standing !== null && <Commits commits={standing.commits} behind={standing.behind} />}
    </Card>
  );
}

function projectLine(standing: BuildReading['project'], name: string): string {
  if (standing === null) return `${name} is not being watched — no reading of the project checkout is configured.`;
  if (standing.unavailable !== null) return standing.unavailable;
  const on = standing.branch === null ? '' : ` on ${standing.branch}`;
  const status = standing.dirty
    ? 'uncommitted changes to tracked files, which hold the upgrade beside this'
    : 'the checkout is clean';
  const waiting =
    standing.behind === 0
      ? 'up to date with its remote'
      : `${standing.behind} commit${standing.behind === 1 ? '' : 's'} waiting`;
  return `${name}${on} — ${waiting}, ${status}`;
}

function Controls({
  build,
  onUpgrade,
}: {
  build: BuildReading;
  onUpgrade: (action: UpgradeAction, opts?: { interrupt?: boolean }) => Promise<unknown> | unknown;
}) {
  const { intent, live, supervised } = build;

  if (!supervised)
    return (
      <>
        <p className="pn-note">
          This server was started without a supervisor, so it cannot restart itself. Stop it and run these, or start it
          with <code>npm run serve</code> next time to upgrade from here.
        </p>
        <pre className="pn-pre">git pull &amp;&amp; npm ci</pre>
      </>
    );

  if (intent.state === 'applying') return null;

  if (intent.state === 'draining' || intent.state === 'ready')
    return (
      <div className="pn-foot">
        {intent.state === 'ready' ? (
          <AsyncButton tone="primary" usage={{ counted: 'upgrade.accept' }} onClick={() => onUpgrade('apply')}>
            Upgrade now
          </AsyncButton>
        ) : (
          <AsyncButton usage={{ counted: 'upgrade.accept' }} onClick={() => onUpgrade('apply', { interrupt: true })}>
            Don&apos;t wait — interrupt {live} and upgrade
          </AsyncButton>
        )}
        <AsyncButton ghost usage="upgrade.reject" onClick={() => onUpgrade('cancel')}>
          Cancel
        </AsyncButton>
        <p>
          {intent.state === 'ready'
            ? 'Dispatch is paused. The server exits, the supervisor pulls and reinstalls, and it comes back.'
            : 'Dispatch is paused; running agents are being left to finish. Interrupting them instead is safe — they ' +
              'are resumed automatically on the way back up.'}
        </p>
      </div>
    );

  return (
    <div className="pn-foot">
      <AsyncButton tone="primary" usage={{ counted: 'upgrade.accept' }} onClick={() => onUpgrade('drain')}>
        {live > 0 ? `Drain and upgrade (${live} running)` : 'Upgrade'}
      </AsyncButton>
      {live > 0 && (
        <AsyncButton usage={{ counted: 'upgrade.accept' }} onClick={() => onUpgrade('apply', { interrupt: true })}>
          Upgrade now
        </AsyncButton>
      )}
      <p>
        {live > 0
          ? 'Draining pauses dispatch and waits for the fleet to finish; nothing is interrupted. Upgrading now stops ' +
            'the running agents and restores them on the way back up.'
          : 'Nothing is running, so this pauses dispatch, exits, takes the update and comes back.'}
      </p>
    </div>
  );
}
