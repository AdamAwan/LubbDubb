import { useState } from 'react';
import type { JSX } from 'react';
import { api } from '../api.js';
import type { WaitingQuestion } from '../types.js';
import { AsyncButton } from './AsyncButton.js';
import { ButtonRow } from './button.js';
import { aheadOf } from './FeedRows.js';
import { RecommendedLine, recommendedFirst } from './recommended.js';
import { Ref } from './refs.js';
import { age } from './util.js';

// → docs/spec/module-supervisor.md#waiting-questions

/** The questions waiting on a goal's, a feature's or a module's supervisor, each answerable before it is passed on. */
export function WaitingQuestions({
  bossKey,
  questions,
  now,
}: {
  bossKey: number;
  questions: WaitingQuestion[];
  now: number;
}): JSX.Element | null {
  if (questions.length === 0) return null;
  return (
    <ul className="orc-waiting">
      {questions.map((q) => (
        <WaitingRow key={q.id} bossKey={bossKey} question={q} now={now} />
      ))}
    </ul>
  );
}

function WaitingRow({
  bossKey,
  question,
  now,
}: {
  bossKey: number;
  question: WaitingQuestion;
  now: number;
}): JSX.Element {
  const [answer, setAnswer] = useState(question.recommend ?? '');
  const [refusal, setRefusal] = useState<string | null>(null);
  const send = (text: string) => api.answerWaitingQuestion(bossKey, question.id, text);
  const recommended = question.recommend === null ? null : { answer: question.recommend, why: question.recommendWhy };
  return (
    <li className="orc-word">
      <p>
        <Ref to={`issue:${question.goal ?? question.feature}`} /> asks: <strong>{question.prompt}</strong>
      </p>
      <p className="sf-faint">
        Asked {age(question.createdAt, now)} ago; passed on to{' '}
        {bossKey < 0 || bossKey === question.goal ? 'you' : 'its module or you'} {aheadOf(question.passesOnAt, now)}.{' '}
        {question.reason}
      </p>
      {question.note !== null && (
        <p className="sf-faint">
          From <Ref to={`issue:${question.feature}`} />: {question.note}
        </p>
      )}
      {recommended && <RecommendedLine recommended={recommended} />}
      {question.options !== null && (
        <ButtonRow>
          {recommendedFirst(question.options, recommended).map(({ option, tone, label }) => (
            <AsyncButton
              key={option}
              size="small"
              tone={tone}
              usage="orchestrator.accept"
              onRefused={setRefusal}
              onClick={() => send(option)}
            >
              {label}
            </AsyncButton>
          ))}
        </ButtonRow>
      )}
      <input
        className="human-task-note"
        value={answer}
        placeholder="Your answer. Everyone it passed through hears it."
        aria-label="Answer"
        onChange={(e) => setAnswer(e.currentTarget.value)}
      />
      <ButtonRow>
        <AsyncButton
          size="small"
          usage="orchestrator.accept"
          disabled={answer.trim() === ''}
          onRefused={setRefusal}
          onClick={() => send(answer.trim())}
        >
          Answer
        </AsyncButton>
      </ButtonRow>
      {refusal !== null && (
        <p className="launch-error" role="alert">
          {refusal}
        </p>
      )}
    </li>
  );
}
