import { useState, type JSX } from 'react';
import { proofItemsApi } from '../apiProofItems.js';
import { discussionPrompt } from '../cockpit/desktopLink.js';
import type { ProofItem } from '../types.js';
import { AsyncButton, SubmitButton, useAsyncAction } from './AsyncButton.js';
import { Button } from './button.js';
import { DesktopLink } from './DesktopLink.js';

// → docs/spec/post-merge.md#the-operator-edits-or-reads-an-item

type Draft = Pick<ProofItem, 'what' | 'how' | 'passWhen'> & { seenWhen: string };

const FIELDS: { key: keyof Draft; label: string; rows: number }[] = [
  { key: 'what', label: 'What it shows', rows: 2 },
  { key: 'how', label: 'How it is read — the script, skill or query', rows: 3 },
  { key: 'passWhen', label: 'Passes when', rows: 2 },
  { key: 'seenWhen', label: 'Seen when — the changed path ran', rows: 2 },
];

function ItemForm({
  goal,
  item,
  onDone,
}: {
  goal: number;
  item: ProofItem;
  onDone: (saved: boolean) => void;
}): JSX.Element {
  const [draft, setDraft] = useState<Draft>({
    what: item.what,
    how: item.how,
    passWhen: item.passWhen,
    seenWhen: item.seenWhen ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const submit = useAsyncAction();
  const save = async (): Promise<void> => {
    try {
      await proofItemsApi.edit(goal, item.id, draft);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The item could not be saved');
      throw err;
    }
    onDone(true);
  };
  return (
    <form
      className="wt-edit"
      onSubmit={(e) => {
        e.preventDefault();
        void submit.run(save);
      }}
    >
      {FIELDS.filter((f) => f.key !== 'seenWhen' || item.kind === 'watch').map((f) => (
        <label key={f.key} className="wt-edit-field">
          <span>{f.label}</span>
          <textarea
            rows={f.rows}
            value={draft[f.key]}
            spellCheck={f.key !== 'how'}
            onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
          />
        </label>
      ))}
      {error !== null && <p className="ib-problem">{error}</p>}
      <div className="wt-edit-acts">
        <SubmitButton phase={submit.phase} tone="primary" size="small" usage="watch-tab.accept">
          Save
        </SubmitButton>
        <Button ghost size="small" usage="watch-tab.close" onClick={() => onDone(false)}>
          Cancel
        </Button>
      </div>
      <p className="wt-edit-note">
        Saving writes a new version of the proof plan, accepted, and tells the goal’s supervisor what changed. Readings
        already taken stay.
      </p>
    </form>
  );
}

/** Edit, Read now and Discuss in Claude on one item of an accepted proof plan. */
export function WatchItemControls({
  goal,
  item,
  discussions,
  desktopFolder,
  onChanged,
}: {
  goal: number;
  item: ProofItem;
  discussions: boolean;
  desktopFolder: string;
  onChanged: () => void;
}): JSX.Element {
  const [editing, setEditing] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  if (editing)
    return (
      <ItemForm
        goal={goal}
        item={item}
        onDone={(saved) => {
          setEditing(false);
          if (saved) onChanged();
        }}
      />
    );
  return (
    <div className="wt-item-acts">
      <Button ghost size="small" usage="watch-tab.edit" onClick={() => setEditing(true)}>
        Edit
      </Button>
      <AsyncButton
        ghost
        size="small"
        usage="watch-tab.refresh"
        title="Read this item now rather than waiting for its next reading"
        onRefused={setSaid}
        onClick={() =>
          proofItemsApi.readNow(goal, item.id).then((r) => {
            setSaid(r.by === 'harness' ? 'Reading now.' : 'Asked the goal’s supervisor to read it now.');
            onChanged();
          })
        }
      >
        Read now
      </AsyncButton>
      {discussions && (
        <DesktopLink
          folder={desktopFolder}
          prompt={discussionPrompt(goal)}
          ready="ready to send"
          explain={`after writing ${item.id} and its readings into #${String(goal)}'s discussion as a note, to work out how to tighten it`}
          label="Discuss in Claude"
          usage="discussion.open"
          control={false}
          onOpen={() => proofItemsApi.discuss(goal, item.id)}
        />
      )}
      {said !== null && <span className="wt-item-said">{said}</span>}
    </div>
  );
}
