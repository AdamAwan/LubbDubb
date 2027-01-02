import { useContext, useState, type JSX } from 'react';
import { type LineTrain } from '../view/goalLine.js';
import { JOB_WORD, oldestAsk, robotMood, type RobotJob, type RobotMood } from '../view/robots.js';
import { rainsOn } from '../view/troubles.js';
import { BareButton } from '../components/button.js';
import { classes } from '../components/classes.js';
import { waitedFor } from '../components/util.js';
import { plural } from '../view/plural.js';
import { x } from './goalLineTracks.js';
import { LineNewsContext, moving, useMove } from './lineNewsContext.js';
import { HandsOver, useThanks } from './goalLineNews.js';
import { Mascot } from './goalLineMascot.js';

// → docs/spec/needs-you.md#robots

function titleOf(train: LineTrain, job: RobotJob | null, since: string | null, now: number): string {
  const count = train.working.length;
  const doing = job === null ? '' : `, ${count > 1 ? 'the first ' : ''}${JOB_WORD[job]}`;
  const waiting = since === null ? '' : `, waiting ${waitedFor(since, now)} for your answer`;
  return `${plural(count, 'agent')} working on ${train.label}${doing}${waiting}${rainsOn(train) ? ', CI failing' : ''} — open ${count > 1 ? 'the first' : 'it'}`;
}

interface Freed {
  hop: boolean;
  /** Whether the operator had one of the asks that went open. */
  answered: boolean;
}

/** Whether the robot just stopped waiting: the same agent, drawn in the same place, whose asks are gone. */
function useFreed(agent: string | undefined, mood: RobotMood | null, asks: LineTrain['asks']): Freed {
  const { opened } = useContext(LineNewsContext);
  const waits = mood !== null;
  const ids = asks.map((ask) => ask.id).join('\n');
  const [last, setLast] = useState({ agent, waits, ids, hop: false, answered: false });
  if (last.agent === agent && last.waits === waits && last.ids === ids) return last;
  const hop = last.agent === agent && last.waits && !waits;
  const next = { agent, waits, ids, hop, answered: hop && last.ids.split('\n').some(opened) };
  setLast(next);
  return next;
}

interface WorkerProps {
  train: LineTrain;
  y: number;
  at?: number;
  priority: boolean;
  now: number;
  onAgent: (id: string) => void;
}

/** The agents out on a train: the mascot, standing where its dot would. */
export function Worker({ train, y, at, priority, now, onAgent }: WorkerProps): JSX.Element | null {
  const first = train.working[0];
  const since = oldestAsk(train.asks);
  const mood = robotMood(since, now);
  const { hop, answered } = useFreed(first, mood, train.asks);
  const thanks = useThanks(answered);
  const made = useMove(train);
  if (first === undefined) return null;
  const count = train.working.length;
  const job = train.jobs[0] ?? null;
  const title = titleOf(train, job, since, now);
  const move = at === undefined || at === x(train.at) ? made : null;
  const walk = move === null ? null : moving(move, x);
  const spot = { left: `${String((at ?? x(train.at)) / 10)}%`, top: y };
  const robot = (
    <BareButton
      usage={{ counted: 'agent.view' }}
      className={classes(`cn-gl-worker cn-gl-${train.state}`, walk === null ? hop && 'cn-gl-hop' : walk.name)}
      style={{ ...spot, ...walk?.style }}
      title={title}
      aria-label={title}
      onClick={() => onAgent(first)}
    >
      <Mascot job={job} mood={mood} wet={rainsOn(train)} priority={priority} thanks={thanks} walking={walk !== null} />
      {thanks && (
        <span className="cn-gl-thanks" aria-hidden="true">
          Thanks!
        </span>
      )}
      {count > 1 && <b>{count}</b>}
    </BareButton>
  );
  return (
    <>
      {move !== null && <HandsOver move={move} left={`${String(x(move.from) / 10)}%`} y={y} />}
      {robot}
    </>
  );
}
