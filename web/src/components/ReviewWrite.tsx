import { useEffect, useState } from 'react';
import { Text } from '@mantine/core';
import { api } from '../api.js';
import type { ConfigChange, RunningConfigPayload } from '../types.js';
import type { Staged } from './ConfigValues.js';
import { Card, CardHead } from './kit.js';
import { Notice } from './notice.js';
import { Tag } from './tag.js';
import { Button } from './button.js';

// → docs/spec/cockpit.md

export function ReviewWrite({
  payload,
  staged,
  onCancel,
  onWrote,
}: {
  payload: RunningConfigPayload;
  staged: Staged;
  onCancel: () => void;
  onWrote: (changes: readonly ConfigChange[]) => void;
}): React.JSX.Element {
  const [preview, setPreview] = useState<{ text: string; changes: readonly ConfigChange[] } | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void api
      .previewConfig({ set: staged.set, clear: staged.clear, baseline: payload.revision })
      .then((next) => setPreview({ text: next.text, changes: next.changes }))
      .catch((err: Error) => setRefusal(err.message));
  }, [staged, payload.revision]);

  const write = async (): Promise<void> => {
    setBusy(true);
    setRefusal(null);
    try {
      const result = await api.saveConfig({ set: staged.set, clear: staged.clear, baseline: payload.revision });
      onWrote(result.changes);
    } catch (err) {
      setRefusal((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Card>
        <CardHead
          title="Review changes"
          note={
            <>
              what will be written to <code>{payload.file}</code> · nothing has been written yet
            </>
          }
        >
          <Button ghost size="small" usage="config.filter" onClick={onCancel}>
            Back to values
          </Button>
        </CardHead>
      </Card>

      {refusal && <Notice tone="red">{refusal}</Notice>}

      {preview && (
        <div className="cfg-diff">
          <DiffCard payload={payload} after={preview.text} />

          <EffectsCard changes={preview.changes} busy={busy} onCancel={onCancel} onWrite={() => void write()} />
        </div>
      )}
    </>
  );
}

function DiffCard({ payload, after }: { payload: RunningConfigPayload; after: string }): React.JSX.Element {
  return (
    <Card>
      <CardHead
        title={<code className="cfg-key">{payload.file}</code>}
        note={`${countChanged(payload.text, after)} lines changed`}
      />
      <div className="cfg-code">
        {diffLines(payload.text, after).map((line, i) => (
          <div className={`cfg-ln ${line.kind}`} key={i}>
            <span className="cfg-gut">{line.n ?? ''}</span>
            {line.text}
          </div>
        ))}
      </div>
      <p className="pn-note">
        Rewritten in place: key order and the <code>&quot;//&quot;</code> doc keys the file already carries are kept,
        and no key this page did not touch is re-serialised.
      </p>
    </Card>
  );
}

function EffectsCard({
  changes,
  busy,
  onCancel,
  onWrite,
}: {
  changes: readonly ConfigChange[];
  busy: boolean;
  onCancel: () => void;
  onWrite: () => void;
}): React.JSX.Element {
  return (
    <Card>
      <CardHead title="What it does" />
      {changes.length === 0 && (
        <p className="pn-note">
          Nothing the running harness would notice — the file changes, and every value it resolves to is what it already
          had.
        </p>
      )}
      {changes.map((change) => (
        <div className="pn-row" key={change.path}>
          <div className="pn-body">
            <code className="cfg-key">
              {change.path} {render(change.from)} → {render(change.to)}
            </code>
            <Text span fz="sm" c="dimmed">
              {change.applied
                ? 'An arm re-seats whoever holds this, so it takes effect on save.'
                : 'The config is read once, at boot — this waits for a restart.'}
            </Text>
          </div>
          <Tag tone={change.applied ? 'green' : 'amber'}>{change.applied ? 'Now' : 'At restart'}</Tag>
        </div>
      ))}
      <div className="pn-row">
        <div className="pn-body">
          <Text span fz="md" fw={600}>
            Everything else
          </Text>
          <Text span fz="sm" c="dimmed">
            Untouched. A key this page never edited is never written, so hand-made edits between boots survive.
          </Text>
        </div>
        <Text span fz="sm" c="dimmed">
          Kept
        </Text>
      </div>
      <div className="pn-foot">
        <Button tone="primary" size="small" usage="config.edit" disabled={busy} onClick={onWrite}>
          {busy ? 'Writing…' : 'Write'}
        </Button>
        <Button ghost size="small" usage="config.filter" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </Card>
  );
}

interface DiffLine {
  kind: 'ctx' | 'add' | 'del';
  n: number | null;
  text: string;
}

function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split('\n');
  const b = after.split('\n');
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;

  const out: DiffLine[] = [];
  const context = 3;
  const from = Math.max(0, head - context);
  for (let i = from; i < head; i++) out.push({ kind: 'ctx', n: i + 1, text: ` ${a[i] ?? ''}` });
  for (let i = head; i < a.length - tail; i++) out.push({ kind: 'del', n: i + 1, text: `-${a[i] ?? ''}` });
  for (let i = head; i < b.length - tail; i++) out.push({ kind: 'add', n: i + 1, text: `+${b[i] ?? ''}` });
  const until = Math.min(a.length, a.length - tail + context);
  for (let i = a.length - tail; i < until; i++) out.push({ kind: 'ctx', n: i + 1, text: ` ${a[i] ?? ''}` });
  return out;
}

function countChanged(before: string, after: string): number {
  return diffLines(before, after).filter((line) => line.kind !== 'ctx').length;
}

function render(value: unknown): string {
  return typeof value === 'string' ? `"${value}"` : JSON.stringify(value);
}
