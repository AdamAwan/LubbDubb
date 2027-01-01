import type { JSX } from 'react';
import type { CockpitActions } from '../cockpit/actions.js';
import type { TraceActor, TracePayload, TraceStep, TraceTone } from '../types.js';
import type { CockpitView } from '../view/viewModel.js';
import { cycleSummaries } from '../view/orchestrator.js';
import { api } from '../api.js';
import { usePolled } from '../hooks.js';
import { Button } from './button.js';
import { moveWords } from './FeedRows.js';
import { Card, CardHead } from './kit.js';
import { Ref } from './refs.js';
import { Tag, type TagTone } from './tag.js';
import { relTime } from './util.js';

// → docs/spec/feed.md#the-trace

const REFRESH_MS = 30_000;

const ACTOR: Record<TraceActor, string> = {
  rules: 'Rules',
  supervisor: 'Supervisor',
  executor: 'Executor',
  worker: 'Worker',
};

const TONE: Record<TraceTone, TagTone> = { done: 'green', waiting: 'amber', refused: 'red', context: 'grey' };

const loaders = new Map<string, () => Promise<TracePayload>>();

function loaderFor(of: string): () => Promise<TracePayload> {
  let load = loaders.get(of);
  if (load === undefined) {
    load = () => api.getTrace(of);
    loaders.set(of, load);
  }
  return load;
}

function Step({ step, now }: { step: TraceStep; now: number }): JSX.Element {
  return (
    <li className={`orc-trace-step orc-trace-${step.tone}`}>
      <span className="orc-trace-dot" aria-hidden="true" />
      <div>
        <div className="hdr">
          <Tag tone={TONE[step.tone]} dashed={step.tone === 'context'}>
            {ACTOR[step.actor]}
          </Tag>
          <b>{step.title}</b>
          <span className="orc-dim">{step.at === null ? '' : relTime(step.at, now)}</span>
        </div>
        {step.said !== null && <p>“{step.said}”</p>}
        {step.detail !== null && <p className="orc-dim">{step.detail}</p>}
      </div>
    </li>
  );
}

function Followed({ of, view }: { of: string; view: CockpitView }): JSX.Element {
  const { reading, failed } = usePolled(loaderFor(of), REFRESH_MS);
  if (reading === null)
    return (
      <p className="orc-empty">
        {failed ? `Could not follow ${of} back — it may name nothing.` : 'Following it back…'}
      </p>
    );
  return (
    <Card className="orc-card">
      <CardHead title="Why it happened">
        <span className="cn-refs">
          {reading.goal !== null && <Ref to={`issue:${reading.goal}`} />}
          <span className="sf-mono orc-dim">{of}</span>
        </span>
      </CardHead>
      {reading.steps.length === 0 ? (
        <p className="orc-empty">Nothing is recorded about how it came about.</p>
      ) : (
        <ol className="orc-trace">
          {reading.steps.map((s, i) => (
            <Step key={i} step={s} now={view.now} />
          ))}
        </ol>
      )}
    </Card>
  );
}

/** The newest decisions the executor ran, as places to start a trace. */
function Recent({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const ran = cycleSummaries(view.state.decisions)
    .flatMap((c) => c.decisions)
    .filter((d) => d.outcome === 'executed')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 10);
  return (
    <Card className="orc-card">
      <CardHead title="Recently ran" note="Pick one to follow it back" />
      {ran.length === 0 ? (
        <p className="orc-empty">Nothing has run yet.</p>
      ) : (
        <ul className="orc-list">
          {ran.map((d) => (
            <li key={d.id}>
              <span className="cn-refs">{d.subjectRef === null ? '—' : <Ref to={d.subjectRef} />}</span>
              <span className="orc-grow">
                {d.action.reason}
                <span className="orc-dim" title={d.action.type}>
                  {moveWords(d.action.type)}
                </span>
              </span>
              <Button
                size="small"
                ghost
                usage="orchestrator.open"
                onClick={() => actions.openTrace(`decision:${d.id}`)}
              >
                Trace
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The Orchestrator tab's Trace view: a worker, a decision or a pick, followed back to the rule and the supervisor. */
export function TraceView({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  return (
    <div className="orc-split">
      <div className="orc-col">
        {view.orchTrace === null ? (
          <p className="orc-empty">
            Follow a worker, a decision or a supervisor’s pick back through the rule that offered it, the wake and the
            pick that chose it, and the cycle that ran it. Start from Trace on a cycle’s row, a pick or a worker.
          </p>
        ) : (
          <Followed of={view.orchTrace} view={view} />
        )}
      </div>
      <div className="orc-col">
        <Recent view={view} actions={actions} />
      </div>
    </div>
  );
}
