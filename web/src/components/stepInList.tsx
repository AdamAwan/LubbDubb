import type { JSX } from 'react';
import { stepInsApi } from '../apiStepIns.js';
import { usePolled } from '../hooks.js';
import type { StepInView } from '../types.js';
import { Ref } from './refs.js';
import { Tag } from './tag.js';
import { relTime } from './util.js';

// → docs/spec/step-ins.md#in-the-cockpit

const REFRESH_MS = 30_000;

const DID: Record<StepInView['kind'], string> = {
  corrected: 'You corrected',
  answered: 'You answered a question passed up by',
  answered_first: 'You answered before',
  note: 'You left a note for',
  typed: 'You typed to an agent of',
  declined: 'You turned down a plan of',
};

const CAUSE: Record<string, string> = {
  requirement: 'A missing requirement',
  decision: 'A decision nobody wrote down',
  customer: 'Something about the customer',
  constraint: 'A constraint nobody wrote down',
  access: 'No access',
  'test-data': 'No test data',
  design: 'No design',
  harness: 'LubbDubb got it wrong',
  'nothing-missing': 'It needed you',
};

const SOURCE: Record<string, string> = {
  ticket: 'the ticket',
  'module-doc': 'the module’s document',
  plan: 'the plan',
  test: 'a test',
  'project-skill': 'a project skill',
  meeting: 'meeting notes',
  'customer-call': 'a customer call',
  chat: 'a chat',
  code: 'the code',
};

const FIX: Record<'suggested' | 'notes' | 'operator', string> = {
  suggested: 'It suggested a change',
  notes: 'It put it in its notes',
  operator: 'Only you can fix it',
};

const causeName = (label: string): string => CAUSE[label] ?? label.replaceAll('-', ' ');

function Causes({ stepIns }: { stepIns: readonly StepInView[] }): JSX.Element {
  const counts = new Map<string, number>();
  for (const { cause } of stepIns) {
    const name = cause === null ? 'No cause given yet' : causeName(cause.label);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return (
    <ul className="si-causes">
      {[...counts]
        .sort(([a, n], [b, m]) => m - n || a.localeCompare(b))
        .map(([name, n]) => (
          <li key={name}>
            <strong>{n}</strong> {name}
          </li>
        ))}
    </ul>
  );
}

function Why({ of }: { of: StepInView }): JSX.Element | null {
  const { cause, fix } = of;
  if (cause === null) return null;
  const from = cause.source === null || cause.source === 'nowhere' ? null : (SOURCE[cause.source] ?? cause.source);
  return (
    <ul className="gd-basis">
      <li>
        <span className="gd-from">
          {causeName(cause.label)}
          {from !== null && ` · should have been in ${from}`}
        </span>
        <span className="gd-quote">{cause.line}</span>
      </li>
      {fix !== null && (
        <li>
          <span className="gd-from">{FIX[fix.how]}</span>
          <span className="gd-quote">{fix.line}</span>
        </li>
      )}
    </ul>
  );
}

function Row({ of, now }: { of: StepInView; now: number }): JSX.Element {
  return (
    <li className="gd-row">
      <div className="gd-head">
        {of.goal !== null && <Ref to={`issue:${of.goal}`} />}
        <span>
          {DID[of.kind]} {of.ownerName} · {relTime(of.at, now)}
        </span>
        {of.cause === null && <Tag tone="amber">no cause yet</Tag>}
        {of.cameBackAfter !== null && <Tag tone="red">came back</Tag>}
        {of.fix?.how === 'operator' && <Tag tone="amber">needs you</Tag>}
      </div>
      {of.asked !== null && <p className="gd-asked si-asked">{of.asked}</p>}
      <p className="gd-said">{of.said === '' ? 'You gave no reason.' : of.said}</p>
      <Why of={of} />
    </li>
  );
}

/** Each time the operator had to step in, why, and what was done so they do not have to again. */
export function StepInList({ now }: { now: number }): JSX.Element | null {
  const { reading, failed } = usePolled(stepInsApi.read, REFRESH_MS);
  if (failed && reading === null) return <p className="empty">The times you stepped in could not be read.</p>;
  if (reading === null) return null;
  const { stepIns, days } = reading;
  if (stepIns.length === 0) return <p className="empty">You have not had to step in for {days} days.</p>;
  return (
    <section className="hf-group">
      <div className="hf-ghead">
        <h3>
          You stepped in {stepIns.length} {stepIns.length === 1 ? 'time' : 'times'}
        </h3>
        <span className="sf-faint">Last {days} days, newest first</span>
      </div>
      <Causes stepIns={stepIns} />
      <ul className="gd-rows">
        {stepIns.map((s) => (
          <Row key={s.key} of={s} now={now} />
        ))}
      </ul>
    </section>
  );
}
