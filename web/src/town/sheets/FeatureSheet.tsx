import type { JSX } from 'react';
import { BareButton } from '../../components/button.js';
import { Ref } from '../../components/refs.js';
import { Tag, type TagTone } from '../../components/tag.js';
import type { FloorLight, RoofId, ThemeId, TownBuilding, TownFloor, TownIsland } from '../../types.js';
import { plural } from '../../view/plural.js';
import { buildingArt } from '../art/building.js';
import { roofIcon } from '../art/roofs.js';
import { once } from '../Drawn.js';
import { lookOf } from '../IslandScene.js';
import { ROOFS } from './names.js';
import { Picture, Sheet, useAct, type SheetProps } from './parts.js';

// → docs/spec/robot-town.md#the-sheets

const LIGHTS: Readonly<Record<FloorLight, { said: string; tone: TagTone }>> = {
  lit: { said: 'Lit', tone: 'green' },
  dark: { said: 'Dark', tone: 'grey' },
  curtains: { said: 'Curtains shut', tone: 'grey' },
};

function Floor({ floor }: { floor: TownFloor }): JSX.Element {
  const light = LIGHTS[floor.light];
  return (
    <li>
      <Ref to={`issue:${floor.goal}`} />
      <span className="ts-floor">
        <b>{floor.title}</b>
        <span>
          {floor.why} {floor.built && `${plural(floor.windows, 'part')}.`}
        </span>
      </span>
      <span className="ts-tags">
        {floor.reopened && <Tag tone="accent">Reopened</Tag>}
        {floor.built && <Tag tone={light.tone}>{light.said}</Tag>}
      </span>
    </li>
  );
}

/** The looks whose buildings are stacked robots, as `IslandScene` draws them. */
const ROBOTS: readonly ThemeId[] = ['circuit', 'giants', 'moon'];

const ROOF_IDS = Object.keys(ROOFS) as RoofId[];

function Roofs({
  building,
  busy,
  onRoof,
}: {
  building: TownBuilding;
  busy: boolean;
  onRoof: (roof: RoofId) => void;
}): JSX.Element {
  return (
    <>
      <h4>Its roof</h4>
      <ul className="ts-roofs">
        {ROOF_IDS.map((roof) => {
          const on = roof === building.roof;
          const suggested = roof === building.suggested;
          return (
            <li key={roof}>
              <BareButton
                usage="town.edit"
                className="ts-tile"
                aria-pressed={on}
                aria-label={suggested ? `${ROOFS[roof]}, suggested` : ROOFS[roof]}
                disabled={busy || (on && building.roofChosen)}
                onClick={() => onRoof(roof)}
              >
                <Picture of={once(`sheet roof ${roof}`, () => roofIcon(roof))} />
                <span>{ROOFS[roof]}</span>
                {suggested && <em>Suggested</em>}
              </BareButton>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function FeatureSheet({
  building,
  island,
  actions,
  onOpen,
}: SheetProps & { building: TownBuilding; island: TownIsland }): JSX.Element {
  const { busy, refusal, run } = useAct();
  const built = building.floors.filter((floor) => floor.built);
  const planned = building.floors.filter((floor) => !floor.built);
  return (
    <Sheet
      title={building.title}
      beside={
        <>
          <Ref to={`issue:${building.feature}`} />
          {building.finished && <Tag tone="green">Finished</Tag>}
        </>
      }
      size="wide"
      refusal={refusal}
      onClose={() => onOpen(null)}
    >
      <div className="ts-split">
        <div className="ts-stage ts-grass">
          <Picture
            of={buildingArt(lookOf(building, ROBOTS.includes(island.theme)))}
            label={`${building.title}, on ${island.name}`}
          />
        </div>
        <div className="ts-side">
          <h4>{built.length === 0 ? 'No floors yet' : 'Floors, from the ground up'}</h4>
          {built.length === 0 ? (
            <p className="ts-dim">The first floor goes in when its first goal finishes.</p>
          ) : (
            <ol className="ts-floors">
              {built.map((floor) => (
                <Floor key={floor.goal} floor={floor} />
              ))}
            </ol>
          )}
          {planned.length > 0 && (
            <>
              <h4>Still to come</h4>
              <ol className="ts-floors">
                {planned.map((floor) => (
                  <Floor key={floor.goal} floor={floor} />
                ))}
              </ol>
            </>
          )}
        </div>
      </div>
      {building.finished && (
        <Roofs
          building={building}
          busy={busy}
          onRoof={(roof) => void run(() => actions.roof(building.feature, roof))}
        />
      )}
    </Sheet>
  );
}
