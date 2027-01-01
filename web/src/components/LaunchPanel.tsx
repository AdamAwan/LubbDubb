import { useRef, useState, type JSX } from 'react';
import { NativeSelect, Text, Textarea } from '@mantine/core';
import { api } from '../api.js';
import type { AppState, Job } from '../types.js';
import { AttachmentStrip } from './AttachmentStrip.js';
import { SubmitButton, AsyncButton, useAsyncAction } from './AsyncButton.js';
import { relTime } from './util.js';
import { Button } from './button.js';
import { HeadRow } from './panel.js';
import { Card, CardHead } from './kit.js';

// → docs/spec/cockpit.md

interface Attached {
  id: string;
  name: string;
  mime: string;
  data: string;
}

async function readImage(file: File): Promise<Attached | null> {
  if (!file.type.startsWith('image/')) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return {
    id: `${file.name}:${file.size}:${file.lastModified}:${Math.random().toString(36).slice(2, 8)}`,
    name: file.name || 'pasted image',
    mime: file.type,
    data: btoa(binary),
  };
}

async function readImages(files: FileList): Promise<Attached[]> {
  const read = await Promise.all(Array.from(files).map(readImage));
  return read.filter((image): image is Attached => image !== null);
}

function launchRequest(text: string, kind: 'code' | 'desk', attached: Attached[]) {
  return {
    prompt: text,
    kind,
    ...(attached.length > 0 ? { attachments: attached.map((a) => ({ name: a.name, data: a.data })) } : {}),
  };
}

export function LaunchPanel({
  jobs,
  attachments,
  attachmentUrls,
  onChanged,
}: {
  jobs: Job[];
  attachments: AppState['attachments'];
  attachmentUrls: AppState['attachmentUrls'];
  onChanged: () => void;
}) {
  const [prompt, setPrompt] = useState('');
  const [kind, setKind] = useState<'code' | 'desk'>('code');
  const [open, setOpen] = useState(false);
  const [attached, setAttached] = useState<Attached[]>([]);
  const [error, setError] = useState<string | null>(null);
  const submit = useAsyncAction();

  const queued = jobs.filter((j) => j.status === 'queued');

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const images = await readImages(files);
    if (images.length > 0) {
      setError(null);
      setAttached((current) => [...current, ...images]);
    }
  };

  const launch = async () => {
    const text = prompt.trim();
    if (!text) return;
    try {
      await api.launchJob(launchRequest(text, kind, attached));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Launch failed');
      throw err;
    }
    setPrompt('');
    setAttached([]);
    setError(null);
    onChanged();
  };

  return (
    <Card>
      <LaunchHead open={open} onToggle={() => setOpen((o) => !o)} queued={queued.length} />

      {open && (
        <form
          className="launch-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit.run(launch);
          }}
          // TECHDEBT: `preventDefault` on dragover is what makes the drop fire at all;
          // without it the browser navigates away to the image, losing the half-written prompt.
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void addFiles(e.dataTransfer.files);
          }}
        >
          <PromptField
            prompt={prompt}
            onPrompt={setPrompt}
            onFiles={(files) => void addFiles(files)}
            onSubmit={() => void submit.run(launch)}
          />
          <AttachedList
            attached={attached}
            onRemove={(id) => setAttached((current) => current.filter((a) => a.id !== id))}
          />
          {error && (
            <p className="launch-error" role="alert">
              {error}
            </p>
          )}
          <LaunchControls kind={kind} onKind={setKind} onFiles={(files) => void addFiles(files)} phase={submit.phase} />
        </form>
      )}

      <LaunchQueue queued={queued} attachments={attachments} attachmentUrls={attachmentUrls} onChanged={onChanged} />
    </Card>
  );
}

function LaunchHead({ open, onToggle, queued }: { open: boolean; onToggle: () => void; queued: number }): JSX.Element {
  return (
    <CardHead title="Briefs" note={queued > 0 ? `${queued} queued, waiting for a free slot` : undefined}>
      <Button size="small" ghost={open} usage={open ? 'job.close' : 'job.expand'} onClick={onToggle}>
        {open ? 'Close' : 'New brief'}
      </Button>
    </CardHead>
  );
}

function PromptField({
  prompt,
  onPrompt,
  onFiles,
  onSubmit,
}: {
  prompt: string;
  onPrompt: (prompt: string) => void;
  onFiles: (files: FileList) => void;
  onSubmit: () => void;
}) {
  return (
    <Textarea
      aria-label="The job"
      placeholder="Describe the job — e.g. “Add rate-limiting to the /api/login route and open a PR.” Paste a screenshot to attach it."
      value={prompt}
      rows={3}
      onChange={(e) => onPrompt(e.target.value)}
      onPaste={(e) => {
        if (e.clipboardData.files.length > 0) onFiles(e.clipboardData.files);
      }}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
          e.preventDefault();
          onSubmit();
        }
      }}
    />
  );
}

function AttachedList({ attached, onRemove }: { attached: Attached[]; onRemove: (id: string) => void }) {
  if (attached.length === 0) return null;
  return (
    <ul className="launch-attachments">
      {attached.map((image) => (
        <li key={image.id} className="launch-attachment">
          {/* The thumbnail is the same base64 the request carries, scaled by
              CSS — the stored bytes are the operator's bytes, and nothing
              here re-encodes or resizes them. */}
          <img src={`data:${image.mime};base64,${image.data}`} alt={image.name} />
          <span className="launch-attachment-name" title={image.name}>
            {image.name}
          </span>
          <Button
            ghost
            usage="job.edit"
            className="launch-attachment-drop"
            title="Remove this attachment"
            aria-label={`Remove ${image.name}`}
            onClick={() => onRemove(image.id)}
          >
            ×
          </Button>
        </li>
      ))}
    </ul>
  );
}

export function KindSelect({
  kind,
  onKind,
}: {
  kind: 'code' | 'desk';
  onKind: (kind: 'code' | 'desk') => void;
}): JSX.Element {
  return (
    <NativeSelect
      className="launch-kind"
      aria-label="Kind of agent"
      title="A code job runs in a git worktree; a desk job in a scratch dir"
      value={kind}
      data={[
        { value: 'code', label: 'Code agent' },
        { value: 'desk', label: 'Desk agent' },
      ]}
      onChange={(e) => onKind(e.target.value as 'code' | 'desk')}
    />
  );
}

function LaunchControls({
  kind,
  onKind,
  onFiles,
  phase,
}: {
  kind: 'code' | 'desk';
  onKind: (kind: 'code' | 'desk') => void;
  onFiles: (files: FileList | null) => void;
  phase: ReturnType<typeof useAsyncAction>['phase'];
}) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <HeadRow>
      <KindSelect kind={kind} onKind={onKind} />
      {/* The explicit arm of the same act: paste covers a screenshot, this
          covers a file that is already on disk. Hidden input, visible button,
          so it wears the cockpit's own chrome rather than the browser's. */}
      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        className="launch-file-input"
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <Button
        ghost
        usage="job.edit"
        title="Attach an image — or paste or drop one into the prompt"
        onClick={() => picker.current?.click()}
      >
        Attach image
      </Button>
      <SubmitButton phase={phase} tone="primary" usage={{ counted: 'job.create' }}>
        Launch
      </SubmitButton>
    </HeadRow>
  );
}

function LaunchQueue({
  queued,
  attachments,
  attachmentUrls,
  onChanged,
}: {
  queued: Job[];
  attachments: AppState['attachments'];
  attachmentUrls: AppState['attachmentUrls'];
  onChanged: () => void;
}) {
  if (queued.length === 0) return null;
  return (
    <ul className="pn-list">
      {queued.map((job, i) => (
        <li key={job.id} className="pn-row">
          <Text span fz="sm" c="dimmed" title="Position in the queue">
            {i + 1}
          </Text>
          <span className="pn-body">
            <Text span fz="md" fw={600} title={job.prompt}>
              {job.title}
            </Text>
            <Text span fz="sm" c="dimmed">
              {job.kind} agent · queued {relTime(job.createdAt)}
            </Text>
            {/* What the operator attached, still keyed to this brief. When a
                code brief is filed as a ticket instead of dispatched, the
                images change hands and reappear under the issue — the same strip,
                one row down the funnel. */}
            <AttachmentStrip targetRef={`job:${job.id}`} attachments={attachments} attachmentUrls={attachmentUrls} />
          </span>
          <AsyncButton
            ghost
            size="small"
            usage={{ counted: 'job.stop' }}
            onClick={() => api.cancelJob(job.id).then(onChanged)}
            title="Remove this brief from the queue"
          >
            Cancel
          </AsyncButton>
        </li>
      ))}
    </ul>
  );
}
