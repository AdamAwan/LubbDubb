import type { JSX } from 'react';
import type { FeatureSupervisorLine } from '../types.js';
import type { CockpitView } from '../view/viewModel.js';
import { plural } from '../view/plural.js';
import { aheadOf } from './FeedRows.js';
import { BossNotes } from './bossNotes.js';
import { HeadRow } from './panel.js';
import { Ref } from './refs.js';
import { relTime } from './util.js';
import { WaitingQuestions } from './waitingQuestions.js';

// → docs/spec/22-feature-supervisor.md#in-the-cockpit

/** A feature's supervisor: what it holds as the feature's requirements, and the goals it speaks for. */
export function FeatureSupervisorCard({ line, view }: { line: FeatureSupervisorLine; view: CockpitView }): JSX.Element {
  const { budget } = view.state.supervisor;
  return (
    <article className={line.failedWakes > 0 ? 'cn-card orc-sup sf-failing' : 'cn-card orc-sup'}>
      <HeadRow>
        <strong>Feature {line.title ?? ''}</strong>
        <span className="cn-refs">
          <Ref to={`issue:${line.goal}`} />
        </span>
      </HeadRow>
      <BossNotes bossKey={line.goal} notes={line.notes} />
      {line.case !== null && (
        <p className="orc-word">
          <span className="sf-faint">Case for the ranking, {relTime(line.case.writtenAt, view.now)}: </span>
          {line.case.text}
        </p>
      )}
      <p className="orc-facts">
        <span>
          wakes {line.wakesThisHour}/{budget.featureWakesPerHour} this hour
        </span>
        <span>{plural(line.goals.length, 'goal')}</span>
        {line.noModule && <span>in no module</span>}
        {line.questions.length > 0 && <span>{plural(line.questions.length, 'question')} waiting</span>}
        <span>{line.nextTimerAt === null ? 'no timer' : `next look ${aheadOf(line.nextTimerAt, view.now)}`}</span>
      </p>
      <WaitingQuestions bossKey={line.goal} questions={line.questions} now={view.now} />
      {line.goals.length > 0 && (
        <p className="cn-refs">
          {line.goals.map((goal) => (
            <Ref key={goal} to={`issue:${goal}`} />
          ))}
        </p>
      )}
    </article>
  );
}
