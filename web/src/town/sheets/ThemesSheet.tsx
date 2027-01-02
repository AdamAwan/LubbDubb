import { useState, type JSX } from 'react';
import { Checkbox, NativeSelect } from '@mantine/core';
import { logControl } from '../../cockpit/usage.js';
import { AsyncButton } from '../../components/AsyncButton.js';
import { BareButton } from '../../components/button.js';
import type { ThemeId, TownIsland, TownShop, TownView } from '../../types.js';
import { islandArt } from '../art/ground.js';
import { seaArt } from '../art/sea.js';
import { Drawn } from '../Drawn.js';
import { IslandScene } from '../IslandScene.js';
import { planOf } from '../plan.js';
import { Cogs, Purse, Sheet, moreCogs, useAct, type SheetProps } from './parts.js';

// → docs/spec/robot-town.md#themes

type Theme = TownShop['themes'][number];

const SHAPE = 1.3;

/** One of your own islands as it would look. Everything on it stays where it is. */
function Preview({ town, island, theme }: { town: TownView; island: TownIsland; theme: Theme }): JSX.Element | null {
  const islands = town.islands.map((each) => (each.id === island.id ? { ...each, theme: theme.id } : each));
  const plan = planOf({ ...town, islands }, false).islands.find((each) => each.island.id === island.id);
  if (plan === undefined) return null;
  const { at, seed, square } = plan;
  const ground = islandArt({ seed, theme: theme.id, rx: at.rx, ry: at.ry, square, keeper: island.keeper });
  const { bounds } = ground;
  const top = Math.max(-bounds.y, at.ry + 190);
  const tall = top + bounds.y + bounds.height;
  const height = Math.max(tall, bounds.width / SHAPE);
  const width = height * SHAPE;
  const [left, up] = [at.x - width / 2, at.y - top - (height - tall) / 2];
  return (
    <svg
      className="ts-preview"
      viewBox={`${left} ${up} ${width} ${height}`}
      role="img"
      aria-label={`${island.name} in the ${theme.name} look`}
    >
      <Drawn art={seaArt(width, height, theme.id)} x={left} y={up} />
      <Drawn art={ground.back} x={at.x} y={at.y} />
      <IslandScene plan={plan} cards={town.cards} goals={town.goals} onOpen={null} />
      <Drawn art={ground.front} x={at.x} y={at.y} />
    </svg>
  );
}

function ThemeList({
  themes,
  chosen,
  onLook,
}: {
  themes: readonly Theme[];
  chosen: ThemeId;
  onLook: (id: ThemeId) => void;
}): JSX.Element {
  return (
    <ul className="ts-themes">
      {themes.map((theme) => (
        <li key={theme.id}>
          <BareButton
            usage="town.expand"
            className="ts-tile ts-row"
            aria-pressed={theme.id === chosen}
            onClick={() => onLook(theme.id)}
          >
            <b>{theme.name}</b>
            {theme.owned ? <em>Yours</em> : <Cogs n={theme.cogs} />}
          </BareButton>
        </li>
      ))}
    </ul>
  );
}

function Wearers({
  islands,
  theme,
  busy,
  onWear,
}: {
  islands: readonly TownIsland[];
  theme: Theme;
  busy: boolean;
  onWear: (island: string, theme: ThemeId) => void;
}): JSX.Element {
  return (
    <fieldset className="ts-wearers">
      <legend>Islands that wear it</legend>
      {islands.map((island) => {
        const on = island.theme === theme.id;
        return (
          <Checkbox
            key={island.id}
            label={island.name}
            checked={on}
            disabled={busy || (on && theme.id === 'seaside')}
            onChange={() => {
              logControl('town.edit');
              onWear(island.id, on ? 'seaside' : theme.id);
            }}
          />
        );
      })}
      <p className="ts-dim">
        {theme.id === 'seaside' ? 'To change one of these, choose another look.' : 'Without it, an island is Seaside.'}
      </p>
    </fieldset>
  );
}

const busiest = (islands: readonly TownIsland[]): TownIsland | undefined =>
  [...islands].sort((a, b) => b.goals - a.goals)[0];

export function ThemesSheet({ town, actions, onOpen, at }: SheetProps & { at: string | null }): JSX.Element | null {
  const { busy, refusal, run } = useAct();
  const { themes } = town.shop;
  const [looking, setLooking] = useState<ThemeId | null>(null);
  const [on, setOn] = useState(at);
  const island = town.islands.find((each) => each.id === on) ?? busiest(town.islands);
  const theme = themes.find((each) => each.id === (looking ?? island?.theme)) ?? themes[0];
  if (island === undefined || theme === undefined) return null;
  const short = theme.cogs > town.cogs;
  return (
    <Sheet
      title="Island looks"
      beside={<Purse cogs={town.cogs} />}
      size="wide"
      refusal={refusal}
      onClose={() => onOpen(null)}
    >
      <div className="ts-looks">
        <div className="ts-shelf">
          <ThemeList themes={themes} chosen={theme.id} onLook={setLooking} />
          {theme.owned ? (
            <Wearers
              islands={town.islands}
              theme={theme}
              busy={busy}
              onWear={(id, its) => void run(() => actions.theme(id, its))}
            />
          ) : (
            <div className="ts-till">
              <AsyncButton
                usage="town.spend"
                tone="primary"
                disabled={busy || short}
                onClick={async () => {
                  await run(async () => {
                    const bought = await actions.buy('theme', theme.id);
                    return bought.ok ? actions.theme(island.id, theme.id) : bought;
                  });
                }}
              >
                Buy and use, {theme.cogs} cogs
              </AsyncButton>
              {short && <p>{moreCogs(theme.cogs, town.cogs)}.</p>}
              <p className="ts-dim">It goes on {island.name} now, and on as many islands as you like after that.</p>
            </div>
          )}
        </div>
        <div className="ts-window">
          <Preview town={town} island={island} theme={theme} />
          {town.islands.length > 1 && (
            <NativeSelect
              label="Shown on"
              value={island.id}
              data={town.islands.map((each) => ({ value: each.id, label: each.name }))}
              onChange={(event) => setOn(event.target.value)}
            />
          )}
        </div>
      </div>
    </Sheet>
  );
}
