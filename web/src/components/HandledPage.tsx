import type { JSX } from 'react';
import { Text } from '@mantine/core';
import type { HandledAction, HandledKind } from '../types.js';
import { api } from '../api.js';
import { usePolled } from '../hooks.js';
import { AsyncButton } from './AsyncButton.js';
import { Ref } from './refs.js';
import { relTime } from './util.js';
import { Page } from './Page.js';
import { Card, CardHead } from './kit.js';
import { Tag } from './tag.js';

// → docs/spec/handled.md#the-page

const REFRESH_MS = 30_000;

const GROUPS: readonly { kind: HandledKind; label: string }[] = [
  { kind: 'placement', label: 'Moved to a board' },
  { kind: 'profile', label: 'Goal profile set' },
];

function change(action: HandledAction): string {
  return `${action.before ?? 'none'} → ${action.after}`;
}

function Row({ action, now, reload }: { action: HandledAction; now: number; reload: () => void }): JSX.Element {
  const undone = action.state === 'undone';
  return (
    <li className={`hf-row${undone ? ' hf-undone' : ''}`}>
      <span className="cn-refs">
        <Ref to={`issue:${action.issueNumber}`} />
      </span>
      <span className="hf-what">
        <Text span fz="md" fw={600} className="hf-change">
          {change(action)}
        </Text>
        <Text span fz="sm" c="dimmed">
          {action.reason} · {relTime(action.createdAt, now)}
        </Text>
      </span>
      <AsyncButton
        usage="handled.undo"
        size="small"
        onClick={() => api.revertHandled(action.id, undone ? 'redo' : 'undo').then(reload)}
      >
        {undone ? 'Redo' : 'Undo'}
      </AsyncButton>
    </li>
  );
}

function CheckButton({
  open,
  reload,
  primary,
  children,
}: {
  open: HandledAction[];
  reload: () => void;
  primary?: boolean;
  children: string;
}): JSX.Element {
  return (
    <AsyncButton
      usage="handled.accept"
      size="small"
      tone={primary ? 'primary' : undefined}
      onClick={() => api.checkHandled(open.map((a) => a.id)).then(reload)}
    >
      {children}
    </AsyncButton>
  );
}

function Group({
  label,
  actions,
  now,
  reload,
}: {
  label: string;
  actions: HandledAction[];
  now: number;
  reload: () => void;
}): JSX.Element {
  const open = actions.filter((a) => a.state === 'open');
  const visible = actions.filter((a) => a.state !== 'checked');
  return (
    <Card>
      <CardHead title={label} count={actions.length}>
        {open.length === 0 ? (
          <Tag tone="green">Checked</Tag>
        ) : (
          <CheckButton open={open} reload={reload}>
            Mark checked
          </CheckButton>
        )}
      </CardHead>
      {visible.length > 0 ? (
        <ul className="hf-rows">
          {visible.map((a) => (
            <Row key={a.id} action={a} now={now} reload={reload} />
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

export function HandledPage({ now }: { now: number }): JSX.Element {
  const { reading, failed, reload } = usePolled(api.getHandled, REFRESH_MS);
  if (failed && reading === null)
    return (
      <Page title="Handled for you" width="reading">
        <p className="empty">The handled asks could not be read.</p>
      </Page>
    );
  if (reading === null)
    return (
      <Page title="Handled for you" width="reading">
        <p className="empty">Reading handled asks…</p>
      </Page>
    );

  const all = reading.actions;
  const open = all.filter((a) => a.state === 'open');
  const undone = all.filter((a) => a.state === 'undone').length;
  return (
    <Page
      title="Handled for you"
      width="reading"
      count={`${String(open.length)} to check · ${String(undone)} undone`}
      actions={
        open.length > 0 && (
          <CheckButton open={open} reload={reload} primary>
            Looks good, mark all checked
          </CheckButton>
        )
      }
      blurb="Small asks the harness answered itself in the last 24 hours. Undo anything that looks wrong, then mark the group checked."
    >
      {all.length === 0 ? (
        <p className="empty">Nothing was handled in the last 24 hours.</p>
      ) : (
        GROUPS.map(({ kind, label }) => {
          const actions = all.filter((a) => a.kind === kind);
          return actions.length === 0 ? null : (
            <Group key={kind} label={label} actions={actions} now={now} reload={reload} />
          );
        })
      )}
    </Page>
  );
}
