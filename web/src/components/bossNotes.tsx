import { useState } from 'react';
import type { JSX } from 'react';
import { api } from '../api.js';
import { AsyncButton } from './AsyncButton.js';
import { Button, ButtonRow } from './button.js';

// → docs/spec/22-feature-supervisor.md#in-the-cockpit, docs/spec/24-module-supervisor.md#in-the-cockpit

const NOTES_MAX = 4000;

/** A feature's or a module's notes, with Correct to rewrite them: those below hear the change, the boss hears it was you. */
export function BossNotes({ bossKey, notes }: { bossKey: number; notes: string }): JSX.Element {
  const [draft, setDraft] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [refusal, setRefusal] = useState<string | null>(null);

  if (draft === null)
    return (
      <div className="orc-word orc-notes">
        {notes.trim() === '' ? <span className="sf-faint">No notes yet.</span> : <span>{notes}</span>}
        <ButtonRow>
          <Button
            size="small"
            ghost
            usage="orchestrator.edit"
            title="Rewrite these notes. Everyone below is told, and the supervisor hears you corrected it."
            onClick={() => {
              setDraft(notes);
              setReason('');
              setRefusal(null);
            }}
          >
            Correct
          </Button>
        </ButtonRow>
      </div>
    );

  const over = draft.length > NOTES_MAX;
  return (
    <div className="orc-word orc-notes">
      <textarea
        className="human-task-note"
        rows={8}
        value={draft}
        aria-label="Notes"
        onChange={(e) => setDraft(e.currentTarget.value)}
      />
      <input
        className="human-task-note"
        value={reason}
        placeholder="Why? The supervisor and those below are told this."
        aria-label="Reason"
        onChange={(e) => setReason(e.currentTarget.value)}
      />
      <p className={over ? 'launch-error' : 'sf-faint'}>
        {draft.length}/{NOTES_MAX} characters
      </p>
      <ButtonRow>
        <AsyncButton
          size="small"
          usage="orchestrator.accept"
          disabled={over || draft === notes}
          onRefused={setRefusal}
          onClick={async () => {
            await api.correctBossNotes(bossKey, draft, reason);
            setDraft(null);
          }}
        >
          Save
        </AsyncButton>
        <Button size="small" ghost usage="orchestrator.edit" onClick={() => setDraft(null)}>
          Cancel
        </Button>
      </ButtonRow>
      {refusal !== null && (
        <p className="launch-error" role="alert">
          {refusal}
        </p>
      )}
    </div>
  );
}
