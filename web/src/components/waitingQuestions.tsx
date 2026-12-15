import { useState } from 'react';
import type { JSX } from 'react';
import { api } from '../api.js';
import type { WaitingQuestion } from '../types.js';
import { AsyncButton } from './AsyncButton.js';
import { ButtonRow } from './button.js';
import { aheadOf } from './FeedRows.js';
import { Ref } from './refs.js';
import { age } from './util.js';

// → docs/spec/module-supervisor.md#waiting-questions

/** The questions waiting on a feature's or a module's supervisor, each answerable before it is passed on. */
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
  return (
    <li className="orc-word">
      <p>
        <Ref to={`issue:${question.goal ?? question.feature}`} /> asks: <strong>{question.prompt}</strong>
      </p>
      <p className="sf-faint">
        Asked {age(question.createdAt, now)} ago; passed on to {bossKey < 0 ? 'you' : 'its module or you'}{' '}
        {aheadOf(question.passesOnAt, now)}. {question.reason}
      </p>
      {question.note !== null && (
        <p className="sf-faint">
          From <Ref to={`issue:${question.feature}`} />: {question.note}
        </p>
      )}
      {question.recommend !== null && (
        <p className="sf-faint">
          <strong>Recommended: {question.recommend}</strong>
          {question.recommendWhy !== null && <> — {question.recommendWhy}</>}
        </p>
      )}
      {question.options !== null && (
        <ButtonRow>
          {question.options.map((option) => (
            <AsyncButton
              key={option}
              size="small"
              tone={option === question.recommend ? 'primary' : undefined}
              usage="orchestrator.accept"
              onRefused={setRefusal}
              onClick={() => send(option)}
            >
              {option === question.recommend ? `★ ${option}` : option}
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
