import { useEffect, useState, type JSX } from 'react';
import type { GoalSupervisorLine } from '../types.js';
import type { LineGoal } from '../view/goalLine.js';
import { BareButton } from '../components/button.js';
import { classes } from '../components/classes.js';
import { Boss } from './goalLineFigures.js';

// → docs/spec/needs-you.md#the-supervisors-visit

const SAID_MS = 7000;
const BUILD = 2;

/** Where its words fit: over the track behind it, in the gap ahead of a split goal, or only in its title. */
const room = (goal: LineGoal, split: boolean): 'behind' | 'ahead' | 'none' => {
  if (!split) return goal.at < BUILD ? 'none' : 'behind';
  return goal.asks.length + goal.working.length === 0 ? 'ahead' : 'none';
};

/** What the supervisor said on the wake that just ended while the page was open, until it has been shown. */
function useSaid(line: GoalSupervisorLine | undefined): string | null {
  const awake = line?.status === 'waking';
  const [last, setLast] = useState<{ awake: boolean; said: string | null }>({ awake, said: null });
  const { lastWord = null, lastWakeAt = null } = line ?? {};
  if (last.awake !== awake) {
    const fresh = lastWord !== null && lastWakeAt !== null && Date.parse(lastWord.at) >= Date.parse(lastWakeAt);
    setLast({ awake, said: !awake && fresh ? lastWord.text : null });
  }
  const { said } = last;
  useEffect(() => {
    if (said === null) return;
    const timer = setTimeout(() => setLast((was) => ({ ...was, said: null })), SAID_MS);
    return () => clearTimeout(timer);
  }, [said]);
  return said;
}

/** A goal's supervisor, behind the goal's train while it is awake and while what it then said is shown. */
export function Visitor({
  goal,
  y,
  left,
  split,
  line,
  onSupervisor,
}: {
  goal: LineGoal;
  y: number;
  left: string;
  /** Whether the goal is its parts for now. */
  split: boolean;
  line: GoalSupervisorLine | undefined;
  onSupervisor: (goal: number) => void;
}): JSX.Element | null {
  const said = useSaid(line);
  const awake = line?.status === 'waking';
  if (line === undefined || (!awake && said === null)) return null;
  const title = awake
    ? `The supervisor is awake, thinking about ${goal.label} — open it`
    : `The supervisor on ${goal.label}: ${said ?? ''} — open it`;
  return (
    <BareButton
      usage="orchestrator.open"
      className={classes('cn-gl-boss', `cn-gl-boss-${room(goal, split)}`, goal.at === 0 && 'cn-gl-boss-edge')}
      style={{ left: `max(20px, calc(${left} - 58px))`, top: y }}
      title={title}
      aria-label={title}
      onClick={() => onSupervisor(line.goal)}
    >
      <Boss thinking={awake} />
      {awake ? (
        <span className="cn-gl-thinks" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      ) : (
        <span className="cn-gl-says" aria-hidden="true">
          {said}
        </span>
      )}
    </BareButton>
  );
}
