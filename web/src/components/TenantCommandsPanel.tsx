import { useEffect, useState, type JSX } from 'react';
import type { TenantCommandOutput, TenantCommandView, TenantPreparation } from '../types.js';
import { TranscriptPane } from './TranscriptPane.js';
import { elapsed, relTime } from './util.js';
import { Collapsible } from './collapsible.js';
import { Card, CardHead } from './kit.js';
import { Tag, type TagTone } from './tag.js';
import { useNow } from '../hooks.js';

// → docs/spec/remote-validation.md#what-the-gate-shows-while-it-runs

const POLL_MS = 2000;
const QUIET_MS = 5 * 60 * 1000;

export const CALL_LABEL = { ensure: 'Provisioning', reseed: 'Reseeding' } as const;

export function TenantCommandsPanel({
  commands,
  fetchOutput,
}: {
  commands: TenantCommandView[];
  fetchOutput: (environment: string) => Promise<TenantCommandOutput>;
}): JSX.Element {
  if (commands.length === 0) return <p className="cn-empty">No environment declares a tenant command.</p>;
  return (
    <>
      {commands.map((view) => (
        <TenantCommands key={view.environment} view={view} fetchOutput={fetchOutput} />
      ))}
      <p className="cfg-lead">
        A command is started from a goal’s validation sheet. It keeps running if this page is closed or the harness
        restarts.
      </p>
    </>
  );
}

function TenantCommands({
  view,
  fetchOutput,
}: {
  view: TenantCommandView;
  fetchOutput: (environment: string) => Promise<TenantCommandOutput>;
}): JSX.Element {
  const now = useNow(1000);
  const prep = view.preparation;
  const running = prep !== null && prep.finishedAt === null;
  const [output, setOutput] = useState<TenantCommandOutput>({ lines: [], lastOutputAt: null });
  const [open, setOpen] = useState<boolean | null>(null);

  const tick = running ? Math.floor(now / POLL_MS) : 0;
  useEffect(() => {
    let live = true;
    void fetchOutput(view.environment).then((next) => {
      if (live) setOutput(next);
    });
    return () => {
      live = false;
    };
  }, [fetchOutput, view.environment, prep?.launchedAt, prep?.finishedAt, tick]);

  const quietFor = running && output.lastOutputAt !== null ? now - new Date(output.lastOutputAt).getTime() : Number.NaN;
  const quiet = quietFor >= QUIET_MS;

  return (
    <Card>
      <CardHead
        title={view.environment}
        note={prep === null ? 'never run from here' : <Tag tone={tone(prep)}>{status(prep, now)}</Tag>}
      />
      <Declared view={view} />
      {quiet && (
        <p className="pn-note pn-warn">
          Nothing printed for {elapsed(output.lastOutputAt ?? '', null, now)} — it may be waiting on something.
        </p>
      )}
      {prep?.detail != null && <p className="pn-note">{prep.detail}</p>}
      {prep?.launchedAt != null && (
        <OutputFold
          environment={view.environment}
          launchedAt={prep.launchedAt}
          lines={output.lines}
          open={open ?? running}
          onToggle={setOpen}
        />
      )}
    </Card>
  );
}

function Declared({ view }: { view: TenantCommandView }): JSX.Element {
  return (
    <>
      {view.ensureTenant !== null && (
        <p className="pn-note">
          ensureTenant <code>{view.ensureTenant}</code>
        </p>
      )}
      {view.reseed !== null && (
        <p className="pn-note">
          reseed <code>{view.reseed}</code>
        </p>
      )}
    </>
  );
}

function OutputFold({
  environment,
  launchedAt,
  lines,
  open,
  onToggle,
}: {
  environment: string;
  launchedAt: string;
  lines: string[];
  open: boolean;
  onToggle: (open: boolean) => void;
}): JSX.Element {
  return (
    <Collapsible
      subject="environment"
      className="tenant-out"
      open={open}
      onToggle={onToggle}
      title="Output"
      aside={lines.length > 0 ? <code className="tenant-last">{lines[lines.length - 1]}</code> : undefined}
    >
      {lines.length > 0 ? (
        <TranscriptPane
          text={lines.join('\n')}
          streamId={`${environment} ${launchedAt}`}
          label={`Tenant command output on ${environment}`}
          className="compact"
          usage="environment.expand"
        />
      ) : (
        <p>Nothing printed yet.</p>
      )}
    </Collapsible>
  );
}

function status(prep: TenantPreparation, now: number): string {
  const what = prep.call === null ? 'Preparing' : CALL_LABEL[prep.call];
  if (prep.finishedAt === null) return `${what} · ${elapsed(prep.startedAt, null, now)}`;
  const how = prep.ok === true ? 'finished' : prep.ok === false ? 'failed' : 'ended, outcome unknown';
  return `Last run ${how} ${relTime(prep.finishedAt, now)}`;
}

function tone(prep: TenantPreparation): TagTone | undefined {
  if (prep.finishedAt === null) return 'amber';
  if (prep.ok === true) return 'green';
  return prep.ok === false ? 'red' : undefined;
}
