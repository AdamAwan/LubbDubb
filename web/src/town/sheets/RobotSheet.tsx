import { useState, type JSX } from 'react';
import { TextInput } from '@mantine/core';
import { SubmitButton } from '../../components/AsyncButton.js';
import { BareButton } from '../../components/button.js';
import { Ref } from '../../components/refs.js';
import { Tag } from '../../components/tag.js';
import type { TownRobotView, TownShop } from '../../types.js';
import { robotArt } from '../art/crew.js';
import { once } from '../Drawn.js';
import { tradeOf } from './names.js';
import { Cogs, Picture, Sheet, shortDay, useAct, type SheetProps } from './parts.js';

// → docs/spec/robot-town.md#the-sheets

const LONGEST = 20;

function NameForm({
  robot,
  busy,
  onSave,
}: {
  robot: TownRobotView;
  busy: boolean;
  onSave: (name: string) => void;
}): JSX.Element {
  const [name, setName] = useState(robot.name);
  const wanted = name.trim();
  const saves = wanted !== '' && wanted !== robot.name;
  return (
    <form
      className="ts-name"
      onSubmit={(event) => {
        event.preventDefault();
        if (saves) onSave(wanted);
      }}
    >
      <TextInput
        label="Name"
        value={name}
        maxLength={LONGEST}
        autoComplete="off"
        error={wanted === '' ? 'A name needs at least one letter' : undefined}
        onChange={(event) => setName(event.target.value)}
      />
      {saves && (
        <SubmitButton usage="town.edit" phase={busy ? 'pending' : 'idle'}>
          Save name
        </SubmitButton>
      )}
    </form>
  );
}

function Doing({ robot }: { robot: TownRobotView }): JSX.Element {
  const { name, does } = tradeOf(robot.trade);
  return (
    <div className="ts-facts">
      <p>
        <b>{name}</b>. {does}.
      </p>
      {robot.out === null ? (
        <p>At home in town, between jobs.</p>
      ) : (
        <p>
          Out now, {tradeOf(robot.out.trade).doing} <Ref to={`issue:${robot.out.goal}`} />.
          {robot.out.trade !== robot.trade && ' Not the usual job: everyone who does it was busy.'}
        </p>
      )}
      <p className="ts-dim">Moved in on {shortDay(robot.joinedAt)}.</p>
    </div>
  );
}

function Wardrobe({
  robot,
  outfits,
  busy,
  onWear,
  onTailor,
}: {
  robot: TownRobotView;
  outfits: TownShop['outfits'];
  busy: boolean;
  onWear: (outfit: TownShop['outfits'][number]) => void;
  onTailor: () => void;
}): JSX.Element {
  return (
    <ul className="ts-wardrobe">
      {outfits.map((outfit) => {
        const on = outfit.id === robot.outfit;
        const art = once(`sheet robot ${robot.trade} ${outfit.id}`, () =>
          robotArt({ trade: robot.trade, outfit: outfit.id }, 'stand'),
        );
        return (
          <li key={outfit.id}>
            <BareButton
              usage={outfit.owned ? 'town.edit' : 'town.expand'}
              className="ts-tile"
              aria-pressed={outfit.owned ? on : undefined}
              aria-label={outfit.owned ? outfit.name : `${outfit.name}: see it at the Tailor`}
              disabled={busy || on}
              onClick={() => (outfit.owned ? onWear(outfit) : onTailor())}
            >
              <Picture of={art} />
              <b>{outfit.name}</b>
              <span>{on ? 'Wearing it' : outfit.owned ? 'Put it on' : <Cogs n={outfit.cogs} />}</span>
            </BareButton>
          </li>
        );
      })}
    </ul>
  );
}

export function RobotSheet({
  robot,
  town,
  actions,
  onOpen,
  onTailor,
}: SheetProps & { robot: TownRobotView; onTailor: () => void }): JSX.Element {
  const { busy, refusal, run } = useAct();
  const outfits = town.shop.outfits.filter((outfit) => outfit.trade === robot.trade);
  const pose = robot.out === null ? 'stand' : 'work';
  return (
    <Sheet
      title={robot.name}
      beside={robot.out !== null && <Tag tone="blue">Out on a goal</Tag>}
      refusal={refusal}
      onClose={() => onOpen(null)}
    >
      <div className="ts-split">
        <div className="ts-stage ts-grass">
          <Picture of={robotArt(robot, pose)} label={`${robot.name}, ${robot.trade}`} />
        </div>
        <div className="ts-side">
          <NameForm
            key={robot.name}
            robot={robot}
            busy={busy}
            onSave={(name) => void run(() => actions.rename(robot.id, name))}
          />
          <Doing robot={robot} />
        </div>
      </div>
      <h4>Outfits</h4>
      <Wardrobe
        robot={robot}
        outfits={outfits}
        busy={busy}
        onWear={(outfit) => void run(() => actions.dress(robot.id, outfit.id))}
        onTailor={onTailor}
      />
      <h4>Goals {robot.name} worked on</h4>
      {robot.goals.length === 0 ? (
        <p className="ts-dim">None yet.</p>
      ) : (
        <ul className="ts-goals">
          {robot.goals.map((goal) => (
            <li key={goal.goal}>
              <Ref to={`issue:${goal.goal}`} />
              <span>{goal.title}</span>
              <time dateTime={goal.at}>{shortDay(goal.at)}</time>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
