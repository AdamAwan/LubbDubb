import { useEffect, useState } from 'react';
import { Table, TextInput } from '@mantine/core';
import { api } from '../api.js';
import type { ConfigChange, SetupPayload, SetupResolvePayload } from '../types.js';
import { Button } from './button.js';
import { DesktopLink } from './DesktopLink.js';
import { Tag } from './tag.js';
import { Card, CardHead } from './kit.js';
import { Notice } from './notice.js';

// → docs/spec/cockpit.md

function resolveAfterPause(
  query: { email: string; repoRoot: string },
  onError: (message: string | null) => void,
  onResolved: (next: SetupResolvePayload) => void,
): () => void {
  const timer = setTimeout(() => {
    onError(null);
    void api
      .resolveSetup(query)
      .then(onResolved)
      .catch((err: Error) => onError(err.message));
  }, 400);
  return () => clearTimeout(timer);
}

export function SetupPanel({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [reading, setReading] = useState<SetupPayload | null>(null);
  const [email, setEmail] = useState('');
  const [repoRoot, setRepoRoot] = useState('');
  const [resolved, setResolved] = useState<SetupResolvePayload | null>(null);
  const [preview, setPreview] = useState<{ text: string; changes: readonly ConfigChange[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<readonly ConfigChange[] | null>(null);

  useEffect(() => {
    void api.getSetup().then((next) => {
      setReading(next);
      setEmail(next.prefill.email ?? '');
      setRepoRoot(next.prefill.repoRoot);
    });
  }, []);

  useEffect(() => {
    if (reading === null || repoRoot.trim() === '') return;
    return resolveAfterPause({ email, repoRoot }, setError, (next) => {
      setResolved(next);
      setPreview(null);
    });
  }, [email, repoRoot, reading]);

  if (reading === null) return <div className="cn-empty">Reading the configuration…</div>;

  const withConfig = async (
    step: (edits: { set: SetupResolvePayload['writes']; baseline: string }) => Promise<void>,
  ): Promise<void> => {
    if (resolved === null) return;
    setBusy(true);
    setError(null);
    try {
      const config = await api.getConfig();
      await step({ set: resolved.writes, baseline: config.revision });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const review = (): Promise<void> =>
    withConfig(async (edits) => {
      const next = await api.previewConfig(edits);
      setPreview({ text: next.text, changes: next.changes });
    });

  const write = (): Promise<void> =>
    withConfig(async (edits) => {
      const result = await api.saveConfig(edits);
      setSaved(result.changes);
    });

  if (saved !== null) return <Done changes={saved} onClose={onClose} />;

  return (
    <>
      <Card>
        <CardHead
          title="Point the fleet at a project"
          note={
            <>
              <code>{reading.configFile}</code>
              {reading.configFileExists ? ' · will be edited in place' : ' · will be created'}
            </>
          }
        />
        {reading.setupSkill !== null && <GuidedSetup skill={reading.setupSkill} />}
        <SetupFields email={email} onEmail={setEmail} repoRoot={repoRoot} onRepoRoot={setRepoRoot} />
        <SetupNote isSelf={resolved?.repoRootIsSelf === true} />
        {resolved !== null && <Derived resolved={resolved} />}
        {preview !== null && <Preview preview={preview} />}
        <SetupFoot
          previewed={preview !== null}
          busy={busy}
          canReview={resolved !== null}
          onClose={onClose}
          onReview={() => void review()}
          onWrite={() => void write()}
        />
      </Card>
      {error !== null && <Notice tone="red">{error}</Notice>}
    </>
  );
}

function GuidedSetup({ skill }: { skill: NonNullable<SetupPayload['setupSkill']> }): React.JSX.Element {
  return (
    <p className="pn-note">
      Rather be walked through it? Claude Code can find or create the repository, ask how your team works, and write
      this file and your project’s skills with you.{' '}
      <DesktopLink
        folder={skill.folder}
        prompt={skill.prompt}
        direct
        explain="to set LubbDubb up with you"
        label="Set it up with Claude Code"
        usage="config.open"
      />
    </p>
  );
}

function SetupFields(props: {
  email: string;
  onEmail: (email: string) => void;
  repoRoot: string;
  onRepoRoot: (repoRoot: string) => void;
}): React.JSX.Element {
  const { email, onEmail, repoRoot, onRepoRoot } = props;
  return (
    <div className="cn-setup-ins">
      <TextInput label="Your email" value={email} onChange={(e) => onEmail(e.target.value)} />
      <TextInput
        label="The project the fleet works on"
        styles={{ input: { fontFamily: 'var(--cn-mono)' } }}
        value={repoRoot}
        onChange={(e) => onRepoRoot(e.target.value)}
      />
    </div>
  );
}

function SetupNote({ isSelf }: { isSelf: boolean }): React.JSX.Element {
  return (
    <>
      <p className="pn-note">
        Everything below is read off the repository you name — the provider, the target, your login on it, the
        integration branch and your team’s <code>lubbdubb.project.json</code> if they committed one. Nothing is written
        until you have seen the file. Your email is not stored: it resolves to your login, and <b>that</b> is what gets
        written, as <code>userId</code>.
      </p>
      {isSelf && (
        <p className="pn-note pn-warn">
          That is LubbDubb’s <b>own</b> checkout, not a project it works on. Supported — it is how LubbDubb works on
          itself — but it is also what this box starts at on any default start, so point it elsewhere if you meant a
          different project. The harness’s own build is watched separately, from the Build reading.
        </p>
      )}
    </>
  );
}

function SetupFoot(props: {
  previewed: boolean;
  busy: boolean;
  canReview: boolean;
  onClose: () => void;
  onReview: () => void;
  onWrite: () => void;
}): React.JSX.Element {
  const { previewed, busy, canReview, onClose, onReview, onWrite } = props;
  return (
    <div className="pn-foot">
      {!previewed ? (
        <Button tone="primary" usage="config.expand" disabled={busy || !canReview} onClick={onReview}>
          {busy ? 'Preparing…' : 'Show me the file'}
        </Button>
      ) : (
        <Button tone="primary" usage="config.edit" disabled={busy} onClick={onWrite}>
          {busy ? 'Writing…' : 'Write the file'}
        </Button>
      )}
      <Button ghost usage="config.abandon" onClick={onClose}>
        Cancel
      </Button>
      <p>
        {!previewed
          ? 'Nothing is written until you have seen the file.'
          : 'Keys your team’s project file already sets are absent on purpose.'}
      </p>
    </div>
  );
}

function Derived({ resolved }: { resolved: SetupResolvePayload }): React.JSX.Element {
  return (
    <div className="pn-scroll">
      <Table className="pn-table setup-facts">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>What</Table.Th>
            <Table.Th>Value</Table.Th>
            <Table.Th>From</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          <Row
            what="Project"
            value={resolved.isRepo ? resolved.repoRoot : `${resolved.repoRoot} — not a git worktree`}
            from={resolved.originUrl ?? 'no origin remote'}
            bad={!resolved.isRepo}
          />
          <Row
            what="Provider"
            value={resolved.target === null ? 'could not be read' : resolved.target.provider}
            from={
              resolved.target === null ? 'the origin URL names no provider this harness speaks' : 'the origin remote'
            }
            bad={resolved.target === null}
          />
          <Row
            what="Target"
            value={resolved.target === null ? '—' : resolved.target.parts.join(' / ')}
            from="the same remote"
            bad={resolved.target === null}
          />
          <Row
            what="You"
            value={resolved.identity.userId ?? 'unresolved'}
            from={resolved.identity.why}
            bad={resolved.identity.confidence === 'unknown'}
          />
          <Row
            what="Credential"
            value={credentialValue(resolved.credential)}
            from="the environment, or the signed-in az CLI; never a config key"
            bad={resolved.credential.variable !== null && !resolved.credential.present}
          />
          <Row
            what="Integration branch"
            value={
              resolved.defaultBranch === null
                ? '—'
                : `${resolved.defaultBranch.name}${resolved.defaultBranch.commit ? ` at ${resolved.defaultBranch.commit.slice(0, 7)}` : ' — resolves to nothing'}`
            }
            from="the clone’s recorded remote head"
            bad={resolved.defaultBranch?.commit === null}
          />
          <Row
            what="Your team"
            value={
              resolved.project.file === null
                ? 'no project file in that repository'
                : `${resolved.project.keys.length} key(s)`
            }
            from={resolved.project.file ?? 'nothing to fold in'}
          />
          <Row
            what="Watch tag"
            value={resolved.watch.label}
            from={resolved.watch.fromProject ? 'your team’s prefix' : 'the default prefix'}
          />
          <Row what="Agents" value="stream, one at a time" from="a starting posture — raise it in Config" />
        </Table.Tbody>
      </Table>
    </div>
  );
}

function credentialValue(credential: SetupResolvePayload['credential']): string {
  if (credential.variable === null) return '—';
  if (credential.source === 'az-cli') return 'the az CLI is signed in';
  return `${credential.variable} — ${credential.source === 'env' ? 'present' : 'not set'}`;
}

function Preview({ preview }: { preview: { text: string; changes: readonly ConfigChange[] } }): React.JSX.Element {
  return (
    <>
      <pre className="pn-pre">{preview.text}</pre>
      <div className="pn-scroll">
        <Table className="pn-table">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Key</Table.Th>
              <Table.Th>Takes effect</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {preview.changes.map((change) => (
              <Table.Tr key={change.path}>
                <Table.Td>
                  <code>{change.path}</code>
                </Table.Td>
                <Table.Td>
                  <Tag tone={change.applied ? 'green' : 'amber'}>{change.applied ? 'Now' : 'At restart'}</Tag>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </div>
    </>
  );
}

function Row(props: { what: string; value: string; from: string; bad?: boolean }): React.JSX.Element {
  return (
    <Table.Tr>
      <Table.Td>{props.what}</Table.Td>
      <Table.Td className={props.bad === true ? 'pn-bad' : undefined}>
        <b>{props.value}</b>
      </Table.Td>
      <Table.Td>{props.from}</Table.Td>
    </Table.Tr>
  );
}

function Done(props: { changes: readonly ConfigChange[]; onClose: () => void }): React.JSX.Element {
  const waiting = props.changes.filter((change) => !change.applied);
  return (
    <Card>
      <CardHead title="Written" />
      <p className="pn-note">
        {props.changes.length} key(s) saved
        {waiting.length > 0 && `, ${waiting.length} of them waiting for a restart`}. Anything still outstanding is a row
        on Needs you.
      </p>
      <div className="pn-foot">
        <Button tone="primary" usage="config.accept" onClick={props.onClose}>
          Done
        </Button>
        <p>Restart the harness to bring the rest in.</p>
      </div>
    </Card>
  );
}
