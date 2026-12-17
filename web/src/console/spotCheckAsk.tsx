import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import type { HumanTask } from '../types.js';
import type { AutonomyPayload } from '../../../src/wire.js';
import { getAutonomy, sendBackPass, setSwitch, spotChecked } from '../apiAutonomy.js';
import { AsyncButton } from '../components/AsyncButton.js';
import { Button, ButtonRow } from '../components/button.js';
import { SIGN_OFF_TITLES } from '../components/insightsQuestion.js';
import { Ref } from '../components/refs.js';

// → docs/spec/autonomy.md#the-spot-check

type AutonomyPass = AutonomyPayload['sinceSpotCheck'][number];

function newestPass(reading: AutonomyPayload | null): number | null {
  return (reading?.sinceSpotCheck ?? []).reduce<number | null>(
    (max, p) => (max === null || p.id > max ? p.id : max),
    null,
  );
}

function letGo(reading: AutonomyPayload, pass: AutonomyPass): boolean {
  const kind = reading.kinds.find((k) => k.kind === pass.kind);
  return kind?.switches.find((s) => s.signOff === pass.signOff)?.state === 'let_go';
}

/** The day's spot-check: every pass since the last one, each with a send-back, and one Done for the lot. */
export function SpotCheckAsk({ task }: { task: HumanTask }): JSX.Element {
  const [reading, setReading] = useState<AutonomyPayload | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    getAutonomy().then(
      (fresh) => live && setReading(fresh),
      (err: Error) => live && setRefusal(err.message),
    );
    return () => {
      live = false;
    };
  }, [task.id]);
  const passes = reading?.sinceSpotCheck ?? null;
  return (
    <>
      <p className="cn-lede">{task.title}</p>
      {passes === null && refusal === null && <p className="cn-tick">Reading what went through…</p>}
      {passes !== null && passes.length === 0 && <p className="cn-tick">Nothing went through since the last one.</p>}
      {reading !== null && passes !== null && passes.length > 0 && (
        <ul className="cn-tick">
          {passes.map((pass) => (
            <PassRow
              key={pass.id}
              pass={pass}
              stillLetGo={letGo(reading, pass)}
              onReading={setReading}
              onRefused={setRefusal}
            />
          ))}
        </ul>
      )}
      <ButtonRow bar>
        <AsyncButton
          tone="primary"
          usage={{ counted: 'human-task.accept' }}
          onClick={() => spotChecked({ seen: newestPass(reading) })}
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
  stillLetGo,
  onReading,
  onRefused,
}: {
  pass: AutonomyPass;
  stillLetGo: boolean;
  onReading: (reading: AutonomyPayload) => void;
  onRefused: (message: string) => void;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  return (
    <li>
      <span className="cn-refs">
        {SIGN_OFF_TITLES[pass.signOff]} <Ref to={`issue:${pass.goal}`} />
      </span>{' '}
      — {pass.note}
      {pass.sentBackAt !== null && <em> · sent back</em>}
      {pass.sentBackAt === null && (
        <Button
          ghost
          usage="human-task.expand"
          onClick={() => setOpen((was) => !was)}
          title="This should not have gone through"
        >
          Send back
        </Button>
      )}
      {stillLetGo && (
        <AsyncButton
          ghost
          usage={{ counted: 'human-task.reject' }}
          onRefused={onRefused}
          onClick={async () => onReading(await setSwitch({ kind: pass.kind, signOff: pass.signOff, state: 'ask' }))}
          title="Ask you again for this sign-off on this kind of work, without sending this one back"
        >
          Ask me again
        </AsyncButton>
      )}
      {open && pass.sentBackAt === null && (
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
            onClick={async () => onReading(await sendBackPass(pass.id, { note: note.trim() }))}
            title="Send it back, and take this switch back to ask"
          >
            Confirm send back
          </AsyncButton>
        </div>
      )}
    </li>
  );
}
