import type { JSX } from 'react';
import type { ModuleSupervisorLine } from '../types.js';
import type { CockpitView } from '../view/viewModel.js';
import { plural } from '../view/plural.js';
import { aheadOf } from './FeedRows.js';
import { HeadRow } from './panel.js';
import { Ref } from './refs.js';

// → docs/spec/24-module-supervisor.md#in-the-cockpit

/** A module's supervisor, read only: its decisions not yet in the module's document, and the features it speaks for. */
export function ModuleSupervisorCard({ line, view }: { line: ModuleSupervisorLine; view: CockpitView }): JSX.Element {
  const { budget } = view.state.supervisor;
  return (
    <article className={line.failedWakes > 0 ? 'cn-card orc-sup sf-failing' : 'cn-card orc-sup'}>
      <HeadRow>
        <strong>Module {line.name}</strong>
        <code className="sf-faint">{line.doc}</code>
      </HeadRow>
      <div className="orc-word orc-notes">
        {line.notes.trim() === '' ? <span className="sf-faint">No notes yet.</span> : <span>{line.notes}</span>}
      </div>
      <p className="orc-facts">
        <span>
          wakes {line.wakesThisHour}/{budget.moduleWakesPerHour} this hour
        </span>
        <span>{plural(line.features.length, 'feature')}</span>
        {line.openQuestions > 0 && <span>{plural(line.openQuestions, 'question')} open</span>}
        <span>{line.nextTimerAt === null ? 'no timer' : `next look ${aheadOf(line.nextTimerAt, view.now)}`}</span>
      </p>
      {line.features.length > 0 && (
        <p className="cn-refs">
          {line.features.map((feature) => (
            <Ref key={feature} to={`issue:${feature}`} />
          ))}
        </p>
      )}
    </article>
  );
}
