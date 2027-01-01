import { useState, type JSX } from 'react';
import { type LineTrain } from '../view/goalLine.js';
import { JOB_WORD, oldestAsk, robotMood, type RobotJob, type RobotMood } from '../view/robots.js';
import { rainsOn } from '../view/troubles.js';
import { BareButton } from '../components/button.js';
import { classes } from '../components/classes.js';
import { Logo } from '../components/Logo.js';
import { waitedFor } from '../components/util.js';
import { plural } from '../view/plural.js';
import { Rocket, gold } from './goalLinePriority.js';
import { x } from './goalLineTracks.js';
import { Gear, hasHat } from './goalLineGear.js';

// → docs/spec/needs-you.md#robots

function titleOf(train: LineTrain, job: RobotJob | null, since: string | null, now: number): string {
  const count = train.working.length;
  const doing = job === null ? '' : `, ${count > 1 ? 'the first ' : ''}${JOB_WORD[job]}`;
  const waiting = since === null ? '' : `, waiting ${waitedFor(since, now)} for your answer`;
  return `${plural(count, 'agent')} working on ${train.label}${doing}${waiting}${rainsOn(train) ? ', CI failing' : ''} — open ${count > 1 ? 'the first' : 'it'}`;
}

/** Whether the robot just stopped waiting: the same agent, drawn in the same place, whose asks are gone. */
function useHop(agent: string | undefined, mood: RobotMood | null): boolean {
  const waits = mood !== null;
  const [last, setLast] = useState({ agent, waits, hop: false });
  if (last.agent === agent && last.waits === waits) return last.hop;
  const hop = last.agent === agent && last.waits && !waits;
  setLast({ agent, waits, hop });
  return hop;
}

interface WorkerProps {
  train: LineTrain;
  y: number;
  at?: number;
  priority: boolean;
  now: number;
  onAgent: (id: string) => void;
}

/** The agents out on a train: the logo in a ringed badge that takes the place of its dot. */
export function Worker({ train, y, at, priority, now, onAgent }: WorkerProps): JSX.Element | null {
  const first = train.working[0];
  const since = oldestAsk(train.asks);
  const mood = robotMood(since, now);
  const hop = useHop(first, mood);
  if (first === undefined) return null;
  const count = train.working.length;
  const job = train.jobs[0] ?? null;
  const title = titleOf(train, job, since, now);
  return (
    <BareButton
      usage={{ counted: 'agent.view' }}
      className={classes(
        `cn-gl-worker cn-gl-${train.state}`,
        gold(priority, 'cn-gl-rocket'),
        mood !== null && `cn-gl-mood-${mood}`,
        hop && 'cn-gl-hop',
      )}
      style={{ left: `${String((at ?? x(train.at)) / 10)}%`, top: y }}
      title={title}
      aria-label={title}
      onClick={() => onAgent(first)}
    >
      <Logo alive size={18} />
      {count > 1 && <b>{count}</b>}
      <Rocket on={priority} hatted={hasHat(job)} />
      <Gear job={job} mood={mood} wet={rainsOn(train)} />
    </BareButton>
  );
}
