import { useCallback, useState } from 'react';
import type { JSX } from 'react';
import { guidanceApi } from '../apiGuidance.js';
import { usePolled } from '../hooks.js';
import type { Basis, Guidance } from '../types.js';
import { AsyncButton } from './AsyncButton.js';
import { Button, ButtonRow } from './button.js';
import { Ref } from './refs.js';
import { Tag } from './tag.js';
import { relTime } from './util.js';

// → docs/spec/guidance.md#in-the-cockpit

const REFRESH_MS = 30_000;

const KIND: Record<Guidance['kind'], string> = {
  answer: 'answered',
  release: 'released it',
  brief: 'briefed its planner',
  send_back: 'sent its plan back',
  note: 'told it',
};

const FROM: Record<Basis['from'], string> = {
  feature: 'The feature',
  story: 'The story',
  plan: 'The plan',
  docs: 'The docs',
  code: 'The code',
  source: 'A source',
  operator: 'You',
  judgement: 'Its own judgement',
};

function Where({ basis }: { basis: Basis }): JSX.Element | null {
  if (basis.where === null) return null;
  const ticket = basis.from === 'feature' || basis.from === 'story' || basis.from === 'plan';
  const number = ticket ? /\d+/.exec(basis.where)?.[0] : undefined;
  return number === undefined ? <code>{basis.where}</code> : <Ref to={`issue:${number}`} />;
}

function Rests({ basis }: { basis: Basis }): JSX.Element {
  const own = basis.from === 'judgement';
  return (
    <li className={own ? 'gd-own' : undefined}>
      <span className="gd-from">
        {FROM[basis.from]} <Where basis={basis} />
        {!own && !basis.checked && <span className="sf-faint"> not checked</span>}
      </span>
      <span className="gd-quote">{own ? basis.quote : `“${basis.quote}”`}</span>
    </li>
  );
}

function Correct({ id, done }: { id: number; done: () => void }): JSX.Element {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [refusal, setRefusal] = useState<string | null>(null);
  if (!open)
    return (
      <Button size="small" tone="secondary" usage="guidance.edit" onClick={() => setOpen(true)}>
        That’s wrong
      </Button>
    );
  return (
    <div className="gd-correct">
      <input
        className="human-task-note"
        value={text}
        placeholder="What it should have said. The agents and the supervisor are told."
        aria-label="What it should have said"
        onChange={(e) => setText(e.currentTarget.value)}
      />
      <ButtonRow>
        <AsyncButton
          size="small"
          usage="guidance.edit"
          disabled={text.trim() === ''}
          onRefused={setRefusal}
          onClick={() => guidanceApi.correct(id, text.trim()).then(done)}
        >
          Correct it
        </AsyncButton>
      </ButtonRow>
      {refusal !== null && (
        <p className="launch-error" role="alert">
          {refusal}
        </p>
      )}
    </div>
  );
}

function Row({ said, now, reload }: { said: Guidance; now: number; reload: () => void }): JSX.Element {
  return (
    <li className="gd-row">
      <div className="gd-head">
        <Ref to={`issue:${said.goal}`} />
        <span>
          {said.byName} {KIND[said.kind]} · {relTime(said.at, now)}
        </span>
        {said.basis.some((b) => b.from === 'judgement') && <Tag tone="amber">not written down</Tag>}
      </div>
      {said.asked !== null && <p className="gd-asked">{said.asked}</p>}
      <p className="gd-said">{said.said}</p>
      <ul className="gd-basis">
        {said.basis.map((b, i) => (
          <Rests key={i} basis={b} />
        ))}
      </ul>
      {said.correction === null ? (
        <Correct id={said.id} done={reload} />
      ) : (
        <p className="gd-corrected">You corrected this: {said.correction}</p>
      )}
    </li>
  );
}

/** What supervisors told the work under them and what each rests on, for one goal or for all. */
export function GuidanceList({ goal, now }: { goal: number | null; now: number }): JSX.Element | null {
  const read = useCallback(() => guidanceApi.read(goal), [goal]);
  const { reading, failed, reload } = usePolled(read, REFRESH_MS);
  if (failed && reading === null) return <p className="empty">What supervisors decided could not be read.</p>;
  if (reading === null) return null;
  if (reading.guidance.length === 0)
    return goal === null ? <p className="empty">No supervisor has told an agent anything yet.</p> : null;
  return (
    <section className="hf-group">
      <div className="hf-ghead">
        <h3>What supervisors decided</h3>
        <span className="sf-faint">Newest first</span>
      </div>
      <ul className="gd-rows">
        {reading.guidance.map((said) => (
          <Row key={said.id} said={said} now={now} reload={reload} />
        ))}
      </ul>
    </section>
  );
}
