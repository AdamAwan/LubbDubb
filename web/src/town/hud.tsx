import type { JSX } from 'react';
import type { TownRobotView, TownView } from '../types.js';
import { BareButton, Button } from '../components/button.js';
import { plural } from '../view/plural.js';
import { headArt } from './art/crew.js';
import { Drawn, once } from './Drawn.js';
import type { TownOpen } from './open.js';

// → docs/spec/robot-town.md#the-page

/** What the town has to spend, and the quiet way to pick. */
export function TownHud({ town, onOpen }: { town: TownView; onOpen: (open: TownOpen) => void }): JSX.Element {
  const pick = town.picks[0];
  return (
    <>
      {pick !== undefined && (
        <Button size="small" usage="town.expand" onClick={() => onOpen(`pick:${pick.goal}`)}>
          {plural(town.picks.length, 'goal')} to pick for
        </Button>
      )}
      {town.freeGoes > 0 && (
        <Button size="small" usage="town.expand" onClick={() => onOpen('toys')}>
          {town.freeGoes === 1 ? '1 free go' : `${town.freeGoes} free goes`}
        </Button>
      )}
      <span className="town-cogs">{plural(town.cogs, 'cog')}</span>
    </>
  );
}

const nextIn = (goals: number | null): string =>
  goals === null ? '' : ` Another moves in after ${plural(goals, 'more goal')}.`;

function Member({ robot, onOpen }: { robot: TownRobotView; onOpen: (open: TownOpen) => void }): JSX.Element {
  const head = once(`head ${robot.trade} ${robot.outfit}`, () => headArt(robot));
  const where = robot.out === null ? 'at home' : `out on #${robot.out.goal}`;
  return (
    <li>
      <BareButton
        usage="town.expand"
        className={`town-member ${robot.out === null ? '' : 'town-member-out'}`}
        title={`${robot.name}, ${robot.trade}, ${where}`}
        aria-label={`${robot.name}, ${robot.trade}, ${where}`}
        onClick={() => onOpen(`robot:${robot.id}`)}
      >
        <svg viewBox="-74 -128 148 136" aria-hidden="true">
          <Drawn art={head.art} />
        </svg>
        <span>{robot.name}</span>
      </BareButton>
    </li>
  );
}

/** Everyone who lives here, with who is out and on what. */
export function TownCrew({ town, onOpen }: { town: TownView; onOpen: (open: TownOpen) => void }): JSX.Element {
  const out = town.crew.filter((robot) => robot.out !== null).length;
  const home = town.crew.length - out;
  return (
    <section className="town-crew" aria-label="The crew">
      <p>
        {plural(home, 'robot')} at home{out === 0 ? '.' : `, ${out} out on a goal.`}
        {nextIn(town.nextRobotIn)}
      </p>
      <ul className="tw-still">
        {town.crew.map((robot) => (
          <Member key={robot.id} robot={robot} onOpen={onOpen} />
        ))}
      </ul>
    </section>
  );
}
