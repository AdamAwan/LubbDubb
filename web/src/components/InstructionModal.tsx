import { useState } from 'react';
import { AsyncButton } from './AsyncButton.js';
import { Modal } from './Modal.js';
import { Button } from './button.js';
import { Tag } from './tag.js';

// → docs/spec/17-cockpit.md

export function InstructionModal({
  issueNumber,
  issueTitle,
  onSubmit,
  onClose,
}: {
  issueNumber: number;
  issueTitle: string;
  onSubmit: (text: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [failed, setFailed] = useState(false);

  async function submit() {
    if (text.trim().length === 0) return;
    setFailed(false);
    try {
      await onSubmit(text.trim());
      onClose();
    } catch (err) {
      setFailed(true);
      throw err;
    }
  }

  return (
    <Modal
      face="modal"
      title="Note for the goal"
      lead={<Tag>#{issueNumber}</Tag>}
      closeUsage="goal.close"
      onClose={onClose}
      foot={
        <>
          <span className="spacer" />
          <Button ghost usage="goal.close" onClick={onClose}>
            cancel
          </Button>
          <AsyncButton
            tone="primary"
            usage={{ counted: 'goal.edit' }}
            disabled={text.trim().length === 0}
            onClick={submit}
          >
            send to the fleet
          </AsyncButton>
        </>
      }
    >
      <p className="rb-intro">
        On “{issueTitle}”. Say what you want done — it goes in front of the next agent on this goal, word for word,
        until one concludes it. If the goal was already marked delivered that verdict is retracted, so it is worked
        again. The agent updates the ticket itself when what you say changes what the goal asks for.
      </p>
      <label className="rb-label" htmlFor="ins-text">
        What needs doing
      </label>
      <textarea
        id="ins-text"
        className="rb-text"
        rows={5}
        autoFocus
        value={text}
        placeholder="Change the button to primary — it reads as a cancel next to the one beside it."
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            void submit();
          }
        }}
      />
      {failed && (
        <p className="launch-error" role="alert">
          That didn’t go through. Your text is still here — try again.
        </p>
      )}
    </Modal>
  );
}
