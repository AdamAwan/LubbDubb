import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import type { HumanTask } from '../types.js';
import type { AutonomyPayload } from '../../../src/wire.js';
import { getAutonomy, sendBackPass, spotChecked } from '../apiAutonomy.js';
import { AsyncButton } from '../components/AsyncButton.js';
import { Button, ButtonRow } from '../components/button.js';
import { Ref } from '../components/refs.js';

// → docs/spec/autonomy.md#the-spot-check

type AutonomyPass = AutonomyPayload['sinceSpotCheck'][number];

const SIGN_OFF_SAID: Record<AutonomyPass['signOff'], string> = {
  proof_plan: 'Proof plan',
  merge: 'Merge',
  verdict: 'Verdict',
};

/** The day's spot-check: every pass since the last one, each with a send-back, and one Done for the lot. */
export function SpotCheckAsk({ task }: { task: HumanTask }): JSX.Element {
  const [passes, setPasses] = useState<AutonomyPass[] | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    getAutonomy().then(
      (reading) => live && setPasses(reading.sinceSpotCheck),
      (err: Error) => live && setRefusal(err.message),
    );
    return () => {
      live = false;
    };
  }, [task.id]);
  return (
    <>
      <p className="cn-lede">{task.title}</p>
      {passes === null && refusal === null && <p className="cn-tick">Reading what went through…</p>}
      {passes !== null && passes.length === 0 && <p className="cn-tick">Nothing went through since the last one.</p>}
      {passes !== null && passes.length > 0 && (
        <ul className="cn-tick">
          {passes.map((pass) => (
            <PassRow key={pass.id} pass={pass} onSent={setPasses} onRefused={setRefusal} />
          ))}
        </ul>
      )}
      <ButtonRow bar>
        <AsyncButton
          tone="primary"
          usage={{ counted: 'human-task.accept' }}
          onClick={spotChecked}
          onRefused={setRefusal}
          title="You looked them over: the rest need nothing"
        >
          Done
        </AsyncButton>
      </ButtonRow>
      {refusal !== null && (
        <p className="launch-error human-task-refusal" role="alert">
          {refusal}
        </p>
      )}
    </>
  );
}

function PassRow({
  pass,
  onSent,
  onRefused,
}: {
  pass: AutonomyPass;
  onSent: (passes: AutonomyPass[]) => void;
  onRefused: (message: string) => void;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  return (
    <li>
      <span className="cn-refs">
        {SIGN_OFF_SAID[pass.signOff]} <Ref to={`issue:${pass.goal}`} />
      </span>{' '}
      — {pass.note}
      {pass.sentBackAt !== null ? (
        <em> · sent back</em>
      ) : (
        <>
          {' '}
          <Button
            ghost
            usage="human-task.expand"
            onClick={() => setOpen((was) => !was)}
            title="This should not have gone through"
          >
            Send back
          </Button>
          {open && (
            <div className="human-task-decline">
              <textarea
                className="human-task-note"
                rows={2}
                value={note}
                placeholder="What was wrong? The work goes back with this, and the switch asks again."
                onChange={(e) => setNote(e.currentTarget.value)}
              />
              <AsyncButton
                tone="danger"
                usage={{ counted: 'human-task.reject' }}
                disabled={note.trim().length === 0}
                onRefused={onRefused}
                onClick={async () => onSent((await sendBackPass(pass.id, { note: note.trim() })).sinceSpotCheck)}
                title="Send it back, and take this switch back to ask"
              >
                Confirm send back
              </AsyncButton>
            </div>
          )}
        </>
      )}
    </li>
  );
}
